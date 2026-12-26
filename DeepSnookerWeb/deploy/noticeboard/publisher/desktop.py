"""Local browser UI. The private signing key never enters the browser."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import secrets
import sys
import threading
import time
import urllib.request as http
from urllib.error import HTTPError
import webbrowser

from core import ROOT, HOST, MAX, Problem, insist, pack, sign
from device import data_dir

BASE='https://'+HOST
ROUTE='/notices/editor-v2'

class NoRedirect(http.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

def remote(action, version='', notice=None):
    key=data_dir()/'bulletin_ed25519'
    insist(key.is_file(),'这台设备还没有发布授权。',503)
    packet,request_id=sign(key,action,version,notice)
    client=http.build_opener(NoRedirect)
    try:
        req=http.Request(BASE+ROUTE,data=packet,headers={'Content-Type':'application/json','Cache-Control':'no-cache'})
        with client.open(req,timeout=20) as response:
            data=json.loads(response.read(2_000_000))
            insist(type(data.get('version')) is str and len(data['version'])==64,'未连接到官网发布服务。',503)
    except HTTPError as exc:
        try:
            msg=json.loads(exc.read(1500))['error']
            if not isinstance(msg,str): raise ValueError()
        except (KeyError,TypeError,ValueError):
            msg='无法连接官网发布服务，请检查网络后刷新。'
        raise Problem(msg,exc.code) from None
    except (OSError,ValueError,AttributeError):
        raise Problem('网络未能确认结果。请刷新线上状态，勿重复发布。',503) from None
    if action in ('update','check'):
        insist(data['revision']==request_id,'返回的版本不匹配，请刷新。',503)
    return data

def save(folder,value):
    insist(isinstance(value,dict))
    folder.mkdir(exist_ok=True,parents=True)
    data=pack(value)
    insist(len(data)<=MAX,'草稿过长。')
    tmp=folder/(secrets.token_hex(10)+'.tmp')
    tmp.write_bytes(data)
    tmp.replace(folder/'draft.json')

class Editor(ThreadingHTTPServer):
    daemon_threads=True
    def __init__(self,folder,sender=remote):
        super().__init__(('127.0.0.1',0),Handler)
        self.origin='http://127.0.0.1:'+str(self.server_port)
        self.token=secrets.token_urlsafe(32)
        self.url=self.origin+'/#'+self.token
        self.folder=folder
        self.sender=sender
        self.last=time.monotonic()
        self.guard=threading.Lock()
    def command(self,route,obj):
        if route=='heartbeat':
            return {}
        if route=='draft':
            path=self.folder/'draft.json'
            return dict(draft=json.loads(path.read_bytes()) if path.is_file() else None)
        if route=='save':
            save(self.folder,obj)
            return {}
        if route=='status':
            return self.sender('status','',obj or None)
        if route=='publish':
            version=obj.get('version')
            insist(isinstance(version,str) and len(version)==64)
            obj=obj.get('notice')
            insist(isinstance(obj,dict))
            if not self.guard.acquire(blocking=False):
                raise Problem('正在处理上一次操作。',409)
            try:
                return self.sender('update',version,obj)
            finally:
                self.guard.release()
        raise Problem('Not found',404)

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def setup(self):
        super().setup()
        self.connection.settimeout(10)
    def reply(self,body,code=200,mime='application/json; charset=utf-8'):
        self.send_response(code)
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def ours(self):
        return self.headers.get('Host')==self.server.origin[7:]
    def do_GET(self):
        assets={'/':('editor.html','text/html'),'/style.css':('style.css','text/css'),'/editor.js':('editor.js','text/javascript')}
        if not self.ours() or self.path not in assets:
            return self.reply(b'{}',404)
        name,mime=assets[self.path]
        self.reply((ROOT/name).read_bytes(),mime=mime+'; charset=utf-8')
    def do_POST(self):
        try:
            insist(self.ours() and self.headers.get('Origin')==self.server.origin
                   and self.headers.get('Content-Type')=='application/json'
                   and secrets.compare_digest(self.headers.get('X-Editor','').encode(),self.server.token.encode()),
                   '编辑器会话无效，请从本机启动器重新打开。',403)
            n=int(self.headers.get('Content-Length','0'))
            insist(0<n<=MAX)
            obj=json.loads(self.rfile.read(n))
            insist(isinstance(obj,dict))
            self.server.last=time.monotonic()
            result=self.server.command(self.path[1:],obj)
            body=pack(result)
        except Problem as exc:
            return self.reply(pack({'error':str(exc)}),exc.code)
        except Exception:
            return self.reply(pack({'error':'操作未完成，请检查本地文件并刷新线上状态。'}),500)
        self.reply(body)

def main():
    if sys.argv[1:]==['--probe']:
        st=remote('status')
        print('Authorised, online. In sync:',st['verified'],'current and scheduled:',len(st['items']))
        if len(st['items'])<32:
            item=dict(title='连接检查',text='仅验证，不上线。',titleEn='Check',textEn='Dry run only.',
                      line='',lineEn='',ticker=False,important=False,until=0)
            cmd=dict(op='save',target='',item=item,start=0,pinned=False)
            assert remote('check',st['version'],cmd)['previewOnly'] is True
            assert remote('status')['version']==st['version']
            print('Preview verified, production unchanged.')
        return
    with Editor(data_dir()) as server:
        def expire():
            while time.monotonic()-server.last<600:
                time.sleep(20)
            server.shutdown()
        threading.Thread(target=expire,daemon=True).start()
        webbrowser.open(server.url)
        server.serve_forever()

if __name__=='__main__':
    main()

