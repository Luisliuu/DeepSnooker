"""Run from the repository root with python DeepSnookerWeb/english/test_english.py."""
from pathlib import Path
import os
import sys
import json
import unittest
from unittest.mock import patch

import gateway
import locale_ui as ui

sys.path.insert(0, os.environ.get('DS_TEST_WEB_APP') or str(Path(__file__).resolve().parents[1]))
import web_server


class EnglishTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.assets = web_server.read_assets(usage=True)

    def test_unchanged_home_and_shared_assets(self):
        home = self.assets['/'][1].decode()
        self.assertEqual(ui.document('/', home, False), home)
        self.assertTrue(ui.ZH_ENTRY.startswith(ui.FEEDBACK.rstrip()))
        self.assertIn("link.href = '/en'", ui.ZH_ENTRY)
        self.assertIn("fetch('/notices/comments'", ui.script('/feedback.js', ui.FEEDBACK))
        self.assertIn('location.hash', ui.SWITCH)
        self.assertIn('location.search', ui.SWITCH)
        sample = '<a href="/downloads/app.zip">下载</a><a href="https://example.com/match">x</a>'
        self.assertIn('href="/downloads/app.zip"', ui.english(sample))
        self.assertIn('https://example.com/match', ui.english(sample))

    def test_localised_documents(self):
        for path in ui.PAGES:
            source = self.assets['/game' if path == '/duel' else path][1].decode()
            translated = ui.document(path, source, True)
            with self.subTest(path=path):
                self.assertIn('lang="en-GB"', translated)
                self.assertEqual(translated.count('id="language"'), 1)
                self.assertIn('href="' + path + '">中文</a>', translated)
                self.assertEqual(source.count('ROOM_NONCE'), translated.count('ROOM_NONCE'))
                self.assertNotRegex(translated.replace('中文', ''), r'[\u4e00-\u9fff]')
                self.assertNotIn('/en/api/', translated)

    def test_tutorial_and_read_only_alias(self):
        env = dict(PATH_INFO='/en/tutorial', REQUEST_METHOD='GET')
        with patch.object(gateway, 'fetch') as fetch:
            status, headers, _ = gateway.route(env)
            self.assertEqual(status, 307)
            self.assertEqual(dict(headers)['Location'], '/en/practice?mode=tutorial')
            self.assertEqual(gateway.route(dict(env, REQUEST_METHOD='POST'))[0], 405)
            self.assertEqual(gateway.route(dict(env, PATH_INFO=ui.LOCALE_PATH+'/api/state'))[0], 404)
            fetch.assert_not_called()
        src = '<a href="/tutorial">新手教程</a><a href="/practice?mode=tutorial">开始跟练</a>'
        self.assertEqual(ui.english(src), '<a href="/en/tutorial">Tutorial</a><a href="/en/practice?mode=tutorial">Start lesson</a>')
        words = json.loads(ui.read('tutorial.json'))
        for key, value in words.items():
            with self.subTest(key=key):
                self.assertEqual(ui.english(key), value)
                self.assertNotRegex(value, r"""[一-鿿<>`"'\\]""")
        if '/tutorial' in self.assets:
            html = ui.document('/practice', self.assets['/practice'][1].decode(), True)
            self.assertEqual(html.count('name="course"'), 4)
            for path in ['/play/coach.js', '/play/tutorial.js', '/play/game.js', '/play/editor.js']:
                self.assertIn(path, self.assets)
            self.assertIn(ui.LOCALE_PATH+'/static/', html)
            self.assertIn('Table controls', html)

    def test_static_translation_version(self):
        path = '/static/' + 'a'*24 + '/play/coach.js'
        self.assertIn(ui.LOCALE_PATH+path, ui.english('src="'+path+'"'))
        env = dict(PATH_INFO=ui.LOCALE_PATH+path, REQUEST_METHOD='GET')
        with patch.object(gateway, 'fetch', return_value=(200, [('Content-Type','text/javascript')], '新手教程'.encode())) as fetch:
            gateway.asset.cache_clear()
            self.addCleanup(gateway.asset.cache_clear)
            self.assertEqual(gateway.route(env)[2], b'Tutorial')
            self.assertEqual(fetch.call_args.args[:2], (8801, path))
            self.assertEqual(gateway.route(dict(env, PATH_INFO='/en'+path))[2], b'Tutorial')

    def test_hosted_navigation(self):
        import tempfile
        from subprocess import run
        root = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder)
            run([sys.executable, root/'deploy/noticeboard/build.py', root/'home/index.html',
                 root/'monitor/index.html', out, '--official'], check=True)
            self.assertIn('/monitor/announcements', (out/'monitor/index.html').read_text('utf8'))
            home = (out/'index.html').read_text('utf8')
            self.assertIn(b'id="ds-bulletin"', home.encode()[:2048])
            self.assertEqual(home.count('mailto:luis.liu1830@gmail.com'), 4)
            self.assertIn('id="ds-login"', home)
            self.assertNotIn('/monitor/announcements', home)
            for path in ui.LOBBIES:
                page = home if path == '/' else self.assets[path][1].decode()
                for en in (False, True):
                    html = gateway.public_navigation(path, ui.document(path, page, en), en)
                    self.assertNotIn('github.com/', html.lower(), path)
                    self.assertNotIn('/downloads/', html, path)
                    if en or path != '/':
                        self.assertEqual(html.count('id="language"'), 1, path)

    def test_release_home(self):
        home = os.environ.get('DS_TEST_WEB_HOME')
        if not home:
            self.assertEqual(ui.english('新手教程已上线'), 'New guided lessons')
            return
        text = ui.document('/', Path(home).read_text('utf8'), True)
        self.assertNotRegex(text.replace('中文', ''), r'[一-鿿]')
        self.assertIn('/en/practice?mode=tutorial', text)
        self.assertIn('/en/docs#guide', text)
        self.assertEqual(text.count('id="language"'), 1)

    def test_catalogue_coverage_and_protocol(self):
        for url, (mime, raw, _, _) in self.assets.items():
            if not url.endswith(('.js', '.css')) or url.startswith(('/static/', '/vendor/')):
                continue
            original = raw.decode()
            with self.subTest(url=url):
                self.assertNotRegex(ui.english(original), r'[\u4e00-\u9fff]')
                result = ui.script(url, original)
                for name in ('/api/', 'ds.web.save.v1', 'X-DeepSnooker-Room', 'X-DeepSnooker-Save'):
                    self.assertEqual(result.count(name), original.count(name))
        client = ui.script('/client.js', self.assets['/client.js'][1].decode())
        self.assertIn('displayMessages(await r.json())', client)
        self.assertIn('localStorage.setItem(key', client)
        self.assertIn('location.origin+\'/en/match#watch=', ui.script(
            '/home/site.js', self.assets['/home/site.js'][1].decode()))

    def test_cookie_and_room_binding(self):
        headers = [('Content-Type', 'text/html'), ('Set-Cookie', 'seat=dummy; Path=/; HttpOnly'),
                   ('Content-Security-Policy', "default-src 'self'")]
        data = self.assets['/game'][1].replace(b'ROOM_NONCE', b'known_nonce')
        token = '__Host-DeepSnooker=' + 'x' * 32
        env = dict(PATH_INFO='/en/game', REQUEST_METHOD='GET', HTTP_COOKIE=token)
        with patch.object(gateway, 'fetch', side_effect=[
                (200, [('X-Ds-Old','1')], b''), (200, headers, data)]) as fetch:
            status, meta, result = gateway.route(env)
        self.assertEqual(status, 200)
        self.assertEqual(fetch.call_args.args[:2], (8794, '/game'))
        self.assertEqual(fetch.call_args.args[2]['Cookie'], token)
        self.assertIn(b'known_nonce', result)
        for item in headers:
            self.assertIn(item, meta)

    def test_no_write_routes_and_same_site_redirects(self):
        with patch.object(gateway, 'fetch') as fetch:
            for name in ['/en/monitor','/en/api/state','/en/../monitor','/en/ui/../../state']:
                self.assertEqual(gateway.route(dict(PATH_INFO=name, REQUEST_METHOD='GET'))[0], 404)
            self.assertEqual(gateway.route(dict(PATH_INFO='/en/game', REQUEST_METHOD='POST'))[0], 405)
            fetch.assert_not_called()
            fetch.return_value = (303, [('Location','/match#friends')], b'')
            status, headers, _ = gateway.route(dict(PATH_INFO='/en/duel',REQUEST_METHOD='GET'))
            self.assertEqual(status,303)
            self.assertIn(('Location','/en/match#friends'), headers)
            self.assertEqual(fetch.call_args.args[:2], (8802, '/duel'))


if __name__ == '__main__':
    unittest.main()
