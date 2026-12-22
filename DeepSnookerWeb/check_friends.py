"""Friend rooms over the real WSGI routes, using an adjustable monotonic clock."""
import json
from pathlib import Path
import sys
import unittest
from threading import Event, Thread

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_web


class FriendsTest(unittest.TestCase):
    def setUp(self):
        self.web = check_web.WebTest()
        self.web.setUp()
        self.addCleanup(self.web.doCleanups)
        self.rooms = self.web.app.rooms
        self.rooms.absent = 30

    def request(self, cmd, seat=None, data=None, expected=200, **headers):
        return self.web.call('/api/friend/' + cmd, expected, seat, data, **headers)[0]

    def enter(self, cmd='create', **body):
        data, headers = self.web.call('/api/friend/' + cmd, data=body)
        cookie = headers['Set-Cookie']
        self.assertIn('HttpOnly', cookie)
        self.assertIn('SameSite=Lax', cookie)
        return (cookie.split(';')[0], data['nonce']), data['friend']

    def pair(self, guide='simple'):
        host, room = self.enter(guide=guide)
        guest, info = self.enter('join', code=room['code'])
        self.assertNotEqual(guest, host)
        self.assertFalse(info['host'])
        args = dict(version=room['version'])
        self.assertEqual(self.request('ready', guest, args)['friend']['phase'], 'waiting')
        start = self.request('ready', host, args)['friend']
        self.assertEqual(start['phase'], 'playing')
        self.assertEqual(start['me'] + self.request('status', guest)['friend']['me'], 1)
        return (guest, host) if start['me'] else (host, guest)

    def test_invite_is_not_a_seat(self):
        self.web.call('/duel', 303)
        self.request('create', data={'guide':'x'}, expected=400)
        self.request('create', data={}, expected=403, HTTP_ORIGIN='https://other.invalid')
        self.request('join', data={'code':'12345'}, expected=400)
        host, info = self.enter()
        self.assertRegex(info['code'], '^[1-9][0-9]{5}$')
        self.request('create', host, {}, 409)
        self.assertIsNone(self.request('status')['friend'])
        self.request('state', host, expected=409)
        self.web.call('/duel', 303, host)
        guest, other = self.enter('join', code=info['code'])
        self.request('join', data={'code':info['code']}, expected=409)
        self.assertNotIn(host[1], json.dumps(other))
        self.request('ready', (guest[0], host[1]), dict(version=1), 410)
        self.request('leave', guest, dict(version=info['version']))
        self.assertEqual(self.request('status', host)['friend']['peer'], 'empty')
        self.request('state', guest, expected=410)
        replacement, _ = self.enter('join', code=info['code'])
        self.assertNotEqual(guest, replacement)
        self.request('leave', host, dict(version=info['version']))
        self.assertIsNone(self.request('status', host)['friend'])
        self.assertEqual(self.rooms.sweep()['used'], 0)
        self.request('join', data={'code':info['code']}, expected=404)

    def test_roles_ruling_replay_and_no_personal_restore(self):
        a, b = self.pair()
        page = self.web.call('/duel', seat=a)[0]
        self.assertIn(b'data-friend="1"', page)
        self.assertIn(a[1].encode(), page)
        self.assertNotIn(b[1].encode(), page)
        self.assertNotIn(b'ROOM_NONCE', page)
        self.assertIsNone(self.web.call('/api/session', seat=a)[0])
        self.assertEqual(self.rooms.sweep()['used'], 1)
        opening = self.request('state', a)
        self.assertTrue(opening['state']['in_hand'])
        v = opening['state']['version']
        self.request('state?since=%d&peer=online00' % v, a, expected=204)
        for cmd in ('step','decision','clearance','preview','reset','restore','cpu','undo','level'):
            self.request(cmd, b, dict(version=v), 403)
        self.request('preview', a, dict(version=v), 403)
        for cmd in ('undo', 'reset', 'restore'):
            self.request(cmd, a, dict(version=v), 403)
        self.request('leave', a, dict(version=v), 409)
        self.request('decision', a, dict(version=v, decision='place', position=[1.5,1.8]), 400)
        self.request('decision', a, dict(version=v, decision='place', position=[.709,.58]))
        self.assertEqual(self.request('state', b)['state']['balls']['cue'], [.709,.58])
        args = dict(version=v+1, action=dict(azimuth_deg=90, drive=.1), noise=70, cpu=1, player=1)
        hit = self.request('step', a, args, HTTP_X_DEEPSNOOKER_SAVE='1')
        self.assertNotIn('checkpoint', hit)
        self.assertTrue(hit['state']['pending'])
        self.assertEqual(hit['state']['turn'], 1)
        self.assertGreaterEqual(hit['state']['scores'][1], 4)
        self.request('step', a, args, 409)
        self.request('step', b, dict(args, version=v+2), 409)
        self.request('decision', a, dict(version=v+2,decision='accept'), 403)
        latest = self.request('decision', b, dict(version=v+2,decision='play_again'))
        self.assertEqual(latest['state']['turn'], 0)
        snap = self.request('state?since=%d' % v, a)
        self.assertEqual(snap['last']['paths'], hit['paths'])
        self.assertNotIn('friend', snap['last'])
        self.assertEqual(snap['state']['version'], v+3)
        self.assertEqual(self.rooms.sweep()['tables'][0]['shots'], 1)
        self.assertEqual(self.request('state', b)['state'], snap['state'])

    def test_finish_and_two_sided_rematch(self):
        a, b = self.pair('full')
        v = self.request('state', a)['state']['version']
        self.request('preview', a, dict(version=v, action=dict(azimuth_deg=90, drive=.1)))
        end = self.request('concede', b, dict(version=v))
        self.assertEqual(end['state']['winner'], 0)
        self.assertTrue(end['state']['done'])
        self.request('again', a, dict(version=v), 409)
        for _ in range(2):
            waiting = self.request('again', a, dict(version=v+1))['friend']
            self.assertEqual(waiting['phase'], 'finished')
        self.assertTrue(self.request('state?since=%d&peer=online00' % (v+1), b)['friend']['peerReady'])
        self.request('again', b, dict(version=v+1))
        snap = self.request('state', a)
        self.assertEqual(snap['friend']['frame'], 2)
        self.assertIsNone(snap['last'])
        self.assertFalse(snap['state']['done'])
        self.assertEqual(snap['state']['version'], v+2)
        self.request('concede', b, dict(version=v+1), 409)
        self.request('concede', a, dict(version=v+2))
        self.request('leave', a, dict(version=v+3))
        self.request('again', b, dict(version=v+3), 409)
        self.request('leave', b, dict(version=v+3))
        self.assertEqual(self.rooms.sweep()['used'], 0)

    def test_capacity_expiry_and_personal_isolation(self):
        self.rooms.capacity = 2
        solo = self.web.join()
        self.web.call('/api/reset', seat=solo, data=dict(version=1, mode='match', preset='rack'))
        a, b = self.pair()
        self.assertEqual(self.rooms.sweep()['free'], 0)
        self.request('create', data={}, expected=503)
        with_both = (solo[0]+'; '+a[0], a[1])
        self.assertEqual(self.request('state', with_both)['friend']['me'], 0)
        self.web.call('/api/state', 410, with_both)
        self.assertEqual(self.web.call('/api/state', seat=solo)[0]['state']['version'], 2)
        self.web.now = 13
        self.assertEqual(self.request('state', a)['friend']['peer'], 'away')
        self.assertEqual(self.request('status', b)['nonce'], b[1])
        self.assertEqual(self.request('state', a)['friend']['peer'], 'online')
        self.web.now = 32
        self.request('state', a)
        self.web.now = 44
        timeout = self.request('state', a)['state']
        self.assertEqual(timeout['winner'], 0)
        self.assertEqual(timeout['ending'], '掉线超时')
        self.web.now = 61
        self.assertEqual(self.rooms.sweep()['used'], 0)
        self.request('state', b, expected=410)

    def test_busy_shot_locks_one_table(self):
        a, b = self.pair()
        v = self.request('state', a)['state']['version']
        started, resume = Event(), Event()
        table = next(iter(self.rooms.seats.values()))
        def hold():
            with table.game.lock:
                started.set()
                resume.wait(5)
        worker = Thread(target=hold)
        worker.start()
        try:
            self.assertTrue(started.wait(3))
            self.web.call('/duel', seat=b)
            self.request('state?since=%d' % v, b, expected=204)
            self.request('step', a, dict(version=v), 503)
            self.enter()
            self.assertEqual(self.rooms.sweep()['used'], 2)
        finally:
            resume.set()
            worker.join()
        self.assertEqual(self.request('state', a)['state']['version'], v)


if __name__ == '__main__':
    unittest.main(verbosity=2)
