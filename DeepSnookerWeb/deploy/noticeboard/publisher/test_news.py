"""Two real HTTP frontends and a temporary database. No production writes."""
import io,json,threading,sys,time,tempfile,unittest,secrets,os
from pathlib import Path
from unittest.mock import patch
from wsgiref.simple_server import make_server,WSGIRequestHandler
import catalog,core,news_service as ns,projection
from test_editor import Offline,body,sample,desktop,env

def cmd(item=None,target='',start=0,pinned=False):
    return dict(op='save',target=target,start=start,pinned=pinned,item=item or sample())

class Fixture:
    def __init__(self,root):
        self.f=Offline(root)
        self.server=ns.Service(root/'db',self.f.home,root,self.f.allowed,self.auth)
        self.db=self.server.catalog
        self.root=root
    def auth(self,e):
        core.insist(e.get('HTTP_COOKIE')=='mock=admin','denied',401)
    def signed(self,action,v='',notice=None):
        raw,rid=core.sign(self.f.key,action,v,notice)
        e=dict(env(raw),PATH_INFO=ns.SIGNED,REMOTE_ADDR='127.0.0.1')
        result=json.loads(self.server.handle(e)[1])
        assert result['revision']==rid
        return result
    def apply(self):
        if (self.root/'pending').exists():projection.apply(self.root,self.f.home,self.root)
    def save(self,request,v=None,now=None):
        return self.db.run('update',v or self.db.run()['version'],request,secrets.token_hex(16),now=now)

