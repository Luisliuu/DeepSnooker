"""An isolated game and a real primary monitor. No production data or secrets."""
from http.cookies import SimpleCookie
from pathlib import Path
import io
import json
import sys
import tempfile
import threading
import time
import unittest
from wsgiref.simple_server import make_server, WSGIRequestHandler

HERE=Path(__file__).resolve().parent
sys.path[:0]=[str(HERE),str(HERE.parent/'app' if (HERE.parent/'app').is_dir() else HERE.parent)]
import monitor
from combined import Combined, estimates
from web_server import WebApp, site_for
from rooms import Rooms
from table_watch import TableWatch
from usage import Ledger,Usage,dayof


HOST='test.example.org'


class Quiet(WSGIRequestHandler):
    def log_message(self,*args): pass


class AdjustmentTest(unittest.TestCase):
    def test_online_baseline_and_new_samples(self):
        day=20813
        t=day*86400-28800
        cut=t+1805
        fix=[[0,180,1800,25,920,9],[1,180,900,11,451,6]]
        rules={str(day):dict(base=[100,1,105],estimate=[30,2000,105],until=cut,online=fix)}
        data={'days':[[day,115,300,127,0,t,cut+400]],
              'slots':[[day,0,180,1800,25,t+3],[day,1,180,900,11,t+950],[day,2,81,662,15,t+1910]]}
        original=json.loads(json.dumps(data))
        for _ in range(2):
            estimates(data,rules)
            self.assertEqual(data['slots'],original['slots'])
            item=data['estimates'][str(day)]
            self.assertEqual(item['online'],{0:[920,9],1:[451,6]})
            self.assertEqual(item['values'],[45,2299,127])
        for row in ([1,180,900,11,451,1],[0,180,1800,25,900,7],[1,179,900,11,451,6],
                    [1,180,900,11,-1,0],[1,180,900,11,300],None):
            rules[str(day)]['online']=[fix[0],row]
            estimates(data,rules)
            self.assertNotIn('online',data['estimates'][str(day)])
        self.assertEqual(data['slots'],original['slots'])

    def test_original_and_increment(self):
        day=20813
        cut=day*86400-28800+600
        rule={str(day):dict(base=[500,120,550],estimate=[25,22000,550],until=cut)}
        data={'days':[[day,505,500,570,0,cut-600,cut+120],[day+1,2,15,4,1,cut+86400,cut+86500]]}
        before=json.loads(json.dumps(data))
        for _ in range(2):
            estimates(data,rule)
            self.assertEqual(data['days'],before['days'])
            self.assertEqual(data['estimates'],{str(day):dict(values=[30,22380,570],until=cut,hits=False)})
        for bad in (dict(until=cut+300),dict(base=[501,501,551]),dict(estimate=[1,-1,20]),dict(until=0)):
            estimates(before,{str(day):dict(rule[str(day)],**bad)})
            self.assertNotIn('estimates',before)
        estimates(before,{str(day):dict(rule[str(day)],estimate=[25,22000,600])})
        self.assertTrue(before['estimates'][str(day)]['hits'])
        self.assertEqual(before['estimates'][str(day)]['values'][2],620)


class DualTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name)
        self.t=0
        self.now=int(time.time())
        self.rooms=Rooms(8,3600,1,lambda:self.t)
        self.game=WebApp(site_for(8927,origin='https://'+HOST),self.rooms)
        self.feed=self.root/'tables-8927.js'
        self.history=self.root/'usage-8927.json'
        self.watch=TableWatch(self.rooms,8927,directory=self.root)
        self.use=Usage(self.game,self.root,self.history,clock=lambda:self.now+self.t)
        self.jar={}

    def call(self,app,path,who,body=None,code=200,**args):
        cookies=self.jar.setdefault(who,{})
        env=dict(REMOTE_ADDR='127.0.0.1',HTTP_HOST=HOST,HTTP_X_REAL_IP='127.0.0.1',
                 HTTP_ORIGIN='https://'+HOST,REQUEST_METHOD='GET',PATH_INFO=path,
                 HTTP_COOKIE='; '.join(k+'='+v for k,v in cookies.items() if k!='nonce'),
                 HTTP_X_DEEPSNOOKER_ROOM=cookies.get('nonce',''))
        if body is not None:
            raw=json.dumps(body).encode()
            env.update(REQUEST_METHOD='POST',CONTENT_LENGTH=str(len(raw)),CONTENT_TYPE='application/json')
            env['wsgi.input']=io.BytesIO(raw)
        env.update(args)
        out=[]
        data=b''.join(app(env,lambda status,headers:out.extend([status,headers])))
        self.assertEqual(int(out[0][:3]),code,path)
        for k,v in out[1]:
            if k=='Set-Cookie':
                c=SimpleCookie(v)
                cookies.update({name:item.value for name,item in c.items()})
        if not data or data.startswith(b'<'):return
        result=json.loads(data)
        if result and result.get('nonce'):cookies['nonce']=result['nonce']
        return result

    def api(self,who,cmd,data=None,code=200):
        return self.call(self.use,'/api/friend/'+cmd,who,data,code)

    def pair(self):
        room=self.api(0,'create',dict(watch=True,seconds=60))['friend']
        self.t=8
        row=self.row()
        self.assertEqual((row['phase'],row['players'],row['elapsed'],row['age']),('waiting',1,0,8))
        self.api(1,'join',dict(code=room['code']))
        self.api(2,'watch',dict(code=room['watch']))
        for w in [0,1]:self.api(w,'ready',dict(version=room['version']))
        return self.api(0,'status')['friend']

    def row(self):
        self.watch.publish()
        return monitor.read_feed(self.feed,8927)['tables'][0]

    def test_frame_clock_and_reconnect(self):
        room=self.pair()
        self.t=20
        self.assertEqual(self.rooms.audience(),(1,0,1))
        for w in [0,1]:self.api(w,'state')
        row=self.row()
        self.assertEqual((row['elapsed'],row['connected'],row['viewers']),(12,2,1))
        for word in ['nonce','code','watch','token','balls','cookie','address']:
            self.assertNotIn(word,row)
        self.api(2,'leave',dict(version=room['version']))
        self.assertEqual(self.row()['viewers'],0)
        self.api(1,'concede',dict(version=room['version']))
        self.t+=4
        self.assertEqual(self.row()['elapsed'],12)
        for w in [0,1]:self.api(w,'again',dict(version=room['version']+1))
        row=self.row()
        self.assertEqual((row['elapsed'],row['frame'],row['age']),(0,2,24))
        self.t+=91
        self.assertEqual(self.rooms.sweep()['used'],0)
        self.use.stop.set()
        self.use.collect()
        hist=json.loads(self.history.read_bytes())
        self.assertEqual([sum(v[i] for v in hist['frames']) for i in range(1,5)],[2,1,12,1])

    def test_viewers_and_shot_accounting(self):
        m=self.pair()
        v=m['version']
        for w in (0,1,2):self.call(self.use,'/duel',w)
        self.assertNotIn('__Host-DSDay',self.jar[2])
        self.api(2,'step',dict(version=v),403)
        actor=m['me']
        self.t+=7
        self.api(actor,'step',dict(version=v,action=dict(azimuth_deg=90,drive=.1)))
        self.use.stop.set()
        self.use.collect()
        d=json.loads(self.history.read_bytes())
        self.assertEqual(d['days'][-1][1:4],[1,7 if dayof(self.now+8)==dayof(self.now+15) else 0,1])
        self.assertEqual(d['audience'][0][3:],[1,1,2,2,1,1])
        self.t+=39
        self.assertEqual(self.row()['viewers'],0)
        for jar in self.jar.values():
            for v in jar.values():
                self.assertNotIn(v,self.history.read_text()+self.feed.read_text())

    def test_history_retention(self):
        db=Ledger(self.root/'hist')
        self.addCleanup(db.sql.close)
        t=20803*86400-28800+86398
        db.update(t,[(t,None,'start',0)],(1,2,3))
        db.update(t+6,[(t+5,None,'finish',5)],(0,0,1))
        db.update(t+11,[],(0,0,2))
        s=db.snapshot(t+11)
        self.assertEqual(s['frames'],[(20803,1,0,0,0),(20804,0,1,5,0)])
        self.assertEqual(s['audience'][-1][2:],(2,0,0,0,0,3,2))
        db.update(t+86400*91,[],(0,0,0))
        self.assertFalse(db.snapshot(t)['frames'])
        self.assertEqual(len(db.snapshot(t)['audience']),1)

    def test_monitor_auth_and_degraded_feed(self):
        personal=Rooms()
        personal.enter(None,'127.0.0.1')
        TableWatch(personal,8926,directory=self.root).publish()
        old=monitor.App(monitor.digest('A'*24),self.root/'tables-8926.js',HOST)
        db=Ledger(self.root/'personal')
        db.update(self.now,[])
        (self.root/'usage-8926.json').write_text(json.dumps(db.snapshot(self.now)))
        db.sql.close()
        server=make_server('127.0.0.1',0,old,handler_class=Quiet)
        self.addCleanup(server.server_close)
        threading.Thread(target=server.serve_forever,daemon=True).start()
        self.addCleanup(server.shutdown)
        new=Combined(HOST,server.server_port,monitor.COOKIE,self.feed)
        for path in ('/monitor/data','/monitor/history'):
            self.call(new,path,3,code=401)
        self.call(old,'/monitor/login',3,{'code':'A'*24})
        def get(code=200,**kwargs):return self.call(new,'/monitor/data',3,code=code,**kwargs)
        get(403,HTTP_SEC_FETCH_SITE='cross-site')
        get(403,HTTP_HOST='other.invalid')
        self.assertIsNone(get()['friend'])
        self.pair()
        self.watch.publish()
        self.use.clock=lambda:self.now
        self.use.stop.set()
        self.use.collect()
        data=get()
        self.assertEqual((data['used'],data['friend']['used']),(1,1))
        self.assertEqual(data['friend']['tables'][0]['players'],2)
        self.assertEqual(data['friend']['matchmaking']['queued'],0)
        self.assertEqual(data['friend']['matchmaking']['days'],[])
        h=self.call(new,'/monitor/history',3)
        self.assertEqual(h['friend']['audience'][0][-1],1)
        raw=json.loads(self.feed.read_text().strip()[21:-2])
        raw['tables'][0]['token']='NEVER SEND'
        raw['matchmaking']['owner']='NEVER SEND'
        self.feed.write_text('window.tableSnapshot('+json.dumps(raw)+');')
        self.assertNotIn('NEVER SEND',json.dumps(get()))
        raw['tables'][0]['viewers']=9
        self.feed.write_text('window.tableSnapshot('+json.dumps(raw)+');')
        self.assertIsNone(get()['friend'])
        self.call(old,'/monitor/logout',3,{})
        get(401)


if __name__=='__main__':unittest.main(verbosity=2)
