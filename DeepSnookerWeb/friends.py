"""Two authenticated players, one table and one authoritative shot."""
from collections import OrderedDict, deque
from dataclasses import dataclass, field
import math
import re
import secrets
from threading import Condition

from rooms import Bucket, Reject
from deepsnooker.physics.cue import MAX_ELEVATION, ROOM_TIP_MM


MAX_VIEWERS = 8
VIEWER_TTL = 45
TURN_WAIT = .20
MAX_WAITERS = 3


def valid_cue(values):
    # Visual data only. Never feed a network pose to the physics engine.
    if not isinstance(values, list) or len(values) != 5 or not all(
            type(x) in (int, float) and math.isfinite(x) for x in values):
        return False
    yaw, left, up, lift, pull = values
    return (0 <= yaw <= 360 and math.hypot(left, up) <= ROOM_TIP_MM + .002 and
            0 <= lift <= MAX_ELEVATION and 0 <= pull <= 110)


@dataclass
class Player:
    seen: float
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    nonce: str = field(default_factory=lambda: secrets.token_urlsafe(18))
    ready: bool = False
    left: bool = False

    def __post_init__(self):
        self.moves = Bucket(22, 40, self.seen)
        self.motion = Bucket(24, 16, self.seen)


class Match:
    def __init__(self, code, guide, now, seconds, watch, record=None):
        self.code, self.guide = code, guide
        self.seconds, self.watch = seconds, watch
        self.viewers = {}
        self.deadline = None
        self.cue = None
        self.seq = 0
        self.actor = None
        self.players = [Player(now)]
        self.phase = 'waiting'
        self.opener = 0
        self.frame = 0
        self.record = record
        self.began = self.ended = None
        self.shot = None
        self.waiters = deque()  # transient, protected by the registry lock

    def occupancy(self, now):
        """Only anonymous counts. Observing a match must never renew a seat."""
        seats = [p for p in self.players if not p.left]
        elapsed = 0 if self.began is None else (now if self.ended is None else self.ended) - self.began
        return dict(phase=self.phase, frame=self.frame, elapsed=max(0, int(elapsed)),
                    players=len(seats), connected=sum(now-p.seen < 12 for p in seats),
                    viewers=sum(not p.left and now-p.seen < VIEWER_TTL for p in self.viewers.values()))

    def close_frame(self, now, kind):
        if self.began is not None and self.ended is None:
            self.ended = max(self.began, now)
            if self.record:
                self.record(kind, int(self.ended - self.began))

    def member(self, who):
        return self.viewers[who] if isinstance(who, str) else self.players[who]

    def prune(self, now):
        for token, viewer in list(self.viewers.items()):
            if now-viewer.seen >= VIEWER_TTL or viewer.left:
                del self.viewers[token]

    def advance(self, state, now, *, reset=True, delay=0):
        self.seq, self.cue = 0, None
        self.actor = None if state['done'] or state['pending'] or state['tie_choice'] else state['turn']
        if state['done']:
            self.close_frame(now, 'finish')
            self.phase, self.deadline = 'finished', None
        elif self.seconds and reset:
            self.deadline = now + delay + self.seconds

    def tick(self, game, now, absent):
        if self.phase != 'playing':
            return
        for i, player in enumerate(self.players):
            if now-player.seen >= absent:
                self.end(game, i, player.seen + absent, disconnected=True)
                return
        if self.deadline is not None and now >= self.deadline:
            state = game.room.expire_clock()
            game.last = None
            self.advance(state, now)

    def describe(self, who, game, now):
        viewer = isinstance(who, str)
        peer = self.players[1-who] if not viewer and len(self.players) == 2 else None
        presence = ('empty' if not peer else 'left' if peer.left else
                    'away' if now-peer.seen >= 12 else 'online')
        if viewer:
            presence = 'online' if len(self.players) == 2 else 'empty'
        return dict(code=self.watch if viewer else self.code, guide=self.guide, frame=self.frame,
                    phase=self.phase, version=game.room.version, host=who == 0,
                    me=-1 if viewer else who ^ self.opener, hostIndex=self.opener,
                    ready=self.member(who).ready, peerReady=bool(peer and peer.ready),
                    peer=presence, viewer=viewer, viewers=len(self.viewers), watch=self.watch,
                    seconds=self.seconds, seq=self.seq,
                    remainingMs=None if self.deadline is None else max(0, round((self.deadline-now)*1000)))

    def start(self, game, now):
        # The rules engine always opens with player 0. Map browser seats to
        # players once per frame so the initial D and score order stay intact.
        state = game.command('reset', dict(version=game.room.version, mode='match', preset='rack', cpu=None))['state']
        self.opener = secrets.randbelow(2)
        self.frame += 1
        self.shot = None
        self.began, self.ended = now, None
        self.phase = 'playing'
        if self.record:
            self.record('start', 0)
        self.advance(state, now, delay=4)  # initial scene setup
        for p in self.players:
            p.ready = False

    def end(self, game, who, now, *, disconnected=False):
        state = game.room.concede(who ^ self.opener, disconnected=disconnected)
        self.advance(state, now)
        game.last = None

    def snapshot(self, who, game, now, since=None, presence=None, cursor=None):
        info = self.describe(who, game, now)
        if since == str(game.room.version):
            marker = info['peer'] + str(int(info['ready'])) + str(int(info['peerReady']))
            if cursor is not None:
                marker += '.' + str(info['viewers'])
            changed = self.cue and info['me'] != self.actor and cursor != str(self.seq)
            if marker == presence and not changed:
                return None
            out = {} if marker == presence else dict(friend=info)
            if changed:
                out['motion'] = [self.seq, self.cue]
            return out
        state = game.read(None)['state']
        state['can_undo'] = state['can_redo'] = False
        # A prompt decision can precede the opponent's next poll. Retain
        # the stroke across decisions, separately from the current position.
        out = dict(state=state, friend=info)
        if self.cue and info['me'] != self.actor:
            out['motion'] = [self.seq, self.cue]
        if not (self.shot and since and since.isascii() and since.isdigit() and
                len(since) <= 12 and int(since) >= self.shot['state']['version']):
            out['last'] = self.shot
        return out


