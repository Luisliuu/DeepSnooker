import copy, io, json, tempfile, time, unittest, sys
from unittest.mock import patch
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import monitor as m
HOST='play.example.org'

class Monitor(unittest.TestCase):
    def setUp(self):
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.feed=Path(self.folder.name)/'tables-8794.js'
        self.key='ABCD2345'*3
        self.now=0
        self.app=m.App(m.digest(self.key),self.feed,HOST,lambda:self.now)
        self.d=dict(port=8794,running=True,updated=int(time.time()),capacity=32,used=1,free=31,cached=0,
                    idle=3600,uptime=11,inactive=180,absent=90,counts=dict.fromkeys(m.LABELS,0),
                    tables=[dict(slot=4,quiet=2,seen=2,age=12,shots=1,busy=False,mode='practice',remaining=88)],
                    events=[dict(kind='opened',slot=4,ago=12)])
        self.publish()
    def test_legacy_or_bad_queue_never_breaks_tables(self):
        report=lambda:m.project(self.d,time.time(),8794)
        self.assertNotIn('matchmaking',report())
        today=(self.d['updated']+28800)//86400
        q=dict(day=today,queued=2,confirming=2,longest_ms=5000,waiting_ms=9000,days=[[today,1,12000]])
        self.d['matchmaking']=q
        self.assertEqual(report()['matchmaking'],q)
        for bad in (dict(confirming=1),dict(queued=True),dict(waiting_ms=12000),
                    dict(days=[[today,1,1,'hidden']]),dict(days=[[today-30,1,1000]])):
            self.d['matchmaking']=dict(q,**bad)
            self.assertNotIn('matchmaking',report())
            self.assertEqual(report()['used'],1)
        self.d.update(matchmaking=q,degraded=True)
        self.assertNotIn('matchmaking',report())

    def publish(self):
        self.feed.write_text('window.tableSnapshot('+json.dumps(self.d)+');\n')
    def call(self,path='data',code=200,body=None,sid='',**overrides):
        raw=json.dumps(body).encode()
        e={'wsgi.input':io.BytesIO(raw),'CONTENT_TYPE':'application/json','CONTENT_LENGTH':str(len(raw)),
           'HTTP_COOKIE':sid,'HTTP_ORIGIN':'https://'+HOST,'HTTP_X_REAL_IP':'127.0.0.1',
           'HTTP_HOST':HOST,'PATH_INFO':'/monitor/'+path,'REQUEST_METHOD':'GET' if body is None else 'POST',
           'REMOTE_ADDR':'127.0.0.1'}
        e.update(overrides)
        result=[]
        data=b''.join(self.app(e,lambda status,headers:result.extend([status,dict(headers)])))
        self.assertEqual(int(result[0][:3]),code)
        self.assertIn('no-store',result[1]['Cache-Control'])
        if code!=200:
            self.assertNotIn(b'tables',data)
        return result[1],data
    def login(self,remember=True):
        head,_=self.call('login',body={'code':'-'.join([self.key[:8],self.key[8:]]).lower(),'remember':remember})
        s=head['Set-Cookie']
        for word in ('HttpOnly','Secure','Path=/monitor','SameSite=Strict'):
            self.assertIn(word,s)
        self.assertEqual('Max-Age=2592000' in s,remember)
        self.assertNotIn(self.key,s)
        return s.partition(';')[0]
    def test_public(self):
        self.call(code=401)
        self.call(code=401,sid=m.COOKIE+'=invalid')
        self.call('',200)
        self.call('ui.css');self.call('ui.js')
        for bad in ['login.sha','../monitor.py','runs/tables-8794.js','api/step','data/','logout/']:
            self.call(bad,404)
        self.call('data',405,body={})
        self.call('login',405)
        self.call('logout',405)
        self.call('login',415,body={},CONTENT_TYPE='text/plain')
    def test_origin(self):
        self.call(code=403,HTTP_HOST='other.example.org')
        self.call(code=403,REMOTE_ADDR='127.0.0.2')
        self.call(code=403,HTTP_SEC_FETCH_SITE='cross-site')
        for origin in ('','null','https://other.example.org'):
            self.call('login',403,body={'code':self.key},HTTP_ORIGIN=origin)
    def test_lifetime(self):
        a,b=self.login(),self.login(False)
        self.call(sid=a);self.call(sid=b)
        self.now=43201
        self.call(code=401,sid=b);self.call(sid=a)
        self.now=2592000
        self.call(code=401,sid=a)
    def test_private(self):
        a,b=self.login(),self.login()
        self.d.update(address='SENTINEL',session='SENTINEL')
        for obj in (self.d['tables'][0],self.d['counts'],self.d['events'][0]):
            obj['secret']='SENTINEL'
        self.publish()
        body=self.call(sid=a)[1]
        self.assertNotIn(b'SENTINEL',body)
        self.assertEqual(json.loads(body)['used'],1)
        self.assertIn('Max-Age=0',self.call('logout',body={},sid=a)[0]['Set-Cookie'])
        self.call(code=401,sid=a);self.call(sid=b)
    def test_stale(self):
        a=self.login()
        saved=copy.deepcopy(self.d)
        for k,v in [('running',False),('port',8793),('updated',int(time.time())-18),('capacity',34),('tables',[])]:
            self.d=copy.deepcopy(saved)
            self.d[k]=v
            self.publish();self.call(code=503,sid=a)
        self.feed.write_text('console.log(0);')
        self.call(code=503,sid=a)
        self.feed.unlink();self.call(code=503,sid=a)
    def test_cached_games_during_rollout(self):
        sid=self.login()
        self.d.update(used=20,free=12,cached=13,active='new',workers={'old':{},'new':{}})
        self.d['tables']=[dict(self.d['tables'][0],slot=i+1) for i in range(20)]
        self.publish()
        data=json.loads(self.call(sid=sid)[1])
        self.assertEqual([data[k] for k in ('capacity','used','free','cached')],[32,20,12,13])
        self.assertNotIn('workers',data)
        for k,v in [('workers',{'new':{}}),('active','other'),('cached',45),
                    ('free',13),('workers',{'a':{},'b':{},'new':{}})]:
            with self.subTest(field=k,value=v):
                with patch.dict(self.d,{k:v}):
                    self.publish()
                    self.call(code=503,sid=sid)

    def test_limiter(self):
        for i in range(6):
            self.call('login',401,{'code':'bad'})
        self.call('login',429,{'code':self.key})
        self.now=61;self.login()
    def test_real_feed(self):
        web=m.HERE.parent
        sys.path.insert(0,str(web))
        import web_server
        from rooms import Rooms
        from table_watch import TableWatch
        pool=Rooms()
        pool.enter(None,'127.0.0.1')
        watch=TableWatch(pool,8794,directory=self.feed.parent)
        watch.publish()
        self.app.feed=self.feed.parent/'tables-8794.js'
        a=self.login()
        self.assertEqual(json.loads(self.call(sid=a)[1])['used'],1)
        self.assertEqual(len(pool.seats),1)
        watch.publish(running=False)
        self.call(code=503,sid=a)

if __name__=='__main__':
    unittest.main(verbosity=2)
