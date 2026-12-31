"""Keep each browser's game private. A single server process owns the rooms."""
from collections import OrderedDict, deque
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
    slot: int
    nonce: str = field(default_factory=lambda: secrets.token_urlsafe(18))
    game: StudioSession = field(default_factory=StudioSession)
    users: int = 0
    friend: object = None

    def __post_init__(self):
        self.joined = self.seen = self.touched
        self.mode, self.shots = 'practice', 0
        self.moves = Bucket(22, 40, self.touched)
        self.plans = Bucket(0.5, 3, self.touched)


class Rooms:
    """Entry is by document request only. Never create a table on stale API traffic."""
    def __init__(self, capacity=32, idle=3600, jobs=2, clock=time.monotonic,
                 *, inactive=180, absent=90, ledger=None):
        self.capacity, self.idle, self.clock = capacity, idle, clock
        if min(capacity, idle, inactive, absent) <= 0:
            raise ValueError('球桌数量与回收时间必须大于零。')
        self.inactive = min(inactive, idle)
        self.absent = min(absent, self.inactive)
        self.lock = Lock()
        self.seats = {}
        self.started = clock()
        self.counts = dict(opened=0, idle=0, absent=0, resumed=0, expired=0, reused=0, full=0)
        self.events = deque(maxlen=16)
        self.sources = OrderedDict()
        self.admissions = Bucket(3, 12, clock())
        self.scheduler = None
        self.records = None
        self.record_frame = None
        self.match_report = None
        self.work = BoundedSemaphore(jobs)
        self.ledger = ledger
        if ledger:
            ledger.load(self)

    def identity(self, token):
        if not self.ledger:
            return token
        from round_store import identity
        return identity(token)

    def discard(self, key):
        if self.ledger:
            self.ledger.remove(key)
        del self.seats[key]

    def _event(self, kind, slot, now):
        self.counts[kind] += 1
        self.events.appendleft((kind, slot, now))

    def _expire(self, now):
        # slot == 0 means the table is free. Keep the game as a disposable
        # resume cache under the SAME memory limit as the original table pool.
        for key, seat in list(self.seats.items()):
            if seat.users:
                continue
            quiet = now - seat.touched
            if seat.friend is not None:
                # A shared match cannot be evicted into a private save.
                if quiet >= self.inactive or now - seat.seen >= self.absent:
                    seat.friend.close_frame(min(seat.touched + self.inactive, seat.seen + self.absent), 'abandon')
                    self._event('expired', seat.slot, now)
                    self.discard(key)
                continue
            if quiet >= self.idle:
                self._event('expired', seat.slot, now)
                self.discard(key)
            elif seat.slot and (quiet >= self.inactive or now - seat.seen >= self.absent):
                if self.ledger:
                    self.ledger.occupancy(key,self.capacity,False)
                self._event('absent' if now - seat.seen >= self.absent else 'idle', seat.slot, now)
                seat.slot = 0

    def _free_slot(self):
        occupied = {seat.slot for seat in self.seats.values()}
        return next(i for i in range(1, self.capacity + 1) if i not in occupied)

    def _touch(self, seat, now):
        if not seat.slot:
            if self.ledger:
                key = next(k for k,s in self.seats.items() if s is seat)
                self.ledger.occupancy(key,self.capacity,True)
            seat.slot = self._free_slot()
            self._event('resumed', seat.slot, now)
        seat.touched = seat.seen = now

    def audience(self):
        # Snapshot separately from the sweeper. Never take a game lock during computation.
        with self.lock:
            now = self.clock()
            rooms = [s.friend.occupancy(now) for s in self.seats.values() if s.friend is not None]
        return (sum(r['phase'] == 'playing' for r in rooms),
                sum(r['connected'] for r in rooms if r['phase'] == 'playing'),
                sum(r['viewers'] for r in rooms))

    def sweep(self):
        """Run even with zero traffic. Only aggregate information goes to the monitor."""
        with self.lock:
            now = self.clock()
            if self.ledger:
                self.ledger.stamp(self)
            self._expire(now)
            rows = []
            for seat in self.seats.values():
                if not seat.slot:
                    continue
                remaining = min(self.inactive - (now - seat.touched),
                                self.absent - (now - seat.seen))
                rows.append(dict(slot=seat.slot, mode=seat.mode, shots=seat.shots,
                                 busy=bool(seat.users), age=int(now - seat.joined),
                                 quiet=int(now - seat.touched), seen=int(now - seat.seen),
                                 remaining=max(0, int(remaining))))
                if seat.friend is not None:
                    rows[-1].update(seat.friend.occupancy(now))
            return dict(matchmaking=self.match_report(now) if self.match_report else None,
                        capacity=self.capacity, used=len(rows), free=self.capacity-len(rows),
                        cached=len(self.seats)-len(rows), uptime=int(now-self.started),
                        inactive=self.inactive, absent=self.absent, idle=self.idle,
                        tables=sorted(rows, key=lambda row: row['slot']), counts=self.counts.copy(),
                        events=[dict(kind=k, slot=s, ago=int(now-t)) for k,s,t in self.events])

    def enter(self, key, source, *, existing_only=False):
        with self.lock:
            now = self.clock()
            self._expire(now)
            saved = self.seats.get(self.identity(key))
            if saved and saved.friend is None:
                self._touch(saved, now)
                return key, saved.nonce
            if existing_only:
                return None
            key = secrets.token_urlsafe(32)
            seat = self.reserve(self.identity(key), source, now)
            return key, seat.nonce

    def reserve(self, key, source, now, match=None):
        """Called under lock after expiry, for either kind of table."""
        victim = None
        if len(self.seats) >= self.capacity:
            victim = min((k for k, s in self.seats.items() if not s.slot and not s.users),
                         key=lambda k: self.seats[k].touched, default=None)
            if victim is None:
                self._event('full', 0, now)
                raise Reject(503, '球桌已满，请稍后刷新。')
        # Bound the number of client addresses as well as the number of tables.
        if source not in self.sources:
            if len(self.sources) >= 512:
                self.sources.popitem(last=False)
            self.sources[source] = Bucket(0.2, 6, now)
        self.sources.move_to_end(source)
        self.sources[source].spend(now)
        self.admissions.spend(now)
        seat = Seat(now, self._free_slot())
        if match is not None:
            seat.mode, seat.friend = 'friend', match
        if self.ledger:
            self.ledger.save(self,key,seat,new=True,victim=victim)
        if victim is not None:
            del self.seats[victim]
            self._event('reused', 0, now)
        self.seats[key] = seat
        self._event('opened', seat.slot, now)
        return seat

    def park(self, key, nonce, version):
        """Return a personal slot without destroying a checkpoint or an active shot."""
        with self.lock:
            key = self.identity(key)
            seat = self.seats.get(key)
            if not seat or seat.friend or seat.nonce != nonce:
                raise Reject(410, '原球桌已过期。')
            if seat.users or seat.game.room.version != version:
                raise Reject(409, '原球局正在使用或已变化。')
            if seat.slot:
                if self.ledger:
                    self.ledger.occupancy(key, self.capacity, False)
                self._event('idle', seat.slot, self.clock())
                seat.slot = 0

    def summary(self, key):
        """Read the lobby scoreboard without reserving a seat or renewing it."""
        with self.lock:
            self._expire(self.clock())
            seat = self.seats.get(self.identity(key))
            if seat is None or seat.friend is not None:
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
            if not seat or seat.friend is not None or nonce != seat.nonce:
                raise Reject(410, '球桌已过期，请允许本站 Cookie 并刷新页面。')
            seat.moves.spend(now)
            if cmd in ('ai', 'suggest', 'tactics', 'cpu'):
                seat.plans.spend(now)
            if active and self.ledger and not seat.slot:
                # Claim a shared slot before allowing a cached table to mutate.
                self._touch(seat,now)
            seat.users += 1
        completed = False
        try:
            yield seat.game
            completed = True
        finally:
            with self.lock:
                seat.users -= 1
                # A rejected command is neither a visit nor a renewal.
                if completed:
                    seat.seen = self.clock()
                    if active:
                        self._touch(seat, seat.seen)

    def replace_frame(self, key, nonce, data, old, saves):
        """Called only for a confirmed new lobby game, never for replays or retries."""
        with self.lock:
            key = self.identity(key)
            if not key or not nonce or self.ledger is None:
                raise Reject(410,'原球桌已释放。')
            if key in self.seats and self.ledger.owns(key):
                raise Reject(409,'请重新确认球局。')
            self.seats.pop(key,None)
            self.ledger.stamp(self)
            victim = None
            if len(self.seats)>=self.capacity:
                victim = min((k for k,s in self.seats.items() if not s.slot and not s.users),
                             key=lambda k: self.seats[k].touched,default=None)
                if victim is None:
                    raise Reject(503,'球桌已满，请稍后再试。')
            seat = Seat(self.clock(),self._free_slot(),nonce=nonce)
            seat.game.room.version = data['version']
            result = seat.game.command('reset',data)
            state = result['state']
            seat.mode = 'practice' if state['mode'] != 'match' else ('local' if state['cpu'] is None else 'ai')
            result = saves.attach(seat.game,result) if saves else result
            self.ledger.save(self,key,seat,replace=(old,data['version'],nonce),victim=victim)
            if victim is not None:
                del self.seats[victim]
            self.seats[key] = seat
            self._event('opened',seat.slot,seat.touched)
            return result

    def handle(self, key, nonce, cmd, data, since, *, saves=None, owner=None):
        key = self.identity(key)
        with self.lease(key, nonce, cmd, cmd not in ('state', 'clearance', 'preview')) as game:
            if cmd == 'activity':
                return None
            if cmd == 'state':
                # A delayed CPU shot must not block unrelated clients or a full worker pool.
                if not game.lock.acquire(blocking=False):
                    if since is not None:
                        return None
                    raise Reject(503, '正在计算，请稍后重试。')
                try:
                    result = game.read(since)
                    return saves.attach(game, result) if saves else result
                finally:
                    game.lock.release()

            # Serialize writes to one table and keep spare HTTP threads for reads.
            # A freshly opened 2D/Studio table can already be computing its first preview.
            if not game.lock.acquire(timeout=1.0 if cmd == 'restore' else 0.15):
                raise Reject(409, '球桌正在处理上一杆，请稍后再试。')
            try:
                version = game.room.version
                guide = data.pop("_guide", None) if cmd == "step" else None
                record = self.records and owner and cmd not in ('preview','clearance','suggest','tactics')
                if record:
                    before = game.room.observe()
                if cmd == 'restore' and saves:
                    result = saves.restore(game, data)
                elif self.scheduler is not None:
                    result = self.scheduler.execute(game, cmd, data)
                elif cmd == 'clearance':
                    return game.command(cmd, data)
                else:
                    if not self.work.acquire(blocking=False):
                        raise Reject(503, '服务器正在计算其他球桌，请稍后重试。')
                    try:
                        result = game.command(cmd, data)
                    finally:
                        self.work.release()
                if game.room.version != version:
                    state = result['state']
                    with self.lock:
                        seat = self.seats[key]
                        seat.mode = 'practice' if state['mode'] != 'match' else (
                            'local' if state['cpu'] is None else 'ai')
                        seat.shots = state['shots']
                    if record:
                        players = [None, owner] if state['cpu'] == 0 else [owner]
                        self.records.capture(game, cmd, before, result, dict(data, _guide=guide), players, seat.mode)
                    if saves:
                        result = saves.attach(game, result)
                    if self.ledger:
                        self.ledger.save(self,key,seat)
                return result
            finally:
                game.lock.release()
