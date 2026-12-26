"""Guest players use their own opaque seats. No spectator or personal APIs."""
import http.client
import ipaddress
import json
import re

from accounts import AccountError
from bridge import SCRIPT, table_cookies, table_response
from cloud import FRIEND
from guest import Practice, JSON

PREFIX = '/account/friends'
LOBBIES = ('/match','/en/match')
TABLES = ('/duel','/en/duel')
ENTER = {'join','create'}
WRITE = ENTER | {'ready','leave','step','decision','again','concede','preview','clearance','activity','aim'}


class GuestDuel(Practice):
    ticket_name = '__Host-DSGuestDuel'
    prefix = PREFIX

    def __init__(self,bridge):
        super().__init__(bridge)
        self.port = 8802

    def allowed(self,env,path):
        return path in LOBBIES or (path in TABLES and bool(self.seat(env)))

    def page(self,env,headers):
        path = env['PATH_INFO']
        lobby = path in LOBBIES
        en = path.startswith('/en/')
        seat = self.seat(env)
        safe = dict(env,HTTP_COOKIE=table_cookies(env.get('HTTP_COOKIE',''),FRIEND,seat if not lobby else None))
        code,meta,raw = self.bridge.fetch(safe,8816 if lobby or en else self.port,path,FRIEND)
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
            if n!=1 or not lobby and 'data-friend="1"' not in html:
                raise AccountError('球房暂不可用。',503)
            html=html.replace('<html ','<html data-guest="1" data-guest-duel="1" ',1)
            if lobby:
                login = '/account?next='+('%2Fen' if en else '')+'%2Fmatch'
                link = 'Sign in for AI, local play or spectating' if en else '登录后可人机对战、同屏双人或观战'
                note = 'Guest match · Return in this browser' if en else '游客约战 · 请用原浏览器返回房间'
                html=html.replace('<section id="match">','<section id="match" hidden>',1)
                html=html.replace('id="watchRoom"','id="watchRoom" disabled hidden',1)
                html=html.replace('</head>','<link rel="stylesheet" href="/account/friends/lobby.css"></head>',1)
                html,n=re.subn(r'(<section id="setup"[^>]*>\s*<h1(?: id="title")?>.*?</h1>)',
                    lambda m:m[1]+'<p class="guest-note">'+note+'<br><a href="'+login+'">'+link+'</a></p>',html,count=1,flags=re.S)
                if n!=1:
                    raise AccountError('球房暂不可用。',503)
            else:
                html=html.replace('</head>','<link rel="stylesheet" href="/account/table-chat.css">'
                                  '<script defer src="/account/table-chat.js"></script></head>',1)
            raw=html.encode()
        return code,meta.get('content-type','text/html'),raw

    def route(self,env,headers):
        path,method=env['PATH_INFO'][len(PREFIX):],env['REQUEST_METHOD']
        if method in ('GET','HEAD') and path=='/lobby.css':
            return 200,'text/css',b'#match,#watchRoom,#start,#resume{display:none!important}#joinForm{grid-template-columns:1fr auto}.guest-note a{color:inherit;text-decoration:underline}'
        if method in ('GET','HEAD') and path.startswith('/client/'):
            code,mime,js=self.client(env,path[len('/client'):])
            prefix="""'use strict';
if(document.documentElement.dataset.guestDuel && location.pathname.endsWith('/match')){
  const invite=()=>{
    if(/^#watch=[1-9][0-9]{5}$/.test(location.hash)){
      location.replace('/account?next='+encodeURIComponent(location.pathname)+location.hash);
    }else if(!/^#room=[1-9][0-9]{5}$/.test(location.hash)){
      history.replaceState(null,'',location.pathname+location.search+'#friends');
    }
  };
  invite(); window.addEventListener('hashchange',invite);
  document.addEventListener('DOMContentLoaded',()=>{
    const label=document.getElementById('codeLabel');
    if(!label)return;
    const update=()=>{
      const english=location.pathname.startsWith('/en/');
      const text=location.hash.startsWith('#room=')?
        (english?'Join your friend’s room':'好友邀请你加入房间'):(english?'Room number':'输入好友的房间号');
      if(label.textContent!==text)label.textContent=text;
    };
    new MutationObserver(update).observe(label,{childList:true});
    window.addEventListener('hashchange',update);
    update();
  });
}
"""
            return code,mime,prefix.encode()+js
        if env.get('HTTP_SEC_FETCH_SITE','same-origin')!='same-origin':
            raise AccountError('Forbidden',403)
        cmd = path.removeprefix('/api/friend/')
        if path in ('/api/table','/api/session') and method=='GET':
            if path=='/api/session':
                return 200,JSON,b'null'
            return 200,JSON,self.bridge.fetch(env,self.port,path)[2]
        if not (method=='POST' and path=='/chat' or path.startswith('/api/friend/') and (
                method=='GET' and cmd in ('status','state') or method=='POST' and cmd in WRITE)):
            raise AccountError('观战及其他模式请先登录。',403)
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
        if cmd not in ENTER and cmd!='status':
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
                assigned,day=table_response(res.getheaders(),FRIEND)
                if day:
                    headers.append(('Set-Cookie',day))
            if res.status==200 and cmd in ENTER:
                if not assigned or json.loads(raw)['friend']['viewer'] is not False:
                    raise AccountError('No seat',502)
                ticket=self.seat(env,assigned)
                headers.append(('Set-Cookie',self.ticket_name+'='+ticket+'; Secure; HttpOnly; SameSite=Lax; Path=/'))
            return res.status,JSON,raw
        finally:
            conn.close()
            self.slots.release()
