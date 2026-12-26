"""Bounded CPU scheduling for independent game tables.
Only the parent owns sessions, locks, histories, monitoring and HTTP.
"""
from collections import deque, Counter, OrderedDict
from concurrent.futures import ProcessPoolExecutor
from concurrent.futures.process import BrokenProcessPool
from contextlib import contextmanager
from copy import copy
from multiprocessing import get_context, parent_process
import os
from pathlib import Path
from threading import Condition, Lock
from time import monotonic

from room_server import Conflict
from studio.serve import StudioSession
from rooms import Reject

HEAVY = frozenset(('preview','step','cpu','ai','suggest','tactics'))
WRITES = frozenset(('step','cpu','ai'))
_plans = OrderedDict()  # local to this release's single-threaded solver process


def _ready():
    return os.getpid()


def _solve(room, caught, cmd, data):
    # Room has no synchronization primitives. Never ship a cookie, room token,
    # undo stack, previous trajectory, client address or database connection.
    game = StudioSession()
    game.room, game.caught = room, caught
    if cmd in ('cpu','tactics'):
        room._plan_cache = _plans
    try:
        result = game.command(cmd, data)
    except Conflict:
        return ('conflict', None, None)
    except (ValueError, TypeError, KeyError, IndexError, OverflowError, RecursionError) as exc:
        # Some domain exceptions require extra constructor arguments. They
        # cannot safely be unpickled as exceptions by ProcessPoolExecutor.
        return ('invalid', str(exc) if type(exc) is ValueError else '请求参数无效。', room._rng)
    finally:
        if cmd in ('cpu','tactics'):
            del room._plan_cache
    if cmd not in WRITES:
        return ('ok', result, None)
    room._past.clear()
    return ('ok', result, room)


class Scheduler:
    def __init__(self, workers=2, backlog=30):
        self.workers, self.backlog = workers, backlog
        self._mutex = Lock()
        self.cv, self.guard = Condition(self._mutex), Lock()
        self.waiting = deque()
        self.running = self.previews = 0
        self.stats = Counter()
        self.pool = self._start_pool()

    def _start_pool(self):
        # Older live gateways override _new_pool with a parent watcher only.
        # The release itself must pin the path, including after pool recovery.
        if parent_process() is not None:
            from solver_pool import pinned_pool
            return pinned_pool(self.workers, Path(__file__).parent)
        return ProcessPoolExecutor(max_workers=self.workers, mp_context=get_context('spawn'))

    def __enter__(self):
        try:
            futures = [self.pool.submit(_ready) for _ in range(self.workers)]
            for f in futures:
                f.result(timeout=30)
        except BaseException:
            self.close()
            raise
        return self

    def __exit__(self, *args):
        self.close()

    def close(self):
        self.pool.shutdown(wait=True, cancel_futures=True)

    def _wake(self):
        # All tickets share the queue lock. Only wake the next eligible
        # waiter, chaining when more than one worker is idle.
        if self.waiting and self.running < self.workers:
            self.waiting[0][2].notify()

    @contextmanager
    def slot(self, cmd, budget=None):
        preview = cmd == 'preview'
        if budget is None:
            budget = {'preview': .70, 'step': 10., 'cpu': 65.}.get(cmd, 4.)
        until = monotonic() + budget
        # Each table holds its own write lock while queued. At 32 tables,
        # two jobs can run and at most thirty others can be waiting.
        ticket = (cmd, monotonic(), Condition(self._mutex))
        with self.cv:
            # Predictions are disposable. Cap them separately so an aiming
            # burst cannot fill the waiting room for actual shots.
            if ((self.running >= self.workers or self.waiting) and len(self.waiting) >= self.backlog
                    or preview and self.previews >= self.workers + 1):
                self.stats['refused'] += 1
                raise Reject(503, '计算队列已满，请稍后重试。')
            # Prioritise real strokes, then committed AI turns, then reads.
            # Stop overtaking an AI turn once it has already waited 2 s.
            ahead = 0
            for other, queued, _ in self.waiting:
                if cmd=='step' and other!='step' and not (other=='cpu' and ticket[1]-queued>=2):
                    break
                if cmd=='cpu' and other not in ('step','cpu'):
                    break
                ahead += 1
            self.waiting.insert(ahead, ticket)
            self.stats['peak_waiting'] = max(self.stats['peak_waiting'], len(self.waiting))
            self.previews += preview
            try:
                while self.running >= self.workers or self.waiting[0] is not ticket:
                    left = until - monotonic()
                    if left <= 0 or not ticket[2].wait(left):
                        self.stats['expired'] += 1
                        raise Reject(503, '服务器正在计算其他球桌，请稍后重试。')
            except BaseException:
                self.waiting.remove(ticket)
                self.previews -= preview
                self._wake()
                raise
            self.waiting.popleft()
            self.running += 1
            self.stats['started'] += 1
            self.stats['peak'] = max(self.running, self.stats['peak'])
            self._wake()
        try:
            yield
        finally:
            with self.cv:
                self.running -= 1
                self.previews -= preview
                self._wake()

    @staticmethod
    def preview_key(cmd, data):
        if cmd not in ('preview', 'step'):
            return None
        noise = data.get('noise', 0)
        if type(noise) not in (float, int) or noise != 0 or 'action' not in data:
            return None
        # Exact representation also distinguishes bool, float and int.
        return repr((data['version'], data['action'], data.get('strict_clearance', False)))

    def execute(self, game, cmd, data):
        # Caller holds this table's RLock from the version check through publish.
        room = game.room
        if cmd not in HEAVY:
            result = game.command(cmd, data)
            if cmd!='clearance':
                game._prediction = None
            return result
        if data.get('version') != room.version:
            raise Conflict('球局已变化。')
        key = self.preview_key(cmd, data)
        prediction = getattr(game, '_prediction', None)
        if key is not None and prediction and prediction[0] == key:
            # A validated noiseless preview and step use the same calculation.
            result = prediction[1].copy()
            with self.cv:
                self.stats['reused'] += 1
            if cmd == 'step':
                result['state'] = result['state'].copy()
                room._commit_shot(result)
                game._update_bags(cmd, result)
                result['state']['caught'] = game.caught
                game.last = result
                game._prediction = None
            return result
        with self.slot(cmd):
            snapshot = copy(room)
            snapshot._past, snapshot._future = [], []
            pool = self.pool
            try:
                status, result, updated = pool.submit(_solve, snapshot, game.caught, cmd, data).result()
            except BrokenProcessPool:
                with self.guard:
                    if self.pool is pool:
                        self.pool = self._start_pool()
                        pool.shutdown(wait=False, cancel_futures=True)
                # The parent never received a complete proposal. No automatic replay.
                raise Reject(503, '计算进程已重置，请同步后重试。') from None
        if status == 'invalid':
            room._rng = updated
            raise ValueError(result)
        if status == 'conflict':
            raise Conflict('请先同步球局。')
        if updated is not None:
            if updated.version != room.version + 1:
                raise RuntimeError('Unexpected room version')
            updated._past = (room._past + [room._state])[-100:]
            game._update_bags(cmd, result)
            game.room = updated
            result['state']['caught'] = game.caught
            game.last = result
            game._prediction = None
        elif cmd == 'preview':
            # Keep at most one small result per table. Never cache full-break
            # outliers with long multi-ball trajectories.
            points = sum(len(v) for a in ('paths','omega') for v in result.get(a,{}).values())
            game._prediction = (key, result.copy()) if key and points <= 8000 else None
        return result
