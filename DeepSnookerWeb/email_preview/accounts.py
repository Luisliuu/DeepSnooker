"""Accounts and sessions for a single-process, loopback-only test site."""
from collections import deque
from contextlib import closing
from dataclasses import dataclass
import hashlib
import hmac
import re
import secrets
import sqlite3
from threading import Lock
import time
import unicodedata

CODE_TTL = 300
RESEND = 60
ATTEMPTS = 5
REMEMBER_TTL = 30 * 86400
SESSION_TTL = 12 * 3600


class AccountError(Exception):
    def __init__(self, message, status=400, **details):
        super().__init__(message)
        self.status = status
        self.details = details


def address(value):
    if not isinstance(value, str) or not value.isascii() or any(ord(c) < 32 for c in value):
        raise AccountError('请输入有效的邮箱地址。')
    email = value.strip().lower()
    name, _, domain = email.partition('@')
    labels = domain.split('.')
    if (len(email) > 254 or not 1 <= len(name) <= 64 or len(labels) < 2
            or not re.fullmatch(r"[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_\x60{|}~-]+)*", name)
            or not all(re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', label) for label in labels)):
        raise AccountError('请输入有效的邮箱地址。')
    return email


def nickname(value):
    if (not isinstance(value, str) or not 1 <= len(value.strip()) <= 16
            or any(unicodedata.category(c).startswith('C') for c in value)):
        raise AccountError('昵称请填写 1 至 16 个可见字符。')
    return value.strip()


def digest(token):
    return hashlib.sha256(token.encode()).digest()


@dataclass
class Letter:
    email: str
    code: str | bytes
    sent: int
    attempts: int = ATTEMPTS


class LocalAccounts:
    """Only the mock mailbox retains readable codes. Both modes forget codes on exit."""

    def __init__(self, path, clock=time.time, delivery=None):
        self.path = path
        self.delivery = delivery
        self.secret = secrets.token_bytes(32)
        self.clock = clock
        self.lock = Lock()
        self.mail = {}
        self.sends = deque()
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(path)) as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS players (
                    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
                    nickname TEXT NOT NULL, created INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash BLOB PRIMARY KEY, player INTEGER NOT NULL REFERENCES players(id),
                    expires INTEGER NOT NULL, remember INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS expiry ON sessions(expires);
            """)
            if delivery:
                db.execute('CREATE TABLE IF NOT EXISTS sends (sent INTEGER NOT NULL)')

    def _deliver(self, data, key):
        email = address(data.get('email'))
        if email != self.delivery.recipient:
            raise AccountError('本机测试仅向指定的测试邮箱发信。', 403)
        # Reserve one attempt before the network call. Clearing cookies or restarting
        # does not reset this single-recipient budget. No game or DB lock during I/O.
        with self.lock, closing(sqlite3.connect(self.path)) as db, db:
            now = int(self.clock())
            db.execute('DELETE FROM sends WHERE sent <= ?', (now - 86400,))
            if db.execute('SELECT 1 FROM sessions WHERE token_hash=? AND expires>?', (key, now)).fetchone():
                raise AccountError('当前浏览器已登录，请先退出。', 409)
            count, last = db.execute('SELECT COUNT(*), MAX(sent) FROM sends').fetchone()
            if count >= 10:
                raise AccountError('本机 24 小时内最多尝试发信 10 次。', 429)
            if last is not None and last + RESEND > now:
                wait = last + RESEND - now
                raise AccountError(f'请等 {wait} 秒后再获取验证码。', 429, retry=wait)
            db.execute('INSERT INTO sends VALUES (?)', (now,))
        code = f'{secrets.randbelow(1000000):06d}'
        self.delivery.send(email, code)
        token = secrets.token_urlsafe(32)
        tag = hmac.digest(self.secret, code.encode(), 'sha256')
        with self.lock:
            self.mail.clear()  # Only the latest successful delivery to this one recipient is valid.
            letter = Letter(email, tag, int(self.clock()))
            self.mail[digest(token)] = letter
            return {'pending': self._pending(letter, letter.sent)}, (token, None)

    def request(self, action, data, token):
        """Return a response and optional (new cookie value, max age)."""
        key = digest(token or '')
        if self.delivery and action == 'inbox':
            raise AccountError('没有这个操作。', 404)
        if self.delivery and action == 'send':
            return self._deliver(data, key)
        with self.lock, closing(sqlite3.connect(self.path)) as db, db:
            now = int(self.clock())
            for pending_key in list(self.mail):
                if now >= self.mail[pending_key].sent + CODE_TTL:
                    del self.mail[pending_key]
            while self.sends and self.sends[0] <= now - 600:
                self.sends.popleft()
            db.execute('DELETE FROM sessions WHERE expires <= ?', (now,))
            db.row_factory = sqlite3.Row
            player = db.execute("""
                SELECT id, email, nickname, created, remember, expires FROM players
                JOIN sessions ON sessions.player = players.id WHERE token_hash = ?
            """, (key,)).fetchone()
            letter = self.mail.get(key)
            if action == 'state':
                reply = {'player': dict(player) if player else None}
                if letter:
                    reply['pending'] = self._pending(letter, now)
                return reply, None
            if action == 'logout':
                db.execute('DELETE FROM sessions WHERE token_hash = ?', (key,))
                self.mail.pop(key, None)
                return {'player': None}, ('', 0)
            if action == 'profile':
                if not player:
                    raise AccountError('登录已过期，请重新登录。', 401)
                name = nickname(data.get('nickname'))
                db.execute('UPDATE players SET nickname = ? WHERE id = ?', (name, player['id']))
                return {'player': dict(player, nickname=name)}, None
            if player:
                raise AccountError('当前浏览器已登录，请先退出。', 409)
            if action == 'send':
                email = address(data.get('email'))
                if letter and letter.email == email and now < letter.sent + RESEND:
                    pending = self._pending(letter, now)
                    raise AccountError('请稍后再试，原验证码仍有效。', 429,
                                       retry=pending['resend'], pending=pending)
                if len(self.sends) >= 30:
                    raise AccountError('本机请求过于频繁，请稍后再试。', 429,
                                       retry=self.sends[0] + 600 - now)
                self.sends.append(now)
                self.mail.pop(key, None)
                token = secrets.token_urlsafe(32)
                letter = Letter(email, f'{secrets.randbelow(1000000):06d}', now)
                self.mail[digest(token)] = letter
                return {'pending': self._pending(letter, now)}, (token, None)
            if not letter:
                raise AccountError('验证码已失效，请重新获取。', 410)
            if address(data.get('email')) != letter.email:
                raise AccountError('测试邮箱已更换，请重新查看当前验证码。', 409)
            if action == 'inbox':
                return {'code': letter.code, 'pending': self._pending(letter, now)}, None
            if action != 'verify':
                raise AccountError('没有这个操作。', 404)
            code = data.get('code')
            remember = data.get('remember', False)
            if (not isinstance(code, str) or not re.fullmatch('[0-9]{6}', code)
                    or type(remember) is not bool):
                raise AccountError('请输入 6 位数字验证码。')
            candidate = hmac.digest(self.secret, code.encode(), 'sha256') if self.delivery else code
            if not secrets.compare_digest(candidate, letter.code):
                letter.attempts -= 1
                if not letter.attempts:
                    del self.mail[key]
                    raise AccountError('验证码错误次数已达上限，请重新获取。', 410)
                raise AccountError(f'验证码不正确，还可尝试 {letter.attempts} 次。')
            db.execute("""INSERT INTO players(email, nickname, created)
                          VALUES (?, '球友', ?) ON CONFLICT(email) DO NOTHING""", (letter.email, now))
            player = db.execute('SELECT * FROM players WHERE email = ?', (letter.email,)).fetchone()
            token = secrets.token_urlsafe(32)
            lifetime = REMEMBER_TTL if remember else SESSION_TTL
            expires = now + lifetime
            db.execute('INSERT INTO sessions VALUES (?, ?, ?, ?)',
                       (digest(token), player['id'], expires, remember))
            del self.mail[key]
            return {'player': dict(player, remember=remember, expires=expires)}, (
                token, lifetime if remember else None)

    @staticmethod
    def _pending(letter, now):
        return {'email': letter.email, 'remaining': letter.sent + CODE_TTL - now,
                'resend': max(0, letter.sent + RESEND - now)}
