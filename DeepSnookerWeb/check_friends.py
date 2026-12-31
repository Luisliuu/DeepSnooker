"""Friend rooms over the real WSGI routes, using an adjustable monotonic clock."""
import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path
from queue import Queue
import sys
import unittest
from threading import Condition, Event, Thread
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import check_web
import friends


@contextmanager
def paused_request(app, command, wait=3):
    """Pause an actual WSGI dispatch, and observe exactly when a waiter sleeps."""
    entered, release, waiting = Event(), Event(), Queue()
    dispatch = app._dispatch

    def pause(match, game, who, cmd, *args):
        if cmd == command and not entered.is_set():
            entered.set()
            if not release.wait(8):
                raise AssertionError('test dispatch was never released')
        return dispatch(match, game, who, cmd, *args)

    class Ticket(Condition):
        def wait(self, timeout=None):
            waiting.put(True)
            return super().wait(timeout)

    with patch.object(app, '_dispatch', pause), patch.object(friends, 'Condition', Ticket), \
            patch.object(friends, 'TURN_WAIT', wait), ThreadPoolExecutor(max_workers=5) as workers:
        def submit(call, *args):
            signal = entered if not entered.is_set() else None
            future = workers.submit(call, *args)
            if signal:
                if not signal.wait(3):
                    raise AssertionError('request did not reach dispatch')
            else:
                waiting.get(timeout=3)
            return future
        try:
            yield submit, release
        finally:
            release.set()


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

    def pair(self, guide='simple', **options):
        host, room = self.enter(guide=guide, **options)
        guest, info = self.enter('join', code=room['code'])
        self.assertNotEqual(guest, host)
        self.assertFalse(info['host'])
        args = dict(version=room['version'])
        self.assertEqual(self.request('ready', guest, args)['friend']['phase'], 'waiting')
        start = self.request('ready', host, args)['friend']
        self.assertEqual(start['phase'], 'playing')
        self.assertEqual(start['me'] + self.request('status', guest)['friend']['me'], 1)
        return (guest, host) if start['me'] else (host, guest)

    def test_public_lobby_visibility_and_revalidation(self):
        self.request('create', data={'listed': 1}, expected=400)
        private, secret = self.enter(watch=True)
        self.assertEqual(self.request('lobby'), dict(free=3,capacity=4,tables=[]))
        host, info = self.enter(listed=True, guide='off', seconds=30, watch=True)
        row, = self.request('lobby')['tables']
        token = row['listing']
        self.assertEqual(row, dict(listing=token,guide='off',seconds=30,ready=False))
        self.assertNotIn(token, (info['code'],info['watch'],secret['code'],host[1]))
        self.request('join', data=dict(listing=token,code=secret['code']), expected=400)
        self.request('watch', data=dict(listing=token), expected=400)
        self.web.now = 13
        self.assertFalse(self.request('lobby')['tables'])
        self.request('join', data=dict(listing=token),expected=409)
        self.request('status', host)
        guest, second = self.enter('join', listing=token)
        self.assertEqual(info['code'], second['code'])
        self.assertFalse(self.request('lobby')['tables'])
        self.request('join', data=dict(listing=token), expected=409)
        self.request('leave',guest,dict(version=info['version']))
        self.assertEqual(self.request('lobby')['tables'],[row])
        self.web.now = 46
        self.assertEqual(self.request('lobby'),dict(free=4,capacity=4,tables=[]))

    def test_public_reactions_are_fixed_ephemeral_and_players_only(self):
        a, b = self.pair(listed=True, watch=True)
        info = self.request('status', a)['friend']
        self.assertNotIn('host', info)  # no free-text chat claim for the old gateway
        self.assertIn(info['role'], ('owner','guest'))
        self.assertIn(b'data-friend="public"', self.web.call('/duel', seat=a)[0])
        visitor, _ = self.enter('watch', code=info['watch'])
        send = dict(frame=info['frame'], signal='nice')
        self.request('reaction', visitor, send, 403)
        for bad in (dict(send,text='hi'), dict(send,signal='hi'), dict(send,signal=[]),
                    dict(send,frame=0),dict(send,frame=True),{}):
            self.request('reaction', a, bad, 400)
        path = 'state?since=%s&peer=online00.1.' % info['version']
        self.request(path+'0&cue=0', b, expected=204)
        self.request('reaction', a, send, 204)
        self.request('reaction', a, send, 429)
        update = self.request(path+'0&cue=0', b)
        self.assertEqual(set(update), {'friend'})
        self.assertEqual(update['friend']['signal'], 'nice')
        self.assertEqual(update['friend']['signal_id'], 1)
        self.assertNotIn('signal', self.request('state', visitor)['friend'])
        self.request(path+'1&cue=0', b, expected=204)
        self.web.now += 6
        self.assertNotIn('signal', self.request('state', b)['friend'])
        self.request('reaction', a, dict(send,signal='thumb'), 204)
        self.assertEqual(self.request(path+'1&cue=0', b)['friend']['signal_id'], 2)
        private, _ = self.pair()
        self.request('reaction', private, send, 403)
        self.assertIsInstance(self.request('status', private)['friend']['host'], bool)

    def test_two_users_racing_for_last_public_seat(self):
        self.rooms.capacity=1
        self.enter(listed=True)
        snap = self.request('lobby')
        self.assertEqual(snap['free'],0)
        def join(i):
            try:
                self.web.app.friends.enter('join',None,str(i),{'listing':snap['tables'][0]['listing']})
                return 200
            except friends.Reject as error:
                return error.status
        with ThreadPoolExecutor(max_workers=8) as workers:
            self.assertEqual(sorted(workers.map(join,range(8))),[200]+[409]*7)
        self.assertFalse(self.request('lobby')['tables'])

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
        self.assertTrue(hit['state']['pending']['miss'])
        for value in (False, True):
            self.request('decision', b, dict(version=v+2,decision='miss',value=value), 400)
        self.assertEqual(self.request('state', b)['state'],hit['state'])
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

    def test_motion_is_transient_and_bound_to_both_turn_and_position(self):
        a, b = self.pair(watch=True)
        info = self.request('status', a)['friend']
        spectator, _ = self.enter('watch', code=info['watch'])
        version = info['version']
        before = self.request('state', a)
        frame = dict(version=version, seq=7, cue=[359.9, 2, -3, 12, 45])
        self.request('aim', b, frame, 403)
        for cue in ([], [float('nan'),0,0,0,0], [1,11,12,0,0], [1,0,0,100,0],
                    [0,0,0,0,-1], [False,0,0,0,0]):
            self.request('aim', a, dict(frame, cue=cue), 400)
        self.request('aim', a, frame, 204)
        self.request('aim', a, dict(frame, seq=5, cue=[0]*5), 204)
        path = 'state?since=%d&peer=online00.1&cue=' % version
        for client in (b, spectator):
            self.assertEqual(self.request(path+'0', client), dict(motion=[7,frame['cue']]))
            self.request(path+'7', client, expected=204)
        self.assertEqual(before['state'], self.request('state', a)['state'])
        self.request('decision', a, dict(version=version, decision='place', position=[.709,.58]))
        self.request('aim', a, frame, 409)
        self.assertNotIn('motion', self.request('state', b))
        hit = self.request('step', a, dict(version=version+1, pull=14, action=dict(azimuth_deg=90, drive=.1)))
        self.assertEqual(hit['action']['azimuth_deg'], 90)
        self.assertEqual(self.request('state', spectator)['last']['pull'], 14)
        self.request('aim', b, dict(frame, version=version+2), 403)

    def test_spectators_cannot_play_or_keep_a_room_alive(self):
        a, b = self.pair(watch=True)
        info = self.request('status', a)['friend']
        self.assertNotEqual(info['code'], info['watch'])
        self.request('watch', data={'code':info['code']}, expected=404)
        self.request('join', data={'code':info['watch']}, expected=404)
        visitor, view = self.enter('watch', code=info['watch'])
        self.assertTrue(view['viewer'])
        self.assertEqual(view['me'], -1)
        self.assertEqual(view['code'], info['watch'])
        self.assertIn(b'data-friend="watch"', self.web.call('/duel', seat=visitor)[0])
        self.assertEqual(self.rooms.sweep()['used'], 1)
        self.assertEqual(self.request('status', b)['friend']['viewers'], 1)
        for cmd in ('activity','aim','step','decision','concede','again','ready','preview','clearance'):
            self.request(cmd, visitor, dict(version=info['version']), 403)
        self.request('leave', visitor, {})
        self.request('state', visitor, expected=410)
        self.assertEqual(self.request('status', b)['friend']['viewers'], 0)
        visitor, _ = self.enter('watch', code=info['watch'])
        self.web.now = 22
        self.request('state', visitor)
        self.web.now = 31
        self.request('state', visitor, expected=410)
        self.assertEqual(self.rooms.sweep()['used'], 0)

    def test_viewer_limit_and_expiration(self):
        a, b = self.pair(watch=True)
        watch = self.request('status', a)['friend']['watch']
        self.rooms.absent = 70
        for i in range(8):
            self.web.now += 3
            self.enter('watch', code=watch)
        self.assertEqual(self.request('status', b)['friend']['viewers'], 8)
        self.request('watch', data={'code':watch}, expected=409)
        self.web.now = 49
        self.assertEqual(self.request('status', a)['friend']['viewers'], 7)
        self.enter('watch', code=watch)
        self.assertEqual(self.rooms.sweep()['used'], 1)

    def test_clock_expiration_is_atomic_and_not_a_stroke(self):
        self.rooms.absent = 90
        self.rooms.inactive = 180
        self.request('create', data=dict(seconds=-1), expected=400)
        a, b = self.pair(seconds=30)
        start = self.request('state', a)
        v = start['state']['version']
        self.web.now = 18
        placed = self.request('decision', a, dict(version=v, decision='place', position=[.709,.58]))
        self.assertEqual(placed['friend']['remainingMs'], start['friend']['remainingMs']-18000)
        self.web.now = start['friend']['remainingMs']/1000
        self.request('step', a, dict(version=v+1,action=dict(azimuth_deg=90,drive=.1)), 409)
        expired = self.request('state', b)
        self.assertEqual(expired['state']['shots'], 0)
        self.assertEqual(expired['state']['scores'], [0,4])
        self.assertEqual(expired['state']['pending']['reason'], '击球超时')
        self.assertEqual(expired['state']['turn'], 1)
        self.assertEqual(expired['state']['balls'], placed['state']['balls'])
        self.assertTrue(expired['state']['in_hand'])
        self.assertIsNone(expired['last'])
        self.assertEqual(self.request('state', a)['state']['version'], v+2)
        self.web.now += 30
        after = self.request('state', b)
        self.assertIsNone(after['state']['pending'])
        self.assertEqual(after['state']['scores'], [0,4])
        self.assertEqual(after['friend']['remainingMs'], 30000)

    def test_shot_animation_does_not_consume_the_next_clock(self):
        a, b = self.pair(seconds=60)
        v = self.request('state', a)['state']['version']
        hit = self.request('step', a, dict(version=v,action=dict(azimuth_deg=90, drive=.1)))
        self.assertGreaterEqual(hit['friend']['remainingMs'], 60000+hit['duration'])
        self.web.now = 3
        self.assertEqual(self.request('state', b)['friend']['remainingMs'], hit['friend']['remainingMs']-3000)
        decision = self.request('decision', b, dict(version=v+1, decision='accept'))
        self.assertEqual(decision['friend']['remainingMs'], 60000)

    def test_snapshot_and_two_identical_writes_commit_once(self):
        a, b = self.pair()
        v = self.request('state', a)['state']['version']
        self.request('decision', a, dict(version=v, decision='place', position=[.709,.58]))
        shot = dict(version=v+1, action=dict(azimuth_deg=90, drive=.1))
        with paused_request(self.web.app.friends, 'state') as (submit, release):
            reading = submit(self.request, 'state', b)
            first = submit(self.request, 'step', a, shot)
            duplicate = submit(self.request, 'step', a, shot, 409)
            status = submit(self.request, 'status', b)
            self.request('step', a, shot, 503)  # bounded queue
            self.web.now += 1
            seat = next(iter(self.rooms.seats.values()))
            self.request('activity', a, {'invalid':True}, 400)
            self.assertLess(seat.touched, self.web.now)
            self.request('activity', a, {}, 204)
            self.assertEqual(seat.touched, self.web.now)
            self.assertEqual(len(seat.friend.waiters), 3)
            self.request('state?since=%d' % v, b, expected=204)
            self.assertTrue(self.request('aim', a, dict(version=v+1))['busy'])
            # Waiting must not hold the registry lock or block another table.
            other, _ = self.enter()
            self.assertEqual(self.request('status', other)['friend']['phase'], 'waiting')
            release.set()
            self.assertEqual(reading.result()['state']['shots'], 0)
            self.assertEqual(first.result()['state']['shots'], 1)
            duplicate.result()
            self.assertEqual(status.result()['friend']['version'], v+2)
        self.assertEqual(self.request('state', b)['state']['shots'], 1)

    def test_wait_timeout_does_not_submit_a_late_shot(self):
        a, b = self.pair()
        v = self.request('state', a)['state']['version']
        with paused_request(self.web.app.friends, 'state', wait=.03) as (submit, release):
            reading = submit(self.request, 'state', b)
            denied = submit(self.request, 'step', a, dict(version=v), 503)
            self.assertIn('本桌', denied.result()['error'])
            release.set()
            reading.result()
        seat = next(iter(self.rooms.seats.values()))
        self.assertFalse(seat.friend.waiters)
        self.assertEqual(seat.users, 0)
        self.assertEqual(self.request('state', a)['state']['version'], v)

    def test_recheck_membership_after_room_closed(self):
        host, room = self.enter()
        with paused_request(self.web.app.friends, 'status') as (submit, release):
            read = submit(self.request, 'status', host)
            leave = submit(self.request, 'leave', host, dict(version=room['version']))
            stale = submit(self.request, 'ready', host, dict(version=room['version']), 410)
            release.set()
            read.result()
            leave.result()
            stale.result()
        self.assertFalse(self.rooms.seats)

    def test_join_waits_for_lobby_read(self):
        host, room = self.enter()
        with paused_request(self.web.app.friends, 'status') as (submit, release):
            read = submit(self.request, 'status', host)
            guest = submit(lambda: self.enter('join', code=room['code']))
            release.set()
            self.assertEqual(read.result()['friend']['peer'], 'empty')
            self.assertFalse(guest.result()[1]['host'])
        self.assertEqual(self.request('status', host)['friend']['peer'], 'online')

    def test_waiting_action_cannot_beat_the_deadline(self):
        self.rooms.absent = 120
        a, b = self.pair(seconds=30)
        snap = self.request('state', a)
        v = snap['state']['version']
        with paused_request(self.web.app.friends, 'state') as (submit, release):
            read = submit(self.request, 'state', b)
            late = submit(self.request, 'step', a, dict(version=v), 409)
            self.web.now = snap['friend']['remainingMs']/1000
            release.set()
            read.result()
            late.result()
        state = self.request('state', b)['state']
        self.assertEqual((state['shots'],state['scores']), (0,[0,4]))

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
