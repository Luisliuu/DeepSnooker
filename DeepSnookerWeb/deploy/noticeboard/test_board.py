"""Integration tests for the private feedback inbox. Uses no network outside loopback."""
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from wsgiref.util import setup_testing_defaults

from board import Inbox, Monitor, RETENTION
from notice import add_notice, set_bulletin
from build import build

KEY = 'a'*43
COOKIE = 'test-monitor'
HOST = 'test.invalid'
PUBLIC, PRIVATE = '/notices/comments', '/monitor/comments'


class Primary(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        ok = (self.path == '/monitor/data' and self.headers['Cookie'] == COOKIE+'='+KEY
              and self.headers['Host'] == HOST and self.headers['X-Real-IP']=='127.0.0.1')
        self.send_response(200 if ok else 401)
        self.send_header('Content-Type','application/json')
        self.end_headers()
        self.wfile.write(b'{"tables":[]}')


class NoticeTest(unittest.TestCase):
    def test_match_notice(self):
        original = '<meta charset="utf-8"></head><nav class="creator">'
        until = '2027-01-01T04:00:00+08:00'
        sample = '</script><b>hello</b>'
        first = add_notice(original, sample, until, reminder_en='Update')
        self.assertNotIn(sample, first)
        tag = '<script type="application/json" id="ds-bulletin">'
        def data(page):
            self.assertEqual(page.count(tag), 1)
            return json.loads(page.encode()[:2048].decode('utf-8','ignore').split(tag)[1].split('</script>')[0])
        self.assertEqual(data(first)['zh'], sample)
        self.assertEqual(data(first)['en'], 'Update')
        second = set_bulletin(first, 'event-2', '约球', 'Find a match', until)
        self.assertEqual(data(second)['id'], 'event-2')
        self.assertEqual(data(second)['zh'], '约球')
        self.assertEqual(data(second)['until'], data(first)['until'])
        for key, msg, end in [('bad id', 'test', until), ('ok', '', until),
                              ('ok', 'a'*181, until), ('ok', 'test', '2027-01-01')]:
            with self.assertRaises(ValueError):
                set_bulletin(first, key, msg, 'English', end)
        with self.assertRaises(ValueError):
            set_bulletin(' '*2050+original, 'late', '约球', 'Match', until)

    def test_static(self):
        site = Path(__file__).resolve().parents[2]
        original = (site/'home/index.html').read_text('utf-8')
        monitor = (site/'monitor/index.html').read_text('utf-8')
        home = add_notice(original, '<sample>', '2027-01-01T04:00:00+08:00')
        self.assertIn('&lt;sample&gt;', home)
        self.assertIn('10 分钟', home)
        self.assertLess(home.index('id="ds-maint"'), home.index('<details'))
        self.assertIn('<b>重要公告</b>', home)
        normal = add_notice(original, 'Test item', '2027-01-01T04:00:00+08:00', important=False)
        self.assertLess(normal.index('<details'), normal.index('id="ds-maint"'))
        self.assertLess(normal.index('id="ds-maint"'), normal.index('</details>'))
        self.assertNotIn('<b>重要公告</b>', normal)
        with self.assertRaises(ValueError):
            add_notice(home)
        with self.assertRaises(ValueError):
            add_notice(original, 'Sample', '2027-01-01T04:00:00')
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp)
            build(home, monitor, output)
            self.assertIn('leave-comment', (output/'index.html').read_text('utf-8'))
            self.assertIn('open-inbox', (output/'monitor/index.html').read_text('utf-8'))
            self.assertEqual({p.name for p in (output/'notices').iterdir()},
                             {'feedback.js', 'inbox.js', 'board.css'})


class BoardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1',0), Primary)
        threading.Thread(target=cls.server.serve_forever,daemon=True).start()
        cls.auth = Monitor(HOST, cls.server.server_port, COOKIE)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.now = 1800000000
        self.db = Path(folder.name)/'comments.sqlite3'
        self.app = Inbox(self.db, self.auth, lambda:self.now)

    def call(self, code, path=PUBLIC, text='练习反馈', **kw):
        env = {}
        setup_testing_defaults(env)
        data = json.dumps({'kind':'idea', 'message':text}, ensure_ascii=False).encode()
        env.update(REQUEST_METHOD='POST' if path==PUBLIC else 'GET',PATH_INFO=path,
                   REMOTE_ADDR='127.0.0.1',HTTP_HOST=HOST,HTTP_X_REAL_IP='127.0.0.1',
                   HTTP_ORIGIN='https://'+HOST,HTTP_SEC_FETCH_SITE='same-origin',
                   CONTENT_TYPE='application/json', CONTENT_LENGTH=str(len(data)))
        env['wsgi.input'] = BytesIO(data)
        env.update(kw)
        status = []
        def start(line, headers):
            status.append(int(line.split()[0]))
            self.assertIn('no-store',dict(headers)['Cache-Control'])
        raw = b''.join(self.app(env,start))
        self.assertEqual(status,[code])
        return json.loads(raw)

    def read(self, query=''):
        return self.call(200,PRIVATE,HTTP_COOKIE='unrelated=123; '+COOKIE+'='+KEY, QUERY_STRING=query)

    def test_privacy_and_restart(self):
        text = '切换视角\n显示 <b>标签</b> 🎱'
        self.assertEqual(self.call(201,text=text),{'ok':True})
        self.call(405,REQUEST_METHOD='GET')
        self.call(401,PRIVATE)
        self.call(401,PRIVATE,HTTP_COOKIE=COOKIE+'='+'Z'*43)
        self.call(403,PRIVATE,HTTP_COOKIE=COOKIE+'='+KEY,HTTP_SEC_FETCH_SITE='cross-site')
        self.app = Inbox(self.db,self.auth,lambda:self.now)
        row = self.read()['comments'][0]
        self.assertEqual(row['message'],text)
        self.assertEqual(set(row),{'kind','message','id','created'})
        self.assertNotIn(b'127.0.0.1',self.db.read_bytes())

    def test_reject(self):
        for opts in [dict(HTTP_HOST='other'),dict(HTTP_ORIGIN=''),dict(HTTP_ORIGIN='https://other'),
                     dict(REMOTE_ADDR='192.0.2.1'),dict(HTTP_SEC_FETCH_SITE='cross-site')]:
            self.call(403,**opts)
        for text in ['  ','\x00','\u200b','a'*501,None,{}]:
            self.call(400,text=text)
        self.call(415,CONTENT_TYPE='text/plain')
        self.call(413,CONTENT_LENGTH='8192')
        self.call(404,'/other')
        self.call(405,PRIVATE,REQUEST_METHOD='POST')
        self.assertEqual(self.read()['comments'],[])

    def test_quota(self):
        self.call(201)
        self.call(429)
        for i in range(4):
            self.now += 16
            self.call(201,text=str(i))
        self.now += 20
        self.call(429)
        self.now += 605
        self.call(201)
        self.assertEqual(len(self.read()['comments']),6)

    def test_pages_and_expiration(self):
        for i in range(27):
            self.now += 601
            self.call(201,text=str(i))
        page = self.read()
        self.assertEqual(len(page['comments']),25)
        self.now += 601
        self.call(201,text='new')
        self.assertEqual([x['message'] for x in self.read('before='+str(page['next']))['comments']],['1','0'])
        self.now += RETENTION
        self.assertEqual(self.read()['comments'],[])
        self.app.prune()
        with closing(sqlite3.connect(self.db)) as con:
            self.assertEqual(con.execute('SELECT count(*) FROM comments').fetchone()[0],0)


if __name__ == '__main__':
    unittest.main()
