"""Small loopback-only comment inbox. A separate OS user owns its SQLite file."""
import argparse
from contextlib import closing
import hashlib
import http.client
from http.cookies import SimpleCookie, CookieError
from http import HTTPStatus
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import unicodedata

RETENTION = 90 * 86400
PAGE = 25
MAX_ROWS = 20000
KINDS = ('idea', 'problem', 'other')
HEADERS = [('Content-Type', 'application/json; charset=utf-8'),
           ('Cache-Control', 'private, no-store'), ('X-Content-Type-Options', 'nosniff'),
           ('Cross-Origin-Resource-Policy', 'same-origin'),
           ('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")]


class Monitor:
    """Reuse the private monitor's read check. Never accept a browser-supplied role."""
    def __init__(self, host, port, cookie):
        self.host, self.port, self.cookie = host, port, cookie

    def check(self, env, ip):
        try:
            token = SimpleCookie(env.get('HTTP_COOKIE', '')).get(self.cookie)
        except CookieError:
            return 401
        if not token or not re.fullmatch(r'[\w-]{43}', token.value, re.ASCII):
            return 401
        with closing(http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)) as c:
            c.request('GET', '/monitor/data', headers={
                'Host': self.host, 'Cookie': self.cookie + '=' + token.value,
                'X-Real-IP': ip, 'Sec-Fetch-Site': 'same-origin'})
            reply = c.getresponse()
            if reply.status != 200:
                return reply.status if reply.status in (401, 403, 429) else 503
            if not reply.getheader('Content-Type', '').startswith('application/json'):
                return 503
            data = json.loads(reply.read(2097153))
            return 200 if isinstance(data, dict) and isinstance(data.get('tables'), list) else 503


class Inbox:
    def __init__(self, db, monitor, now=time.time):
        self.db, self.monitor, self.now = db, monitor, now
        self.guard = threading.Lock()
        self.salt, self.recent = secrets.token_bytes(32), {}
        with closing(sqlite3.connect(db)) as con, con:
            con.execute('''CREATE TABLE IF NOT EXISTS comments(
                id INTEGER PRIMARY KEY AUTOINCREMENT, created INTEGER NOT NULL,
                kind TEXT NOT NULL, message TEXT NOT NULL)''')
            con.execute('CREATE INDEX IF NOT EXISTS by_age ON comments(created)')
        self.prune()

    def prune(self):
        with closing(sqlite3.connect(self.db)) as con, con:
            con.execute('PRAGMA secure_delete=ON')
            con.execute('DELETE FROM comments WHERE created <= ?', (int(self.now())-RETENTION,))

    def allow(self, ip, now):
        # Used only in RAM for throttling. Never write a client identifier to the inbox.
        key = hashlib.blake2s(ip.encode(), key=self.salt).digest()
        with self.guard:
            if len(self.recent) >= 4096:
                self.recent = {k:v for k,v in self.recent.items() if v[-1] > now-600}
            hits = [t for t in self.recent.get(key, []) if t > now-600]
            if (hits and hits[-1] > now-15) or len(hits) >= 5:
                return False
            if len(self.recent) >= 4096 and key not in self.recent:
                return False
            self.recent[key] = hits + [now]
            return True

    def submit(self, env, ip):
        if env.get('CONTENT_TYPE', '').partition(';')[0].strip().lower() != 'application/json':
            return 415, {}
        length = env.get('CONTENT_LENGTH', '')
        if not re.fullmatch('[0-9]{1,4}', length) or not 1 <= int(length) <= 4096:
            return 413, {}
        try:
            data = json.loads(env['wsgi.input'].read(int(length)).decode('utf-8'))
            if not isinstance(data, dict) or set(data) != {'kind', 'message'}:
                return 400, {}
            kind, text = data['kind'], data['message']
            if kind not in KINDS or not isinstance(text, str):
                return 400, {}
            text = unicodedata.normalize('NFC', text.replace('\r\n', '\n')).strip()
            if (not 1 <= len(text) <= 500 or
                    any(c != '\n' and unicodedata.category(c) in ('Cc', 'Cs') for c in text) or
                    not any(c.isprintable() and not c.isspace() for c in text)):
                return 400, {}
        except (ValueError, RecursionError):
            return 400, {}
        now = int(self.now())
        if not self.allow(ip, now):
            return 429, {}
        with closing(sqlite3.connect(self.db, timeout=3)) as con, con:
            con.execute('BEGIN IMMEDIATE')
            if con.execute('SELECT COUNT(*) FROM comments').fetchone()[0] >= MAX_ROWS:
                return 503, {}
            con.execute('INSERT INTO comments(created, kind, message) VALUES (?,?,?)', (now, kind, text))
        return 201, {'ok': True}

    def route(self, e):
        method, path = e['REQUEST_METHOD'], e['PATH_INFO']
        host = self.monitor.host
        if e.get('REMOTE_ADDR') != '127.0.0.1' or e.get('HTTP_HOST', '').lower() != host:
            return 403, {}
        if e.get('HTTP_SEC_FETCH_SITE', 'none') not in ('none', 'same-origin'):
            return 403, {}
        if (method == 'POST' or 'HTTP_ORIGIN' in e) and e.get('HTTP_ORIGIN') != 'https://'+host:
            return 403, {}
        try:
            ip = str(ipaddress.ip_address(e.get('HTTP_X_REAL_IP', '')))
        except ValueError:
            return 403, {}
        query = e.get('QUERY_STRING', '')
        if path == '/notices/comments':
            if method != 'POST':
                return 405, {}
            if query:
                return 400, {}
            return self.submit(e, ip)
        if path != '/monitor/comments':
            return 404, {}
        if method != 'GET':
            return 405, {}
        status = self.monitor.check(e, ip)
        if status != 200:
            return status, {}
        if query and not re.fullmatch('before=[1-9][0-9]{0,17}', query):
            return 400, {}
        before = int(query[7:]) if query else (1 << 63)-1
        with closing(sqlite3.connect(self.db, timeout=3)) as con:
            con.row_factory = sqlite3.Row
            rows = con.execute('SELECT * FROM comments WHERE id < ? AND created > ? ORDER BY id DESC LIMIT ?',
                               (before, int(self.now())-RETENTION, PAGE+1)).fetchall()
        return 200, {'comments': [dict(r) for r in rows[:PAGE]],
                     'next': rows[PAGE-1]['id'] if len(rows)>PAGE else None}

    def __call__(self, env, start):
        try:
            status, result = self.route(env)
        except (sqlite3.Error, OSError, http.client.HTTPException, ValueError, RecursionError):
            status, result = 503, {}
        body = json.dumps(result, ensure_ascii=False).encode('utf-8')
        start(f'{status} {HTTPStatus(status).phrase}', HEADERS + [('Content-Length', str(len(body)))])
        return [body]


def main():
    from waitress import serve
    cli = argparse.ArgumentParser()
    cli.add_argument('--db', type=Path, required=True)
    cli.add_argument('--host', required=True)
    cli.add_argument('--cookie', required=True)
    cli.add_argument('--monitor', type=int, required=True)
    cli.add_argument('--port', type=int, required=True)
    args = cli.parse_args()
    if (not re.fullmatch('[a-z0-9.-]+', args.host) or not re.fullmatch('[A-Za-z0-9_-]+', args.cookie)
            or args.port == args.monitor or not all(1024 <= n <= 65535 for n in (args.monitor, args.port))):
        cli.error('Invalid local service configuration')
    os.umask(0o077)
    inbox = Inbox(args.db, Monitor(args.host, args.monitor, args.cookie))
    def expire():
        while True:
            time.sleep(3600)
            try:
                inbox.prune()
            except sqlite3.Error:
                print('Comment expiration delayed', flush=True)
    threading.Thread(target=expire, daemon=True).start()
    serve(inbox, listen=f'127.0.0.1:{args.port}', threads=3, connection_limit=48,
          max_request_body_size=4096, max_request_header_size=16384, channel_timeout=20,
          expose_tracebacks=False, ident='DeepSnooker')


if __name__ == '__main__':
    main()