class Tests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.f=Fixture(Path(folder.name).resolve())
        self.now=catalog.clock()
    def test_timing_persistence(self):
        f=self.f
        f.save(cmd(start=self.now+60000))
        new=catalog.Catalog(f.root/'db')
        self.assertEqual(new.run('projection',now=self.now+59999),[])
        self.assertEqual(len(new.run('projection',now=self.now+60000)),1)
        self.assertEqual(new.run('projection',now=self.now+3900000),[])
        self.assertEqual(len(new.run('status',now=self.now+3900000)['records']),1)
        for start in [self.now-100,self.now+4000000]:
            with self.assertRaises(core.Problem):f.save(cmd(start=start))
    def test_two_sources(self):
        f=self.f
        v=f.signed('status')['version']
        data=f.signed('check',v,cmd())
        self.assertTrue(data['previewOnly'])
        self.assertEqual(f.db.run()['records'],[])
        self.assertEqual(f.f.home.read_bytes(),body())
        self.assertFalse((f.root/'pending').exists())
        f.save(cmd())
        with self.assertRaises(core.Problem):f.signed('update',v,cmd())
        self.assertEqual(len(f.db.run()['items']),1)
    def test_multi(self):
        f=self.f
        one=f.save(cmd(dict(sample(),title='First',important=False)))['items'][0]
        two=f.save(cmd(dict(sample(),title='Second'),pinned=True))['items'][0]
        self.assertNotEqual(one['id'],two['id'])
        self.assertFalse(f.server.sync());f.apply();self.assertTrue(f.server.sync())
        html=f.f.home.read_text('utf8')
        self.assertEqual(html.count(projection.START),2)
        self.assertNotIn('<b>展示纯文本',html)
        self.assertEqual(json.loads(core.block(html,core.MARK)[1])['zh'],'Second')
        self.assertIn('</script>',html[:2048])
        f.save(cmd(dict(sample(),title='New title'),one['id']))
        f.save(dict(op='unpin',target=two['id']))
        r=f.save(dict(op='pin',target=one['id']))
        self.assertEqual(r['items'][0]['item']['title'],'New title')
        f.save(dict(op='withdraw',target=one['id']))
        self.assertEqual(f.db.run()['items'][0]['id'],two['id'])
        self.assertEqual(f.db.run()['records'][-1]['item']['title'],'First')
        f.server.sync();f.apply();self.assertTrue(f.server.sync())
        f.save(dict(op='withdraw',target=two['id']))
        f.server.sync();f.apply()
        self.assertNotIn(projection.START,f.f.home.read_text('utf8'))
        self.assertTrue(f.server.sync())
    def test_monitor(self):
        f=self.f
        f.server.authorize=ns.monitor
        raw=core.pack(dict(action='status',version='',notice=None))
        e=dict(env(raw),PATH_INFO=ns.ADMIN,REMOTE_ADDR='127.0.0.1',HTTP_X_REAL_IP='127.0.0.1',
               HTTP_SEC_FETCH_SITE='same-origin',HTTP_X_DS_EDITOR='2',HTTP_ORIGIN='https://'+core.HOST)
        with patch.object(ns,'HTTPConnection') as cls:
            response=cls.return_value.getresponse.return_value
            response.status=200;response.getheader.return_value='application/json';response.read.return_value=b'{"tables":[]}'
            for cookie in ['','player='+'a'*43,ns.WATCH+'=wrong']:
                with self.assertRaises(core.Problem):f.server.handle(dict(e,HTTP_COOKIE=cookie))
            cls.assert_not_called()
            e['HTTP_COOKIE']='other=ignored; '+ns.WATCH+'='+'Q'*43
            for bad in [dict(HTTP_ORIGIN='https://other.invalid'),dict(HTTP_X_DS_EDITOR=''),dict(HTTP_SEC_FETCH_SITE='cross-site')]:
                with self.assertRaises(core.Problem):f.server.handle(dict(e,**bad))
            self.assertEqual(json.loads(f.server.handle(e)[1])['items'],[])
            self.assertNotIn('other',cls.return_value.request.call_args.kwargs['headers']['Cookie'])
            response.status=401
            with self.assertRaises(core.Problem):f.server.handle(e)
    def test_stale_projections_and_history(self):
        f=self.f
        row=f.save(cmd())['items'][0]
        f.server.sync()
        f.f.home.write_bytes(body()+b'<!--other-->')
        with self.assertRaises(core.Problem):f.apply()
        self.assertEqual(f.f.home.read_bytes(),body()+b'<!--other-->')
        for i in range(27):f.save(cmd(dict(sample(),title=str(i)),row['id']))
        self.assertTrue(f.db.run()['more'])
        self.assertEqual(len(f.db.run(cmd={'page':1})['records']),3)
        f.f.home.write_bytes(body()+b'<div id="ds-maint"></div>')
        with self.assertRaises(core.Problem):f.server.sync()
    def test_cancel_schedule(self):
        f=self.f
        row=f.save(cmd(start=self.now+60000))['items'][0]
        f.save(dict(op='withdraw',target=row['id']))
        self.assertFalse(f.db.run('projection',now=self.now+120000))
        self.assertTrue(f.server.sync())
        self.assertEqual(f.f.home.read_bytes(),body())

    def test_trash(self):
        f=self.f
        first=f.save(cmd())['items'][0]
        key=first['id']
        f.save(cmd(dict(sample(),title='Version 2'),key))
        f.save(dict(op='withdraw',target=key))
        other=f.save(cmd(start=self.now+60000))['items'][0]
        removed=f.save(dict(op='delete',target=key))
        self.assertEqual([x['id'] for x in removed['trash']],[key])
        self.assertTrue(all(x['id']==other['id'] for x in removed['records']+removed['items']))
        for op in ['delete','pin','withdraw']:
            with self.assertRaises(core.Problem):f.save(dict(op=op,target=key))
        restored=f.save(dict(op='restore',target=key))
        self.assertFalse(restored['trash'])
        self.assertTrue(restored['records'][0]['latest'])
        self.assertFalse(any(x['id']==key for x in restored['items']))
        self.assertEqual(restored['records'][0]['item']['title'],'Version 2')
        self.assertFalse(f.save(dict(op='delete',target=other['id']))['items'])
        self.assertEqual(f.db.run('projection',now=self.now+120000),[])
        with self.assertRaises(core.Problem):f.save(dict(op='restore',target='a'*32))

    def test_delete_live_and_expired(self):
        f=self.f
        one=f.save(cmd())['items'][0]
        f.server.sync();f.apply()
        result=f.save(dict(op='delete',target=one['id']))
        self.assertFalse(result['items'])
        f.server.sync();f.apply()
        self.assertNotIn(projection.START,f.f.home.read_text('utf8'))
        two=f.save(cmd())['items'][0]
        t=self.now+4100000
        result=f.save(dict(op='delete',target=two['id']),now=t)
        self.assertEqual(len(result['trash']),2)
        self.assertEqual(result['records'],[])

def fixture():
    class Quiet(WSGIRequestHandler):
        def log_message(self,*args):pass
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp).resolve()
        f=Fixture(root)
        def admin(e,respond):
            e['HTTP_HOST']=core.HOST
            if e.get('HTTP_ORIGIN')=='http://127.0.0.1:'+str(server.server_port):e['HTTP_ORIGIN']='https://'+core.HOST
            return f.server(e,respond)
        def loop():
            while not stopped.wait(.03):f.apply()
        stopped=threading.Event()
        with desktop.Editor(root,f.signed) as editor,make_server('127.0.0.1',0,admin,handler_class=Quiet) as server:
            for target in [loop,editor.serve_forever,server.serve_forever]:threading.Thread(target=target,daemon=True).start()
            print(json.dumps([editor.url,'http://127.0.0.1:'+str(server.server_port)+ns.ADMIN,str(f.f.home)]),flush=True)
            sys.stdin.readline()
            editor.shutdown();server.shutdown();stopped.set()

if __name__=='__main__':
    if sys.argv[1:]==['--fixture']:fixture()
    else:unittest.main()

