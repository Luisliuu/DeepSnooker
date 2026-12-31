"""Isolated test with real WebApp, game signatures, two identities and three browsers."""
import json
import os
import re
import sys
import tempfile
from io import BytesIO
from pathlib import Path
from wsgiref.util import setup_testing_defaults
from gate import Accounts, Gateway, HOST, COOKIE
from cloud import PERSONAL, FRIEND, WATCH, date_at, SAVES

here = Path(__file__).resolve().parent
sys.path.insert(0, os.environ.get('DS_APP', str(here.parents[1])))
from web_server import WebApp, site_for, Rooms


def main():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        now=[16*3600-7]
        mailbox={}
        def start():
            return Gateway(Accounts(root/'players.db',lambda e,c:mailbox.update({e:c}),lambda:now[0]))
        gateway=start()
        app=WebApp(site_for(8801,origin='https://'+HOST), Rooms(12,600,1), save_key=root/'private'/'testing')
        def request(server,path,jar,data=None,nonce=None,status=200,**extra):
            env={}
            setup_testing_defaults(env)
            env.update(PATH_INFO=path.split('?')[0],QUERY_STRING=path.partition('?')[2],HTTP_HOST=HOST,
                       REMOTE_ADDR='127.0.0.1',HTTP_X_REAL_IP='192.0.2.8',HTTP_X_DS_SOURCE='192.0.2.8',
                       HTTP_COOKIE='; '.join(k+'='+v for k,v in jar.items()),HTTP_ORIGIN='https://'+HOST)
            if data is not None:
                body=json.dumps(data).encode()
                env.update(REQUEST_METHOD='POST',CONTENT_LENGTH=str(len(body)),CONTENT_TYPE='application/json')
                env['wsgi.input']=BytesIO(body)
            if nonce:
                env.update(HTTP_X_DEEPSNOOKER_ROOM=nonce,HTTP_X_DEEPSNOOKER_SAVE='1')
            env.update(extra)
            headers=[]
            raw=b''.join(server(env,lambda s,h:headers.extend([s,h])))
            assert int(headers[0][:3])==status,(path,headers[0],status)
            for k,v in headers[1]:
                if k.lower()=='set-cookie':
                    key,value=v.split(';')[0].split('=',1)
                    jar[key]=value
            if raw and 'json' in dict(headers[1]).get('Content-Type',''):
                return json.loads(raw)
            return raw
        def upstream(env,port,path,name=None,nonce=None):
            if port==8803:return 204,{},b''
            if port==8804:
                if WATCH+'='+'h'*43 in env['HTTP_COOKIE']:return 200,{},b'{"tables":[]}'
                return 401,{},b''
            jar=dict(p.split('=',1) for p in env['HTTP_COOKIE'].split('; ') if p)
            result=request(app,path,jar,nonce=nonce)
            if isinstance(result,bytes):
                mime='text/javascript' if path.endswith('.js') else 'text/html'
                return 200,{'content-type':mime},result
            return 200,{},json.dumps(result).encode()
        gateway.bridge.fetch=upstream
        def sign(jar,email):
            pw='local test table and cloud'
            if email in mailbox:
                return request(gateway,'/account/login',jar,dict(email=email,password=pw))['player']
            request(gateway,'/account/send',jar,dict(email=email))
            request(gateway,'/account/verify',jar,dict(email=email,code=mailbox[email]))
            return request(gateway,'/account/set-password',jar,dict(email=email,password=pw,confirm=pw))['player']
        a,b,c={},{},{}
        user=sign(a,'player1@example.test')
        other=sign(c,'player2@example.test')
        scope=user['scope']
        def mine(action,data=None,status=200):
            return request(gateway,'/account/'+action,a,dict(data or {},scope=scope),status=status)
        for index in (0,1,2,3,4,5,6):
            assert mine('profile',dict(nickname='球友😀',avatar=index,bio='正在练习长台'))['player']['avatar']==index
        mine('profile',dict(nickname='bad\nname',avatar=2,bio='x'),400)
        mine('profile',dict(nickname='123',avatar=7,bio='x'),400)
        request(gateway,'/account/saves',{},dict(scope=scope),status=401)
        assert b'data-owner=' in request(gateway,'/practice',a)
        nonce=request(app,'/api/enter',a,{})['nonce']
        game=request(gateway,'/game',a).decode()
        client=re.search(r'src="(/account/client/[^"]+)"',game)[1]
        script=request(gateway,client,a)
        assert b'window.dsUpdate?.' in script and b"save.v1.'+document" in script
        original=request(app,'/api/reset',a,dict(version=1,mode='practice',balls={'cue':[.5,1.0],'red1':[.7,1.4]}),nonce)
        tick=dict(nonce=nonce,active=True)
        assert mine('sync',tick)['saved']
        now[0]+=15
        move=request(app,'/api/step',a,dict(version=2,action=dict(azimuth_deg=90,drive=.75),noise=1.),nonce)
        mine('sync',tick)
        mine('sync',tick)
        gateway.cloud.save(user['id'],original)
        records=mine('saves')['saves']
        assert len(records)==1 and records[0]['version']==3
        ref=records[0]['ref']
        assert 'token' not in records[0]
        request(gateway,'/account/load',c,dict(scope=other['scope'],ref=ref),status=404)
        request(gateway,'/account/load',c,dict(scope=scope,ref=ref),status=409)
        request(gateway,'/allow',{**c,PERSONAL:a[PERSONAL]},HTTP_X_DS_URI='/api/session',status=403)
        request(gateway,'/monitor/players/data',a,status=401)
        request(gateway,'/monitor/players/data',{'__Secure-ds-watch':'h'*43},status=401)
        request(gateway,'/monitor/players/data',{WATCH:'g'*43},status=401)
        admin={'__Secure-ds-hk-watch':'h'*43}
        stats=request(gateway,'/monitor/players/data',admin)
        assert stats['users'][0]['today']==8 and stats['users'][0]['play']==15
        assert 'player1@' not in str(stats) and 'token' not in str(stats)
        now[0]+=65
        mine('sync',tick)
        assert gateway.cloud.report('')['users'][0]['play']==15
        gateway=start()
        gateway.bridge.fetch=upstream
        p=sign(b,'player1@example.test')
        assert p['avatar']==6 and p['nickname']=='球友😀' and p['scope']==scope
        token=request(gateway,'/account/load',b,dict(scope=scope,ref=ref))['token']
        n=request(app,'/api/enter',b,{})['nonce']
        restored=request(app,'/api/restore',b,dict(version=1,token=token),n)
        for field in ('balls','scores','shots','turn','mode','cpu'):
            assert restored['state'][field]==move['state'][field],field
        request(app,'/api/restore',b,dict(version=1,token=token),n,status=409)
        request(gateway,'/account/sync',b,dict(scope=scope,nonce=n,active=True))
        assert len(mine('saves')['saves'])==2
        print('PASS real signed shot, new device after restart, active-table protection, owner and admin isolation')
        for i in range(SAVES+3):
            gateway.cloud.save(user['id'],dict(move,checkpoint=dict(move['checkpoint'],id=str(i))))
        assert len(mine('saves')['saves'])==SAVES
        for i in range(2):
            now[0]+=20
            gateway.cloud.record(user['id'],'L-demo','watch',None,True)
        r=gateway.cloud.report('')['users'][0]
        assert r['watch']==20 and r['play']==15
        assert date_at(57600)=='1970-01-02'
        watcher={}
        audience=sign(watcher,'spectator@example.test')
        host=request(app,'/api/friend/create',a,dict(guide='simple',watch=True))
        visitor=request(app,'/api/friend/join',c,dict(code=host['friend']['code']))
        ready=dict(version=host['friend']['version'])
        request(app,'/api/friend/ready',c,ready,visitor['nonce'])
        request(app,'/api/friend/ready',a,ready,host['nonce'])
        view=request(app,'/api/friend/watch',watcher,dict(code=host['friend']['watch']))
        endpoint='/account/chat'
        ha=dict(scope=scope,nonce=host['nonce'])
        vc=dict(scope=other['scope'],nonce=visitor['nonce'])
        sv=dict(scope=audience['scope'],nonce=view['nonce'])
        assert b'table-chat.js' in request(gateway,'/duel',a)
        assert b'table-chat.js' not in request(gateway,'/duel',watcher)
        request(gateway,endpoint,{},ha,status=401)
        request(gateway,endpoint,watcher,sv,status=403)
        request(gateway,endpoint,a,dict(ha,nonce='A'*24),status=410)
        assert not request(gateway,endpoint,a,ha)['ready']
        assert request(gateway,endpoint,c,vc)['ready']
        send=dict(ha,text='好球！<img src=x>',id='abc1'*6)
        first=request(gateway,endpoint,a,send)['messages']
        assert len(first)==1 and first[0]['mine']
        assert request(gateway,endpoint,a,send)['messages']==first
        peer=request(gateway,endpoint,c,vc)['messages']
        assert peer==[dict(first[0],mine=False)]
        assert not request(gateway,endpoint,c,dict(vc,after=peer[0]['seq']))['messages']
        request(gateway,endpoint,watcher,dict(sv,text='x',id='abc1'*6),status=403)
        assert send['text'] not in str(request(gateway,'/monitor/players/data',admin))
        assert send['text'] not in str(request(app,'/api/friend/status',watcher))
        print('PASS private chat, real seated players, retries, spectator and stale room denied')
        for _ in range(2):
            now[0]+=15
            desks=set()
            for jar,pid,room in [(a,user,host),(c,other,visitor),(watcher,audience,view)]:
                res=request(gateway,'/account/sync',jar,dict(scope=pid['scope'],friend=True,
                            nonce=room['nonce'],active=True))
                assert not res['saved']
                desks.add(res['desk'])
            assert len(desks)==1 and host['friend']['code'] not in str(desks)
        users={x['id']:x for x in gateway.cloud.report('')['users']}
        assert users[audience['id']]['watch']==15 and users[audience['id']]['play']==0
        assert users[other['id']]['play']==15 and users[other['id']]['count']==0
        print('PASS real friend room, both seats, separate spectator time and no room export')
        # Use fresh browser seats, the same two authenticated players and the real chat bridge.
        x,y=({k:v for k,v in jar.items() if k!=FRIEND} for jar in (a,c))
        pub=request(app,'/api/friend/create',x,dict(listed=True))
        row,=request(app,'/api/friend/lobby',y)['tables']
        opp=request(app,'/api/friend/join',y,dict(listing=row['listing']))
        request(app,'/api/friend/ready',y,dict(version=opp['friend']['version']),opp['nonce'])
        start=request(app,'/api/friend/ready',x,dict(version=pub['friend']['version']),pub['nonce'])
        for jar,pid,seat in ((x,user,pub),(y,other,opp)):
            html=request(gateway,'/duel',jar)
            assert b'data-friend="public"' in html and b'table-chat.js' not in html
            auth=dict(scope=pid['scope'],nonce=seat['nonce'])
            request(gateway,endpoint,jar,auth,status=403)
            request(gateway,endpoint,jar,dict(auth,text='not a preset',id='c'*24),status=403)
        request(app,'/api/friend/reaction',x,dict(frame=start['friend']['frame'],signal='gg'),pub['nonce'],204)
        assert request(app,'/api/friend/state',y,nonce=opp['nonce'])['friend']['signal']=='gg'
        print('PASS public table reactions and denial of chat injection, history and free text on both seats')
        request(gateway,'/account/logout',a,{})
        assert not any(a.get(k) for k in (COOKIE,PERSONAL,FRIEND))
        mine('saves',status=401)
        print('PASS profile, retention, daily rollover, simultaneous tabs, disconnect, watching and logout')


if __name__=='__main__':
    main()
