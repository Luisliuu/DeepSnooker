"""Only fabricated mail and accounts. Exercise upgrade and recovery with a moving clock."""
from pathlib import Path
from tempfile import TemporaryDirectory
import secrets

from gate import Accounts, Gateway, AccountError, digest


def run():
    with TemporaryDirectory() as d:
        now=[100000]
        sent=[]
        def start():
            return Gateway(Accounts(Path(d)/'test.db',lambda e,c:sent.append((e,c)),lambda:now[0]))
        gw=start()
        email='returning@example.test'
        old=secrets.token_urlsafe(32)
        with gw.auth.db() as db,db:
            db.execute('INSERT INTO players VALUES (27,?,?,?)',(email,'球手',now[0]))
            db.execute('INSERT INTO profiles VALUES(27,6,?)',('老玩家',))
            db.execute('INSERT INTO sessions VALUES(?,?,?,?)',(digest(old),27,now[0]+70000,1))
            db.execute("INSERT INTO saves VALUES(27,'ref','game',1,1,'{}','snapshot')")
        first=secrets.token_urlsafe(24)
        new=secrets.token_urlsafe(24)
        def req(op,session='',ticket='',expected=200,**kw):
            data=dict(email=email,_ip='192.0.2.40')
            data.update(kw)
            try:
                result=gw.auth.request(op,data,session,ticket)
            except AccountError as err:
                assert expected==err.status,(op,err.status,expected)
                return
            assert expected==200,(op,expected)
            return result
        assert not req('state',old)[0]['hasPassword']
        req('send',old,email='other@example.test',expected=409)
        _,_,t=req('send',old)
        req('verify',old,t,code=sent[-1][1],email='other@example.test',expected=410)
        _,change,g=req('verify',old,t,code=sent[-1][1])
        assert not change
        req('verify',old,t,code=sent[-1][1],expected=410)
        req('set-password',old,g,password='tiny',confirm='tiny',expected=400)
        req('set-password',old,g,password=first,confirm=new,expected=400)
        req('set-password','',g,password=first,confirm=first,expected=410)
        result,changed,_=req('set-password',old,g,password=first,confirm=first)
        assert result['player']['id']==27 and changed is None and gw.cloud.who(old)==27
        req('set-password',old,g,password=first,confirm=first,expected=410)
        gw=start()
        _,(other,ttl),_=req('login',password=first,remember=True)
        assert ttl==2592000 and len(sent)==1 and gw.cloud.who(other)==27
        now[0]+=61
        _,_,t=req('send')
        wrong='000001' if sent[-1][1]=='000000' else '000000'
        for i in range(5):
            req('verify','',t,code=wrong,expected=400 if i<4 else 410)
        req('verify','',t,code=sent[-1][1],expected=410)
        now[0]+=61
        _,_,t=req('send')
        _,_,g=req('verify','',t,code=sent[-1][1])
        now[0]+=301
        req('set-password','',g,password=new,confirm=new,expected=410)
        _,_,t=req('send')
        state,_,g=req('verify','',t,code=sent[-1][1])
        assert state['approved']['reset'] and not gw.store.active(g)
        assert req('set-password','',g,password=new,confirm=new)[0]['resetComplete']
        assert all(not gw.store.active(k) for k in (g,old,other))
        req('login',password=first,expected=401)
        _,(token,_),_=req('login',password=new)
        assert len(sent)==4 and gw.cloud.who(token)==27
        assert gw.cloud.player(27)['nickname']=='球手' and gw.cloud.player(27)['avatar']==6
        with gw.auth.db() as db:
            assert db.execute('SELECT token FROM saves WHERE player=27').fetchone()==('snapshot',)
            assert new not in str(db.execute('SELECT * FROM credentials').fetchall())
        for _ in range(8):
            req('login',password=first,expected=401)
        gw=start()
        req('login',password=new,expected=429)
        now[0]+=901
        req('login',password=new)
        assert len(sent)==4
        print('PASS old identity/profile/session/saves, code and proof expiry, reset, throttle across restart, no mail on login')


if __name__=='__main__':
    run()
