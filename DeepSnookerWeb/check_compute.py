"""Run isolated WSGI contracts with the production scheduler, plus differential tests."""
from pathlib import Path
import os, sys, unittest, random, math, time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from contextlib import contextmanager
from unittest.mock import patch
os.environ['OPENBLAS_NUM_THREADS'] = os.environ['OMP_NUM_THREADS'] = '1'
sys.path.insert(0, str(Path(__file__).resolve().parent))
from web_server import Rooms, encoded
import check_web
from compute import Scheduler
from rooms import Reject
from room_server import Conflict

class ScheduledWeb(check_web.WebTest):
    def setUp(self):
        super().setUp()
        self.app.rooms.scheduler = pool
        # Original test occupies rooms.work to simulate a saturated server.
        # Occupy the production scheduler's real slots in this second run.
        @contextmanager
        def saturated():
            with pool.slot('step'), pool.slot('step'):
                yield
        self.app.rooms.work = saturated()

class Parallel(unittest.TestCase):
    def setUp(self):
        self.new = Rooms()
        self.new.scheduler = pool
        self.old = Rooms()
        self.a = self.new.enter(None,'a')
        self.b = self.new.enter(None,'b')
        self.c = self.old.enter(None,'a')
        self.action = dict(drive=2.6,azimuth_deg=90)
    def same(self, cmd, version, **args):
        data = dict(version=version, **args)
        before = self.old.handle(*self.c,cmd,data,None)
        after = self.new.handle(*self.a,cmd,data,None)
        # Compare bodies, including replay, pocket and undo flags.
        self.assertTrue(encoded(before)==encoded(after), cmd)
        for attr in ('_rng','_lots'):
            self.assertEqual(getattr(self.old.seats[self.c[0]].game.room,attr).getstate(),
                             getattr(self.new.seats[self.a[0]].game.room,attr).getstate())
    def test_reuse(self):
        hits = pool.stats['reused']
        for cmd in ('preview','preview','step'):
            self.same(cmd,1,action=self.action)
        self.assertEqual(pool.stats['reused'],hits+2)
        self.same('state',2)
        self.same('undo',2)
        self.same('redo',3)
        self.same('undo',4)
        self.same('preview',5,action=self.action)
        self.same('step',5,action=self.action,noise=.1)
        self.assertEqual(pool.stats['reused'],hits+2)
        self.same('undo',6)
        self.same('redo',7)
        self.same('state',8)
    def test_inputs(self):
        self.same('preview',1,action=self.action)
        for arg in (dict(strict_clearance=0),dict(noise=False),dict(action=None)):
            req = dict(version=1,action=self.action)
            req.update(arg)
            with self.assertRaises(ValueError):
                self.new.handle(*self.a,'step',req,None)
        self.same('step',1,action=dict(drive=2.2,azimuth_deg=91))
        with self.assertRaises(Conflict):
            self.new.handle(*self.a,'step',dict(version=1,action=self.action),None)
        with self.assertRaises(Reject) as cm:
            self.new.handle(self.b[0],self.a[1],'state',{},None)
        self.assertEqual(cm.exception.status,410)
        self.assertEqual(self.new.handle(*self.b,'state',{},None)['state']['version'],1)
    def test_pressure(self):
        with pool.slot('step'), pool.slot('step'):
            with self.assertRaises(Reject) as cm:
                with pool.slot('preview',budget=.015):
                    self.fail()
            self.assertEqual(cm.exception.status,503)
            self.assertFalse(pool.waiting)
            self.same('clearance',1,action=self.action)
            self.same('reset',1,preset='rack',mode='match',cpu=None)
            self.same('state',2)
        with Scheduler(1,0) as small:
            with small.slot('step'):
                with self.assertRaises(Reject):
                    with small.slot('cpu'):
                        self.fail()
    def test_single_writer(self):
        def hit(_):
            try:
                return self.new.handle(*self.a,'step',dict(version=1,action=self.action),None)['state']['version']
            except (Reject,Conflict):
                return -1
        with ThreadPoolExecutor(2) as ex:
            self.assertEqual(sorted(ex.map(hit,range(2))),[-1,2])
        self.assertEqual(self.new.seats[self.a[0]].game.room.version,2)
    def test_worker_recovery(self):
        with Scheduler(1) as sub:
            self.new.scheduler = sub
            with patch.object(sub.pool,'submit',side_effect=BrokenProcessPool()):
                with self.assertRaises(Reject):
                    self.new.handle(*self.a,'step',dict(version=1,action=self.action),None)
            self.same('state',1)
            self.same('step',1,action=self.action)
    def test_ai(self):
        self.same('reset',1,preset='rack',mode='match',cpu=0,level='club')
        self.same('cpu',2)
        self.same('state',3)
        self.same('undo',3)
        self.same('redo',4)
    def test_physics(self):
        from deepsnooker.physics import contacts, engine
        import numpy as np
        from deepsnooker.physics.contacts import SLIDE, multi, pocket

        def reference(balls, moving, dt):
            # Brute force all pairs, with the original per-pair travel bound.
            bounds = {i: dt*(math.hypot(*balls[i][3:5])+SLIDE*dt) for i in moving}
            pairs = []
            for i in sorted(moving):
                a = balls[i]
                for j, b in enumerate(balls):
                    if i == j or (j < i and j in moving):
                        continue
                    limit = multi.D + bounds[i] + bounds.get(j, 0.) + multi.SKIN
                    if (b[0]-a[0])**2 + (b[1]-a[1])**2 > limit*limit or pocket.through(b):
                        continue
                    if any(a[3:8]) or any(b[3:8]):
                        pairs.append((i, j))
            return pairs

        r=random.Random(309)
        for _ in range(1200):
            n=r.randint(1,22)
            moving=set(r.sample(range(n),r.randint(0,n)))
            balls=[(r.uniform(-.24,.24),r.uniform(-.24,.24),r.choice([0,0,0,-.1]),
                    *([r.uniform(-6,6) for _ in range(6)] if i in moving else [0.]*6)) for i in range(n)]
            dt=r.choice([.00001,.00017,.001])
            self.assertEqual(contacts._candidates(balls,moving,dt),reference(balls,moving,dt))
        for n in (1,4,22):
            frame=[(0.,)*9]*n
            rows=[]
            for tick in range(121):
                frame[0]=tuple(r.random() for _ in range(9))
                rows.append(tuple(frame))
            self.assertEqual(np.asarray(rows).tobytes(),engine._dense_path(rows).tobytes())

