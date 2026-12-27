"""Verify guest practice against an isolated real table. No emails or public requests."""
from io import BytesIO
import json
import http.client
import os
from pathlib import Path
import re
import sys
import tempfile
import threading
from wsgiref.util import setup_testing_defaults

from waitress import create_server
from gate import Accounts, Gateway, HOST, COOKIE
from cloud import FRIEND
from guest import GUEST, PREFIX, PERSONAL
from bridge import Bridge, table_cookies, table_response

HERE = Path(__file__).resolve().parent
sys.path.insert(0,os.environ.get('DS_APP',str(HERE.parents[1])))
from web_server import WebApp, Rooms, site_for
from usage import Usage, Ledger, TAG, DAY, OFFSET, dayof
import time


def main():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        mail = {}
        store = Accounts(root/'accounts.db',lambda e,c:mail.update({e:c}))
        gateway = Gateway(store)
        app = WebApp(site_for(8801,origin='https://'+HOST),Rooms(10,600,1),save_key=root/'private'/'save')
        clock=[dayof(time.time())*DAY-OFFSET+600]
        usage=Usage(app,root,root/'report.json',clock=lambda:clock[0])
        ledger=Ledger(root/'history.sqlite3')
        def stats():
            batch=[usage.events.get_nowait() for _ in range(usage.events.qsize())]
            ledger.update(clock[0],batch)
            return ledger.snapshot(clock[0])['days'][-1][1:4]
        server = create_server(usage,host='127.0.0.1',port=0,threads=4)
        threading.Thread(target=server.run,daemon=True).start()
        gateway.practice.port = server.effective_port
        gateway.duel.port = server.effective_port
        def fetch(env,port,path,*args):
            if port==8803:return 204,{},b''
            return Bridge.fetch(gateway.bridge,env,server.effective_port,path[3:] if path.startswith('/en/') else path,*args)
        gateway.bridge.fetch = fetch

        def call(path, data=None, *, jar=None, nonce='', status=200, **extra):
            jar = jar if jar is not None else {}
            env={}
            setup_testing_defaults(env)
            env.update(PATH_INFO=path.split('?')[0],QUERY_STRING=path.partition('?')[2],HTTP_HOST=HOST,
                       REMOTE_ADDR='127.0.0.1',HTTP_X_DS_SOURCE='192.0.2.8',HTTP_X_DEEPSNOOKER_ROOM=nonce,
                       HTTP_COOKIE='; '.join(k+'='+v for k,v in jar.items()),HTTP_ORIGIN='https://'+HOST)
            if data is not None:
                raw=json.dumps(data).encode()
                env.update(REQUEST_METHOD='POST',CONTENT_LENGTH=str(len(raw)),CONTENT_TYPE='application/json')
                env['wsgi.input']=BytesIO(raw)
            env.update(extra)
            headers=[]
            raw=b''.join(gateway(env,lambda s,h:headers.extend([s,h])))
            assert int(headers[0][:3])==status,(path,headers[0],status,raw[:96])
            for k,v in headers[1]:
                if k.lower()=='set-cookie':
                    name,value=v.split(';')[0].split('=',1)
                    jar[name]=value
            return json.loads(raw) if raw and 'json' in dict(headers[1]).get('Content-Type','') else raw

        try:
            for path in ('/practice','/practice?mode=tutorial','/en/practice','/en/practice?mode=tutorial'):
                call('/allow',status=204,HTTP_X_DS_URI=path,HTTP_X_DS_METHOD='GET')
                page=call(path).decode()
                assert 'data-guest="1"' in page and 'data-owner' not in page
                src=re.search(r'src="(/account/guest/client/[^"]+)"',page)[1]
                assert b'ds.web.save.guest.v1' in call(src)
            assert not app.rooms.seats and not mail
            api = PREFIX+'/api/'
            visitor={}
            visit=call(api+'enter',{},jar=visitor)['nonce']
            clock[0]+=5
            call('/game',jar=visitor)
            for v in (1,2,3):
                clock[0]+=10
                call(api+'step',dict(version=v,action=dict(azimuth_deg=90,drive=.2)),jar=visitor,nonce=visit)
            observed=stats()
            print('Three guest shots (players, seconds, shots):',observed)
            assert observed==(1,35,3)
            assert set(visitor)=={GUEST,TAG}
            import previous_guests
            old=gateway
            prior=create_server(old,host='127.0.0.1',port=0,threads=3)
            threading.Thread(target=prior.run,daemon=True).start()
            ports=previous_guests.PREVIOUS
            try:
                previous_guests.PREVIOUS=(prior.effective_port,prior.effective_port)
                gateway=Gateway(store)
                gateway.previous_guests=True
                gateway.practice.port=server.effective_port
                gateway.bridge.fetch=fetch
                call('/allow',jar=visitor,status=204,HTTP_X_DS_URI='/game',HTTP_X_DS_METHOD='GET')
                assert visit.encode() in call('/game',jar=visitor)
                assert call(api+'enter',{},jar=visitor)['nonce']==visit
                assert call(api+'session',jar=visitor)['version']==4
                call(api+'step',dict(version=4,action=dict(azimuth_deg=90,drive=.2)),jar=visitor,nonce=visit)
                assert call(api+'session',jar=visitor)['version']==5
                other={GUEST:'z'*43}
                assert call(api+'enter',{},jar=other,HTTP_X_DS_SOURCE='192.0.2.9')['nonce']!=visit
                assert len(gateway.practice.seats)==1 and len(old.practice.seats)==1
                call(api+'state',jar=other,nonce=visit,status=410)
                print('PASS live guest retained, stale ticket assigned to new service, no seat crossover')
                stats()
            finally:
                previous_guests.PREVIOUS=ports
                gateway=old
                prior.close()
            marker=TAG+'='+visitor[TAG]
            private=COOKIE+'='+'a'*43+'; '+PERSONAL+'='+'b'*43+'; '+marker
            assert table_cookies(private,PERSONAL,None)==marker
            assert not table_cookies(private+'; '+marker,PERSONAL,None)
            assert not table_cookies(TAG+'=invalid',PERSONAL,None)
            # Multiple Set-Cookie fields have independent semantics, in either order.
            fields=[('Set-Cookie',marker+'; Path=/; Max-Age=300; Secure; HttpOnly; SameSite=Lax'),
                    ('Set-Cookie',PERSONAL+'='+'s'*43+'; Secure; HttpOnly'),
                    ('Set-Cookie',COOKIE+'='+'t'*43)]
            assert table_response(fields,PERSONAL)==table_response(reversed(fields),PERSONAL)==('s'*43,fields[0][1])
            clock[0]+=DAY
            old_day=visitor[TAG]
            call(api+'activity',{},jar=visitor,nonce=visit,status=204)
            assert visitor[TAG]!=old_day
            assert stats()==(0,0,0)
            a,b={},{}
            assert call(api+'session',jar=a) is None
            assert call(api+'layouts',jar=a)
            opened=call(api+'enter',{},jar=a)
            assert set(a)=={GUEST,TAG}
            before=a[TAG]
            n=opened['nonce']
            assert call(api+'enter',{},jar=a)['nonce']==n
            game=call('/game',jar=a)
            assert a[TAG]==before
            assert n.encode() in game and b'data-guest' in game
            reset=call(api+'reset',dict(mode='practice',version=1,newFrame=True,preset='practice'),jar=a,nonce=n)
            assert reset['state']['mode']=='practice'
            q=call(api+'step',dict(version=2,action=dict(azimuth_deg=90,drive=.5),noise=1.),jar=a,nonce=n)
            assert q['state']['shots']==1
            save=q['checkpoint']['token']
            assert call(api+'session',jar=a)['version']==3
            call(api+'state?since=3',jar=a,nonce=n,status=204)
            call(api+'state',jar=b,nonce=n,status=410)
            call(api+'state',jar={PERSONAL:a[GUEST]},nonce=n,status=410)
            call(api+'state',jar=a,nonce='A'*24,status=410)
            for bad in ({'mode':'match'},{'mode':'practice','cpu':0},{'preset':'rack'}):
                call(api+'reset',dict(version=3,**bad),jar=a,nonce=n,status=403)
            for cmd in ('cpu','ai','decision','friend/create','friend/watch','friend/join','friend/state'):
                call(api+cmd,{},jar=a,nonce=n,status=403)
            for path in ('/duel','/studio','/en/duel','/flat'):
                call('/allow',jar=a,HTTP_X_DS_URI=path,HTTP_X_DS_METHOD='GET',status=302)
            for path in ('/api/reset','/api/friend/join','/api/state'):
                call('/allow',jar=a,HTTP_X_DS_URI=path,HTTP_X_DS_METHOD='POST',status=401)
            for path in ('saves','load','sync','chat'):
                call('/account/'+path,{},jar=a,status=401)
            assert not mail and call(api+'session',jar=a)['mode']=='practice'
            gateway.practice.seats.clear()
            assert call(api+'session',jar=a) is None
            fresh=call(api+'enter',{},jar=a)['nonce']
            for invalid in (save[25:],save[:-3]+'xyz'):
                call(api+'restore',dict(version=1,token=invalid),jar=a,nonce=fresh,status=403)
            restored=call(api+'restore',dict(version=1,token=save),jar=a,nonce=fresh)
            assert restored['state']['balls']==q['state']['balls']
            assert restored['state']['mode']=='practice'
            for path in ('/match','/en/match'):
                for method in ('GET','HEAD'):
                    call('/allow',jar=a,status=302,HTTP_X_DS_URI=path,HTTP_X_DS_METHOD=method)
                call(path,jar=a,status=401)
            base='/account/friends/'
            f=base+'api/friend/'
            def blocked(jar):
                for cmd in ('create','join','watch','ready','again'):
                    call(f+cmd,{},jar=jar,status=403)
            blocked(a)
            assert gateway.duel.ticket_name not in a
            call(base+'api/enter',{},jar=a,status=403)
            # Seed already-playing rooms on the isolated upstream only. The guest
            # gateway must neither create a seat nor accept a new match on it.
            def upstream(jar,cmd,data,nonce='',*,signed=False):
                sid=jar.get(FRIEND) if signed else gateway.duel.seat({'HTTP_COOKIE':
                    gateway.duel.ticket_name+'='+jar.get(gateway.duel.ticket_name,'')})
                client=http.client.HTTPConnection('127.0.0.1',server.effective_port,timeout=6)
                try:
                    client.request('POST','/api/friend/'+cmd,json.dumps(data),{
                        'Host':HOST,'Origin':'https://'+HOST,'X-Real-IP':'192.0.2.17','Content-Type':'application/json',
                        'X-DeepSnooker-Room':nonce,'Cookie':table_cookies(TAG+'='+jar.get(TAG,''),FRIEND,sid)})
                    res=client.getresponse()
                    assert res.status==200,res.status
                    assigned,day=table_response(res.getheaders(),FRIEND)
                    if day:
                        jar[TAG]=day.split(';')[0].split('=',1)[1]
                    if assigned:
                        if signed:
                            jar[FRIEND]=assigned
                        else:
                            jar[gateway.duel.ticket_name]=gateway.duel.seat({},assigned)
                    return json.loads(res.read())
                finally:
                    client.close()
            first=upstream(a,'create',dict(guide='simple',seconds=0,watch=True))
            other=upstream(b,'join',dict(code=first['friend']['code']))
            one,two=first['nonce'],other['nonce']
            assert call(f+'status',jar=a)['nonce']==one!=two
            opts=dict(version=first['friend']['version'])
            upstream(b,'ready',opts,two)
            assert upstream(a,'ready',opts,one)['friend']['phase']=='playing'
            blocked(a)
            gateway.previous_guests=True
            try:
                blocked({gateway.duel.ticket_name:'a'*43})
            finally:
                gateway.previous_guests=False
            for path in ('/match','/en/match'):
                call('/allow',jar=a,status=302,HTTP_X_DS_URI=path,HTTP_X_DS_METHOD='GET')
            print('PASS guest lobby, invitations, creation, joining, ready and rematch require login')
            assert one.encode() in call('/duel',jar=a) and two.encode() in call('/en/duel',jar=b)
            assert a[TAG]==before and a[TAG]!=b[TAG]
            stats()
            clock[0]+=17
            call(f+'state',jar={},nonce=one,status=410)
            start=call(f+'state',jar=a,nonce=one)
            assert start['friend']['phase']=='playing'
            shooter,sid,peer,pid=(a,one,b,two) if start['friend']['me']==start['state']['turn'] else (b,two,a,one)
            v=start['state']['version']
            place=dict(version=v,decision='place',position=[.709,.58])
            call(f+'decision',place,jar=peer,nonce=pid,status=403)
            call(f+'decision',place,jar=shooter,nonce=sid)
            hit=call(f+'step',dict(version=v+1,action=dict(azimuth_deg=90,drive=.1)),jar=shooter,nonce=sid)
            assert 'checkpoint' not in hit
            sync=call(f+'state?since='+str(v)+'&peer=sync&cue=0',jar=peer,nonce=pid)
            assert sync['state']['version']==v+2 and sync['state']['scores']==hit['state']['scores']
            assert sync['last']['paths']==hit['paths']
            assert stats()[1:]==(17,2)
            print('PASS guest shot, turn enforcement, opponent animation and score sync')
            call(base+'chat',dict(nonce=one),jar=a)
            call(base+'chat',dict(nonce=two),jar=b)
            call(base+'chat',dict(nonce=one,text='好球',id='a'*24),jar=a)
            assert '好球' in str(call(base+'chat',dict(nonce=two),jar=b))
            call(base+'chat',dict(nonce=two),jar=a,status=410)
            assert not mail and call(api+'session',jar=a)['mode']=='practice'
            assert not any(k.endswith('SnookerFriend') for k in a)
            email='test@example.test'
            call('/account/send',dict(email=email),jar=a)
            call('/account/verify',dict(email=email,code=mail[email]),jar=a)
            pw='the table in the morning'
            p=call('/account/set-password',dict(email=email,password=pw,confirm=pw),jar=a)['player']
            assert COOKIE in a and PERSONAL not in a
            assert not call('/account/saves',dict(scope=p['scope']),jar=a)['saves']
            html=call('/practice',jar=a)
            assert b'data-owner' in html and b'data-guest' not in html
            signed={COOKIE:a[COOKIE]}
            assert b'data-owner' in call('/studio',jar=signed)
            assert set(signed)=={COOKIE,PERSONAL,TAG}
            prior=signed.copy()
            call('/game',jar=signed)
            assert signed==prior
            call('/allow',jar=a,status=204,HTTP_X_DS_URI='/match',HTTP_X_DS_METHOD='GET')
            # A signed-in player can still finish a game against an existing guest.
            mixed={}
            host=upstream(mixed,'create',dict(guide='simple',seconds=0,watch=False))
            for cmd in ('join','ready','create','again'):
                call('/allow',jar=a,status=204,HTTP_X_DS_URI='/api/friend/'+cmd,HTTP_X_DS_METHOD='POST')
            signed=upstream(a,'join',dict(code=host['friend']['code']),signed=True)
            ready=dict(version=host['friend']['version'])
            upstream(a,'ready',ready,signed['nonce'],signed=True)
            upstream(mixed,'ready',ready,host['nonce'])
            call(base+'chat',dict(nonce=host['nonce']),jar=mixed)
            signed_chat=dict(scope=p['scope'],nonce=signed['nonce'])
            assert call('/account/chat',signed_chat,jar=a)['ready']
            call(base+'chat',dict(nonce=host['nonce'],text='欢迎',id='x'*24),jar=mixed)
            assert '欢迎' in str(call('/account/chat',signed_chat,jar=a))
            print('PASS signed-in player and guest can share a room and exchange messages')
            print('PASS practice, tutorial, restore, legacy matches, seat isolation, chat, cloud blocked')
        finally:
            server.close()
            ledger.sql.close()


if __name__=='__main__':
    main()
