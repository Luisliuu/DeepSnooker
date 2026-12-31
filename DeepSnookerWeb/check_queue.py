import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from concurrent.futures import ThreadPoolExecutor
import check_web


class QueueTest(unittest.TestCase):
    def setUp(self):
        self.web = check_web.WebTest()
        self.web.setUp()
        self.addCleanup(self.web.doCleanups)
        self.rooms = self.web.app.rooms
        self.cookies = {}

    def q(self, person, action='poll', offer='', status=200, owner=None):
        reply, headers = self.web.call('/api/friend/queue', status, self.cookies.get(person),
                                       dict(tab=person*32, action=action, offer=offer),
                                       HTTP_X_DS_PLAYER=owner or person)
        if 'Set-Cookie' in headers:
            self.cookies[person] = (headers['Set-Cookie'].split(';')[0], '')
        return reply

    def test_park_is_conditional_and_resumable(self):
        client = self.web.join()
        original = self.web.call('/api/session',seat=client)[0]
        self.web.call('/api/park',409,client,dict(version=original['version']+1))
        self.web.call('/api/park',410,(client[0],'wrong'),dict(version=original['version']))
        seat, = self.rooms.seats.values()
        self.assertTrue(seat.slot)
        self.web.call('/api/park',204,client,dict(version=original['version']))
        self.assertFalse(seat.slot)
        self.web.call('/api/enter',200,client,{})
        self.assertTrue(seat.slot)
        self.assertEqual(original,self.web.call('/api/session',seat=client)[0])

    def pair(self):
        self.assertEqual(self.q('a', 'start')['phase'], 'waiting')
        offer = self.q('b', 'start')['offer']
        self.assertEqual(self.q('a')['offer'], offer)
        self.assertFalse(self.rooms.seats)
        self.assertEqual(self.web.call('/api/friend/lobby?counts=1')[0]['waiting'], 2)
        return offer

    def test_confirmation_race(self):
        offer = self.pair()
        self.q('a','confirm',offer)
        self.web.now += 5
        self.q('b','confirm',offer)
        self.q('a','confirm','expired')
        self.assertFalse(self.rooms.seats)
        with ThreadPoolExecutor(max_workers=2) as workers:
            list(workers.map(lambda p: self.q(p,'confirm',offer), 'ab'))
        self.assertEqual(len(self.rooms.seats), 1)
        self.assertEqual(self.report()['days'][0][1:], (1, 10000))
        for p in 'ab':
            self.assertEqual(self.q(p)['phase'], 'playing')
            friend = self.web.call('/api/friend/status', seat=self.cookies[p])[0]['friend']
            self.assertTrue(friend['listed'])
            self.assertEqual(friend['phase'], 'playing')
        self.assertEqual(self.web.call('/api/friend/lobby?counts=1')[0]['waiting'], 0)

    def report(self):
        return self.rooms.sweep()['matchmaking']

    def test_waiting_and_weighted_times(self):
        self.q('a','start')
        self.web.now = 8
        self.q('a')
        self.q('b','start')
        self.web.now = 10
        r = self.report()
        self.assertEqual((r['queued'],r['confirming'],r['longest_ms'],r['waiting_ms']), (2,2,10000,12000))
        self.assertEqual(r['days'], [])
        self.q('b','cancel')
        self.assertEqual(self.report()['confirming'],0)
        self.q('a')
        offer = self.q('c','start')['offer']
        self.web.now = 15
        self.q('a','confirm',offer)
        self.q('c','confirm',offer)
        r = self.report()
        self.assertEqual(r['days'], [(r['day'],1,20000)])
        self.assertEqual((r['queued'],r['longest_ms'],r['waiting_ms']), (0,0,0))
        self.assertNotIn('matchmaking',self.web.call('/api/friend/lobby?counts=1')[0])

    def test_stale_queue_without_client_traffic(self):
        self.q('a','start')
        self.web.now = 18
        self.assertEqual(self.report()['queued'],0)
        self.assertFalse(self.report()['days'])

    def test_local_totals_restart_and_period_limit(self):
        import sqlite3
        from contextlib import closing
        from round_store import init_matches, add_match
        api = self.web.app.friends
        day = self.report()['day']
        with TemporaryDirectory() as tmp:
            file = Path(tmp)/'totals.sqlite3'
            with closing(sqlite3.connect(file)) as db:
                init_matches(db)
                api.stats_db = db
                add_match(db,day-30,60000)
                offer = self.pair()
                self.web.now = 6
                self.q('a','confirm',offer)
                self.q('b','confirm',offer)
            with closing(sqlite3.connect(file)) as db:
                api.stats_db = db
                self.assertEqual(self.report()['days'],[(day,1,12000)])
                self.assertEqual(db.execute('SELECT * FROM match_days').fetchall(),[(day,1,12000)])

    def test_only_active_queue_during_version_overlap(self):
        from types import SimpleNamespace
        from threading import RLock
        import rollout
        def worker(build,queued):
            def sweep(*args, **kwargs):
                return dict(cached=0,tables=[],events=[],counts={},
                            matchmaking=dict(queued=queued,days=[[20000,7,99000]]))
            return SimpleNamespace(build=build,call=sweep,meta={'pid':1},inflight=0)
        g=SimpleNamespace(workers={'new':worker('new',2),'old':worker('old',0)},active='new',
                          lock=RLock(),started=0,limit=24,
                          gate=SimpleNamespace(running=0,stats={'peak':0},waiting=[]))
        self.assertEqual(rollout.Gateway._sweep(g)['matchmaking'],
                         dict(queued=2,days=[[20000,7,99000]]))

    def test_failed_start_not_counted(self):
        from rooms import Reject
        offer = self.pair()
        self.web.now = 5
        self.q('a','confirm',offer)
        with patch('friends.Match.start',side_effect=Reject(503,'retry')):
            self.q('b','confirm',offer,status=503)
        self.assertEqual(self.report()['days'],[])
        self.assertEqual(self.report()['queued'],2)
        self.assertFalse(self.rooms.seats)

    def test_rollout_totals_survive_recovery_and_midnight(self):
        from round_store import Ledger
        day = 20500
        self.web.app.friends.wall = lambda: day*86400-28800+self.web.now-2
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/'tables.sqlite3'
            db = self.rooms.ledger = Ledger(path,'alpha','https://test.example.org')
            try:
                offer = self.pair()
                self.assertEqual(self.report()['day'],day-1)
                self.web.now = 6
                self.q('a','confirm',offer)
                self.q('b','confirm',offer)
                self.assertEqual(self.report()['days'],[(day,1,12000)])
            finally:
                db.db.close()
            db = Ledger(path,'alpha','https://test.example.org')
            try:
                self.assertEqual(db.match_days(day+1),[(day,1,12000)])
                self.assertFalse(db.match_days(day+30))
            finally:
                db.db.close()

    def test_expire_and_cancel(self):
        offer = self.pair()
        self.web.now = 6
        self.q('a','confirm',offer)
        self.q('b','cancel')
        self.assertEqual(self.q('a')['phase'], 'waiting')
        self.assertFalse(self.rooms.seats)
        self.q('c','start')
        self.web.now = 19
        self.q('c')
        self.web.now = 25
        self.assertEqual(self.q('c')['phase'], 'waiting')
        self.assertEqual(self.q('a')['phase'], 'idle')

    def test_four_players_no_double_booking(self):
        first = self.pair()
        self.q('c','start')
        second = self.q('d','start')['offer']
        self.assertNotEqual(first,second)
        self.web.now = 6
        for letter in 'acbd':
            self.q(letter,'confirm',first if letter in 'ab' else second)
        self.assertEqual(len(self.rooms.seats),2)
        self.assertEqual(self.report()['days'][0][1:],(2,24000))
        self.q('e','start',status=409,owner='c')
        self.assertEqual(self.web.call('/api/friend/lobby?counts=1')[0]['tables'], [])

    def test_capacity_and_unfinished_turn(self):
        self.rooms.capacity = 1
        seat = self.web.join()
        self.q('a','start')
        self.assertEqual(self.q('b','start')['phase'],'waiting')
        self.web.call('/api/park',204,seat,dict(version=1))
        offer = self.q('b')['offer']
        self.assertTrue(offer)
        for self.web.now in (6,16,26,36,46):
            self.q('a','confirm',offer)
            self.q('b')
        self.web.now = 51
        self.assertEqual(self.q('a')['phase'], 'waiting')
        self.assertEqual(self.q('b')['phase'], 'idle')
        self.assertEqual(len(self.rooms.seats), 1)

    def test_protect_seats(self):
        self.q('a','start')
        self.q('b','start',status=409,owner='a')
        self.web.call('/api/friend/create',409,self.cookies['a'],{})
        self.q('a','cancel')
        _, headers = self.web.call('/api/friend/create',200,self.cookies['a'],{})
        self.cookies['a'] = (headers['Set-Cookie'].split(';')[0], '')
        self.q('a','start',status=409)
        self.assertEqual(len(self.rooms.seats), 1)


if __name__ == '__main__':
    unittest.main()
