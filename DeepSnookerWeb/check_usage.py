"""Run isolated tests. No shared browser identifiers or public requests."""
import tempfile,sys,json,time,io
from pathlib import Path
base=Path(__file__).resolve().parent
sys.path[:0]=[str(base),str(base/'monitor')]
HOST='play.example.org'
import usage as u, monitor as m
from web_server import WebApp,site_for

def run(folder):
    db=folder/'test.db'
    L=u.Ledger(db)
    d=20803
    t=d*86400-u.OFFSET+1200
    a,b,c=b'a',b'b',b'c'
    L.update(t,[(t-25,a,False),(t-4,a,True),(t-3,b,False),(t-2,b,True),(t-1,c,False),(t,None,False)])
    assert L.snapshot(t)['days'][0][:5]==(d,2,22,2,1)
    assert L.online==2
    L.update(t+91,[(t+5,a,True),(t+91,b,False)])
    assert L.online==2 and L.snapshot(t)['days'][0][1:4]==(2,31,3)
    L.sql.close()
    L=u.Ledger(db)
    L.update(t+200,[(t+199,a,True)])
    assert L.online==1 and L.snapshot(t)['days'][0][1:4]==(2,31,4)
    L.update(t+900,[])
    assert L.online==0 and L.snapshot(t)['slots'][0][4:]==(2,t) and len(L.snapshot(t)['slots'])==2
    L.update(t+86400,[(t+86400,b,True)])
    assert L.snapshot(t)['days'][1][:4]==(d+1,1,0,1)
    assert L.sql.execute('SELECT COUNT(*) FROM today').fetchone()[0]==1
    L.update(t+91*86400,[])
    assert len(L.snapshot(t)['days'])==1
    L.sql.close()
    folder=folder/'fresh';folder.mkdir()
    history=folder/'usage-8794.json'
    site=site_for(8794,'','https://play.example.org')
    assert '球桌使用统计'.encode() not in WebApp(site).assets['/docs'][1]
    app=WebApp(site,usage=True)
    assert '球桌使用统计'.encode() in app.assets['/docs'][1]
    U=u.Usage(app,folder,history)
    cookies={}
    def req(path,body=None,nonce=None,want=200):
        headers={'REMOTE_ADDR':'127.0.0.1','HTTP_HOST':HOST,'HTTP_X_REAL_IP':'127.0.0.1',
                 'HTTP_ORIGIN':'https://'+HOST,'HTTP_COOKIE':'; '.join(cookies.values()),
                 'PATH_INFO':path,'REQUEST_METHOD':'GET','QUERY_STRING':''}
        if nonce:headers['HTTP_X_DEEPSNOOKER_ROOM']=nonce
        if body is not None:
            raw=json.dumps(body).encode()
            headers.update(REQUEST_METHOD='POST',CONTENT_TYPE='application/json',CONTENT_LENGTH=str(len(raw)))
            headers['wsgi.input']=io.BytesIO(raw)
        output=[]
        b=b''.join(U(headers,lambda status,h:output.extend([status,h])))
        assert int(output[0][:3])==want,(path,output[0])
        for name,value in output[1]:
            if name=='Set-Cookie':
                cookies[value.partition('=')[0]]=value.partition(';')[0]
                if value.startswith(u.TAG):assert all(k in value for k in ('Secure','HttpOnly','Max-Age=','SameSite=Lax'))
        return b
    req('/practice')
    assert not cookies
    entry=json.loads(req('/api/enter',{}))
    assert len(cookies)==2
    key=cookies[u.TAG]
    nonce=entry['nonce']
    req('/game')
    shot=dict(version=1,action=dict(drive=1.3,azimuth_deg=90))
    req('/api/preview',shot,nonce)
    req('/api/step',shot,nonce)
    req('/api/step',shot,nonce,409)
    req('/api/step',dict(shot,version=2),nonce)
    assert key==cookies[u.TAG]
    req('/api/activity',{},nonce,204)
    U.stop.set()
    U.collect()
    h=m.history(history)
    assert h['days'][0][1]==1 and h['days'][0][3]==2
    assert not any(cookie in history.read_text() for cookie in cookies.values())
    observer=m.App(m.digest('A'*24),folder/'tables-8794.js',HOST)
    env={'REMOTE_ADDR':'127.0.0.1','HTTP_HOST':HOST,'HTTP_X_REAL_IP':'127.0.0.1','PATH_INFO':'/monitor/history','REQUEST_METHOD':'GET'}
    assert observer.route(env)[0]==401
    observer.sessions[m.digest('temporary')]=observer.clock()+60
    env['HTTP_COOKIE']=m.COOKIE+'=temporary'
    assert observer.route(env)==(200,h)
    h['days'][0][2]='private'
    history.write_text(json.dumps(h))
    assert observer.route(env)[0]==503
    print('OK separate sessions, time, shots, samples, persistence, midnight, cleanup, protected feed')

def rollover(folder):
    # Two collectors share a ledger. One reaches midnight while the other
    # still has a batch of successful shots from the preceding five seconds.
    path=folder/'rollover.db'
    one,two=u.Ledger(path),u.Ledger(path)
    midnight=20804*u.DAY-u.OFFSET
    try:
        one.update(midnight-5,[(midnight-35,b'a',False),(midnight-15,b'a',True),
                               (midnight-25,b'b',False),(midnight-5,b'b',True)])
        assert one.snapshot(midnight)['days'][0][1:4]==(2,40,2)
        two.update(midnight,[(midnight,b'new-day',True)])
        one.update(midnight+2,[(midnight-3,b'a',True),(midnight-2,b'c',True),(midnight-1,b'd',True)])
        old,new=two.snapshot(midnight+2)['days']
        print('Midnight (players, seconds, shots):',old[1:4],new[1:4])
        assert old[1:4]==(4,52,5)
        assert new[1:4]==(1,0,1) and one.online==1
        # A process delayed on the writer lock must not purge the new day.
        one.update(midnight-1,[(midnight-1,b'a',True)])
        assert two.snapshot(midnight+2)['days'][0][1:4]==(4,54,6)
        assert two.sql.execute('SELECT shots FROM today WHERE k=?',(b'new-day',)).fetchone()==(1,)
        two.update(midnight+120,[])
        assert two.sql.execute('SELECT count(*) FROM today').fetchone()==(1,)
        one.update(midnight+121,[(midnight-1,b'a',True)])
        assert one.snapshot(midnight+121)['days'][0][1:4]==(4,54,7)
        # A rolling deployment may leave a previous collector that cleans up
        # immediately. Its missing keys must not inflate yesterday's count.
        other_midnight=midnight+u.DAY
        two.update(other_midnight,[])
        with two.sql:
            two.sql.execute('DELETE FROM today')
        one.update(other_midnight+4,[(other_midnight-1,b'new-day',True)])
        assert two.snapshot(other_midnight+4)['days'][1][1:4]==(1,0,2)
    finally:
        one.sql.close()
        two.sql.close()

with tempfile.TemporaryDirectory() as path:
    rollover(Path(path))
    run(Path(path))