class Friends:
    def __init__(self, rooms):
        self.rooms = rooms
        self.attempts = OrderedDict()

    def _lookup(self, token):
        # Called under Rooms.lock. A room number never grants a seat back.
        if token:
            token = self.rooms.identity(token)
            for seat in self.rooms.seats.values():
                if seat.friend:
                    if token in seat.friend.viewers:
                        return seat, token
                    for i, p in enumerate(seat.friend.players):
                        if not p.left and p.token == token:
                            return seat, i
        return None, None

    def _expire(self, now):
        self.rooms._expire(now)
        for seat in self.rooms.seats.values():
            if seat.friend and not seat.users and seat.friend.viewers:
                seat.friend.prune(now)

    def _wait_for_turn(self, seat):
        """Called under rooms.lock. Waiting releases it, never a game lock."""
        queue = seat.friend.waiters
        if len(queue) >= MAX_WAITERS:
            raise Reject(503, '本桌请求队列已满，请稍后重试。')
        ticket = Condition(self.rooms.lock)
        queue.append(ticket)
        try:
            if not ticket.wait_for(lambda: not seat.users and queue[0] is ticket, TURN_WAIT):
                raise Reject(503, '本桌正在处理其他请求，请稍后重试。')
            if self.rooms.seats.get(('friend', seat.friend.code)) is not seat:
                raise Reject(410, '好友房间已关闭，请返回对战模式。')
        finally:
            queue.remove(ticket)
            # A stale seat or failed validation must not strand the next caller.
            if queue and not seat.users:
                queue[0].notify()

    def _join_turn(self, seat, token, now):
        if seat.users or seat.friend.waiters:
            self._wait_for_turn(seat)
            if self._lookup(token)[0]:
                raise Reject(409, '你已在好友房间内，请先返回原房间。')
            return self.rooms.clock()
        return now

    def page_access(self, token):
        # Reloading the document during a calculation must not show an API
        # error page. The client will read the authoritative position next.
        with self.rooms.lock:
            self._expire(self.rooms.clock())
            seat, who = self._lookup(token)
            if seat and seat.friend.phase != 'waiting':
                return seat.friend.member(who).nonce, isinstance(who, str)

    def enter(self, cmd, token, source, data):
        pool = self.rooms
        with pool.lock:
            now = pool.clock()
            self._expire(now)
            if self._lookup(token)[0]:
                raise Reject(409, '你已在好友房间内，请先返回原房间。')
            if cmd == 'create':
                guide = data.get('guide', 'simple')
                if guide not in ('simple', 'off', 'full'):
                    raise Reject(400, '请选择瞄准辅助。')
                seconds = data.get('seconds', 0)
                watching = data.get('watch', False)
                if type(seconds) is not int or seconds not in (0, 30, 60, 90) or type(watching) is not bool:
                    raise Reject(400, '无效的计时或观战设置。')
                taken = {v for s in pool.seats.values() if s.friend for v in (s.friend.code, s.friend.watch)}
                def number():
                    while True:
                        n = str(100000 + secrets.randbelow(900000))
                        if n not in taken:
                            taken.add(n)
                            return n
                code = number()
                match = Match(code, guide, now, seconds, number() if watching else None,
                              record=pool.record_frame)
                token = match.players[0].token
                match.players[0].token = pool.identity(token)
                seat = pool.reserve(('friend', code), source, now, match)
            else:
                if source not in self.attempts:
                    if len(self.attempts) >= 512:
                        self.attempts.popitem(last=False)
                    self.attempts[source] = Bucket(.2, 6, now)
                self.attempts.move_to_end(source)
                self.attempts[source].spend(now)
                code = data.get('code')
                if not isinstance(code, str) or not re.fullmatch('[1-9][0-9]{5}', code):
                    raise Reject(400, '请输入六位房间号。')
                if cmd == 'watch':
                    seat = next((s for s in pool.seats.values() if s.friend and s.friend.watch == code), None)
                    if not seat:
                        raise Reject(404, '观战码无效或房间已关闭。')
                    now = self._join_turn(seat, token, now)
                    m = seat.friend
                    if len(m.viewers) >= MAX_VIEWERS:
                        raise Reject(409, '观战席已满。')
                    viewer = Player(now)
                    token = viewer.token
                    viewer.token = pool.identity(token)
                    m.viewers[viewer.token] = viewer
                    if pool.ledger:
                        pool.ledger.save(pool,('friend',m.code),seat, spectator=True)
                    return token, dict(nonce=viewer.nonce, friend=m.describe(viewer.token, seat.game, now))
                seat = pool.seats.get(('friend', code))
                if not seat:
                    raise Reject(404, '房间不存在或已经关闭。')
                now = self._join_turn(seat, token, now)
                if seat.friend.phase != 'waiting' or len(seat.friend.players) == 2:
                    raise Reject(409, '该房间已有两位选手。')
                guest = Player(now)
                token = guest.token
                guest.token = pool.identity(token)
                seat.friend.players.append(guest)
                pool._touch(seat, now)
                if pool.ledger:
                    pool.ledger.save(pool,('friend',code),seat)
            m = seat.friend
            member = m.players[-1]
            return token, dict(nonce=member.nonce, friend=m.describe(len(m.players)-1, seat.game, now))

    def handle(self, cmd, token, nonce, data=None, since=None, presence=None, cursor=None):
        pool = self.rooms
        with pool.lock:
            now = pool.clock()
            self._expire(now)
            seat, who = self._lookup(token)
            if seat is None:
                if cmd == 'status':
                    return dict(friend=None)
                raise Reject(410, '好友房间已关闭，请返回对战模式。')
            m = seat.friend
            p = m.member(who)
            viewer = isinstance(who, str)
            if cmd != 'status' and p.nonce != nonce:
                raise Reject(410, '房间已变化，请重新进入。')
            if viewer and cmd not in ('status', 'state', 'leave'):
                raise Reject(403, '观战席只能查看比赛。')
            (p.motion if cmd == 'aim' else p.moves).spend(now)
            if seat.users or m.waiters:
                # Input heartbeats carry no shot or rule decision. Keep them
                # out of the write queue while another request owns the table.
                # An absent player must still go through the normal clock check.
                if cmd == 'activity' and now - p.seen < pool.absent:
                    if data != {}:
                        raise Reject(400, '活动通知不接受参数。')
                    p.seen = now
                    pool._touch(seat, now)
                    return None
                # Do not let replaceable samples queue behind a stroke, or
                # allow a burst of polling to jump ahead of a pending write.
                if cmd == 'aim':
                    return dict(busy=True)
                if cmd == 'state' and since is not None:
                    return None
                self._wait_for_turn(seat)
                now = pool.clock()
                current, index = self._lookup(token)
                if (current is not seat or index != who or p.left or m.member(who) is not p
                        or cmd != 'status' and p.nonce != nonce):
                    raise Reject(410, '房间已变化，请重新进入。')
            if viewer and cmd == 'leave':
                p.left = True
                if pool.ledger:
                    pool.ledger.unwatch(who)
                return dict(friend=None)
            game = seat.game
            if not game.lock.acquire(blocking=False):
                if cmd == 'aim':
                    return dict(busy=True)
                if cmd == 'state' and since is not None:
                    return None
                raise Reject(503, '本桌正在处理其他请求，请稍后重试。')
            seat.users += 1
            before = game.room.version
        # Never hold the global registry lock while a worker is computing.
        ok = False
        try:
            m.tick(game, now, pool.absent)
            result = self._dispatch(m, game, who, cmd, data, now, since, presence, cursor)
            ok = True
            return result
        finally:
            with pool.lock:
                try:
                    seat.users -= 1
                    if ok and viewer:
                        p.seen = pool.clock()
                    elif ok:
                        stamp = pool.clock()
                        p.seen = seat.seen = stamp
                        if cmd not in ('state', 'status', 'preview', 'clearance', 'aim'):
                            pool._touch(seat, stamp)
                        if cmd in ('ready', 'again', 'step'):
                            seat.shots = result['state']['shots'] if cmd == 'step' else 0
                        if m.phase == 'waiting' and who == 1 and p.left:
                            m.players.pop()
                            m.players[0].ready = False
                    if all(member.left for member in m.players):
                        pool.discard(('friend',m.code))
                        pool._event('expired', seat.slot, pool.clock())
                    elif pool.ledger and (before != game.room.version or
                                          ok and cmd in ('ready','again','leave')):
                        pool.ledger.save(pool,('friend',m.code),seat)
                finally:
                    game.lock.release()
                    if m.waiters:
                        m.waiters[0].notify()

    def _dispatch(self, m, game, who, cmd, data, now, since, presence, cursor):
        p = m.member(who)
        if cmd == 'status':
            return dict(nonce=p.nonce, friend=m.describe(who, game, now))
        if cmd == 'state':
            if m.phase == 'waiting':
                raise Reject(409, '请先等待双方准备。')
            return m.snapshot(who, game, now, since, presence, cursor)
        if cmd == 'activity':
            if data != {}:
                raise Reject(400, '活动通知不接受参数。')
            return None
        if type(data.get('version')) is not int or data['version'] != game.room.version:
            raise Reject(409, '球局已变化，请重新同步。')
        if cmd == 'leave':
            if m.phase == 'playing':
                raise Reject(409, '比赛进行中，请先认输。')
            p.left = True
            if m.phase == 'waiting' and who == 0:
                for member in m.players:
                    member.left = True
            return dict(friend=None)
        if cmd in ('ready', 'again'):
            if m.phase != ('waiting' if cmd == 'ready' else 'finished'):
                raise Reject(409, '房间状态已变化。')
            if any(member.left for member in m.players):
                raise Reject(409, '对手已离开，请另建房间。')
            p.ready = True
            if len(m.players) == 2:
                peer = m.players[1-who]
                if now-peer.seen >= 12:
                    peer.ready = False
                elif peer.ready:
                    m.start(game, now)
            return dict(nonce=p.nonce, friend=m.describe(who, game, now))
        if m.phase != 'playing':
            raise Reject(409, '当前没有进行中的比赛。')
        if cmd == 'concede':
            m.end(game, who, now)
            return m.snapshot(who, game, now)
        if cmd == 'aim':
            if m.actor != (who ^ m.opener):
                raise Reject(403, '当前不能运杆。')
            seq = data.get('seq')
            if type(seq) is not int or not 0 < seq <= 2**31 or not valid_cue(data.get('cue')):
                raise Reject(400, '球杆姿态无效。')
            if seq > m.seq:
                m.seq, m.cue = seq, data['cue']
            return None
        if cmd not in ('decision', 'step', 'clearance', 'preview'):
            raise Reject(403, '好友赛不允许此操作。')
        state = game.room.observe()
        if state['turn'] != (who ^ m.opener):
            raise Reject(403, '请等待对手完成本回合。')
        if cmd != 'decision' and (state['pending'] or state['tie_choice']):
            raise Reject(409, '请先完成判罚或开球选择。')
        if cmd == 'preview' and m.guide != 'full':
            raise Reject(403, '本局未启用完整模拟。')
        # Never accept a caller's player index, noise, table setup or AI options.
        allowed = ('decision', 'position', 'ball', 'value') if cmd == 'decision' else ('action',)
        request = {k:data[k] for k in ('version', *allowed) if k in data}
        pull = data.get('pull')
        if cmd == 'step' and pull is not None and (type(pull) not in (float, int) or not 0 <= pull <= 110):
            raise Reject(400, '运杆距离无效。')
        if self.rooms.scheduler is not None:
            result = self.rooms.scheduler.execute(game, cmd, request)
        elif cmd in ('clearance', 'decision'):
            result = game.command(cmd, request)
        else:
            if not self.rooms.work.acquire(blocking=False):
                raise Reject(503, '服务器正在计算其他球桌，请稍后重试。')
            try:
                result = game.command(cmd, request)
            finally:
                self.rooms.work.release()
        if cmd in ('clearance','preview'):
            return result
        result['state']['can_undo'] = result['state']['can_redo'] = False
        stamp = self.rooms.clock()
        if cmd == 'step':
            if pull is not None:
                result['pull'] = pull
            m.shot = result
            m.advance(result['state'], stamp, delay=result['duration']/1000 + .32)
        else:
            # Placement, nomination and review toggles never buy extra time.
            reset = request['decision'] in ('accept','play_again','replace','choose_break')
            m.advance(result['state'], stamp, reset=reset)
        return dict(result, friend=m.describe(who, game, stamp))