class PlanCache(unittest.TestCase):
    def test_worker_releases_cache_on_success_and_conflict(self):
        import compute
        from collections import OrderedDict
        from deepsnooker.environment import room
        state=room.Room('rack',mode='match',cpu=0,level='club')
        with patch.object(compute,'_plans',OrderedDict()) as plans:
            status,_,_=compute._solve(state,[],'cpu',dict(version=state.version+1))
            self.assertEqual(status,'conflict')
            self.assertFalse(hasattr(state,'_plan_cache'))
            self.assertFalse(plans)
            with patch.object(room.sp_player,'plan',wraps=room.sp_player.plan) as planner:
                for _ in range(2):
                    game=room.Room('rack',mode='match',cpu=0,level='club')
                    status,_,result=compute._solve(game,[],'cpu',dict(version=game.version))
                    self.assertEqual(status,'ok')
                    self.assertFalse(hasattr(result,'_plan_cache'))
                self.assertEqual(len(plans),1)
                self.assertEqual(planner.call_count,1)

    def test_reuse_is_exact_and_does_not_share_executions(self):
        from collections import OrderedDict
        from deepsnooker.environment import room
        def game(seed):
            return room.Room('rack',mode='match',cpu=0,level='club',seed=seed)
        cache=OrderedDict()
        first=game(1)
        first._plan_cache=cache
        reference=game(2)
        other=game(2)
        other._plan_cache=cache
        expected=reference.player_step(frames='studio')
        with patch.object(room.sp_player,'plan',wraps=room.sp_player.plan) as planner:
            plan=first.tactics()
            plan.clear()
            self.assertEqual(other.player_step(frames='studio'),expected)
            self.assertEqual(other._rng.getstate(),reference._rng.getstate())
            self.assertEqual(planner.call_count,1)
            first.tactics(seed=8022)
            first.tactics(level='standard')
            first._state['scores']=[1,0]
            first.tactics()
            self.assertEqual(planner.call_count,4)
        with patch.object(room.sp_player,'plan',return_value={}):
            for seed in range(100):
                first.tactics(seed=seed)
        self.assertEqual(len(cache),64)

