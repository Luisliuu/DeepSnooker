"""Single-process verified email gateway for the direct site. No public debug modes."""
import hmac
import ipaddress
import json
import re
import secrets
import sqlite3
import sys
import time
from contextlib import closing
from http import HTTPStatus
from pathlib import Path
from threading import BoundedSemaphore
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
if (HERE.parent / 'accounts.py').exists():
    sys.path.insert(0, str(HERE.parent))
from accounts import AccountError, Letter, LocalAccounts, address, digest
from brevo_mail import Brevo
from cloud import Cloud, PERSONAL, FRIEND, cookie
from bridge import Bridge, GAME, JS
from guest import Practice, PREFIX as GUEST_PREFIX
from guest_duel import GuestDuel, PREFIX as DUEL_PREFIX, check_request as check_duel_request
from password_auth import PasswordAuth, PROOF_COOKIE

HOST = 'direct.deepsnookerstudio.com'
COOKIE = '__Host-DSLogin'
PAGES = re.compile(r'^/(?:en/)?(?:game|flat|studio|play|duel|practice|match|tutorial)/?$')
JSON = 'application/json; charset=utf-8'
RESEND_SECONDS = 120


def bucket(email):
    user, domain = email.split('@')
    if domain in ('gmail.com', 'googlemail.com'):
        return user.split('+')[0].replace('.', '') + '@gmail.com'
    return email


class Accounts(LocalAccounts):
    @staticmethod
    def _pending(letter, now):
        pending=LocalAccounts._pending(letter,now)
        pending['resend']=max(0,letter.sent+RESEND_SECONDS-now)
        return pending

    def __init__(self, path, deliver, clock=time.time):
        if not callable(deliver):
            raise ValueError('Delivery required')
        super().__init__(path, clock=clock, delivery=deliver)
        self.slots = BoundedSemaphore(3)
        with closing(sqlite3.connect(path)) as db, db:
            db.execute('PRAGMA journal_mode=WAL')
            db.execute('CREATE TABLE IF NOT EXISTS limits (sent INTEGER, recipient BLOB, source BLOB)')
            db.execute('CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY, salt BLOB NOT NULL)')
            db.execute('INSERT OR IGNORE INTO config VALUES (1,?)', (secrets.token_bytes(32),))
            self.salt = db.execute('SELECT salt FROM config WHERE id=1').fetchone()[0]

    def active(self, token):
        if not token:
            return False
        with closing(sqlite3.connect(self.path)) as db:
            return bool(db.execute('SELECT 1 FROM sessions WHERE token_hash=? AND expires>?',
                                   (digest(token), int(self.clock()))).fetchone())

    def _deliver(self, data, key):
        email = address(data.get('email'))
        ip = ipaddress.ip_address(data['_ip'])
        net = str(ipaddress.ip_network((ip, 64 if ip.version == 6 else 32), strict=False))
        # Separate throttling identifiers from account records. Store no raw origin IPs.
        def tag(value):
            return hmac.digest(self.salt, value.encode(), 'sha256')
        recipient, source = tag(bucket(email)), tag(net)
        if not self.slots.acquire(blocking=False):
            raise AccountError('请稍后重试。', 429, retry=10)
        try:
            with self.lock, closing(sqlite3.connect(self.path)) as db, db:
                now = int(self.clock())
                db.execute('DELETE FROM limits WHERE sent<=?', (now - 86400,))
                if db.execute('SELECT 1 FROM sessions WHERE token_hash=? AND expires>?', (key, now)).fetchone():
                    raise AccountError('当前浏览器已登录。', 409)
                rows = db.execute('SELECT sent, recipient, source FROM limits ORDER BY sent').fetchall()
                dest = [t for t, r, _ in rows if r == recipient]
                addr = [t for t, _, s in rows if s == source]
                total = [t for t, _, _ in rows]
                wait = max([0] + [times[-n] + period - now for times, n, period in (
                    (dest, 1, RESEND_SECONDS), (dest, 6, 3600), (dest, 10, 86400),
                    (addr, 6, 600), (addr, 30, 86400), (total, 15, 60),
                    (total, 280, 86400)) if len(times) >= n])
                if wait:
                    raise AccountError('验证码请求过于频繁或发信额度已用完，请稍后再试。', 429, retry=wait)
                db.execute('INSERT INTO limits VALUES (?,?,?)', (now, recipient, source))
            code = f'{secrets.randbelow(1000000):06d}'
            self.delivery(email, code)
            token = secrets.token_urlsafe(32)
            with self.lock:
                now = int(self.clock())
                for k, old in list(self.mail.items()):
                    if k == key or old.email == email or now >= old.sent + 300:
                        del self.mail[k]
                letter = Letter(email, hmac.digest(self.secret, code.encode(), 'sha256'), now)
                self.mail[digest(token)] = letter
                return {'pending': self._pending(letter, now)}, (token, None)
        finally:
            self.slots.release()


