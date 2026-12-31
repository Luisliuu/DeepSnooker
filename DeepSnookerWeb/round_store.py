"""Private recovery ledger. Only versioned JSON, no pickle or reusable session cookies."""
from contextlib import contextmanager
import hashlib
import json
from pathlib import Path
import sqlite3
import threading
import time
import zlib


def identity(token):
    if not token:
        return None
    return hashlib.sha256(token.encode('utf8')).hexdigest()


def name(key):
    return 'F:' + key[1] if isinstance(key, tuple) else 'P:' + key


def connect(path):
    db = sqlite3.connect(path, timeout=5, check_same_thread=False, isolation_level=None)
    db.execute('PRAGMA secure_delete = ON')
    db.execute('PRAGMA synchronous = FULL')
    return db


def init_matches(db):
    db.execute("""CREATE TABLE IF NOT EXISTS match_days (
        day INTEGER PRIMARY KEY, pairs INTEGER NOT NULL, player_ms INTEGER NOT NULL)""")


def add_match(db, day, player_ms):
    # One row per Beijing day, no player identifiers or ticket details.
    db.execute("""INSERT INTO match_days VALUES (?,1,?)
                  ON CONFLICT(day) DO UPDATE SET pairs=pairs+1,
                  player_ms=player_ms+excluded.player_ms""", (day, player_ms))
    db.execute('DELETE FROM match_days WHERE day < ?', (day-29,))


def match_days(db, day):
    return db.execute('SELECT day,pairs,player_ms FROM match_days WHERE day BETWEEN ? AND ? ORDER BY day',
                      (day-29, day)).fetchall()


