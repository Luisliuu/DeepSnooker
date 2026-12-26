"""Private loopback integration using a real Caddy listener, no public game requests."""
import sys, os, tempfile, subprocess, json, time, http.client, threading, sqlite3
from pathlib import Path
from contextlib import closing
from concurrent.futures import ThreadPoolExecutor
from waitress import create_server

here=Path(__file__).resolve().parent

app=here
sys.path.insert(0,str(app))
from gate import HOST, Gateway, Accounts, AccountError
caddy=os.environ.get('CADDY_EXE','caddy')
inmemory={}
def deliver(to,code):
    inmemory[to]=code
def req(path,body=None,cookie='',status=200,origin='https://'+HOST,port=18824,extra=None):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=14)
    try:
        c.request('POST' if body is not None else 'GET',path,
                  None if body is None else json.dumps(body).encode(),
                  {'Origin':origin,'Cookie':cookie,'Content-Type':'application/json',**(extra or {})})
        r=c.getresponse()
        raw=r.read()
        assert r.status==status,(path,r.status,status)
        return raw,r.getheader('Set-Cookie',''),r.getheader('Location','')
    finally:
        c.close()

def flow():
    for url in ('/','/en','/docs','/healthz','/en/docs','/downloads/file','/monitor'):
        req(url,status=202)
    for url in ('/practice','/practice?mode=tutorial','/en/practice','/en/practice?mode=tutorial'):
        req(url,status=202)
    for url in ('/match','/en/match'):
        _,_,loc=req(url,status=302)
        assert loc=='/account?next='+url.replace('/','%2F'),loc
    for cmd in ('create','join','ready','again','watch'):
        raw,cookie,_=req('/account/friends/api/friend/'+cmd,{},status=403)
        assert not cookie and '登录' in json.loads(raw)['error']
    assert b'guestFriends' not in req('/account')[0]
    for url in ('/game','/duel','/studio','/play','/en/duel','/en/game','/flat'):
        _,_,loc=req(url,status=302)
        assert loc.startswith('/account?next=%2F'),loc
    for url in ('/api/enter','/api/state','/api/friend/create','/api/friend/join','/api/friend/watch','/api/session','/api/shot'):
        req(url,{},status=401,extra={'X-DS-Method':'GET','X-DS-Uri':'/match','X-DS-Source':'10.0.0.1'})
        req(url,status=401)
    req('/account/inbox',{},status=404)
    for cmd in ('cpu','ai','friend/create','friend/watch','decision'):
        req('/account/guest/api/'+cmd,{},status=403)
    req('/account/guest/api/reset',dict(version=1,mode='match'),status=403)
    req('/account/guest/api/enter',{},origin='https://invalid.example',status=403)
    req('/account/state',{},origin='https://invalid.example',status=403)
    req('/account/send',{'email':'xx'},status=400)
    req('/account')
    email='x@demo.invalid'
    payload=dict(email=email)
    raw,first,_=req('/account/send',payload)
    assert 'HttpOnly' in first and 'Secure' in first and 'SameSite=Lax' in first
    ticket=first.split(';')[0]
    assert json.loads(raw)['pending']['email']==email
    req('/api/state',cookie=ticket,status=401)
    proof=dict(payload,code=inmemory[email],remember=True)
    req('/account/verify',proof,status=410)
    verified,grant,_=req('/account/verify',proof,ticket)
    assert 'approved' in json.loads(verified)
    req('/api/state',cookie=grant.split(';')[0],status=401)
    invalid,_,_=req('/account/set-password',dict(payload,password='abcd'*4,confirm='abcd'*4),
                    grant.split(';')[0],status=400)
    assert json.loads(invalid)['passwordIssue']=='repeat'
    pw='east sea'
    _,second,_=req('/account/set-password',dict(payload,password=pw,confirm=pw,remember=True),grant.split(';')[0])
    auth=second.split(';')[0]
    assert auth!=ticket and 'Max-Age=2592000' in second
    for path in ('/api/state','/en/match','/api/friend/state','/game'):
        req(path,cookie=auth,status=202)
    for cmd in ('create','join','ready','again','watch'):
        req('/api/friend/'+cmd,{},auth,202)
    req('/api/enter',{},auth,202)
    req('/account/verify',proof,ticket,410)
    req('/account/logout',{},auth)
    invalid,_,_=req('/account/login',dict(payload,password='short'),status=401)
    assert 'passwordIssue' not in json.loads(invalid)
    req('/api/enter',{},auth,401)
    req('/match',cookie=auth,status=302)
    req('/api/friend/create',{},auth,401)
    req('/account/send',payload,status=429)
    print('PASS mail, cookie, session, logout, en/zh and unauthorized APIs',flush=True)

