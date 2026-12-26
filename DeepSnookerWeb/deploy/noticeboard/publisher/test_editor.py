"""Offline tests. Only ephemeral credentials and a disposable website copy."""
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch
import urllib.request
import urllib.error

import core
import desktop
import device
import gateway
import writer

def sample():
    return dict(title='测试公告',text='第 1 行\n第 2 行 </script><b>展示纯文本</b>',
                titleEn='Update',textEn='Second line',important=True,
                ticker=True,line='',lineEn='',until=int(time.time()*1000)+3600000)

def body():
    path=os.environ.get('PUBLISHER_FIXTURE')
    if path:
        return Path(path).read_bytes()
    return ('<html lang="zh-CN"><head>'+core.MARK+'{"id":"prev","until":0}</script></head><body>'+
            core.IMPORTANT+'<details><summary>展开</summary>'+core.REGULAR+
            '<p>Preserved</p></details></body></html>').encode()

def env(data):
    return {'HTTP_HOST':core.HOST,'REQUEST_METHOD':'POST','CONTENT_TYPE':'application/json',
            'PATH_INFO':core.ROUTE,'CONTENT_LENGTH':str(len(data)),'wsgi.input':io.BytesIO(data)}

class Offline:
    def __init__(self,root):
        self.root=root
        self.home=root/'index.html'
        self.home.write_bytes(body())
        self.allowed=device.create(root)
        self.key=root/'bulletin_ed25519'
        self.history=root/'history'
        gateway.last.clear()
    def post(self,data):
        def submit(raw,_):
            return writer.commit(raw,self.home,self.allowed,self.history)
        with patch.multiple(gateway,HOME=self.home,ALLOWED=self.allowed,submit=submit):
            return gateway.handle(env(data))
    def send(self,*args):
        raw,_=core.sign(self.key,*args)
        return dict(self.post(raw),verified=True)

class TestEditor(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.f=Offline(Path(folder.name).resolve())
        self.send=self.f.send
        self.v=self.send('status')['version']
    def test_cycle(self):
        item=sample()
        trial=self.send('check',self.v,item)
        self.assertTrue(trial['previewOnly'])
        self.assertEqual(self.f.home.read_bytes(),body())
        self.assertFalse(self.f.history.exists())
        first=self.send('update',self.v,item)
        data=self.f.home.read_bytes()
        self.assertEqual(first['notice'],item)
        self.assertNotIn(b'</script><b>',data)
        self.assertIn(core.IMPORTANT+core.BEG,data.decode())
        self.assertIn(core.MARK,data[:2048].decode(errors='ignore'))
        self.assertEqual(json.loads(core.block(data.decode(),core.MARK)[1])['zh'],item['title'])
        self.assertEqual(next(self.f.history.iterdir()).read_bytes(),body())
        with self.assertRaises(core.Problem) as e:self.send('update',self.v,None)
        self.assertEqual(e.exception.code,409)
        item.update(important=False,ticker=False,until=0)
        second=self.send('update',first['version'],item)
        self.assertIn(core.REGULAR+core.BEG,self.f.home.read_text('utf8'))
        self.assertIsNone(self.send('update',second['version'],None)['notice'])
        self.assertNotIn('id="ds-author"',self.f.home.read_text('utf8'))
        self.assertEqual(len(list(self.f.history.glob('*.html'))),3)
        with self.assertRaises(core.Problem):self.send('update',self.v,item)
    def test_translation(self):
        sys.path.insert(0,str(core.ROOT.parents[2]/'english'))
        from locale_ui import document
        item=sample()
        self.send('update',self.v,item)
        self.assertEqual(core.current(document('/',self.f.home.read_text('utf8'),True).encode())['notice'],item)
    def test_conflicting_maintenance(self):
        for page in [body()+b'<div id="ds-maint"></div>',body().replace(core.block(body().decode(),core.MARK)[0].encode(),
                 (core.MARK+'{"id":"other","until":4102400000000}</script>').encode())]:
            self.f.home.write_bytes(page)
            self.assertTrue(self.send('status')['blocked'])
            with self.assertRaises(core.Problem):self.send('update',core.digest(page),sample())
            self.assertEqual(self.f.home.read_bytes(),page)
    def test_permissions(self):
        device.create(self.f.root/'other')
        other,_=core.sign(self.f.root/'other'/'bulletin_ed25519','update',self.v,sample())
        with patch.object(core.time,'time',return_value=time.time()-300):
            old,_=core.sign(self.f.key,'status')
        for data in (b'{}',b'{"payload":"AA==","sig":1}',old,other):
            with self.assertRaises(core.Problem) as e:self.f.post(data)
            self.assertEqual(e.exception.code,403)
        with self.assertRaises(core.Problem):
            writer.commit(core.sign(self.f.key,'check',self.v,sample())[0],self.f.home,self.f.allowed,self.f.history)
        self.assertEqual(self.f.home.read_bytes(),body())
    def test_limits(self):
        for bad in [dict(until=0),dict(text=''),dict(title='a'*61),dict(titleEn=''),
                    dict(line='a\nb'),dict(textEn='x\x00'),dict(until=10),dict(unexpected='test')]:
            with self.assertRaises(core.Problem):core.validate(dict(sample(),**bad))
    def test_local_access(self):
        import threading
        with desktop.Editor(self.f.root,self.send) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                for origin,token in [('https://example.invalid',server.token),(server.origin,'')]:
                    req=urllib.request.Request(server.origin+'/status',data=b'{}',headers={
                        'Origin':origin,'Content-Type':'application/json','X-Editor':token})
                    with self.assertRaises(urllib.error.HTTPError) as e:urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req)
                    self.assertEqual(e.exception.code,403)
            finally:server.shutdown()

if __name__=='__main__':
    if sys.argv[1:]==['--fixture']:
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp).resolve()
            f=Offline(root)
            with desktop.Editor(root,f.send) as local:
                print(json.dumps([local.url,str(f.home)]),flush=True)
                import threading
                threading.Thread(target=lambda:(sys.stdin.readline(),local.shutdown()),daemon=True).start()
                local.serve_forever()
    else:
        unittest.main()
