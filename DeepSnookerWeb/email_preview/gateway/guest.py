"""A practice-only adapter. Guest browsers never receive an upstream seat cookie."""
from collections import OrderedDict
import hmac
import http.client
import ipaddress
import json
import re
import secrets
from threading import BoundedSemaphore, Lock
import time

from accounts import AccountError, digest
from bridge import CLIENT, JS, SCRIPT, table_cookies, table_response
from cloud import PERSONAL, cookie

GUEST = '__Host-DSPractice'
PREFIX = '/account/guest'
LOBBIES = ('/practice', '/en/practice')
TABLES = ('/game', '/en/game')
GETS = {'session','layouts','table','state'}
POSTS = {'enter','reset','restore','preview','clearance','step','undo','redo','activity'}
JSON = 'application/json; charset=utf-8'


class Practice:
    ticket_name = GUEST
    prefix = PREFIX
    def __init__(self, bridge):
        self.bridge = bridge
        self.seats = OrderedDict()
        self.lock = Lock()
        self.slots = BoundedSemaphore(5)
        self.port = 8801

    def seat(self, env, new=None):
        ticket = cookie(env.get('HTTP_COOKIE',''), self.ticket_name)
        key = digest(ticket) if ticket else None
        with self.lock:
            now = time.monotonic()
            while self.seats and next(iter(self.seats.values()))[1] <= now:
                self.seats.popitem(last=False)
            sid = self.seats.get(key,(None,))[0]
            if new and sid != new:
                ticket = secrets.token_urlsafe(32)
                key, sid = digest(ticket), new
                if len(self.seats) >= 2048:
                    self.seats.popitem(last=False)
            if sid:
                self.seats[key] = (sid,now+7200)
                self.seats.move_to_end(key)
            return ticket if new else sid

    def allowed(self, env, path):
        return path in LOBBIES or (path in TABLES and bool(self.seat(env)))

    def page(self, env, headers):
        path = env['PATH_INFO']
        en = path.startswith('/en/')
        sid = self.seat(env)
        if not self.allowed(env,path):
            raise AccountError('请先进入练习大厅。',401)
        if path in LOBBIES and env.get('QUERY_STRING') == 'mode=tutorial':
            path += '?mode=tutorial'
        safe = dict(env,HTTP_COOKIE=table_cookies(env.get('HTTP_COOKIE',''),PERSONAL,sid))
        code, meta, raw = self.bridge.fetch(safe,8816 if en or path.split('?')[0] in LOBBIES
                                            else self.port,path,PERSONAL)
        if code in (302,303,307):
            headers.append(('Location',('/en' if en else '')+'/practice?expired'))
            return 303,'text/html',b''
        for k in ('content-security-policy','content-language','x-deepsnooker-build'):
            if k in meta:
                headers[:] = [(a,b) for a,b in headers if a.lower()!=k]
                headers.append((k,meta[k]))
        if code == 200:
            if meta.get('_day'):
                headers.append(('Set-Cookie',meta['_day']))
            html, count = SCRIPT.subn(r'\1/account/guest/client\2\3',raw.decode())
            if count != 1:
                raise AccountError('练习页暂不可用。',503)
            html = html.replace('<html ','<html data-guest="1" ',1)
            if env['PATH_INFO'] in LOBBIES:
                note = ('Guest practice · Saved in this browser only' if en else '游客练习 · 进度仅保存在本机浏览器')
                login = ('<a href="/account?lang=en">Sign in</a>' if en else '<a href="/account">登录</a>')
                html = re.sub(r'(<section id="setup"[^>]*>\s*<h1>.*?</h1>)',
                              lambda m:m[1]+'<p class="guest-note">'+note+' · '+login+'</p>',html,count=1,flags=re.S)
            raw = html.encode()
        return code,meta.get('content-type','text/html'),raw

    def client(self, env, path):
        if not re.fullmatch(CLIENT,path):
            raise AccountError('Not found',404)
        code,meta,raw = self.bridge.fetch(env,8816 if path.startswith('/en/') else self.port,path)
        if code != 200 or 'javascript' not in meta.get('content-type',''):
            raise AccountError('No client',404)
        source = raw.decode()
        if 'ds.web.save.v1' not in source:
            raise AccountError('Unsupported client',503)
        source = source.replace('ds.web.save.v1','ds.web.save.guest.v1').replace('s.token.length<=15800','s.token.length<=15825')
        # The lobby reads /api/session directly. Only redirect game requests
        # on the guest document. The server checks every method and body.
        prefix = """'use strict';
if(document.documentElement.dataset.guest==='1'){
  const nativeFetch=window.fetch.bind(window);
  window.fetch=(url,options)=>nativeFetch(typeof url==='string'&&url.startsWith('/api/')?
    '/account/guest'+url:url,options);
}
"""
        return 200,JS,(prefix.replace('/account/guest',self.prefix)+source).encode()

    def tag(self, token):
        return self.bridge.cloud.tag('guest/checkpoint/v1/'+token)

    def write(self, env, cmd):
        if env.get('HTTP_ORIGIN')!='https://'+self.bridge.host:
            raise AccountError('Forbidden',403)
        if env.get('CONTENT_TYPE','').split(';')[0].strip().lower()!='application/json':
            raise AccountError('Expected JSON',415)
        length = int(env.get('CONTENT_LENGTH') or 0)
        if not 0 < length <= 16384:
            raise AccountError('Invalid size',413)
        data = json.loads(env['wsgi.input'].read(length).decode('utf8'))
        if not isinstance(data,dict):
            raise AccountError('Invalid request')
        if cmd=='reset':
            if (data.get('mode')!='practice' or set(data)-{'version','mode','balls','cloth','cue_profile','preset','newFrame'}):
                raise AccountError('练习桌不支持对战。请先登录，再进入对战大厅。',403)
        if cmd=='restore':
            wrapped = data.get('token')
            if not isinstance(wrapped,str) or not re.fullmatch(r'[a-f0-9]{24}\.[A-Za-z0-9_=-]{45,15800}',wrapped):
                raise AccountError('只允许恢复游客练习存档。',403)
            proof,token = wrapped.split('.',1)
            if not hmac.compare_digest(proof,self.tag(token)):
                raise AccountError('游客存档无效。',403)
            data = dict(version=data.get('version'),token=token)
        return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()

    def route(self, env, headers):
        path, method = env['PATH_INFO'][len(PREFIX):],env['REQUEST_METHOD']
        if method in ('GET','HEAD') and path.startswith('/client/'):
            return self.client(env,path[len('/client'):])
        if env.get('HTTP_SEC_FETCH_SITE','same-origin')!='same-origin':
            raise AccountError('Forbidden',403)
        cmd = path[5:]
        if not path.startswith('/api/') or not (method=='GET' and cmd in GETS or method=='POST' and cmd in POSTS):
            raise AccountError('练习桌不支持该操作。',403)
        qs = env.get('QUERY_STRING','')
        if qs and not (cmd=='state' and re.fullmatch('since=[0-9]{1,16}',qs) or
                       cmd=='enter' and qs=='latest=1'):
            raise AccountError('Invalid request')
        data = self.write(env,cmd) if method=='POST' else None
        sid = self.seat(env)
        nonce = env.get('HTTP_X_DEEPSNOOKER_ROOM','')
        if cmd not in ('enter','layouts','table','session'):
            if not sid:
                raise AccountError('游客桌已过期，请回到练习页恢复本机存档。',410)
            if not re.fullmatch('[a-zA-Z0-9_-]{24}',nonce):
                raise AccountError('Invalid room',403)
        upstream = {'Host':self.bridge.host,'X-Real-IP':str(ipaddress.ip_address(env['HTTP_X_DS_SOURCE'])),
                    'Sec-Fetch-Site':'same-origin','Origin':'https://'+self.bridge.host,'Content-Type':'application/json'}
        cookies=table_cookies(env.get('HTTP_COOKIE',''),PERSONAL,sid)
        if cookies:
            upstream['Cookie']=cookies
        if nonce and cmd not in ('enter','layouts','table','session'):
            upstream.update({'X-DeepSnooker-Room':nonce,'X-DeepSnooker-Save':'1'})
        if not self.slots.acquire(False):
            raise AccountError('练习请求较多，请稍后重试。',503)
        conn = http.client.HTTPConnection('127.0.0.1',self.port,timeout=12)
        try:
            conn.request(method,path+('?'+qs if qs else ''),data,upstream)
            res = conn.getresponse()
            raw = res.read(4194305)
            if len(raw)>4194304 or res.getheader('Content-Encoding'):
                raise AccountError('Invalid response',502)
            build = res.getheader('X-DeepSnooker-Build')
            if build:
                headers.append(('X-DeepSnooker-Build',build))
            if 200<=res.status<300:
                assigned,day=table_response(res.getheaders(),PERSONAL)
                if day:
                    headers.append(('Set-Cookie',day))
            if res.status==200:
                if cmd=='enter':
                    if not assigned:
                        raise AccountError('No practice seat',502)
                    ticket = self.seat(env,assigned)
                    headers.append(('Set-Cookie',GUEST+'='+ticket+'; Secure; HttpOnly; SameSite=Lax; Path=/'))
                if cmd in ('enter','session','state','step','reset','undo','redo','restore'):
                    result = json.loads(raw) or {}
                    state = result.get('state') or result.get('table') or result
                    if state.get('mode','practice')!='practice' or state.get('cpu') is not None:
                        raise AccountError('仅限练习。',403)
                    checkpoint = result.get('checkpoint')
                    if checkpoint and checkpoint.get('token'):
                        if state.get('mode')!='practice':
                            raise AccountError('Invalid save',403)
                        token = checkpoint['token']
                        checkpoint['token'] = self.tag(token)+'.'+token
                        raw = json.dumps(result,ensure_ascii=False,separators=(',',':')).encode()
            return res.status,JSON,raw
        finally:
            conn.close()
            self.slots.release()
