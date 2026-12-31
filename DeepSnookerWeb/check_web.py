"""Local contract checks. No connection to any external server is made."""
import gzip
from io import BytesIO
import json
import math
from pathlib import Path
import re
import sys
import tempfile
from threading import Event
import unittest
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_server import Rooms, WebApp, site_for, STUDIO, version_static
from table_watch import TableWatch


class WebTest(unittest.TestCase):
    def setUp(self):
        self.now = 0
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.key_path = Path(folder.name) / 'private' / 'resume.key'
        self.app = WebApp(site_for(8791), Rooms(4, 60, 1, lambda: self.now), save_key=self.key_path)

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

    def join(self, path='/studio', prior=None):
        body, headers = self.call(path, seat=prior)
        sid = headers['Set-Cookie']
        self.assertIn('HttpOnly', sid)
        self.assertIn('SameSite=Lax', sid)
        self.assertNotIn(sid.split(';')[0].encode(), body)
        return sid.split(';')[0], re.search(rb'data-web="([^"]+)"', body)[1].decode()

    def restart(self):
        scheduler = self.app.rooms.scheduler
        self.app = WebApp(site_for(8791), Rooms(4, 60, 1, lambda: self.now), save_key=self.key_path)
        self.app.rooms.scheduler = scheduler

    def test_legacy_manual_miss_cannot_reopen_replacement_after_restore(self):
        from studio.serve import StudioSession
        game = StudioSession()
        game.room.reset(mode='match',balls=dict(cue=[.5,.8],red1=[.5,1.8],black=[1.,3.]))
        game.room._state['scores'] = [0,12]
        game.room.step(dict(azimuth_deg=90,drive=.1))
        pending = game.room._state['pending']
        for key in ('miss_reason','needed_before','impossible_attempt'):
            del pending[key]
        pending['miss'] = True  # The previous client let players toggle this.
        token = self.app.saves.attach(game,{})['checkpoint']['token']
        self.restart()
        seat = self.join('/flat')
        state = self.call('/api/restore',seat=seat,data=dict(version=1,token=token))[0]['state']
        self.assertEqual(state['scores'],[0,16])
        self.assertFalse(state['pending']['miss'])
        self.assertIn('罚分后超分',state['pending']['miss_reason'])
        for command in (dict(decision='miss',value=True),dict(decision='replace')):
            self.call('/api/decision',400,seat,dict(version=state['version'],**command))
        again = self.call('/api/decision',seat=seat,data=dict(version=state['version'],decision='play_again'))[0]['state']
        self.assertEqual((again['turn'],again['balls'],again['scores']),(0,state['balls'],[0,16]))

    def test_resume_after_restart(self):
        opts = dict(HTTP_X_DEEPSNOOKER_SAVE='1')
        a = self.join()
        self.assertNotIn('checkpoint', self.call('/api/state', seat=a, **opts)[0])
        opening = self.call('/api/reset', seat=a, data=dict(version=1, preset='rack', mode='match',
                            cpu=1, level='expert'), **opts)[0]
        action = dict(azimuth_deg=90, drive=.1)
        args = dict(version=2, action=action)
        self.assertNotIn('checkpoint', self.call('/api/preview', seat=a, data=args, **opts)[0])
        shot = self.call('/api/step', seat=a, data=args, **opts)[0]
        self.assertIsNotNone(shot['state']['pending'])
        token = shot['checkpoint']['token']
        self.assertNotEqual(token, opening['checkpoint']['token'])
        self.assertNotIn('checkpoint', self.call('/api/state', seat=a, **opts)[0]['last'])
        self.assertEqual(token, self.call('/api/state', seat=a, **opts)[0]['checkpoint']['token'])
        self.assertLess(len(token), 15801)
        self.restart()
        self.call('/api/state', 410, a)
        self.assertIsNone(self.call('/api/session', seat=a)[0])
        b = self.join('/flat', a)
        req = dict(version=1, token=token)
        self.call('/api/restore', 410, a, req)
        self.call('/api/restore', 403, b, req, HTTP_ORIGIN='https://example.org')
        self.call('/api/restore', 400, b, dict(req, scores=[99, 0]))
        self.call('/api/restore', 400, b, dict(req, token='!' + token[1:]))
        self.call('/api/restore', 400, b, dict(req, token=('B' if token[0]=='A' else 'A')+token[1:]))
        self.assertEqual(1, self.call('/api/state', seat=b)[0]['state']['version'])
        restored = self.call('/api/restore', seat=b, data=req)[0]
        self.assertEqual(restored['state'], dict(shot['state'],version=4,can_undo=False,can_redo=False))
        self.assertNotEqual(shot['checkpoint']['id'],restored['checkpoint']['id'])
        self.assertIsNone(restored['last'])
        self.call('/api/restore', 409, b, req)
        self.assertEqual(self.app.rooms.sweep()['tables'][0]['mode'], 'ai')
        self.assertEqual(self.call('/api/state', seat=b)[0]['state'], restored['state'])
        self.call('/api/cpu', seat=b, data={'version':4}, **opts)

    def test_saved_custom_table_and_replacement(self):
        opts = dict(HTTP_X_DEEPSNOOKER_SAVE='1')
        a = self.join()
        body = dict(version=1,mode='practice',balls={'cue':[.5,1.0], 'red1':[.7,1.4]})
        first = self.call('/api/reset',seat=a,data=body,**opts)[0]
        token = first['checkpoint']['token']
        self.assertNotIn('checkpoint',self.call('/api/session',seat=a)[0])
        self.now += 65
        self.call('/api/state',410,a)
        b = self.join('/studio',a)
        game = self.call('/api/restore', seat=b, data=dict(version=1,token=token))[0]
        self.assertEqual(game['state']['setup'],body['balls'])
        move = self.call('/api/step', seat=b, data=dict(version=3,
                         action=dict(azimuth_deg=90,drive=.75),noise=1.), **opts)[0]
        again = self.call('/api/undo',seat=b,data={'version':4},**opts)[0]
        self.assertEqual(again['state']['balls'],body['balls'])
        self.assertNotEqual(again['checkpoint']['token'],move['checkpoint']['token'])
        a = self.join()
        self.call('/api/restore',seat=a,data=dict(version=1,token=again['checkpoint']['token']))
        actions = dict(action=dict(azimuth_deg=90, drive=.65),noise=1.)
        x = self.call('/api/step',seat=a,data=dict(version=6,**actions))[0]
        y = self.call('/api/step',seat=b,data=dict(version=5,**actions))[0]
        self.assertEqual(x['state']['balls'],y['state']['balls'])

    def test_save_key_and_finished_frames(self):
        a = self.join()
        opts = dict(HTTP_X_DEEPSNOOKER_SAVE='1')
        balls = {'cue':[.5,1.0], 'black':[.7,1.4]}
        started = self.call('/api/reset',seat=a,data=dict(version=1,mode='match',balls=balls),**opts)[0]
        self.assertTrue(self.key_path.is_file())
        self.call('/runs/private/resume.key',404)
        self.call('/saves.py',404)
        finished = self.call('/api/step',seat=a,data=dict(version=2,
                              action=dict(azimuth_deg=90,drive=.1)),**opts)[0]
        self.assertTrue(finished['state']['done'])
        self.assertIsNone(finished['checkpoint']['token'])
        self.key_path = self.key_path.with_name('other.key')
        self.restart()
        other = self.join()
        self.call('/api/restore',400,other,dict(version=1,token=started['checkpoint']['token']))
        self.assertEqual(1,self.call('/api/state',seat=other)[0]['state']['version'])

    def test_portal_is_seatless(self):
        for page in ('/', '/match', '/practice', '/tutorial', '/docs'):
            body, fields = self.call(page)
            self.assertNotIn('Set-Cookie', fields)
            self.assertNotIn(b'data-web=', body)
            self.assertNotIn(b'ROOM_NONCE', body)
            self.assertNotIn(b'PAGE_NAME', body)
            self.assertNotIn(b'three.js', body)
            self.assertIn('no-store', fields['Cache-Control'])
        home = self.call('/')[0]
        self.assertNotIn(b'<script', home)
        self.assertIn(b'/home/site.js', self.call('/match')[0])
        self.assertIn(b'/board.js', self.call('/practice')[0])
        practice = self.call('/practice')[0]
        self.assertIn(b'data-mode="tutorial"', practice)
        self.assertIn(b'/play/tutorial.css', practice)
        self.assertEqual(self.call('/practice', QUERY_STRING='mode=tutorial')[0], self.call('/tutorial')[0])
        self.assertEqual(self.call('/practice', QUERY_STRING='expired')[0], practice)
        for url in ('/docs', '/match', '/practice', '/studio', '/tutorial'):
            self.assertIn(('href="' + url + '"').encode(), home)
        for url in ('/home/site.js', '/home/site.css', '/home/arena.jpg', '/home/mark.svg',
                    '/play/match.css', '/play/game.js', '/play/ruling.js', '/play/coach.js',
                    '/play/tutorial.js', '/play/tutorial.css', '/play/lesson-data.js'):
            self.call(url)
        self.assertEqual(self.call('/play', 303)[1]['Location'], '/practice')
        self.assertNotIn('中袋走位', home.decode())
        for path in ('/practice','/docs','/play/game.js','/play/play.js','/play/stroke.js'):
            self.assertNotIn('中袋走位', self.call(path)[0].decode())
        self.call('/game', REQUEST_METHOD='HEAD')
        self.assertEqual(self.call('/game', 303)[1]['Location'], '/practice?expired')
        self.assertEqual(set(self.call('/api/layouts')[0]),
                         {'practice','longpot','lineup','pink_t','around_black','cushions'})
        self.assertIsNone(self.call('/api/session')[0])
        self.call('/api/session', 403, HTTP_SEC_FETCH_SITE='cross-site')
        self.call('/api/enter', 403, data={}, HTTP_ORIGIN='')
        self.call('/api/enter', 400, data={'mode': 'match'})
        self.assertFalse(self.app.rooms.seats)

    def test_real_training_layouts_and_custom_placement(self):
        layouts = self.call('/api/layouts')[0]
        seat = self.join('/studio')
        version = 1
        for key, balls in layouts.items():
            state = self.call('/api/reset', seat=seat, data=dict(version=version,
                              mode='practice', preset=key))[0]['state']
            self.assertEqual(state['balls'], balls)
            self.assertEqual(state['preset'], key)
            version = state['version']
        custom = dict(cue=[.45,.74], red1=[.8,1.7], red2=[1.12,1.74])
        state = self.call('/api/reset', seat=seat, data=dict(version=version,mode='practice',
                          balls=custom))[0]['state']
        self.assertEqual(state['setup'], custom)
        self.call('/api/reset', 400, seat, dict(version=state['version'],mode='practice',
                  balls={**custom, 'red1': custom['cue']}))
        self.assertEqual(self.call('/api/state', seat=seat)[0]['state'], state)
        solo = self.call('/api/reset', seat=seat, data=dict(version=state['version'],
                         mode='practice', preset='solo'))[0]['state']
        result = self.call('/api/step', seat=seat, data=dict(version=solo['version'],
                           action=dict(drive=1.25, azimuth_deg=90)))[0]
        self.assertGreater(result['initial_speed_m_s'], 0)
        self.assertEqual(result['state']['shots'], 1)

    def test_fixed_practice_colour_returns_through_the_game_api(self):
        seat = self.join()
        version = 1
        for preset,angle,drive,colour,spot in (
                ('lineup',135.8404,1.6,'black',[.889,3.245]),
                ('pink_t',230.00233,1.6,'blue',[.889,1.7845]),
                ('around_black',116.28317,2.1,'black',[.889,3.245]),
                ('cushions',201.46968,1.6,'blue',[.889,1.7845])):
            with self.subTest(preset=preset):
                start = self.call('/api/reset', seat=seat, data=dict(
                    version=version, mode='practice', preset=preset))[0]['state']
                data = dict(version=start['version'], action=dict(azimuth_deg=angle,
                            drive=drive, elevation_deg=1.5))
                if preset in ('lineup','pink_t'):
                    trial = self.call('/api/preview', seat=seat, data=data)[0]
                    self.assertEqual(trial['state']['balls'][colour],spot)
                    self.assertEqual(self.call('/api/state',seat=seat)[0]['state'],start)
                shot = self.call('/api/step',seat=seat,data=data)[0]
                self.assertIn(colour,shot['pots'])
                end = self.call('/api/state',seat=seat)[0]['state']
                self.assertEqual(end,shot['state'])
                self.assertEqual(end['balls'][colour],spot)
                self.assertEqual(end['caught'],[])
                undo = self.call('/api/undo',seat=seat,data=dict(version=end['version']))[0]['state']
                self.assertEqual(undo['balls'],start['balls'])
                version = undo['version']

    def test_practice_repeated_undo_and_restart_restore_spots_score_and_bags(self):
        seat = self.join()
        def play(cmd,state,**values):
            return self.call('/api/'+cmd, seat=seat,
                             data=dict(version=state['version'],**values))[0]['state']
        initial = play('reset',dict(version=1),mode='practice',
                       balls=dict(cue=[.49,1.7845],black=[1.22,1.7845]))
        after = play('step',initial,action=dict(azimuth_deg=0,drive=1))
        self.assertEqual(after['balls']['black'],[.889,3.245])
        self.assertEqual(after['scores'],[7,0])
        self.assertEqual(after['caught'],[])
        second = play('step',after,action=dict(azimuth_deg=90,drive=.5))
        def same_table(actual,expected):
            for k in ('balls','scores','shots','break_score','best','caught','setup'):
                self.assertEqual(actual[k],expected[k],k)
        once = play('undo',second)
        same_table(once,after)
        twice = play('undo',once)
        same_table(twice,initial)
        retry = play('step',twice,action=dict(azimuth_deg=0,drive=1))
        same_table(play('reset',retry,mode='practice',balls=retry['setup']),initial)

    def test_lobby_resume_is_read_only_and_expires(self):
        entry, headers = self.call('/api/enter', data={})
        self.assertEqual(entry['table']['version'], 1)
        a = (headers['Set-Cookie'].split(';')[0], entry['nonce'])
        started = self.call('/api/reset', seat=a, data=dict(version=1, mode='match',
                            preset='rack', level='expert', cpu=1))[0]['state']
        self.assertEqual(self.join('/game', a), a)
        self.assertEqual(self.call('/api/enter', seat=a, data={})[0]['nonce'], a[1])
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], started)
        self.assertTrue(started['in_hand'])
        self.assertEqual(len(started['balls']), 22)
        placed = self.call('/api/decision', seat=a, data=dict(version=2,decision='place',
                           position=[.78,.62]))[0]['state']
        self.call('/api/reset', 409, a, dict(version=2, mode='practice'))
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], placed)
        self.now = 59
        self.assertIsNone(self.call('/api/session')[0])
        preview, fields = self.call('/api/session', HTTP_COOKIE=a[0])
        self.assertNotIn('Set-Cookie', fields)
        self.assertEqual(preview['version'], 3)
        self.assertEqual(preview['cpu'], 1)
        self.assertEqual(preview['scores'], [0,0])
        for key in ('nonce', 'balls', 'last', 'pending'):
            self.assertNotIn(key, preview)
        self.now = 61
        self.assertIsNone(self.call('/api/session', seat=a)[0])
        self.call('/game', 303, seat=a)
        self.assertFalse(self.app.rooms.seats)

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

    def test_aiming_preview_preserves_match(self):
        a = self.join()
        self.call('/api/reset', seat=a, data=dict(version=1, mode='match', preset='rack', cpu=None))
        before = self.call('/api/state', seat=a)[0]
        for drive, side in [(1.2, 0), (2.7, 3)]:
            shot = dict(version=2, action=dict(azimuth_deg=90, drive=drive,
                        left_mm=side, up_mm=-2, elevation_deg=9))
            preview = self.call('/api/preview', seat=a, data=shot)[0]
            self.assertEqual(self.call('/api/state', seat=a)[0], before)
        played = self.call('/api/step', seat=a, data=shot)[0]
        self.assertEqual(played['paths'], preview['paths'])
        self.assertEqual(played['state']['scores'], preview['state']['scores'])
        self.call('/api/preview', 409, a, shot)

    def test_play_does_not_replace_an_existing_game(self):
        a = self.join()
        before = self.call('/api/reset', seat=a, data=dict(
            version=1, preset='rack', mode='match', cpu=1))[0]['state']
        self.assertEqual(self.join('/game', a), a)
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], before)
        self.call('/api/reset', 409, a, dict(version=1, mode='practice'))
        self.assertEqual(self.call('/api/state', seat=a)[0]['state'], before)

    def test_reference_stroke(self):
        a = self.join('/studio')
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
        for page in ('/flat', '/studio', '/game'):
            view = self.join(page, a)
            self.assertEqual(self.call('/api/state', seat=view)[0]['last'], result)
        restored = self.call('/api/undo', seat=a, data=dict(version=3))[0]['state']
        self.assertEqual(restored['balls'], initial['balls'])
        self.assertEqual(restored['shots'], 0)
        soft = dict(req, version=4, action=dict(action, drive=.25))
        self.assertFalse(self.call('/api/step', seat=a, data=soft)[0]['pots'])
        self.assertEqual(self.call('/api/reset', seat=a, data=dict(data, version=5))[0]['state']['balls'], balls)

    def test_play_3d_strokes(self):
        seat = self.join('/studio')
        version = 1

        def stroke(balls, angle=0, drive=1, left=0, up=0, elevation=0, profile='auto'):
            nonlocal version
            data = dict(version=version, mode='practice', balls=balls, cue_profile=profile)
            initial = self.call('/api/reset', seat=seat, data=data)[0]['state']
            action = dict(azimuth_deg=angle, drive=drive, left_mm=left,
                          up_mm=up, elevation_deg=elevation)
            req = dict(version=initial['version'], action=action)
            clearance = self.call('/api/clearance', seat=seat, data=req)[0]
            self.assertTrue(clearance['allowed'])
            self.assertEqual(clearance['requested_deg'], elevation)
            result = self.call('/api/step', seat=seat, data=req)[0]
            self.assertEqual(result['clearance'], clearance)
            self.assertEqual(result['action']['elevation_deg'], clearance['effective_deg'])
            self.assertEqual(result['action']['up_mm'], up)
            self.assertEqual(result['action']['left_mm'], left)
            self.assertEqual(result['state']['shots'], 1)
            self.assertEqual(len(result['ticks']), len(result['omega']['cue']))
            self.assertEqual(result['ticks'][-1], result['duration'])
            restored = self.call('/api/undo', seat=seat, data=dict(version=result['state']['version']))[0]['state']
            self.assertEqual(restored['balls'], initial['balls'])
            version = restored['version']
            self.now += 1
            return result

        line = dict(cue=[.415, 1.445], red1=[.99, 1.585], blue=[.889, 1.7845])
        angle = math.degrees(math.atan2(.14, .575))
        self.assertIsNone(stroke(line, angle, .2)['first'])
        calibrated = stroke(line, angle, .05 + .12 * 7.95, elevation=1.5)
        self.assertEqual(calibrated['pots'], {'red1': 'RM'})
        self.assertLess(math.dist(calibrated['state']['balls']['cue'], [1.205, 1.64]), .13)
        draw = stroke(line, angle, 3.1, up=-12.99, elevation=1.5)
        self.assertEqual(draw['first'], 'red1')
        self.assertLess(draw['state']['balls']['cue'][0], line['cue'][0])
        left, right = (stroke(line, angle, 1.2, left=x, up=3) for x in (8, -8))
        self.assertLess(left['omega']['cue'][0][2]*right['omega']['cue'][0][2], 0)
        # Keep the original full-squirt stopping-distance check. The default
        # changes the approach to the red without reducing the spin transfer.
        full = [stroke(line, angle, 1.2, left=x, up=3, profile='standard') for x in (8, -8)]
        self.assertGreater(math.dist(*(s['state']['balls']['cue'] for s in full)), .1)
        for auto, standard in zip((left, right), full):
            self.assertAlmostEqual(auto['strike']['deflection_deg']*2, standard['strike']['deflection_deg'])
            self.assertEqual(auto['strike']['side_rad_s'], standard['strike']['side_rad_s'])
        self.assertAlmostEqual(math.dist(left['state']['balls']['cue'], right['state']['balls']['cue']), .022, places=3)
        self.assertEqual(stroke(line, angle, 1.5, left=5, up=-10, elevation=85)['action']['elevation_deg'], 85)
        self.assertGreater(max(p[2] for p in stroke(line, angle, 8, up=2)['paths']['cue']), .001)
        rail = stroke(dict(cue=[.032, 1.2], red1=[.7, 1.2]), up=-11)
        self.assertTrue(rail['clearance']['raised'])
        self.assertGreater(rail['clearance']['rail_min_deg'], 20)
        blue = stroke(dict(cue=[.7, 1.2], blue=[.56, 1.2], red1=[1.2, 1.2]))
        self.assertEqual(blue['clearance']['ball'], 'blue')
        dense = stroke(dict(cue=[.4, 1.2], red1=[.7, 1.2], red2=[.747, 1.227], red3=[.747, 1.173]))
        self.assertEqual(dense['first'], 'red1')
        self.assertTrue({'red1', 'red2', 'red3'}.issubset(dense['paths']))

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
        self.call('/studio', 503)
        self.call('/')
        self.call('/docs')
        self.assertIn('text/html', self.call('/flat', 503)[1]['Content-Type'])
        self.call('/api/enter', 503, data={})
        self.assertEqual(a, self.join('/studio', a))
        self.now = 59
        self.call('/api/state?since=1', 204, a)
        self.now = 61
        self.call('/api/state', 410, a)
        self.assertNotEqual(self.join('/studio', a), a)
        self.assertEqual(len(self.app.rooms.seats), 1)

    def watch_pool(self, capacity=2):
        self.app.rooms = Rooms(capacity, 3600, 1, lambda: self.now)
        return self.app.rooms

    def test_monitor_is_not_a_web_resource(self):
        for name in ('/Monitor.html', '/table_watch.py', '/runs/latest.js',
                     '/runs/tables-8791.js', '/api/monitor', '/api/activity'):
            self.call(name, 404)
        self.call('/table-use.js')
        self.assertEqual(self.app.rooms.sweep()['used'], 0)
        for page in ('/', '/practice', '/match', '/docs'):
            self.assertNotIn(b'table-use.js', self.call(page)[0])
        seat = self.join()
        for page in ('/flat', '/game', '/studio'):
            self.assertEqual(self.call(page, seat=seat)[0].count(b'table-use.js'), 1)
        self.assertEqual(self.app.rooms.sweep()['used'], 1)
        self.call('/api/activity', 403, seat, {}, HTTP_ORIGIN='https://other.invalid')
        self.call('/api/activity', 410, (seat[0], 'wrong'), {})
        self.call('/api/activity', 410, data={})
        self.call('/api/activity', 400, seat, dict(time=1234))
        self.call('/api/activity', 204, seat, {})
        self.assertEqual(self.call('/api/state', seat=seat)[0]['state']['version'], 1)

    def test_reclaim_without_traffic_and_resume_same_game(self):
        pool = self.watch_pool()
        seat = self.join('/flat')
        saved = self.call('/api/reset', seat=seat, data=dict(version=1, mode='match',
                          preset='rack', cpu=1))[0]['state']
        self.now = 89
        self.assertEqual(pool.sweep()['tables'][0]['mode'], 'ai')
        self.now = 90
        self.assertEqual(pool.sweep()['free'], 2)
        self.assertEqual(pool.sweep()['counts']['absent'], 1)
        self.assertEqual(self.call('/api/session', seat=seat)[0]['version'], 2)
        self.assertEqual(pool.sweep()['used'], 0)
        self.call('/api/activity', 204, seat, {})
        self.assertEqual(pool.sweep()['counts']['resumed'], 1)
        self.assertEqual(self.call('/api/state', seat=seat)[0]['state'], saved)
        self.assertEqual(self.join('/game', seat), seat)
        self.assertEqual(pool.sweep()['used'], 1)

    def test_reads_and_failed_work_do_not_keep_seats(self):
        pool = self.watch_pool(1)
        seat = self.join()
        for self.now in (60, 120, 179):
            self.call('/api/state', seat=seat)
            self.call('/api/state?since=1', 204, seat)
            self.call('/api/clearance', seat=seat, data=dict(version=1, action=dict(azimuth_deg=90)))
            self.call('/api/reset', 409, seat, dict(version=999))
        self.assertEqual(pool.sweep()['free'], 0)
        self.now = 180
        self.assertEqual(pool.sweep()['counts']['idle'], 1)
        self.call('/api/state?since=1', 204, seat)
        self.call('/api/state', seat=seat)
        self.assertEqual(pool.sweep()['cached'], 1)
        self.now = 3599
        self.call('/api/state', seat=seat)
        self.now = 3600
        self.assertEqual(pool.sweep()['cached'], 0)
        self.assertEqual(pool.sweep()['counts']['expired'], 1)
        self.call('/api/activity', 410, seat, {})

    def test_pressure_replaces_only_oldest_idle_after_admission(self):
        pool = self.watch_pool(3)
        a = self.join()
        self.now = 25
        b, c = self.join(), self.join()
        self.now = 87
        self.call('/api/activity', 204, c, {})
        self.call('/studio', 503)
        self.now = 115
        self.assertEqual(pool.sweep()['free'], 2)
        pool.admissions.tokens, pool.admissions.at = 0, self.now
        self.call('/studio', 429)
        self.assertEqual(pool.sweep()['cached'], 2)
        self.now += 1
        d = self.join()
        self.call('/api/activity', 410, a, {})
        self.call('/api/state', 410, a)
        self.call('/api/state', 410, (d[0], a[1]))
        self.assertIsNotNone(self.call('/api/session', seat=b)[0])
        self.assertEqual(self.join('/game', b), b)
        self.assertEqual(self.join('/game', c), c)
        view = pool.sweep()
        self.assertEqual(view['counts']['reused'], 1)
        self.assertEqual(view['counts']['full'], 1)
        self.assertEqual([r['slot'] for r in view['tables']], [1, 2, 3])
        self.assertEqual(len(pool.seats), 3)

    def test_sweeper_protects_busy_game_and_live_activity(self):
        pool = self.watch_pool(1)
        seat = self.join()
        for self.now in (80, 160, 240):
            self.call('/api/activity', 204, seat, {})
        self.assertEqual(pool.sweep()['counts']['absent'], 0)
        with pool.lease(seat[0].split('=')[1], seat[1], 'step', True):
            self.now += 4000
            self.assertTrue(pool.sweep()['tables'][0]['busy'])
            self.call('/studio', 503)
        self.assertEqual(pool.sweep()['tables'][0]['quiet'], 0)
        self.call('/api/state', seat=seat)

    def test_local_feed_retries_busy_destination_without_truncating_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            watch = TableWatch(self.watch_pool(), 8791, directory=Path(tmp))
            dest = Path(tmp) / 'tables-8791.js'
            dest.write_text('old', encoding='utf8')
            replace = Path.replace
            def busy_once(src, target):
                self.assertEqual(target.read_text(encoding='utf8'), 'old')
                if attempt.call_count == 1:
                    raise PermissionError('snapshot open')
                return replace(src, target)
            with patch.object(Path, 'replace', autospec=True, side_effect=busy_once) as attempt:
                watch._write(dest.name, 'new')
            self.assertEqual(attempt.call_count, 2)
            self.assertEqual(dest.read_text(encoding='utf8'), 'new')
            with patch.object(Path, 'replace', side_effect=PermissionError) as denied:
                with self.assertRaises(PermissionError):
                    watch._write(dest.name, 'denied')
            self.assertEqual(denied.call_count, 4)
            self.assertEqual(dest.read_text(encoding='utf8'), 'new')

    def test_local_feed_sweeps_with_no_requests_and_contains_no_identifiers(self):
        pool = self.watch_pool()
        seat = self.join()
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            tick = Event()
            class Watch(TableWatch):
                def publish(inner, **options):
                    super().publish(**options)
                    if self.now >= 90:
                        tick.set()
            def read():
                data = (folder/'tables-8791.js').read_text(encoding='utf8')
                for value in (seat[0].split('=')[1], seat[1], '127.0.0.1', 'balls', 'scores'):
                    self.assertNotIn(value, data)
                return json.loads(data.removeprefix('window.tableSnapshot(').removesuffix(');\n'))
            with Watch(pool, 8791, directory=folder, interval=0.04) as watch:
                self.assertEqual(read()['used'], 1)
                self.now = 91
                self.assertTrue(tick.wait(3))
                self.assertEqual(read()['free'], 2)
            self.assertFalse(watch.worker.is_alive())
            self.assertFalse(read()['running'])
            self.call('/api/activity', 204, seat, {})
            self.now = 200
            with self.assertLogs(level='ERROR'):
                TableWatch(pool, 8791, directory=folder/'latest.js').publish()
            self.assertEqual(pool.counts['absent'], 2)

    def test_busy_table_is_never_recycled(self):
        a = self.join()
        with self.app.rooms.lease(a[0].split('=')[1], a[1], 'step', True):
            self.now = 75
            self.join()
            self.assertEqual(self.join('/studio', a), a)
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
        _, headers = self.call('/studio', HTTP_HOST='play.example.org', HTTP_X_REAL_IP='203.0.113.3')
        self.assertIn('__Host-',headers['Set-Cookie'])
        self.assertIn('Secure',headers['Set-Cookie'])

    def test_tunnel_only_accepts_the_configured_local_gateway(self):
        with self.assertRaises(ValueError):
            site_for(8791, cloudflare=True)
        with self.assertRaises(ValueError):
            site_for(8791, lan='192.168.5.23', cloudflare=True)
        self.app.site = site_for(8791, origin='https://play.example.org', cloudflare=True)
        self.assertEqual(self.app.site.bind, '127.0.0.1')
        headers = {'HTTP_HOST': 'play.example.org', 'HTTP_CF_CONNECTING_IP': '2001:db8::2',
                   'HTTP_X_REAL_IP': '203.0.113.10', 'HTTP_X_FORWARDED_FOR': '203.0.113.11',
                   'HTTP_X_FORWARDED_PROTO': 'https', 'wsgi.url_scheme': 'https'}
        for bad in ({'HTTP_HOST': 'other.example.org'}, {'REMOTE_ADDR': '198.51.100.10'},
                    {'HTTP_CF_CONNECTING_IP': ''}, {'HTTP_CF_CONNECTING_IP': 'fe80::1%3'},
                    {'HTTP_CF_CONNECTING_IP': 'bad'}, {'HTTP_X_FORWARDED_PROTO': ''},
                    {'wsgi.url_scheme': 'http'}, {'HTTP_ORIGIN': 'https://other.example.org'}):
            self.call('/studio', 403, **(headers | bad))
        self.assertFalse(self.app.rooms.seats)
        _, fields = self.call('/studio', **headers)
        self.assertEqual(list(self.app.rooms.sources), ['2001:db8::2'])
        self.assertIn('__Host-DeepSnooker=', fields['Set-Cookie'])
        self.assertIn('Secure', fields['Set-Cookie'])

    def test_tunnel_http_redirect_never_opens_a_table_or_forwards_a_write(self):
        self.app.site = site_for(8791, origin='https://play.example.org', cloudflare=True)
        http = dict(HTTP_HOST='play.example.org', HTTP_CF_CONNECTING_IP='203.0.113.1',
                    HTTP_X_FORWARDED_PROTO='http')
        for method, path in (('GET', '/studio'), ('HEAD', '//other.example.org/foo bar')):
            _, fields = self.call(path, 308, REQUEST_METHOD=method, **http)
            self.assertEqual(fields['Location'], 'https://play.example.org/' +
                             path.lstrip('/').replace(' ', '%20'))
            self.assertIn('no-store', fields['Cache-Control'])
        self.call('/api/enter', 403, data={}, HTTP_ORIGIN=self.app.site.origin, **http)
        self.assertFalse(self.app.rooms.seats)

    def test_cache_only_static_files(self):
        _, headers = self.call('/room.js', HTTP_ACCEPT_ENCODING='gzip')
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        etag = headers['ETag']
        self.call('/room.js', 304, HTTP_IF_NONE_MATCH=etag)
        _, nozip = self.call('/room.js', HTTP_ACCEPT_ENCODING='gzip;q=0')
        self.assertNotIn('Content-Encoding', nozip)
        _, fresh = self.call('/studio', HTTP_IF_NONE_MATCH=etag)
        self.assertIn('Set-Cookie', fresh)
        self.assertNotIn('ETag', fresh)

    def test_versioned_static_graph(self):
        home, _ = self.call('/')
        prefix = re.search(rb'srcset="(/static/[0-9a-f]{24})/home/arena-1920.webp"', home)[1].decode()
        self.assertNotEqual(version_static({'/a': ('text/javascript', b'a')}),
                            version_static({'/a': ('text/javascript', b'b')}))
        seat = self.join()
        page, _ = self.call('/game', seat=seat)
        self.assertIn(b'<meta name="table"', page)
        self.assertIn(b'rel="modulepreload"', page)
        for path in ('/play/tutorial.js','/play/tutorial.css','/play/lesson-data.js','/play/coach.js',
                     '/home/arena-1920.webp', '/play/game.js', '/play/play.css', '/vendor/three.js',
                     '/play/table.wav', '/table-use.js'):
            raw, fields = self.call(prefix + path, seat=seat, HTTP_ACCEPT_ENCODING='gzip')
            self.assertIn('immutable', fields['Cache-Control'])
            self.assertNotIn('Set-Cookie', fields)
            plain, legacy = self.call(path)
            self.assertEqual(raw, plain)
            self.assertNotIn('immutable', legacy['Cache-Control'])
        for path in ('/game', '/studio', '/practice', '/tutorial', '/api/state', '/api/table', '/runs/latest.js'):
            _, fields = self.call(prefix + path, 404, seat=seat)
            self.assertIn('no-store', fields['Cache-Control'])
        self.call('/static/wrong/play/play.js', 404)

    def test_analysis_and_flat_load_matching_assets(self):
        seat = self.join('/studio')
        for path in ('/studio', '/flat'):
            html, _ = self.call(path, seat=seat)
            files = re.findall(rb'(?:src|href)="(/[^"]+\.(?:css|js))"', html)
            self.assertTrue(files, path)
            versions = {re.fullmatch(rb'(/static/[a-f0-9]{24})/.+', name)[1] for name in files}
            self.assertEqual(len(versions), 1)
            prefix = versions.pop()
            self.assertIn(prefix + b'/pivot.js', files)
            self.assertIn(prefix + b'/pivot.css', files)
            self.assertIn(prefix + (b'/main.js' if path == '/studio' else b'/room.js'), files)
            for name in files:
                _, headers = self.call(name.decode())
                self.assertIn('immutable', headers['Cache-Control'])
            for parent, deps in {
                '/main.js': ('/client.js','/desk.js','/room.js','/director.js'),
                '/room.js': ('/play/music.js','/play/sound.js'),
                '/hand.js': ('/vendor/open-palm.glb',),
                '/soundtrack.js': ('/play/table.wav',),
            }.items():
                raw, _ = self.call(prefix.decode() + parent)
                for dep in deps:
                    self.assertIn(prefix + dep.encode(), raw, parent)
                    self.call(prefix.decode() + dep)
                self.assertNotIn(prefix + b'/api/', raw)
                if parent == '/main.js':
                    self.assertIn(b"fetch('/api/table')", raw)

    def test_local_prediction_assets(self):
        prefix = next(url.split('/play/')[0] for url in self.app.assets
                      if url.startswith('/static/') and url.endswith('/play/lite.wasm'))
        binary, fields = self.call(prefix+'/play/lite.wasm', HTTP_ACCEPT_ENCODING='gzip')
        self.assertEqual(binary[:4], b'\x00asm')
        self.assertEqual(fields['Content-Type'], 'application/wasm')
        _, fields = self.call(prefix+'/play/predict-worker.js')
        self.assertIn("'wasm-unsafe-eval'", fields['Content-Security-Policy'])
        self.assertNotIn("'unsafe-eval'", fields['Content-Security-Policy'])
        seat = self.join()
        for path in ('/game', prefix+'/play/play.js'):
            self.assertNotIn('unsafe-eval', self.call(path, seat=seat)[1]['Content-Security-Policy'])
        self.call('/lite/lite.c', 404)

    def test_assets(self):
        for resource in ('/vendor/three.js','/client.js','/board.js','/room.js','/desk.js','/api/table',
                         '/play/review.css','/play/review.js','/play/sound.js',
                         '/play/play.css','/play/controls.css','/play/stroke.js','/play/view.js',
                         '/play/play.js','/play/tools.js','/play/views.js','/play/camera.js',
                         '/play/spatial.js','/play/input.js','/play/guides.js','/scene.js',
                         '/theatre.js','/hall.js','/vendor/open-palm.glb'):
            data, headers = self.call(resource, HTTP_ACCEPT_ENCODING='gzip')
            self.assertNotIn('Set-Cookie', headers)
            self.assertTrue(data)
        bank, headers = self.call('/play/table.wav', HTTP_ACCEPT_ENCODING='gzip')
        self.assertEqual(headers['Content-Type'], 'audio/wav')
        self.assertNotIn('Set-Cookie', headers)
        import wave
        with wave.open(BytesIO(bank)) as wav:
            self.assertEqual((wav.getnchannels(), wav.getframerate(), wav.getsampwidth()), (1, 48000, 2))
            self.assertEqual(wav.getnframes(), 8 * 48000)
            for start in [n * 9600 for n in range(27)] + [259200, 345600]:
                wav.setpos(start)
                self.assertTrue(any(wav.readframes(960)))
        self.assertEqual(self.call('/healthz')[0]['studio'], STUDIO)
        self.assertFalse(self.app.rooms.seats)


if __name__ == '__main__':
    from waitress import serve
    unittest.main(verbosity=2)
