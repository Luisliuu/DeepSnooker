"""Keep pre-upgrade guest tickets on their original, loopback-only gateway."""
import http.client
import json
import re
from accounts import AccountError
from cloud import cookie

PREVIOUS=(8825,8826)


def forward(gateway,env,headers,token):
    path=env['PATH_INFO']
    method=env['REQUEST_METHOD']
    check=path=='/allow' and method=='GET'
    target=env.get('HTTP_X_DS_URI','').partition('?')[0] if check else path
    page=target in ('/game','/en/game','/duel','/en/duel')
    if page:
        if method not in ('GET','HEAD') or (token and gateway.store.active(token)):
            return
        friend=target.endswith('/duel')
    elif check or not path.startswith(('/account/guest/api/','/account/friends/api/','/account/friends/chat')):
        return
    else:
        friend=path.startswith('/account/friends/')
    adapter=gateway.duel if friend else gateway.practice
    ticket=cookie(env.get('HTTP_COOKIE',''),adapter.ticket_name)
    if not ticket or adapter.seat(env):
        return
    # Only forward a guest capability. Never relay login, proof or raw seat cookies.
    h={'Host':gateway.bridge.host,'Cookie':adapter.ticket_name+'='+ticket,
       'X-DS-Source':env['HTTP_X_DS_SOURCE']}
    for key in ('Origin','Sec-Fetch-Site','X-DeepSnooker-Room','X-DS-Method'):
        value=env.get('HTTP_'+key.upper().replace('-','_'))
        if value:
            h[key]=value
    if check:
        h['X-DS-Uri']=target
    port=PREVIOUS[int(friend)]
    def fetch(verb,uri,data=None):
        conn=http.client.HTTPConnection('127.0.0.1',port,timeout=15)
        try:
            conn.request(verb,uri,data,h)
            r=conn.getresponse()
            raw=r.read(4194305)
            if len(raw)>4194304 or r.getheader('Content-Encoding'):
                raise AccountError('Invalid guest response',502)
            return r.status,r.getheaders(),raw
        finally:
            conn.close()
    if path in ('/account/guest/api/enter','/account/friends/api/friend/create','/account/friends/api/friend/join'):
        # An old cookie alone cannot start a fresh game on the previous gateway.
        status='/account/friends/api/friend/status' if friend else '/account/guest/api/session'
        code,_,raw=fetch('GET',status)
        if code not in (200,410):
            raise AccountError('Previous table unavailable',503)
        live=json.loads(raw) if code==200 else None
        if not live or (friend and not live.get('friend')):
            return
    if method not in ('GET','HEAD','POST'):
        raise AccountError('Invalid method',405)
    data=None
    if method=='POST':
        length=int(env.get('CONTENT_LENGTH') or 0)
        if not 0<length<=16384:
            raise AccountError('Invalid size',413)
        data=env['wsgi.input'].read(length)
        h['Content-Type']=env.get('CONTENT_TYPE','')
    q=env.get('QUERY_STRING','')
    code,fields,raw=fetch(method,path+('?'+q if q and not check else ''),data)
    mime='application/json; charset=utf-8'
    for field,value in fields:
        key=field.lower()
        if key=='content-type':
            mime=value
        elif key in ('location','content-language','content-security-policy','x-deepsnooker-build'):
            headers[:]=[(k,v) for k,v in headers if k.lower()!=key]
            headers.append((field,value))
        elif key=='set-cookie' and value.startswith(adapter.ticket_name+'='):
            new=value.partition(';')[0].partition('=')[2]
            if re.fullmatch('[A-Za-z0-9_-]{43}',new):
                headers.append(('Set-Cookie',adapter.ticket_name+'='+new+'; Path=/; Secure; HttpOnly; SameSite=Lax'))
    return code,mime,raw
