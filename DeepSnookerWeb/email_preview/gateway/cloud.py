"""Account-bound, server verified game snapshots and measured foreground activity."""
import datetime as dt
import hmac
import json
import re
import secrets
import sqlite3
import unicodedata
from contextlib import closing
from accounts import AccountError, digest, nickname

PERSONAL = '__Host-DeepSnooker'
FRIEND = PERSONAL + 'Friend'
WATCH = '__Secure-ds-hk-watch'
SAVES = 12
DAY = 86400
OFFSET = 28800


def cookie(raw, name):
    vals = [v.strip().partition('=')[2] for v in raw.split(';') if v.strip().startswith(name + '=')]
    if len(vals) > 1:
        raise AccountError('请重新登录。', 401)
    return vals[0] if vals and re.fullmatch(r'[A-Za-z0-9_-]{43}', vals[0]) else ''


def date_at(t):
    return (dt.date(1970, 1, 1) + dt.timedelta(days=(t + OFFSET)//DAY)).isoformat()


def label(state):
    if state['mode'] == 'practice':
        return 'practice'
    return 'local' if state.get('cpu') is None else 'ai'


class Cloud:
    def __init__(self, accounts):
        self.auth = accounts
        with self.db() as db, db:
            db.executescript("""
              CREATE TABLE IF NOT EXISTS profiles(player INTEGER PRIMARY KEY,avatar INTEGER,bio TEXT);
              CREATE TABLE IF NOT EXISTS owners(seat BLOB PRIMARY KEY,player INTEGER NOT NULL);
              CREATE TABLE IF NOT EXISTS saves(
                player INTEGER,ref TEXT,game TEXT,version INTEGER,stamp INTEGER,summary TEXT,token TEXT,
                PRIMARY KEY(player,ref));
              CREATE INDEX IF NOT EXISTS bygame ON saves(player,game,version DESC);
              CREATE TABLE IF NOT EXISTS presence(
                player INTEGER,desk TEXT,kind TEXT,mode TEXT,seen INTEGER,shots INTEGER,
                PRIMARY KEY(player,desk,kind));
              CREATE INDEX IF NOT EXISTS seen ON presence(seen);
              CREATE TABLE IF NOT EXISTS durations(
                player INTEGER,day TEXT,play INTEGER DEFAULT 0,watch INTEGER DEFAULT 0,
                PRIMARY KEY(player,day));
              CREATE TABLE IF NOT EXISTS visits(
                player INTEGER PRIMARY KEY,seen INTEGER,kind TEXT,desk TEXT);
            """)

    def db(self):
        db = sqlite3.connect(self.auth.path, timeout=3)
        db.row_factory = sqlite3.Row
        return closing(db)

    def now(self):
        return int(self.auth.clock())

    def tag(self, name):
        return hmac.digest(self.auth.salt, name.encode(), 'sha256').hex()[:24]

    def scope(self, pid):
        return self.tag('profile/' + str(pid))

    def who(self, token, expected=None, seat=None, claim=False):
        if token:
            with self.db() as db, db:
                p = db.execute('SELECT player FROM sessions WHERE token_hash=? AND expires>?',
                               (digest(token), self.now())).fetchone()
                if p:
                    uid = p[0]
                    if expected is not None and expected != self.scope(uid):
                        raise AccountError('账号已切换，请刷新页面。', 409)
                    if seat:
                        sid = digest(seat)
                        owner = db.execute('SELECT player FROM owners WHERE seat=?', (sid,)).fetchone()
                        if claim and not owner:
                            db.execute('INSERT OR IGNORE INTO owners VALUES(?,?)', (sid, uid))
                            owner = db.execute('SELECT player FROM owners WHERE seat=?', (sid,)).fetchone()
                        if owner and owner[0] != uid:
                            raise AccountError('球桌属于其他账号，请先退出并重新登录。', 403)
                    return uid
        raise AccountError('请重新登录。', 401)

    def player(self, uid, data=None):
        with self.db() as db, db:
            if data is not None:
                name = nickname(data.get('nickname'))
                avatar, bio = data.get('avatar'), data.get('bio')
                if (type(avatar) is not int or not 0 <= avatar < 7 or not isinstance(bio, str)
                        or len(bio) > 100 or any(unicodedata.category(c).startswith('C') for c in bio)):
                    raise AccountError('请选择内置头像，简介限 100 个可见字符。')
                db.execute('UPDATE players SET nickname=? WHERE id=?', (name, uid))
                db.execute('INSERT OR REPLACE INTO profiles VALUES(?,?,?)', (uid, avatar, bio.strip()))
            row = db.execute("""SELECT id,email,nickname,created,coalesce(avatar,0) avatar,
                        coalesce(bio,'') bio FROM players LEFT JOIN profiles ON id=player WHERE id=?""",
                             (uid,)).fetchone()
            return dict(row, scope=self.scope(uid))

    def listing(self, uid):
        with self.db() as db:
            rows = db.execute("""SELECT ref,stamp,summary FROM saves WHERE player=?
                                 ORDER BY stamp DESC, rowid DESC""", (uid,))
            return [dict(json.loads(row['summary']), ref=row['ref'], at=row['stamp']) for row in rows]

    def load(self, uid, ref):
        with self.db() as db:
            row = db.execute('SELECT token FROM saves WHERE player=? AND ref=?',
                             (uid, str(ref))).fetchone()
            if not row:
                raise AccountError('存档已更新，请刷新后重试。', 404)
            return row[0]

    def save(self, uid, result, reset=False):
        """Only called with a private game-service response. Never accept JSON snapshots from players."""
        s = result['state']
        v, cp = s['version'], result.get('checkpoint')
        if s['done'] or v <= 1:
            return False
        if not cp or not cp['token'] or not 44 < len(cp['token']) <= 15800:
            raise AccountError('暂时无法保存。', 503)
        game = cp['id']
        summary = json.dumps(dict(mode=label(s), scores=s['scores'], shots=s['shots'],
                                  preset=s.get('preset'), version=v))
        with self.db() as db, db:
            db.execute('BEGIN IMMEDIATE')
            old = db.execute('''SELECT version,ref,summary FROM saves WHERE player=? AND game=?
                                ORDER BY version DESC LIMIT 1''', (uid, game)).fetchone()
            if old and old['version'] >= v:
                return True
            if old:
                prev = json.loads(old['summary'])
                if not reset and label(s) == prev['mode'] and s['shots'] >= prev['shots']:
                    db.execute('DELETE FROM saves WHERE player=? AND ref=?', (uid, old['ref']))
            db.execute('INSERT INTO saves VALUES(?,?,?,?,?,?,?)',
                       (uid, secrets.token_hex(12), game, v, self.now(), summary, cp['token']))
            db.execute('''DELETE FROM saves WHERE player=? AND rowid NOT IN
                           (SELECT rowid FROM saves WHERE player=? ORDER BY stamp DESC,rowid DESC LIMIT ?)''',
                       (uid, uid, SAVES))
        return True

    def record(self, uid, desk, mode, shots, active):
        # Server wall clock. No time for lobby, missing intervals, simultaneous tabs or idle time.
        now = self.now()
        kind = 'watch' if mode == 'watch' else 'play'
        with self.db() as db, db:
            db.execute('DELETE FROM presence WHERE seen<?', (now-45,))
            if not active:
                db.execute('DELETE FROM presence WHERE player=? AND desk=? AND kind=?', (uid, desk, kind))
                return
            db.execute('INSERT OR REPLACE INTO presence VALUES(?,?,?,?,?,?)', (uid, desk, kind, mode, now, shots))
            last = db.execute('SELECT * FROM visits WHERE player=?', (uid,)).fetchone()
            if last and last['seen'] > now:
                return
            if last and kind == 'watch' and last['kind'] == 'play' and now-last['seen'] < 19:
                return
            db.execute('INSERT OR REPLACE INTO visits VALUES(?,?,?,?)', (uid, now, kind, desk))
            if not last or last['kind'] != kind or not 0 < now-last['seen'] <= 35:
                return
            start = last['seen']
            while start < now:
                end = min(now, ((start+OFFSET)//DAY+1)*DAY - OFFSET)
                db.execute("""INSERT INTO durations VALUES(?,?,?,?)
                    ON CONFLICT(player,day) DO UPDATE SET play=play+excluded.play,watch=watch+excluded.watch""",
                    (uid, date_at(start), end-start if kind=='play' else 0, end-start if kind=='watch' else 0))
                start = end

    def report(self, day):
        now = self.now()
        day = dt.date.fromisoformat(day).isoformat() if day else date_at(now)
        with self.db() as db:
            db.execute('BEGIN')
            active = {}
            for r in db.execute('SELECT * FROM presence WHERE seen>=? ORDER BY seen DESC', (now-35,)):
                active.setdefault(r['player'], []).append(dict(desk=r['desk'], mode=r['mode'], shots=r['shots']))
            rows = db.execute("""SELECT p.id,p.nickname,p.email,p.created,v.seen,
                coalesce(sum(play),0),coalesce(sum(watch),0),
                coalesce(sum(CASE WHEN day=? THEN play END),0),
                coalesce(sum(CASE WHEN day=? THEN watch END),0),
                (SELECT COUNT(*) FROM saves s WHERE s.player=p.id)
                FROM players p LEFT JOIN visits v ON p.id=v.player LEFT JOIN durations d ON p.id=d.player
                GROUP BY p.id ORDER BY v.seen DESC,p.id DESC""", (day, day))
            users = []
            for uid,name,email,created,seen,play,watch,today,viewed,count in rows:
                local,domain = email.split('@')
                users.append(dict(id=uid,name=name,email=local[:1]+'***@'+domain,created=created,
                                  seen=seen,play=play,watch=watch,today=today,viewed=viewed,
                                  count=count,live=active.get(uid, [])))
            return dict(day=day, now=now, users=users)