def get_cookie(raw):
    values = [x.strip().partition('=')[2] for x in raw.split(';') if x.strip().startswith(COOKIE + '=')]
    if len(values) == 1 and re.fullmatch('[A-Za-z0-9_-]{43}', values[0]):
        return values[0]
    return ''


class Gateway:
    def __init__(self, accounts):
        self.store = accounts
        self.cloud = Cloud(accounts)
        self.bridge = Bridge(self.cloud, HOST)
        self.practice = Practice(self.bridge)
        self.duel = GuestDuel(self.bridge)
        self.auth = PasswordAuth(accounts)
        self.files = {
            '/account': ('text/html; charset=utf-8', (HERE / 'login.html').read_bytes()),
            '/account/ui.js': ('text/javascript; charset=utf-8', (HERE / 'login.js').read_bytes()),
            '/account/ui.css': ('text/css; charset=utf-8', (HERE / 'login.css').read_bytes()),
            '/account/balls.css': ('text/css; charset=utf-8', (HERE / 'balls.css').read_bytes()),
            '/account/observer.js': (JS, (HERE / 'observer.js').read_bytes()),
            '/account/table-chat.js': (JS, (HERE / 'table_chat.js').read_bytes()),
            '/account/table-chat.css': ('text/css; charset=utf-8', (HERE / 'table_chat.css').read_bytes()),
            '/account/players.js': (JS, (HERE / 'players.js').read_bytes()),
            '/account/players.css': ('text/css; charset=utf-8', (HERE / 'players.css').read_bytes()),
        }

    def route(self, env, headers):
        path, method = env['PATH_INFO'], env['REQUEST_METHOD']
        if env.get('REMOTE_ADDR') != '127.0.0.1' or env.get('HTTP_HOST') != HOST:
            raise AccountError('Forbidden', 403)
        raw = env.get('HTTP_COOKIE', '')
        token = get_cookie(raw)
        if path.startswith(DUEL_PREFIX+'/'):
            check_duel_request(path[len(DUEL_PREFIX):],method)
        if getattr(self,'previous_guests',False):
            from previous_guests import forward
            previous=forward(self,env,headers,token)
            if previous is not None:
                return previous
        if path == '/allow' and method == 'GET':
            uri = env.get('HTTP_X_DS_URI', '')
            part = uri.split('?')[0]
            try:
                name = FRIEND if part.startswith('/api/friend/') or part.endswith('/duel') else PERSONAL
                uid = self.cloud.who(token, env.get('HTTP_X_DS_PLAYER'), cookie(raw, name))
                self.bridge.legacy_write(env, token, uid, part)
                return 204, JSON, b''
            except AccountError as err:
                if err.status != 401:
                    raise
            if env.get('HTTP_X_DS_METHOD') in ('GET', 'HEAD') and PAGES.fullmatch(part):
                if self.practice.allowed(env,part) or self.duel.allowed(env,part):
                    return 204, JSON, b''
                target = '/account?next=' + quote(uri[:1800], safe='')
                headers.append(('Location', target))
                return 302, JSON, b''
            raise AccountError('请先登录，再返回球桌。', 401, login='/account')
        if path.startswith(DUEL_PREFIX+'/'):
            return self.duel.route(env,headers)
        if path.startswith(GUEST_PREFIX+'/'):
            return self.practice.route(env,headers)
        if method in ('GET', 'HEAD') and path in self.files:
            mime, body = self.files[path]
            return 200, mime, body
        if method in ('GET','HEAD'):
            if path.startswith('/monitor/'):
                return self.bridge.admin(env)
            if GAME.fullmatch(path):
                try:
                    uid = self.cloud.who(token)
                except AccountError as err:
                    if err.status==401 and self.duel.allowed(env,path):
                        return self.duel.page(env,headers)
                    if err.status!=401 or not self.practice.allowed(env,path):
                        raise
                    return self.practice.page(env,headers)
                return self.bridge.page(env, headers, uid)
            if path.startswith('/account/client/'):
                self.cloud.who(token)
                return self.bridge.client(env, path[len('/account/client'):])
        if path not in ('/account/state', '/account/send', '/account/verify', '/account/logout',
                        '/account/login','/account/set-password','/account/cancel',
                        '/account/profile', '/account/saves', '/account/load', '/account/sync', '/account/detach',
                        '/account/chat'):
            raise AccountError('Not found', 404)
        if method != 'POST':
            raise AccountError('Method not allowed', 405)
        if (env.get('HTTP_ORIGIN') != 'https://' + HOST or
                env.get('HTTP_SEC_FETCH_SITE', 'same-origin') != 'same-origin'):
            raise AccountError('Forbidden', 403)
        if env.get('CONTENT_TYPE', '').split(';')[0].strip() != 'application/json':
            raise AccountError('Expected JSON', 415)
        size = int(env.get('CONTENT_LENGTH') or '0')
        if not 0 < size <= (4096 if path in ('/account/login','/account/set-password') else 1536):
            raise AccountError('Invalid size', 413)
        data = json.loads(env['wsgi.input'].read(size))
        if not isinstance(data, dict):
            raise AccountError('Invalid data')
        data['_ip'] = env.get('HTTP_X_DS_SOURCE', '')
        action = path.rsplit('/', 1)[-1]
        change = None
        proof = None
        def forget(name):
            headers.append(('Set-Cookie', name+'=; Secure; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'))
        if action in ('profile','saves','load','sync','detach','chat'):
            uid = self.cloud.who(token, data.get('scope') or '')
            if action == 'profile':
                result = {'player':self.cloud.player(uid,data)}
            elif action == 'saves':
                result = {'saves':self.cloud.listing(uid)}
            elif action == 'load':
                result = {'token':self.cloud.load(uid,data.get('ref'))}
            elif action == 'chat':
                result = self.bridge.messages(env,token,data)
            elif action == 'detach':
                if data.get('ref'):
                    self.cloud.load(uid,data['ref'])
                current = self.bridge.sync(env,token,dict(data,friend=False,active=False,reset=False))
                if current['version'] != data.get('version') or not (current['saved'] or current['finished']):
                    raise AccountError('球局已变化，请核对后再试。',409)
                if data.get('ref'):
                    self.cloud.load(uid,data['ref'])
                forget(PERSONAL)
                result = {'detached':True}
            else:
                result = self.bridge.sync(env, token, data)
        else:
            result, change, proof = self.auth.request(action, data, token, cookie(raw,PROOF_COOKIE))
            if result.get('player'):
                uid = result['player']['id']
                result['player'] = self.cloud.player(uid)
                if change and change[0]:
                    for name in (PERSONAL,FRIEND):
                        try:
                            self.cloud.who(change[0], seat=cookie(raw,name))
                        except AccountError:
                            forget(name)
        if change:
            value, age = change
            login_cookie = f'{COOKIE}={value}; Path=/; Secure; HttpOnly; SameSite=Lax'
            if age is not None:
                login_cookie += f'; Max-Age={age}'
            headers.append(('Set-Cookie', login_cookie))
        if proof is not None:
            if proof:
                headers.append(('Set-Cookie', PROOF_COOKIE+'='+proof+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=300'))
            else:
                forget(PROOF_COOKIE)
        if action == 'logout':
            forget(PERSONAL)
            forget(FRIEND)
        return 200, JSON, json.dumps(result).encode()

    def __call__(self, env, start):
        headers = [('Cache-Control', 'private, no-store'), ('Referrer-Policy', 'no-referrer'),
                   ('X-Content-Type-Options', 'nosniff'), ('X-Frame-Options', 'DENY'),
                   ('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; "
                    "form-action 'none'; base-uri 'none'; object-src 'none'")]
        try:
            status, mime, body = self.route(env, headers)
        except AccountError as ex:
            status, mime = ex.status, JSON
            if 'retry' in ex.details:
                headers.append(('Retry-After', str(ex.details['retry'])))
            msg = '服务暂不可用，请稍后重试。' if status >= 500 else str(ex)
            body = json.dumps(dict(error=msg, **ex.details)).encode()
        except (ValueError, UnicodeError, RecursionError):
            status, mime, body = 400, JSON, b'{"error":"Invalid request"}'
        except Exception:
            status, mime, body = 503, JSON, b'{"error":"Service unavailable"}'
        if status != 204:
            headers.extend([('Content-Type', mime), ('Content-Length', str(len(body)))])
        start(f'{status} {HTTPStatus(status).phrase}', headers)
        return [] if env['REQUEST_METHOD'] == 'HEAD' or status == 204 else [body]


def main():
    import os
    from waitress import serve
    key = (Path(os.environ['CREDENTIALS_DIRECTORY']) / 'brevo').read_text('ascii').strip()
    if not re.fullmatch('xkeysib-[A-Za-z0-9_-]{32,250}', key):
        raise ValueError('Invalid mail configuration')
    def deliver(email, code):
        Brevo(key, email).send(email, code, password=True)
    accounts = Accounts(Path(os.environ['STATE_DIRECTORY']) / 'players.sqlite3', deliver)
    gateway = Gateway(accounts)
    gateway.previous_guests=os.environ.get('DS_DRAIN_GUESTS')=='1'
    gateway.bridge.chat.start()
    port = 8826 if os.environ.get('DS_ACCOUNT_PAIR')=='1' else 8825
    if gateway.previous_guests:
        port=8827
    serve(gateway, host='127.0.0.1', port=port, threads=13, max_request_body_size=16385,
          max_request_header_size=16384, expose_tracebacks=False, ident='DeepSnooker')


if __name__ == '__main__':
    main()
