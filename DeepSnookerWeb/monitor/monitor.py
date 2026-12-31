"""Read-only, isolated monitor for an HTTPS game host. No imports from the game."""
from collections import OrderedDict
from hashlib import sha256
from http import HTTPStatus
from http.cookies import SimpleCookie, CookieError
from pathlib import Path
import hmac
import argparse
import ipaddress
import json
import os
import re
import secrets
import stat
import threading
import time

HERE = Path(__file__).resolve().parent
COOKIE = '__Secure-ds-watch'
LABELS = 'opened idle absent resumed expired reused full'.split()
CRITERIA = 'capacity free used cached updated uptime inactive absent idle'.split()
LIMIT = 65536
HEADERS = [
    ('Cache-Control','private, no-store'), ('X-Content-Type-Options','nosniff'),
    ('X-Frame-Options','DENY'), ('X-Robots-Tag','noindex, nofollow, noarchive'),
    ('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; object-src 'none'; form-action 'none'; frame-ancestors 'none'"),
    ('Referrer-Policy','no-referrer'),('Cross-Origin-Resource-Policy','same-origin')
]

def digest(s):
    return sha256(s.encode('ascii')).hexdigest()

def need(test):
    if not test:
        raise ValueError('Invalid snapshot')

def numbers(obj, keys):
    out = {k:obj[k] for k in keys}
    need(all(type(v) is int and 0<=v<=2**53-1 for v in out.values()))
    return out

def match_stats(data, updated):
    """Allow only anonymous counts. A partial upgrade must not hide all tables."""
    out = numbers(data, ('day','queued','confirming','longest_ms','waiting_ms'))
    need(abs(out['day'] - (updated + 8*3600)//86400) <= 1)
    need(out['confirming'] <= out['queued'] <= 256 and out['confirming'] % 2 == 0)
    need(out['longest_ms'] <= out['waiting_ms'] <= out['longest_ms'] * out['queued'])
    if 'days' in data:
        days = data['days']
        need(isinstance(days,list) and len(days)<=30)
        last = out['day']-30
        out['days'] = []
        for row in days:
            need(isinstance(row,(tuple,list)) and len(row)==3)
            need(all(type(n) is int and 0<=n<=2**48-1 for n in row))
            day, pairs, total = row
            need(last < day <= out['day'] and pairs>0)
            last = day
            out['days'].append([day,pairs,total])
    return out


def project(d, now, port):
    # Only export these types and enumerations, even if the game adds fields.
    need(d['port']==port and d['running'] is True and -3<=now-d['updated']<=16)
    out=numbers(d,CRITERIA)
    n=out['capacity']
    need(1<=n<=256 and d['used']+d['free']==n)
    # The gateway shares active slots. Each draining or current worker
    # keeps its own bounded set of active and resumable games.
    workers=d.get('workers')
    overlap=(isinstance(workers,dict) and len(workers)==2
             and isinstance(d.get('active'),str) and d['active'] in workers)
    need(d['used']+d['cached'] <= n*(2 if overlap else 1))
    need(len(d['tables'])==d['used'] and len(d['events'])<=16)
    out['counts']=numbers(d['counts'],LABELS)
    if d.get('matchmaking') is not None and not d.get('degraded'):
        try:
            out['matchmaking'] = match_stats(d['matchmaking'], out['updated'])
        except (KeyError, TypeError, ValueError, OverflowError):
            pass
    rows=[]; events=[]; seen=set()
    for t in d['tables']:
        row=numbers(t,'slot shots quiet seen remaining age'.split())
        need(1<=row['slot']<=n and row['slot'] not in seen and type(t['busy']) is bool)
        need(t['mode'] in ('practice','local','ai','friend'))
        if t['mode']=='friend' and 'phase' in t:
            fields=numbers(t,('players','connected','viewers','frame','elapsed'))
            need(fields['connected']<=fields['players']<=2 and fields['viewers']<=8)
            need(t['phase'] in ('waiting','playing','finished'))
            need((t['phase']=='waiting')==(fields['frame']==0))
            need(fields['elapsed']<=row['age']+1)
            row.update(fields,phase=t['phase'])
        seen.add(row['slot'])
        rows.append(dict(row,mode=t['mode'],busy=t['busy']))
    for e in d['events']:
        item=numbers(e,('slot','ago'))
        need(item['slot']<=n and e['kind'] in LABELS)
        events.append(dict(item,kind=e['kind']))
    return dict(out,tables=rows,events=events)

def read_feed(path,port):
    fd=os.open(path,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_NONBLOCK',0))
    with os.fdopen(fd,'rb') as f:
        need(stat.S_ISREG(os.fstat(fd).st_mode))
        b=f.read(LIMIT+1)
    need(len(b)<=LIMIT)
    raw=b.strip()
    prefix=b'window.tableSnapshot('
    need(raw.startswith(prefix) and raw.endswith(b');'))
    return project(json.loads(raw[len(prefix):-2]),time.time(),port)

def history(path):
    limit=2*1024*1024
    fd=os.open(path,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_NONBLOCK',0))
    with os.fdopen(fd,'rb') as f:
        need(stat.S_ISREG(os.fstat(fd).st_mode))
        blob=f.read(limit+1)
    need(len(blob)<=limit)
    d=json.loads(blob)
    result=numbers(d,('at','online'))
    need(-5<=time.time()-result['at']<=22)
    today=(result['at']+28800)//86400
    for name,cols,n in [('days',7,90),('slots',6,90*96)]:
        rows=d[name]
        need(type(rows) is list and 0<len(rows)<=n)
        for row in rows:
            need(type(row) is list and len(row)==cols and all(type(i) is int and 0<=i<=2**53-1 for i in row))
            need(today-90<row[0]<=today and (name=='days' or (row[1]<96 and row[2]>0)))
        result[name]=rows
    for name,cols,limit in [('frames',5,90),('audience',9,90*96)]:
        if name not in d:continue
        rows=d[name]
        need(type(rows) is list and len(rows)<=limit)
        for row in rows:
            need(type(row) is list and len(row)==cols and all(type(i) is int and 0<=i<=2**53-1 for i in row))
            need(today-90<row[0]<=today and (name=='frames' or (row[1]<96 and row[2]>0)))
        result[name]=rows
    return result


def cookie(value,age=None):
    return f'{COOKIE}={value}; Path=/monitor; Secure; HttpOnly; SameSite=Strict'+(
        f'; Max-Age={age}' if age is not None else '')

def assets():
    files={k:(mime,(HERE/name).read_bytes()) for k,mime,name in [
        ('/monitor','text/html','index.html'),('/monitor/ui.css','text/css','ui.css'),
        ('/monitor/ui.js','text/javascript','ui.js')]}
    files['/monitor/']=files['/monitor']
    return files


class App:
    def __init__(self, hashed, feed, host, clock=time.monotonic):
        match = re.fullmatch(r'tables-([0-9]{1,5})\.js', feed.name)
        if not match or not 1024<=int(match[1])<=65535:
            raise ValueError('Expected tables-PORT.js')
        self.port = int(match[1])
        self.host = host
        if not re.fullmatch('[a-f0-9]{64}',hashed):
            raise ValueError('Missing login verifier')
        self.hashed=hashed
        self.feed=feed
        self.clock=clock
        self.sessions=OrderedDict()
        self.failures=OrderedDict()
        self.lock=threading.Lock()
        self.assets=assets()

    def login(self,env,ip,now):
        if env.get('CONTENT_TYPE','').split(';')[0].strip()!='application/json':
            return 415,{}
        size=int(env.get('CONTENT_LENGTH') or '0')
        if not 0<size<=256:
            return 400,{}
        body=json.loads(env['wsgi.input'].read(size))
        if type(body) is not dict or type(body.get('code')) is not str:
            return 400,{}
        code=body['code'].strip().upper().replace('-','').replace(' ','')
        if ip in self.failures:
            start,count=self.failures[ip]
            if now-start>=60:
                del self.failures[ip]
            elif count>=6:
                return 429,{}
        if not re.fullmatch('[A-HJ-NP-Z2-9]{24}',code) or not hmac.compare_digest(digest(code),self.hashed):
            start,count=self.failures.get(ip,(now,0))
            self.failures[ip]=(start,count+1)
            self.failures.move_to_end(ip)
            if len(self.failures)>512:
                self.failures.popitem(last=False)
            return 401,{}
        self.failures.pop(ip,None)
        remember=body.get('remember') is True
        lifetime=2592000 if remember else 43200
        sid=secrets.token_urlsafe(32)
        self.sessions[digest(sid)]=now+lifetime
        if len(self.sessions)>32:
            self.sessions.popitem(last=False)
        return 200,{'ok':True},cookie(sid,lifetime if remember else None)

    def route(self,e):
        method,path=e['REQUEST_METHOD'],e['PATH_INFO']
        if e.get('REMOTE_ADDR')!='127.0.0.1' or e.get('HTTP_HOST','').lower()!=self.host:
            return 403,{}
        origin=e.get('HTTP_ORIGIN')
        if (method=='POST' or origin is not None) and origin!='https://'+self.host:
            return 403,{}
        if e.get('HTTP_SEC_FETCH_SITE','none') not in ('none','same-origin') and path not in self.assets:
            return 403,{}
        if method in ('GET','HEAD') and path in self.assets:
            return 200,self.assets[path]
        if path not in ('/monitor/login','/monitor/data','/monitor/logout','/monitor/history'):
            return 404,{}
        if method!=('GET' if path in ('/monitor/data','/monitor/history') else 'POST'):
            return 405,{}
        ip=str(ipaddress.ip_address(e.get('HTTP_X_REAL_IP','')))
        with self.lock:
            now=self.clock()
            for k in [k for k,v in self.sessions.items() if v<=now]:
                del self.sessions[k]
            if path=='/monitor/login':
                return self.login(e,ip,now)
            morsel=SimpleCookie(e.get('HTTP_COOKIE','')).get(COOKIE)
            key=digest(morsel.value) if morsel else None
            if path=='/monitor/logout':
                self.sessions.pop(key,None)
                return 200,{'ok':True},cookie('',0)
            if key not in self.sessions:
                return 401,{}
        try:
            if path=='/monitor/history':return 200,history(self.feed.with_name(f'usage-{self.port}.json'))
            return 200,read_feed(self.feed,self.port)
        except (OSError,ValueError,KeyError,TypeError,RecursionError,OverflowError):
            return 503,{'state':'unavailable'}

    def __call__(self,e,start):
        try:
            code,content,*cookies=self.route(e)
        except (ValueError,TypeError,CookieError,RecursionError):
            code,content,cookies=400,{},[]
        if isinstance(content,tuple):
            mime,body=content
        else:
            mime,body='application/json',json.dumps(content,separators=(',',':')).encode()
        headers=HEADERS+[('Content-Type',mime+'; charset=utf-8'),('Content-Length',str(len(body)))]
        if cookies:
            headers.append(('Set-Cookie',cookies[0]))
        start(f'{code} {HTTPStatus(code).phrase}',headers)
        return [b'' if e['REQUEST_METHOD']=='HEAD' else body]

if __name__=='__main__':
    from waitress import serve
    parser = argparse.ArgumentParser(description='Read-only monitor for a local HTTPS reverse proxy')
    parser.add_argument('--host', required=True, help='External host name without protocol or path')
    parser.add_argument('--feed', type=Path, required=True, help='Path to tables-PORT.js')
    parser.add_argument('--verifier', type=Path, required=True, help='Private file containing the login verifier')
    parser.add_argument('--port', type=int, default=8795)
    args = parser.parse_args()
    if not re.fullmatch('[a-z0-9.-]+',args.host) or not 1024 <= args.port <= 65535:
        parser.error('Invalid host or listening port')
    app=App(args.verifier.read_text('ascii').strip(),args.feed,args.host)
    serve(app,listen=f'127.0.0.1:{args.port}',threads=3,connection_limit=64,
          max_request_body_size=1024,max_request_header_size=16384,
          channel_timeout=25,expose_tracebacks=False,ident='DeepSnooker')
