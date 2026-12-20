"""Keep each browser's game private. A single server process owns the rooms."""
from collections import OrderedDict
from contextlib import contextmanager
from dataclasses import dataclass, field
from http import HTTPStatus
import secrets
from threading import BoundedSemaphore, Lock
import time

from studio.serve import StudioSession


class Reject(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = HTTPStatus(status)


class Bucket:
    def __init__(self, rate, burst, now):
        self.rate, self.burst, self.tokens, self.at = rate, burst, burst, now

    def spend(self, now):
        self.tokens = min(self.burst, self.tokens + max(0, now - self.at) * self.rate)
        self.at = now
        if self.tokens < 1:
            raise Reject(429, '操作过于频繁，请稍后重试。')
        self.tokens -= 1


@dataclass
class Seat:
    touched: float
    nonce: str = field(default_factory=lambda: secrets.token_urlsafe(18))
    game: StudioSession = field(default_factory=StudioSession)
    users: int = 0

    def __post_init__(self):
        self.moves = Bucket(22, 40, self.touched)
        self.plans = Bucket(0.5, 3, self.touched)


class Rooms:
    """Entry is by document request only. Never create a table on stale API traffic."""
    def __init__(self, capacity=32, idle=3600, jobs=2, clock=time.monotonic):
        self.capacity, self.idle, self.clock = capacity, idle, clock
        self.lock = Lock()
        self.seats = {}
        self.sources = OrderedDict()
        self.admissions = Bucket(3, 12, clock())
        self.work = BoundedSemaphore(jobs)

    def _expire(self, now):
        for key, seat in list(self.seats.items()):
            if not seat.users and now - seat.touched >= self.idle:
                del self.seats[key]

    def enter(self, key, source, *, existing_only=False):
        with self.lock:
            now = self.clock()
            self._expire(now)
            if key in self.seats:
                self.seats[key].touched = now
                return key, self.seats[key].nonce
            if existing_only:
                return None
            if len(self.seats) >= self.capacity:
                raise Reject(503, '球桌已满，请稍后刷新。')
            # Bound the number of client addresses as well as the number of tables.
            if source not in self.sources:
                if len(self.sources) >= 512:
                    self.sources.popitem(last=False)
                self.sources[source] = Bucket(0.2, 6, now)
            self.sources.move_to_end(source)
            self.sources[source].spend(now)
            self.admissions.spend(now)
            key = secrets.token_urlsafe(32)
            self.seats[key] = seat = Seat(now)
            return key, seat.nonce

    def summary(self, key):
        """Read the lobby scoreboard without reserving a seat or renewing it."""
        with self.lock:
            self._expire(self.clock())
            seat = self.seats.get(key)
            if seat is None:
                return None
            game = seat.game
            if not game.lock.acquire(blocking=False):
                raise Reject(503, '正在计算上一杆，请稍后重试。')
            try:
                state = game.room.observe()
                return {k: state[k] for k in ('version', 'mode', 'preset', 'cpu', 'scores',
                                               'turn', 'shots', 'done', 'break_score')}
            finally:
                game.lock.release()

    @contextmanager
    def lease(self, key, nonce, cmd, active):
        with self.lock:
            now = self.clock()
            self._expire(now)
            seat = self.seats.get(key)
            if not seat or nonce != seat.nonce:
                raise Reject(410, '球桌已过期，请允许本站 Cookie 并刷新页面。')
            seat.moves.spend(now)
            if cmd in ('ai', 'suggest', 'tactics', 'cpu'):
                seat.plans.spend(now)
            # Polling an idle tab must not reserve a table indefinitely.
            if active:
                seat.touched = now
            seat.users += 1
        try:
            yield seat.game
        finally:
            with self.lock:
                seat.users -= 1
                if active:
                    seat.touched = self.clock()

    def handle(self, key, nonce, cmd, data, since):
        with self.lease(key, nonce, cmd, cmd != 'state' or since is None) as game:
            if cmd == 'state':
                # A delayed CPU shot must not block unrelated clients or a full worker pool.
                if not game.lock.acquire(blocking=False):
                    if since is not None:
                        return None
                    raise Reject(503, '正在计算，请稍后重试。')
                try:
                    return game.read(since)
                finally:
                    game.lock.release()

            # Serialize writes to one table and keep spare HTTP threads for reads.
            if not game.lock.acquire(timeout=0.15):
                raise Reject(409, '球桌正在处理上一杆，请稍后再试。')
            try:
                if cmd == 'clearance':
                    return game.command(cmd, data)
                if not self.work.acquire(blocking=False):
                    raise Reject(503, '服务器正在计算其他球桌，请稍后重试。')
                try:
                    return game.command(cmd, data)
                finally:
                    self.work.release()
            finally:
                game.lock.release()