def limits(d):
    now=[10000]
    def create():
        return Accounts(d/'limits.db',lambda email,code:inmemory.update({email:code}),lambda:now[0])
    a=create()
    def attempt(i):
        try:
            email='t'+str(i)+'@demo.invalid'
            result,(ticket,_)=a.request('send',dict(email=email,_ip='192.0.2.2'),'')
            return (email,ticket)
        except AccountError as err:return err.status
    with ThreadPoolExecutor(3) as pool:
        results=list(pool.map(attempt,range(8)))
    assert results.count(429)==2
    auth=Gateway(a).auth
    for email,ticket in [r for r in results if isinstance(r,tuple)][:2]:
        auth.request('verify',dict(email=email,code=inmemory[email]),'',ticket)
    a=create()
    assert attempt(9)==429
    now[0]+=601
    assert attempt(10)!=429
    with closing(sqlite3.connect(d/'limits.db')) as db, db:
        db.executemany('INSERT INTO limits VALUES (?,?,?)',[(8000,b'u',b'i')]*273)
    assert attempt(11)==429
    now[0]+=86400
    assert attempt(11)!=429
    inmemory.clear()
    print('PASS concurrent players, independent codes, persistent IP and 280/24h quotas')

with tempfile.TemporaryDirectory() as tmp:
    d=Path(tmp)
    limits(d)
    pair='--pair' in sys.argv
    cfg=(app/('gate_pair.caddy' if pair else 'gate.caddy')).read_text()
    cfg=cfg.replace('127.0.0.1:8826','127.0.0.1:18826')
    cfg=cfg.replace('127.0.0.1:8825','127.0.0.1:18825')
    conf=d/'Caddyfile'
    conf.write_text('{\n admin off\n auto_https off\n}\nhttp://127.0.0.1:18824 {\n bind 127.0.0.1\n'+cfg+'\n handle {\n respond "mock" 202\n }\n}\n')
    wsgi=Gateway(Accounts(d/'auth.db',deliver))
    wsgi.bridge.fetch=lambda *a: (202,{},b'mock')
    if not pair:
        server=create_server(wsgi,host='127.0.0.1',port=18825,threads=8)
        threading.Thread(target=server.run,daemon=True).start()
    if pair:
        def old(env,start):
            if env['PATH_INFO'] not in ('/allow','/practice','/en/practice','/game','/en/game') and not env['PATH_INFO'].startswith('/account/guest/'):
                start('500 Wrong gateway',[])
                return []
            if env['PATH_INFO']=='/allow':
                assert env['HTTP_X_DS_URI'].split('?')[0] in ('/game','/en/game')
            return wsgi(env,start)
        server=create_server(old,host='127.0.0.1',port=18825,threads=3)
        second=create_server(wsgi,host='127.0.0.1',port=18826,threads=6)
        for item in (server,second):
            threading.Thread(target=item.run,daemon=True).start()
    with (d/'log').open('w') as log:
        p=subprocess.Popen([str(caddy),'run','--config',str(conf)],stdout=log,stderr=log,cwd=d)
        try:
            for _ in range(60):
                if p.poll() is not None:raise RuntimeError((d/'log').read_text()[-420:])
                try:req('/',status=202);break
                except OSError:time.sleep(.1)
            flow()
        finally:
            if p.poll() is None:p.terminate()
            p.wait(timeout=5)
            server.close()
            if pair:
                second.close()