class PriorityCase(unittest.TestCase):
    def wait_count(self,n):
        # Queue changes only notify the eligible ticket. The test is an observer.
        for _ in range(1000):
            with self.s.cv:
                if len(self.s.waiting)==n:
                    return
            time.sleep(.002)
        self.fail(f'Expected {n} queued jobs, got {len(self.s.waiting)}')
    def setUp(self):
        self.s=Scheduler(1)
        self.addCleanup(self.s.close)
    def test_fifo_and_priority(self):
        order=[]
        def work(i,cmd):
            with self.s.slot(cmd):
                order.append(i)
        with ThreadPoolExecutor(5) as x:
            with self.s.slot('cpu'):
                jobs=[]
                for i,cmd in enumerate(['cpu','step','preview','cpu','step']):
                    jobs.append(x.submit(work,i,cmd))
                    self.wait_count(i+1)
                self.assertEqual(order,[])
            for j in jobs:j.result()
        self.assertEqual(order,[1,4,0,3,2])
        self.assertEqual(self.s.running,0)
    def test_old_ai_turn_is_not_overtaken(self):
        order=[]
        def work(cmd):
            with self.s.slot(cmd):
                order.append(cmd)
        with ThreadPoolExecutor(2) as executor:
            with self.s.slot('step'):
                with patch('compute.monotonic',return_value=time.monotonic()-3):
                    old=executor.submit(work,'cpu')
                    self.wait_count(1)
                later=executor.submit(work,'step')
                self.wait_count(2)
            old.result()
            later.result()
        self.assertEqual(order,['cpu','step'])
    def test_capacity(self):
        s=Scheduler(2)
        self.addCleanup(s.close)
        self.assertEqual((s.workers,s.backlog),(2,30))
        def job(i):
            with s.slot('cpu'):
                return i
        with ThreadPoolExecutor(30) as x:
            with s.slot('step'),s.slot('cpu'):
                futures=[x.submit(job,i) for i in range(30)]
                for _ in range(800):
                    with s.cv:
                        if len(s.waiting)==30:break
                    time.sleep(.005)
                self.assertEqual(len(s.waiting),30)
                with self.assertRaises(Reject) as err:
                    with s.slot('step',.1):self.fail()
                self.assertEqual(err.exception.status,503)
            self.assertEqual([f.result() for f in futures],list(range(30)))
        self.assertFalse(s.waiting)
    def test_queued_timeout_no_write(self):
        rooms=Rooms()
        s=self.s
        rooms.scheduler=s
        a=rooms.enter(None,'a')
        b=rooms.enter(None,'b')
        with s.slot('cpu'):
            with self.assertRaises(Reject):
                with s.slot('step',budget=.01):self.fail()
            self.assertFalse(s.waiting)
            self.assertEqual(s.stats['expired'],1)
            for seat in (a,b):
                self.assertEqual(rooms.handle(*seat,'state',{},None)['state']['shots'],0)
    def test_preview_limit(self):
        with self.s.slot('preview'):
            with self.assertRaises(Reject):
                with self.s.slot('preview',.01):self.fail()
            self.assertEqual(self.s.previews,1)
        self.assertEqual(self.s.previews,0)

if __name__=='__main__':
    with Scheduler(2) as pool:
        unittest.main(argv=[sys.argv[0]])
