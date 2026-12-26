"""Loopback service. Monitor sessions and device signatures have separate routes."""
from http import HTTPStatus
from http.client import HTTPConnection
from http.cookies import SimpleCookie
from pathlib import Path
import ipaddress
import os
import json
import re
import secrets
import threading
import time
import core as c
from catalog import Catalog
import projection

ADMIN='/monitor/announcements'
SIGNED='/notices/editor-v2'
WATCH='__Secure-ds-hk-watch'
ASSETS={ADMIN:('editor.html','text/html'),ADMIN+'/editor.js':('editor.js','text/javascript'),
        ADMIN+'/style.css':('style.css','text/css')}

def monitor(env):
    c.insist(env.get('HTTP_SEC_FETCH_SITE','none') in ('none','same-origin'),'请从本站监控进入。',403)
    session=SimpleCookie(env.get('HTTP_COOKIE','')).get(WATCH)
    c.insist(session and re.fullmatch('[A-Za-z0-9_-]{43}',session.value),'请先登录球房监控。',401)
    src=str(ipaddress.ip_address(env.get('HTTP_X_REAL_IP','')))
    con=HTTPConnection('127.0.0.1',8804,timeout=4)
    try:
        con.request('GET','/monitor/data',headers={'Host':c.HOST,'X-Real-IP':src,
                    'Cookie':WATCH+'='+session.value,'Sec-Fetch-Site':'same-origin'})
        response=con.getresponse()
        c.insist(response.status==200,'监控登录已过期，请重新登录。',401 if response.status in (401,403) else 503)
        c.insist(response.getheader('Content-Type','').startswith('application/json'),'监控授权暂不可用。',503)
        doc=json.loads(response.read(2097153))
        c.insist(isinstance(doc,dict) and 'tables' in doc,'监控授权暂不可用。',503)
    finally:con.close()

def asset(path):
    name,kind=ASSETS[path]
    data=(c.ROOT/name).read_bytes()
    if name=='editor.html':
        data=data.replace(b'href="/style.css"',b'href="/monitor/announcements/style.css"').replace(
            b'src="/editor.js"',b'src="/monitor/announcements/editor.js"')
    return kind,data

class Service:
    def __init__(self,db,home=c.HOME,folder=projection.QUEUE,allowed=c.ROOT/'allowed',authorize=monitor):
        self.catalog=Catalog(db,c.current(home.read_bytes()))
        self.home,self.folder,self.allowed,self.authorize=home,folder,allowed,authorize
        self.lock=threading.Lock()
        self.signature=threading.BoundedSemaphore(2)
        self.last=[]
        self.gate=threading.Lock()
    def sync(self):
        with self.lock:
            return projection.queue(self.catalog.run('projection'),self.home,self.folder)
    def schedule(self):
        while True:
            try:self.sync()
            except Exception as e:
                print('Delayed publication:',type(e).__name__,flush=True)
                time.sleep(8)
            time.sleep(2)
    def signed(self,data):
        with self.gate:
            now=time.monotonic()
            self.last[:]=[x for x in self.last if x>now-10]
            c.insist(len(self.last)<40,'请求过于频繁。',429)
            self.last.append(now)
        c.insist(self.signature.acquire(False),'稍后再试。',429)
        try:return c.verify(data,self.allowed)
        finally:self.signature.release()
    def handle(self,env):
        c.insist(env.get('REMOTE_ADDR')=='127.0.0.1' and env.get('HTTP_HOST')==c.HOST,'Forbidden',403)
        method=env['REQUEST_METHOD']
        path=env['PATH_INFO']
        c.insist(path in ASSETS or path==SIGNED,'Not found',404)
        if path!=SIGNED:
            if method=='POST':
                c.insist(env.get('HTTP_ORIGIN')=='https://'+c.HOST and env.get('HTTP_X_DS_EDITOR')=='2'
                    and env.get('HTTP_SEC_FETCH_SITE','same-origin')=='same-origin','请从监控页重新打开公告管理。',403)
            self.authorize(env)
            if method=='GET':return asset(path)
            c.insist(path==ADMIN,'Not found',404)
        c.insist(method=='POST','POST only',405)
        c.insist(env.get('CONTENT_TYPE')=='application/json','JSON required',415)
        size=env.get('CONTENT_LENGTH','')
        c.insist(size.isdigit() and 0<int(size)<=c.MAX,'请求过长。',413)
        data=env['wsgi.input'].read(int(size))
        c.insist(len(data)==int(size))
        if path==SIGNED:
            req=self.signed(data)
            actor='device'
        else:
            req=json.loads(data)
            c.insist(type(req) is dict and set(req)=={'action','version','notice'})
            req['id']=secrets.token_hex(16)
            actor='admin'
        c.insist(req['action'] in ('status','update','check'))
        result=self.catalog.run(req['action'],req['version'],req['notice'],req['id'],actor)
        result['verified']=False
        try:
            if req['action']=='check':
                projection.render(self.home.read_bytes(),projection.project(
                    [x for x in result['items'] if x['start']<=result['now']]))
            else:
                for _ in range(20 if req['action']=='update' else 1):
                    if self.sync():
                        result['verified']=True
                        break
                    time.sleep(.1)
        except Exception:
            if req['action']=='check':raise
        return 'application/json',c.pack(result)
    def __call__(self,env,start):
        code=200
        try:kind,body=self.handle(env)
        except c.Problem as e:
            code=e.code
            kind,body='application/json',c.pack(dict(error=str(e)))
            if code==401 and env.get('REQUEST_METHOD')=='GET' and env.get('PATH_INFO')==ADMIN:
                kind,body='text/html','<!doctype html><meta charset=utf-8><a href="/monitor">请先登录球房监控，再进入公告管理</a>'.encode()
        except (ValueError,TypeError,RecursionError,KeyError):
            code,kind,body=400,'application/json',c.pack(dict(error='请求格式无效。'))
        except Exception:
            code,kind,body=503,'application/json',c.pack(dict(error='暂时无法核验，请刷新。'))
        start(str(code)+' '+HTTPStatus(code).phrase,[('Content-Type',kind+'; charset=utf-8'),('Cache-Control','private, no-store'),
            ('Referrer-Policy','no-referrer'),('X-Content-Type-Options','nosniff'),
            ('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'")])
        return [body]

if __name__=='__main__':
    from waitress import serve
    os.umask(0o077)
    app=Service(Path('/var/lib/ds-news/catalog.sqlite3'))
    threading.Thread(target=app.schedule,daemon=True).start()
    serve(app,host='127.0.0.1',port=8858,threads=5,channel_timeout=15,connection_limit=24,
          max_request_header_size=16384,max_request_body_size=c.MAX,expose_tracebacks=False)