def initialise(path, origin):
    db = connect(path)
    try:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS metadata (origin TEXT PRIMARY KEY, schema_id INTEGER);
            CREATE TABLE IF NOT EXISTS tables (
                id TEXT PRIMARY KEY, build TEXT NOT NULL, touched REAL, seen REAL,
                member1 TEXT, member2 TEXT, version INTEGER, finished INTEGER, payload BLOB NOT NULL,
                active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
            );
            CREATE INDEX IF NOT EXISTS ownership ON tables(build);
            CREATE TABLE IF NOT EXISTS viewers (
                digest TEXT PRIMARY KEY, room TEXT NOT NULL, nonce TEXT NOT NULL, seen REAL NOT NULL
            );
            CREATE TABLE IF NOT EXISTS watches (digest TEXT PRIMARY KEY, room TEXT UNIQUE NOT NULL);
            CREATE TRIGGER IF NOT EXISTS release_audience AFTER DELETE ON tables
                WHEN OLD.id LIKE 'F:%' BEGIN
                DELETE FROM viewers WHERE room=OLD.id;
                DELETE FROM watches WHERE room=OLD.id;
            END;
        """)
        init_matches(db)
        db.execute('INSERT INTO metadata SELECT ?,1 WHERE NOT EXISTS (SELECT 1 FROM metadata)',(origin,))
        if db.execute('SELECT * FROM metadata').fetchall() != [(origin, 1)]:
            raise ValueError('Unexpected origin or unsupported recovery database')
        if db.execute('PRAGMA quick_check').fetchone() != ('ok',):
            raise ValueError('Corrupt recovery database')
    finally:
        db.close()


class Ledger:
    def __init__(self, path, build, origin):
        from room_server import VERSIONS
        self.build = build
        self.core = VERSIONS['core']['version']
        self.lock = threading.Lock()
        self.failed = False
        initialise(path, origin)
        self.db = connect(path)

    @contextmanager
    def write(self):
        # A failed durable write quarantines this worker until the supervisor
        # reloads the last committed state. Never acknowledge the proposed shot.
        with self.lock:
            try:
                self.db.execute('BEGIN IMMEDIATE')
                yield self.db
                self.db.commit()
            except BaseException as exc:
                from rooms import Reject
                self.db.rollback()
                if not isinstance(exc, Reject):
                    self.failed = True
                raise

    def match_days(self, day):
        with self.lock:
            return match_days(self.db, day)

    def occupied(self):
        # Capacity spans both active and draining builds.
        with self.lock:
            return self.db.execute('SELECT count(*) FROM tables WHERE active=1').fetchone()[0]

    def owns(self, key):
        with self.lock:
            return self.db.execute('SELECT 1 FROM tables WHERE id=? AND build=?',
                                   (name(key), self.build)).fetchone() is not None

    def remove(self, key):
        with self.write() as db:
            db.execute('DELETE FROM tables WHERE id=? AND build=?', (name(key), self.build))

    @staticmethod
    def require_slot(db, capacity):
        from rooms import Reject
        if db.execute('SELECT count(*) FROM tables WHERE active=1').fetchone()[0] >= capacity:
            raise Reject(503,'球桌已满，请稍后重试。')

    def occupancy(self, key, capacity, active):
        from rooms import Reject
        with self.write() as db:
            if active:
                self.require_slot(db,capacity)
            changed = db.execute('UPDATE tables SET active=? WHERE id=? AND build=?',
                                 (int(active),name(key),self.build))
            if active and not changed.rowcount:
                raise Reject(409,'球局已迁移，请刷新。')

    def stamp(self, pool):
        # Fold heartbeats into one transaction instead of writing every poll.
        offset = time.time() - pool.clock()
        with self.write() as db:
            for key, seat in list(pool.seats.items()):
                if seat.users:
                    continue
                changed = db.execute('UPDATE tables SET touched=?,seen=? WHERE id=? AND build=?',
                    (seat.touched+offset,seat.seen+offset,name(key),self.build))
                if not changed.rowcount:  # a confirmed new frame moved to the other worker
                    del pool.seats[key]
                elif seat.friend:
                    self.sync_viewers(db,key,seat.friend,offset)

    def unwatch(self,digest):
        with self.write() as db:
            db.execute('DELETE FROM viewers WHERE digest=?',(digest,))

    @staticmethod
    def sync_viewers(db,key,match,offset):
        db.execute('DELETE FROM viewers WHERE room=?',(name(key),))
        db.executemany('INSERT INTO viewers VALUES(?,?,?,?)',
            ((v.token,name(key),v.nonce,v.seen+offset) for v in match.viewers.values() if not v.left))

    def save(self, pool, key, seat, *, new=False, victim=None, replace=None, spectator=False, matched=None):
        from rooms import Reject
        game, match = seat.game, seat.friend
        room = game.room
        members = [None, None]
        info = None
        offset = time.time()-pool.clock()
        if spectator:
            with self.write() as db:
                self.sync_viewers(db,key,match,offset)
            return
        if match:
            info = dict(code=match.code, guide=match.guide, phase=match.phase, listed=bool(match.listing),
                        opener=match.opener, frame=match.frame, players=[],
                        seconds=match.seconds,watch=match.watch,
                        start=None if match.began is None else match.began+offset,
                        end=None if match.ended is None else match.ended+offset,
                        deadline=None if match.deadline is None else match.deadline+offset)
            for i, p in enumerate(match.players):
                if not p.left:
                    members[i] = p.token
                info['players'].append([p.token, p.nonce, p.ready, p.left])
        payload = dict(core=self.core, schema=1, nonce=seat.nonce, mode=seat.mode, match=info, joined=seat.joined+offset,
                       state=room._state, caught=game.caught, save_id=getattr(game,'_save_id',None),
                       rng=[room._rng.getstate(),room._lots.getstate()])
        try:
            blob = zlib.compress(json.dumps(payload, allow_nan=False, separators=(',', ':')).encode(), 1)
        except (TypeError, ValueError):
            self.failed = True
            raise
        now = time.time()
        row = (self.build,now,now,*members,room.version,int(room._state['done']),blob,name(key))
        with self.write() as db:
            if replace is not None:
                old, version, nonce = replace
                source = db.execute('SELECT payload FROM tables WHERE id=? AND build=? AND version=?',
                                    (name(key),old,version)).fetchone()
                if not source or json.loads(zlib.decompress(source[0]))['nonce'] != nonce:
                    raise Reject(409,'原球局已更新，请重新确认。')
                db.execute('DELETE FROM tables WHERE id=?',(name(key),))
                new = True
            if new:
                if victim is not None:
                    db.execute('DELETE FROM tables WHERE id=? AND build=?',(name(victim),self.build))
                self.require_slot(db,pool.capacity)
                try:
                    db.execute('INSERT INTO tables(build,touched,seen,member1,member2,version,finished,payload,id) '
                               'VALUES(?,?,?,?,?,?,?,?,?)',row)
                    if match and match.watch:
                        db.execute('INSERT INTO watches VALUES(?,?)',(identity(match.watch),name(key)))
                except sqlite3.IntegrityError:
                    raise Reject(409,'房间号已被使用，请重试。') from None
            elif not db.execute('UPDATE tables SET build=?,touched=?,seen=?,member1=?,member2=?,version=?,'
                                'finished=?,payload=? WHERE id=? AND build=?', (*row,self.build)).rowcount:
                self.failed = True
                raise Reject(409,'球局已迁移，请重新进入。')
            if matched is not None:
                # Commit with the opening frame, never with a reservation or rematch.
                add_match(db, *matched)

    def load(self, pool):
        from rooms import Seat
        now, wall = pool.clock(), time.time()
        rows = self.db.execute('SELECT id,touched,seen,version,payload,active FROM tables WHERE build=?',
                               (self.build,)).fetchall()
        for identifier,touched,seen,version,blob,active in rows:
            friend = identifier.startswith('F:')
            key = ('friend',identifier[2:]) if friend else identifier[2:]
            if wall-touched >= pool.idle:
                self.remove(key)
                continue
            data = json.loads(zlib.decompress(blob))
            if data['schema'] != 1 or data['core'] != self.core:
                raise ValueError('Recovery snapshot requires the original game build')
            if len(pool.seats) >= pool.capacity:
                raise RuntimeError('Recovery exceeds the configured table budget')
            age = max(0,wall-touched)
            # Restart downtime alone must not award a forfeit to either friend.
            stamp = now if friend else now-age
            seat = Seat(stamp,pool._free_slot() if active else 0,nonce=data['nonce'])
            seat.joined = min(stamp,now+data.get('joined',touched)-wall)
            seat.seen = now if friend else now-max(0,wall-seen)
            seat.mode = data['mode']
            game = seat.game
            game.room._state, game.room.version = data['state'], version
            game.caught = data['caught']
            if data['save_id']:
                game._save_id = data['save_id']
            for rng,seq in zip((game.room._rng,game.room._lots),data['rng'],strict=True):
                rng.setstate((seq[0],tuple(seq[1]),seq[2]))
            game.director.update(version=version)
            seat.shots = game.room.observe()['shots']
            if friend:
                from friends import Match, Player, VIEWER_TTL
                m = data['match']
                match = seat.friend = Match(m['code'],m['guide'],now,m.get('seconds',0),
                                           m.get('watch'),record=pool.record_frame)
                match.phase,match.opener,match.frame = m['phase'],m['opener'],m['frame']
                match.players = [Player(now,*p) for p in m['players']]
                if m.get('listed') is True:
                    import secrets
                    match.listing = secrets.token_urlsafe(18)
                    # Wait for a fresh host heartbeat after recovery before advertising.
                    if match.phase == 'waiting':
                        match.players[0].seen = now - 12
                if match.frame:
                    match.began = now+m.get('start',touched)-wall
                    if match.phase=='finished':
                        match.ended = now+m.get('end',touched)-wall
                    else:
                        match.advance(game.room.observe(),now,reset=False)
                        if match.seconds:
                            match.deadline = now+max(4,(m.get('deadline') or wall)-wall)
                for digest,nonce,last in self.db.execute('SELECT digest,nonce,seen FROM viewers WHERE room=? AND seen>?',
                                                        (identifier,wall-VIEWER_TTL)):
                    match.viewers[digest] = Player(now-max(0,wall-last),digest,nonce)
            pool.seats[key] = seat
        pool._expire(now)
