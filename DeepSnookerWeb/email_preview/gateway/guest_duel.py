"""Finish existing guest matches only. New matches use the signed-in game API."""
import http.client
import ipaddress
import json
import re

from accounts import AccountError
from bridge import SCRIPT, table_cookies, table_response
from cloud import FRIEND
from guest import Practice, JSON

PREFIX = '/account/friends'
TABLES = ('/duel','/en/duel')
WRITE = {'leave','step','decision','concede','preview','clearance','activity','aim'}


def check_request(path, method):
    # Apply the same allowlist before forwarding to a pre-upgrade process.
    if method in ('GET','HEAD') and path.startswith('/client/'):
        return
    if method == 'GET' and path in ('/api/table','/api/session','/api/friend/status','/api/friend/state'):
        return
    if method == 'POST' and (path == '/chat' or
                             path.startswith('/api/friend/') and path[len('/api/friend/'):] in WRITE):
        return
    raise AccountError('好友约战需要登录。请登录后再创建或加入房间。',403,login='/account?next=%2Fmatch#friends')


class GuestDuel(Practice):
    ticket_name = '__Host-DSGuestDuel'
    prefix = PREFIX

    def __init__(self,bridge):
        super().__init__(bridge)
        self.port = 8802

    def allowed(self,env,path):
        return path in TABLES and bool(self.seat(env))

    def page(self,env,headers):
        path = env['PATH_INFO']
        en = path.startswith('/en/')
        seat = self.seat(env)
        if not seat or path not in TABLES:
            raise AccountError("请先登录。",401)
        safe = dict(env,HTTP_COOKIE=table_cookies(env.get('HTTP_COOKIE',''),FRIEND,seat))
        code,meta,raw = self.bridge.fetch(safe,8816 if en else self.port,path,FRIEND)
        if code in (302,303,307):
            headers.append(('Location',('/en' if en else '')+'/match#friends'))
            return 303,'text/html',b''
        for k in ('content-security-policy','content-language','x-deepsnooker-build'):
            if k in meta:
                headers[:] = [(a,b) for a,b in headers if a.lower()!=k]
                headers.append((k,meta[k]))
        if code==200:
            if meta.get('_day'):
                headers.append(('Set-Cookie',meta['_day']))
            html,n = SCRIPT.subn(r'\1/account/friends/client\2\3',raw.decode())
            if n!=1 or 'data-friend="1"' not in html:
                raise AccountError('球房暂不可用。',503)
            html=html.replace('<html ','<html data-guest="1" data-guest-duel="1" ',1)
            html=html.replace('</head>','<link rel="stylesheet" href="/account/table-chat.css">'
                              '<script defer src="/account/table-chat.js"></script></head>',1)
            raw=html.encode()
        return code,meta.get('content-type','text/html'),raw

    def route(self,env,headers):
        path,method=env['PATH_INFO'][len(PREFIX):],env['REQUEST_METHOD']
        if path.startswith('/client/'):
            return self.client(env,path[len('/client'):])
        if env.get('HTTP_SEC_FETCH_SITE','same-origin')!='same-origin':
            raise AccountError('Forbidden',403)
        cmd = path.removeprefix('/api/friend/')
        if path in ('/api/table','/api/session') and method=='GET':
            if path=='/api/session':
                return 200,JSON,b'null'
            return 200,JSON,self.bridge.fetch(env,self.port,path)[2]
        qs=env.get('QUERY_STRING','')
        if qs and not (cmd=='state' and re.fullmatch(r'since=\d{1,16}(?:&peer=[a-zA-Z0-9.]{1,32}&cue=\d{1,16})?',qs)):
            raise AccountError('Invalid query')
        data=self.write(env,cmd) if method=='POST' else None
        seat=self.seat(env)
        if path=='/chat':
            result=self.bridge.messages(env,'',json.loads(data),guest_seat=seat or '')
            return 200,JSON,json.dumps(result).encode()
        upstream={'Host':self.bridge.host,'X-Real-IP':str(ipaddress.ip_address(env['HTTP_X_DS_SOURCE'])),
                  'Sec-Fetch-Site':'same-origin','Origin':'https://'+self.bridge.host,'Content-Type':'application/json'}
        cookies=table_cookies(env.get('HTTP_COOKIE',''),FRIEND,seat)
        if cookies:
            upstream['Cookie']=cookies
        if cmd!='status':
            nonce=env.get('HTTP_X_DEEPSNOOKER_ROOM','')
            if not seat or not re.fullmatch('[a-zA-Z0-9_-]{24}',nonce):
                raise AccountError('请重新进入好友房。',410)
            upstream['X-DeepSnooker-Room']=nonce
        if not self.slots.acquire(False):
            raise AccountError('Busy',503)
        conn=http.client.HTTPConnection('127.0.0.1',self.port,timeout=12)
        try:
            conn.request(method,path+('?'+qs if qs else ''),data,upstream)
            res=conn.getresponse()
            raw=res.read(4194305)
            if len(raw)>4194304 or res.getheader('Content-Encoding'):
                raise AccountError('Invalid response',502)
            if 200<=res.status<300:
                _,day=table_response(res.getheaders(),FRIEND)
                if day:
                    headers.append(('Set-Cookie',day))
            return res.status,JSON,raw
        finally:
            conn.close()
            self.slots.release()
