"""Run from the repository root with python DeepSnookerWeb/english/test_english.py."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import gateway
import locale_ui as ui

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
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
