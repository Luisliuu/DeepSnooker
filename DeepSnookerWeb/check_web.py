"""Local contract checks. No connection to any external server is made."""
import gzip
from io import BytesIO
import json
import math
from pathlib import Path
import re
import sys
import unittest
from wsgiref.util import setup_testing_defaults

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_server import Rooms, WebApp, site_for, STUDIO


class WebTest(unittest.TestCase):
    def setUp(self):
        self.now = 0
        self.app = WebApp(site_for(8791), Rooms(4, 60, 1, lambda: self.now))

    def call(self, path, expected=200, seat=None, data=None, **headers):
        env = {}
        setup_testing_defaults(env)
        env.update(PATH_INFO=path.partition('?')[0], QUERY_STRING=path.partition('?')[2],
                   HTTP_HOST='127.0.0.1:8791', REMOTE_ADDR='127.0.0.1')
        if seat:
            env.update(HTTP_COOKIE=seat[0], HTTP_X_DEEPSNOOKER_ROOM=seat[1])
        if data is not None:
            body = data if isinstance(data, bytes) else json.dumps(data).encode()
            env.update(REQUEST_METHOD='POST', CONTENT_TYPE='application/json',
                       CONTENT_LENGTH=str(len(body)), HTTP_ORIGIN='http://127.0.0.1:8791')
            env['wsgi.input'] = BytesIO(body)
        env.update(headers)
        output = []
        raw = b''.join(self.app(env, lambda status, fields: output.append((status, dict(fields)))))
        status, fields = output[0]
        self.assertEqual(int(status[:3]), expected, (path, raw[:120]))
        if fields.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
        if path.startswith('/api/') or 'Set-Cookie' in fields:
            self.assertIn('no-store', fields['Cache-Control'])
        if raw and fields['Content-Type'].startswith('application/json'):
            raw = json.loads(raw)
        return raw, fields

    def join(self, path='/', prior=None):
        body, headers = self.call(path, seat=prior)
        sid = headers['Set-Cookie']
        self.assertIn('HttpOnly', sid)
        self.assertIn('SameSite=Lax', sid)
        self.assertNotIn(sid.split(';')[0].encode(), body)
        return sid.split(';')[0], re.search(rb'data-web="([^"]+)"', body)[1].decode()

    def test_rooms_and_views(self):
        a, b = self.join(), self.join('/flat')
        self.assertNotEqual(a, b)
        self.assertEqual(self.join('/flat', a), a)
        before = self.call('/api/state', seat=b)[0]
        self.call('/api/state?since=1', 204, b)
        self.call('/api/reset', seat=a, data=dict(preset='draw', version=1))
        self.call('/api/undo', 409, a, dict(version=1))
        self.assertEqual(self.call('/api/state', seat=a)[0]['state']['preset'], 'draw')
        self.assertEqual(self.call('/api/state', seat=b)[0], before)
        self.call('/api/undo', seat=a, data=dict(version=2))
        self.call('/api/redo', seat=a, data=dict(version=3))
        self.assertFalse(self.call('/api/state', seat=b)[0]['state']['can_undo'])

    def test_shot_and_limits(self):
        a, b = self.join(), self.join()
        shot = dict(version=1, action=dict(drive=1.3, azimuth_deg=90))
        result, fields = self.call('/api/preview', seat=a, data=shot, HTTP_ACCEPT_ENCODING='gzip')
        self.assertIn('paths', result)
        self.assertEqual(fields['Content-Encoding'], 'gzip')
        after = self.call('/api/step', seat=a, data=shot)[0]
        self.assertEqual(after['state']['version'], 2)
        self.assertEqual(after['paths'], result['paths'])
        self.assertEqual(self.call('/api/state', seat=b)[0]['state']['version'], 1)
        with self.app.rooms.work:
            self.call('/api/preview', 503, b, shot)
            self.call('/api/state', seat=b)
        self.call('/api/preview', seat=b, data=shot)

    def test_play_does_not_replace_an_existing_game(self):
        a = self.join()
        before = self.call('/api/reset', seat=a, data=dict(
            version=1, preset='rack', mode='match', cpu=1))[0]['state']
        self.assertEqual(self.join('/play', a), a)
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], before)
        self.call('/api/reset', 409, a, dict(version=1, mode='practice'))
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], before)

    def test_play_middle_drill(self):
        a = self.join('/play')
        balls = dict(cue=[.415, 1.445], red1=[.99, 1.585], blue=[.889, 1.7845],
                     yellow=[1.1854, .737], green=[.5926, .737], brown=[.889, .737],
                     pink=[.889, 2.67675], black=[.889, 3.245])
        data = dict(version=1, mode='practice', balls=balls, cloth='standard', cue_profile='auto')
        initial = self.call('/api/reset', seat=a, data=data)[0]['state']
        angle = math.degrees(math.atan2(.14, .575))
        u = .45
        action = dict(azimuth_deg=angle, drive=.05+1.5*u+6.45*u**4,
                      up_mm=0, left_mm=0, elevation_deg=1.5)
        req = dict(version=initial['version'], action=action)
        pose = self.call('/api/clearance', seat=a, data=req)[0]
        self.assertTrue(pose['allowed'])
        self.call('/api/state?since=2', 204, a)
        result = self.call('/api/step', seat=a, data=req)[0]
        self.assertEqual(result['clearance']['effective_deg'], pose['effective_deg'])
        self.assertEqual(result['first'], 'red1')
        self.assertEqual(result['pots'], {'red1': 'RM'})
        self.assertEqual(result['state']['scores'], [1, 0])
        self.assertLess(math.dist(result['state']['balls']['cue'], [1.205, 1.64]), .13)
        self.assertEqual(result['ticks'][-1], result['duration'])
        self.assertEqual(len(result['paths']['cue']), len(result['ticks']))
        self.call('/api/step', 409, a, req)
        for page in ('/flat', '/', '/play'):
            view = self.join(page, a)
            self.assertEqual(self.call('/api/state', seat=view)[0]['last'], result)
        restored = self.call('/api/undo', seat=a, data=dict(version=3))[0]['state']
        self.assertEqual(restored['balls'], initial['balls'])
        self.assertEqual(restored['shots'], 0)
        soft = dict(req, version=4, action=dict(action, drive=.25))
        self.assertFalse(self.call('/api/step', seat=a, data=soft)[0]['pots'])
        self.assertEqual(self.call('/api/reset', seat=a, data=dict(data, version=5))[0]['state']['balls'], balls)

    def test_request_boundaries(self):
        a, b = self.join(), self.join()
        self.call('/api/state', 410)
        self.call('/api/state', 410, (a[0], b[1]))
        self.call('/api/state', 403, a, HTTP_ORIGIN='https://other.invalid')
        self.call('/api/reset', 403, a, {'version': 1}, HTTP_ORIGIN='')
        self.call('/api/reset', 403, a, {'version': 1}, HTTP_SEC_FETCH_SITE='cross-site')
        self.call('/api/reset', 415, a, {'version': 1}, CONTENT_TYPE='text/plain')
        self.call('/api/reset', 400, a, b'{')
        self.call('/api/reset', 413, a, b'0'*16385)
        self.call('/api/director', 404, a, {'version': 1})
        self.call('/api/director', 404, a)
        self.call('/app/versions.toml', 404)
        self.call('/../web_server.py', 404)
        self.call('/weights/pot_v1.npz', 404)
        self.call('/', 403, HTTP_HOST='example.com')
        self.call('/api/state?since=1', 204, a)

    def test_capacity_and_expiration(self):
        a = self.join()
        self.join()
        self.join()
        self.join()
        self.call('/', 503)
        self.assertIn('text/html', self.call('/play', 503)[1]['Content-Type'])
        self.assertEqual(a, self.join('/', a))
        self.now = 59
        self.call('/api/state?since=1', 204, a)
        self.now = 61
        self.call('/api/state', 410, a)
        self.assertNotEqual(self.join('/', a), a)
        self.assertEqual(len(self.app.rooms.seats), 1)

    def test_busy_table_is_never_recycled(self):
        a = self.join()
        with self.app.rooms.lease(a[0].split('=')[1], a[1], 'step', True):
            self.now = 75
            self.join()
            self.assertEqual(self.join('/', a), a)
        self.call('/api/state', seat=a)

    def test_rate_limits_are_per_browser(self):
        a, b = self.join(), self.join()
        for _ in range(40):
            self.call('/api/state?since=1', 204, a)
        self.call('/api/state', 429, a)
        self.call('/api/state', seat=b)
        self.now += 1
        self.call('/api/state', seat=a)

    def test_site_modes(self):
        for addr in ('0.0.0.0','8.8.8.8','::','localhost','192.168.5.600'):
            with self.assertRaises(ValueError):
                site_for(8791, lan=addr)
        lan = site_for(8791, lan='192.168.5.23')
        self.app.site = lan
        self.call('/', 403, HTTP_HOST='192.168.5.23:8791', REMOTE_ADDR='198.51.100.10')
        self.call('/', HTTP_HOST='192.168.5.23:8791', REMOTE_ADDR='192.168.5.1')
        for origin in ('http://example.com', 'https://user@example.com', 'https://example.com/path'):
            with self.assertRaises(ValueError):
                site_for(8791, origin=origin)
        self.app.site = site_for(8791, origin='https://play.example.org')
        self.assertEqual(self.app.site.bind, '127.0.0.1')
        self.call('/', 403, HTTP_HOST='play.example.org')
        _, headers = self.call('/', HTTP_HOST='play.example.org', HTTP_X_REAL_IP='203.0.113.3')
        self.assertIn('__Host-',headers['Set-Cookie'])
        self.assertIn('Secure',headers['Set-Cookie'])

    def test_cache_only_static_files(self):
        _, headers = self.call('/room.js', HTTP_ACCEPT_ENCODING='gzip')
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        etag = headers['ETag']
        self.call('/room.js', 304, HTTP_IF_NONE_MATCH=etag)
        _, nozip = self.call('/room.js', HTTP_ACCEPT_ENCODING='gzip;q=0')
        self.assertNotIn('Content-Encoding', nozip)
        _, fresh = self.call('/', HTTP_IF_NONE_MATCH=etag)
        self.assertIn('Set-Cookie', fresh)
        self.assertNotIn('ETag', fresh)

    def test_assets(self):
        for resource in ('/vendor/three.js','/client.js','/board.js','/room.js','/desk.js','/api/table',
                         '/play/play.css','/play/stroke.js','/play/view.js','/play/play.js',
                         '/theatre.js','/hall.js','/vendor/open-palm.glb'):
            data, headers = self.call(resource, HTTP_ACCEPT_ENCODING='gzip')
            self.assertNotIn('Set-Cookie', headers)
            self.assertTrue(data)
        self.assertEqual(self.call('/healthz')[0]['studio'], STUDIO)
        self.assertFalse(self.app.rooms.seats)


if __name__ == '__main__':
    from waitress import serve
    unittest.main(verbosity=2)
