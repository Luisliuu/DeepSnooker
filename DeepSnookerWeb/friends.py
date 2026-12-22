"""Two authenticated players, one table and one authoritative shot."""
from collections import OrderedDict
from dataclasses import dataclass, field
import re
import secrets

from rooms import Bucket, Reject


@dataclass
class Player:
    seen: float
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    nonce: str = field(default_factory=lambda: secrets.token_urlsafe(18))
    ready: bool = False
    left: bool = False

    def __post_init__(self):
        self.moves = Bucket(22, 40, self.seen)


class Match:
    def __init__(self, code, guide, now):
        self.code, self.guide = code, guide
        self.players = [Player(now)]
        self.phase = 'waiting'
        self.opener = 0
        self.frame = 0
        self.shot = None

    def describe(self, who, game, now):
        peer = self.players[1-who] if len(self.players) == 2 else None
        presence = ('empty' if not peer else 'left' if peer.left else
                    'away' if now-peer.seen >= 12 else 'online')
        return dict(code=self.code, guide=self.guide, frame=self.frame, phase=self.phase,
                    version=game.room.version, host=who == 0, me=who ^ self.opener,
                    ready=self.players[who].ready, peerReady=bool(peer and peer.ready),
                    peer=presence)

    def start(self, game):
        # The rules engine always opens with player 0. Map browser seats to
        # players once per frame so the initial D and score order stay intact.
        game.command('reset', dict(version=game.room.version, mode='match', preset='rack', cpu=None))
        self.opener = secrets.randbelow(2)
        self.frame += 1
        self.shot = None
        self.phase = 'playing'
        for p in self.players:
            p.ready = False

    def end(self, game, who, *, disconnected=False):
        game.room.concede(who ^ self.opener, disconnected=disconnected)
        self.phase = 'finished'
        game.last = None

    def snapshot(self, who, game, now, since=None, presence=None):
        info = self.describe(who, game, now)
        if since == str(game.room.version):
            marker = info['peer'] + str(int(info['ready'])) + str(int(info['peerReady']))
            return None if marker == presence else dict(friend=info)
        state = game.read(None)['state']
        state['can_undo'] = state['can_redo'] = False
        # A prompt decision can precede the opponent's next poll. Retain
        # the stroke across decisions, separately from the current position.
        out = dict(state=state, friend=info)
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
                    for i, p in enumerate(seat.friend.players):
                        if not p.left and p.token == token:
                            return seat, i
        return None, None

    def page_nonce(self, token):
        # Reloading the document during a calculation must not show an API
        # error page. The client will read the authoritative position next.
        with self.rooms.lock:
            self.rooms._expire(self.rooms.clock())
            seat, who = self._lookup(token)
            if seat and seat.friend.phase != 'waiting':
                return seat.friend.players[who].nonce

    def enter(self, cmd, token, source, data):
        pool = self.rooms
        with pool.lock:
            now = pool.clock()
            pool._expire(now)
            if self._lookup(token)[0]:
                raise Reject(409, '你已在好友房间内，请先返回原房间。')
            if cmd == 'create':
                guide = data.get('guide', 'simple')
                if guide not in ('simple', 'off', 'full'):
                    raise Reject(400, '请选择瞄准辅助。')
                while True:
                    code = str(100000 + secrets.randbelow(900000))
                    if ('friend', code) not in pool.seats:
                        break
                match = Match(code, guide, now)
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
                seat = pool.seats.get(('friend', code))
                if not seat:
                    raise Reject(404, '房间不存在或已经关闭。')
                if seat.users:
                    raise Reject(409, '房间状态更新中，请重新加入。')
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

    def handle(self, cmd, token, nonce, data=None, since=None, presence=None):
        pool = self.rooms
        with pool.lock:
            now = pool.clock()
            pool._expire(now)
            seat, who = self._lookup(token)
            if seat is None:
                if cmd == 'status':
                    return dict(friend=None)
                raise Reject(410, '好友房间已关闭，请返回对战模式。')
            m = seat.friend
            p = m.players[who]
            if cmd != 'status' and p.nonce != nonce:
                raise Reject(410, '房间已变化，请重新进入。')
            p.moves.spend(now)
            game = seat.game
            if not game.lock.acquire(blocking=False):
                if cmd == 'state' and since is not None:
                    return None
                raise Reject(503, '上一杆正在计算，请稍后重试。')
            seat.users += 1
            before = game.room.version
        # Never hold the global registry lock while a worker is computing.
        ok = False
        try:
            if m.phase == 'playing':
                for i, member in enumerate(m.players):
                    if now-member.seen >= pool.absent:
                        m.end(game, i, disconnected=True)
                        break
            result = self._dispatch(m, game, who, cmd, data, now, since, presence)
            ok = True
            return result
        finally:
            try:
                with pool.lock:
                    seat.users -= 1
                    if ok:
                        stamp = pool.clock()
                        p.seen = seat.seen = stamp
                        if cmd not in ('state', 'status', 'preview', 'clearance'):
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

    def _dispatch(self, m, game, who, cmd, data, now, since, presence):
        p = m.players[who]
        if cmd == 'status':
            return dict(nonce=p.nonce, friend=m.describe(who, game, now))
        if cmd == 'state':
            if m.phase == 'waiting':
                raise Reject(409, '请先等待双方准备。')
            return m.snapshot(who, game, now, since, presence)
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
                    m.start(game)
            return dict(nonce=p.nonce, friend=m.describe(who, game, now))
        if m.phase != 'playing':
            raise Reject(409, '当前没有进行中的比赛。')
        if cmd == 'concede':
            m.end(game, who)
            return m.snapshot(who, game, now)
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
        if result['state']['done']:
            m.phase = 'finished'
        if cmd == 'step':
            m.shot = result
        return dict(result, friend=m.describe(who, game, now))
