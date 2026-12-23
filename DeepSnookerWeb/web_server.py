"""HTTP entry point for the browser edition. Run one process per listening port."""
import argparse
from contextlib import ExitStack
from dataclasses import dataclass
import gzip
import hashlib
from html import escape
from http import HTTPStatus
from http.cookies import SimpleCookie, CookieError
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import socket
import sys
from urllib.parse import parse_qs, quote, urlsplit

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE if (HERE / 'studio').is_dir() else HERE.parent / 'DeepSnookerStudio'))
sys.path.insert(0, str(HERE))
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

from studio.serve import STATIC, STUDIO
from room_server import Conflict, TABLE, VERSIONS, WEB, STATIC as FLAT
from rooms import Rooms, Reject
from friends import Friends
from saves import BrowserSaves
from table_watch import ROOT, TableWatch
from deepsnooker.environment.presets import TRAINING, preset

ALLOWED = frozenset(('restore', 'reset', 'undo', 'redo', 'level', 'cloth', 'decision',
                     'clearance', 'preview', 'step', 'ai', 'tactics', 'suggest', 'cpu'))
JSON = 'application/json'
PORTAL = ('/', '/match', '/practice', '/tutorial', '/docs')
TABLE_PAGES = ('/studio', '/flat', '/game')
PRIVATE = tuple(map(ipaddress.ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
CSP = ("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; "
       "frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'")


def private_ip(value):
    try:
        ip = ipaddress.ip_address(value)
        return any(ip in net for net in PRIVATE)
    except ValueError:
        return False


@dataclass(frozen=True)
class Site:
    bind: str
    port: int
    origin: str
    cloudflare: bool = False

    @property
    def secure(self):
        return self.origin.startswith('https://')

    @property
    def cookie(self):
        return '__Host-DeepSnooker' if self.secure else 'DeepSnookerWeb' + str(self.port)


def site_for(port, lan=None, origin=None, *, cloudflare=False):
    if not 1024 <= port <= 65535:
        raise ValueError('请选择 1024 至 65535 之间的端口。')
    if cloudflare and not origin:
        raise ValueError('--cloudflare 需要用 --origin 指定外部 HTTPS 站点。')
    if origin:
        host = urlsplit(origin).hostname
        if (lan or not host or len(host) > 253 or origin != 'https://' + host or
                not re.fullmatch(r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', host)):
            raise ValueError('反向代理需要单一 HTTPS 站点，例如 https://play.example.com')
        return Site('127.0.0.1', port, origin, cloudflare)
    if lan and not private_ip(lan):
        raise ValueError('局域网模式只接受本机的私有 IPv4 地址。')
    bind = lan or '127.0.0.1'
    return Site(bind, port, f'http://{bind}:{port}')


def encoded(obj):
    return json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()


def version_static(paths):
    # A shared prefix keeps relative module imports in the same generation.
    # Never alias a page, an API route, or anything outside the static allowlist.
    digest = hashlib.sha256(b"ds-static-v2\0")  # Includes Studio and flat runtime URLs.
    for url, (mime, raw) in sorted(paths.items()):
        if mime != 'text/html':
            digest.update(url.encode() + b'\0' + mime.encode() + b'\0' + hashlib.sha256(raw).digest())
    return '/static/' + digest.hexdigest()[:24]


def preload(names):
    return ''.join(f'<link rel="modulepreload" href="/play/{name}.js">' for name in names).encode()


def read_assets(*, usage=False, portal=None):
    assets = {}
    paths = {url: (WEB / name, mime) for url, (name, mime) in FLAT.items()}
    paths.update(STATIC)
    paths['/studio'] = paths.pop('/')
    for url in PORTAL:
        paths[url] = ((portal or HERE / 'home') / ('docs.html' if url == '/docs' else 'index.html'), 'text/html')
    for name, mime in (('site.css', 'text/css'), ('site.js', 'text/javascript'),
                       ('arena.jpg', 'image/jpeg'), ('arena-1920.webp', 'image/webp'),
                       ('mark.svg', 'image/svg+xml')):
        paths['/home/' + name] = ((portal or HERE / 'home') / name, mime)
    paths['/game'] = (HERE / 'play/index.html', 'text/html')
    paths['/table-use.js'] = (HERE / 'table-use.js', 'text/javascript')
    for name in ('tutorial.css', 'tutorial.js', 'lesson-data.js', 'coach.js',
                 'review.css', 'review.js', 'play.css', 'controls.css', 'stroke.js', 'view.js', 'camera.js',
                 'spatial.js', 'views.js', 'tools.js', 'game.js', 'input.js', 'guides.js', 'ruling.js', 'editor.js', 'match.css', 'live.js', 'play.js'):
        mime = 'text/css' if name.endswith('.css') else 'text/javascript'
        paths['/play/' + name] = (HERE / 'play' / name, mime)
    files = {url: (mime, path.read_bytes()) for url, (path, mime) in paths.items()}
    prefix = version_static(files)

    def link(match):
        name = match[2].decode()
        if name in files and files[name][0] != 'text/html':
            return match[1] + prefix.encode() + match[2]
        return match[0]

    for url, (mime, raw) in files.items():
        if url in PORTAL:
            raw = raw.replace(b'PAGE_NAME', (url[1:] or 'home').encode(), 1)
            if url == '/docs' and usage:
                raw = raw.replace(b'<!--USAGE-->', (
                    '<h2>球桌使用统计</h2><p>进入球桌时，本站用第一方 Cookie 生成当日随机标记，'
                    '北京时间零点后更换。手动成功击球后才计入当日玩家。相邻操作间隔用于估算'
                    '游玩时长，超过 90 秒的间隔不计入。统计库不保存 IP、口令或球位，'
                    '当日去重记录于跨日后清除，汇总数据保留 90 天。</p>'
                ).encode())
            scripts = b''
            if url == '/practice':
                scripts += b'<script defer src="/board.js"></script>'
            if url in ('/practice', '/tutorial'):
                scripts += b'<link rel="stylesheet" href="/play/tutorial.css">'
            if url in ('/practice', '/match', '/tutorial'):
                scripts += preload(('game', 'stroke'))
                scripts += (b'<script defer src="/client.js"></script>'
                            b'<script type="module" src="/home/site.js"></script>')
            raw = raw.replace(b'<!--SETUP_SCRIPTS-->', scripts, 1)
        elif url in TABLE_PAGES:
            if b'<html ' not in raw:
                raise RuntimeError('Missing HTML root element')
            raw = raw.replace(b'<html ', b'<html data-web="ROOM_NONCE" ', 1)
            if url == '/game':
                # Public geometry only. State and cue clearance still come from the live session.
                table = escape(encoded(TABLE).decode()).encode()
                hints = preload(('stroke', 'game', 'input', 'guides', 'editor', 'ruling', 'sound', 'review',
                                 'views', 'camera', 'tools', 'view'))
                raw = raw.replace(b'</title>', b'</title><meta name="table" content="' + table + b'">' + hints, 1)
            raw = raw.replace(b'</head>', b'<script defer src="/table-use.js"></script></head>', 1)
        if url in PORTAL or url in TABLE_PAGES:
            raw = re.sub(rb'((?:src|href|srcset)=")(/[^"]+)', link, raw)
        elif url in ('/main.js', '/room.js', '/hand.js', '/soundtrack.js'):
            # Studio loads classic scripts after the renderer and also fetches
            # the hand and audio bank. These root-relative, literal paths must
            # follow this document's build, including for an older open tab.
            # link() only rewrites public assets; API calls remain unversioned.
            raw = re.sub(rb"""((?:script|import|fetch)\(['"])(/[^'"]+)(?=['"])""", link, raw)
        compressed = gzip.compress(raw, compresslevel=5, mtime=0) if len(raw) > 1400 and mime not in ('text/html', 'image/jpeg', 'image/webp', 'audio/mpeg') else None
        etag = 'W/"' + hashlib.sha256(raw).hexdigest()[:32] + '"'
        assets[url] = (mime, raw, compressed, etag)
        if mime != 'text/html':
            assets[prefix + url] = assets[url]
    return assets


def accepts_gzip(header):
    for encoding in header.lower().split(','):
        name, _, quality = encoding.strip().partition(';')
        if name.strip() == 'gzip':
            if not quality:
                return True
            try:
                return 0 < float(quality.strip().removeprefix('q=')) <= 1
            except ValueError:
                return False
    return False


def cookie_value(header, name):
    try:
        value = SimpleCookie(header).get(name)
        return value.value if value else None
    except CookieError:
        return None


class WebApp:
    def __init__(self, site, rooms=None, *, usage=False, save_key=None):
        self.site = site
        self.saves = BrowserSaves(site.origin, save_key)
        self.rooms = rooms or Rooms()
        self.friends = Friends(self.rooms)
        self.assets = read_assets(usage=usage)
        self.layouts = encoded({name: preset(name) for name in TRAINING})

    def enter(self, key, source, *, existing_only=False):
        entry = self.rooms.enter(key, source, existing_only=existing_only)
        if entry is None:
            return None
        sid, nonce = entry
        cookie = f'{self.site.cookie}={sid}; Path=/; HttpOnly; SameSite=Lax'
        if self.site.secure:
            cookie += '; Secure'
        return sid, nonce, [('Set-Cookie', cookie)]

    def route(self, env):
        site = self.site
        method, path = env['REQUEST_METHOD'], env['PATH_INFO']
        source = env.get('REMOTE_ADDR', '')
        if site.bind != '127.0.0.1' and not private_ip(source):
            raise Reject(403, '仅限局域网。')
        if env.get('HTTP_HOST', '').lower() != urlsplit(site.origin).netloc:
            raise Reject(403, '访问地址与服务器配置不符。')
        origin = env.get('HTTP_ORIGIN')
        if origin is not None and origin != site.origin:
            raise Reject(403, '请求来源不符。')
        get = method in ('GET', 'HEAD')
        if site.secure:
            # Only trust the header written by the configured local gateway.
            # Never fall back to a client-supplied forwarding chain.
            if source != '127.0.0.1':
                raise Reject(403, '仅接受本机网关的请求。')
            header = 'HTTP_CF_CONNECTING_IP' if site.cloudflare else 'HTTP_X_REAL_IP'
            client = env.get(header, '')
            try:
                if '%' in client:
                    raise ValueError
                source = str(ipaddress.ip_address(client))
            except ValueError:
                raise Reject(403, '未收到网关写入的客户端地址。') from None
            if site.cloudflare:
                proto = env.get('HTTP_X_FORWARDED_PROTO')
                if proto == 'http' and get:
                    target = site.origin + '/' + quote(path.encode('latin-1')).lstrip('/')
                    return 308, 'text/plain', b'', [('Location', target)]
                if proto != 'https' or env.get('wsgi.url_scheme') != 'https':
                    raise Reject(403, '请通过配置的 HTTPS 站点访问。')
        if not get and method != 'POST':
            raise Reject(405, '请求方法不支持。')
        if get and path == '/play':
            return 303, 'text/html', b'', [('Location', '/practice')]
        if get and path == '/healthz':
            return 200, JSON, encoded(dict(ok=True, studio=STUDIO)), []
        key = cookie_value(env.get('HTTP_COOKIE', ''), site.cookie)
        friend_cookie = site.cookie + 'Friend'
        member = cookie_value(env.get('HTTP_COOKIE', ''), friend_cookie)
        if get and path == '/duel':
            access = self.friends.page_access(member)
            if not access:
                return 303, 'text/html', b'', [('Location', '/match#friends')]
            seat_nonce, viewer = access
            env['ds.viewer'] = viewer
            raw = self.assets['/game'][1].replace(b'ROOM_NONCE', seat_nonce.encode(), 1)
            tag = b'<html data-friend="watch" ' if viewer else b'<html data-friend="1" '
            return 200, 'text/html', raw.replace(b'<html ', tag, 1), []
        if get and path in self.assets:
            mime, raw, compressed, etag = self.assets[path]
            if mime != 'text/html':
                policy = ('public, max-age=31536000, immutable' if path.startswith('/static/')
                          else 'public, max-age=0, must-revalidate')
                headers = [('Cache-Control', policy), ('Vary', 'Accept-Encoding')]
                headers.append(('ETag', etag))
                if env.get('HTTP_IF_NONE_MATCH') == etag:
                    return 304, mime, b'', headers
                if compressed and accepts_gzip(env.get('HTTP_ACCEPT_ENCODING', '')):
                    headers.append(('Content-Encoding', 'gzip'))
                    raw = compressed
                return 200, mime, raw, headers
            if method == 'HEAD':
                return 200, mime, b'', []
            if path in PORTAL:
                if path == '/practice' and env.get('QUERY_STRING') == 'mode=tutorial':
                    raw = self.assets['/tutorial'][1]
                return 200, mime, raw, []
            entry = self.enter(key, source, existing_only=path == '/game')
            if entry is None:
                return 303, 'text/html', b'', [('Location', '/practice?expired')]
            _, nonce, headers = entry
            return 200, mime, raw.replace(b'ROOM_NONCE', nonce.encode(), 1), headers

        if env.get('HTTP_SEC_FETCH_SITE', 'same-origin') not in ('same-origin', 'none'):
            raise Reject(403, '只接受本站请求。')
        if get and path == '/api/layouts':
            return 200, JSON, self.layouts, []
        if get and path == '/api/session':
            return 200, JSON, encoded(self.rooms.summary(key)), []
        if get and path in ('/api/versions', '/api/table'):
            return 200, JSON, encoded(VERSIONS if path == '/api/versions' else TABLE), []
        friend = path.startswith('/api/friend/')
        cmd = path[len('/api/friend/'):] if friend else path[5:]
        nonce = env.get('HTTP_X_DEEPSNOOKER_ROOM')
        if get and friend and cmd in ('status','state'):
            query = parse_qs(env.get('QUERY_STRING', ''), max_num_fields=4)
            result = self.friends.handle(cmd, member, nonce, since=query.get('since', [None])[0],
                                         presence=query.get('peer', [None])[0], cursor=query.get('cue', [None])[0])
            return (204, JSON, b'', []) if result is None else (200, JSON, encoded(result), [])
        data, since = None, None
        if get and path == '/api/state':
            cmd = 'state'
            since = parse_qs(env.get('QUERY_STRING', ''), max_num_fields=4).get('since', [None])[0]
        elif method == 'POST' and path.startswith('/api/') and (friend or cmd in ALLOWED or cmd in ('enter','activity')):
            if origin != site.origin:
                raise Reject(403, '不接受缺少本站来源的写操作。')
            if env.get('CONTENT_TYPE', '').split(';')[0].strip().lower() != JSON:
                raise Reject(415, '请使用 JSON。')
            length = int(env.get('CONTENT_LENGTH') or 0)
            if not 0 < length <= 16384:
                raise Reject(413, '请求大小无效。')
            data = json.loads(env['wsgi.input'].read(length).decode('utf8'))
            if friend:
                if not isinstance(data, dict):
                    raise Reject(400, '需要房间参数。')
                if cmd in ('create','join','watch'):
                    token, result = self.friends.enter(cmd, member, source, data)
                    cookie = f'{friend_cookie}={token}; Path=/; HttpOnly; SameSite=Lax'
                    if site.secure:
                        cookie += '; Secure'
                    return 200, JSON, encoded(result), [('Set-Cookie', cookie)]
                if cmd not in ('ready','leave','step','decision','again','concede','preview','clearance','activity','aim'):
                    raise Reject(403, '好友赛不允许此操作。')
                result = self.friends.handle(cmd, member, nonce, data)
                return (204, JSON, b'', []) if result is None else (200, JSON, encoded(result), [])
            if cmd == 'enter':
                # A deliberate start obtains the same credentials as entering
                # a table page. Only /api/reset can replace the observed lie.
                if data != {}:
                    raise Reject(400, '进入球房不接受球局参数。')
                sid, nonce, headers = self.enter(key, source)
                return 200, JSON, encoded(dict(nonce=nonce, table=self.rooms.summary(sid))), headers
            if cmd == 'activity':
                if data != {}:
                    raise Reject(400, '活动通知不接受参数。')
            elif not isinstance(data, dict) or type(data.get('version')) is not int:
                raise Reject(400, '缺少球局版本。')
        else:
            raise Reject(404, '没有这个资源。')
        wants_save = cmd == 'restore' or env.get('HTTP_X_DEEPSNOOKER_SAVE') == '1'
        if cmd == 'reset' and env.get('ds.replace'):
            result = self.rooms.replace_frame(key,nonce,data,env['ds.replace'],self.saves if wants_save else None)
            return 200, JSON, encoded(result), []
        result = self.rooms.handle(key, env.get('HTTP_X_DEEPSNOOKER_ROOM'), cmd, data, since,
                                   saves=self.saves if wants_save else None)
        if result is None:
            return 204, JSON, b'', []
        return 200, JSON, encoded(result), []

    def __call__(self, env, start_response):
        try:
            code, mime, raw, headers = self.route(env)
        except Reject as exc:
            code, mime, raw, headers = exc.status, JSON, encoded(dict(error=str(exc))), []
            if code in (429, 503):
                headers.append(('Retry-After', '3'))
        except Conflict:
            code, mime, raw, headers = 409, JSON, encoded(dict(error='球局已变化，等待同步后请重试。')), []
        except (TypeError, KeyError, IndexError, ValueError, OverflowError, RecursionError) as exc:
            msg = str(exc) if type(exc) is ValueError and any('\u4e00' <= ch <= '\u9fff' for ch in str(exc)) else '请求参数无效。'
            code, mime, raw, headers = 400, JSON, encoded(dict(error=msg[:160])), []
        except Exception:
            logging.exception('Web request failed')
            code, mime, raw, headers = 500, JSON, encoded(dict(error='处理失败，请刷新重试。')), []
        if code in (429, 503) and env['PATH_INFO'] in TABLE_PAGES:
            raw = ('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>DeepSnooker</title>'
                   '<body><h1>DeepSnooker</h1><p>' + json.loads(raw)['error'] + '</p>'
                   '<a href="">刷新球房</a>　<a href="/">返回首页</a></body></html>').encode()
            mime = 'text/html'
        if not any(k == 'Cache-Control' for k, _ in headers):
            headers.append(('Cache-Control', 'private, no-store'))
        if code not in (204, 304):
            if mime == JSON and len(raw) > 1400 and accepts_gzip(env.get('HTTP_ACCEPT_ENCODING', '')):
                raw = gzip.compress(raw, compresslevel=2)
                headers += [('Content-Encoding', 'gzip'), ('Vary', 'Accept-Encoding')]
            headers.append(('Content-Length', str(len(raw))))
            headers.append(('Content-Type', mime + ('; charset=utf-8' if mime.startswith('text/') or mime == JSON else '')))
        headers += [('Content-Security-Policy', CSP), ('X-Content-Type-Options', 'nosniff'),
                    ('Referrer-Policy', 'same-origin'), ('Cross-Origin-Resource-Policy', 'same-origin')]
        start_response(f'{int(code)} {HTTPStatus(code).phrase}', headers)
        return [] if code in (204, 304) or env['REQUEST_METHOD'] == 'HEAD' else [raw]


def choose_ip():
    ips = sorted({x[4][0] for x in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
                  if private_ip(x[4][0])})
    for i, address in enumerate(ips, 1):
        print(f'  {i}. {address}')
    answer = input('输入要监听的网卡编号或本机局域网 IPv4 地址（仅限受信任网络）：').strip()
    return ips[int(answer)-1] if answer.isdecimal() and 1 <= int(answer) <= len(ips) else answer


def main():
    from waitress import create_server
    p = argparse.ArgumentParser(description='DeepSnooker Web')
    p.add_argument('--port', type=int, default=8791)
    modes = p.add_mutually_exclusive_group()
    modes.add_argument('--lan', nargs='?', const='ask', metavar='PRIVATE_IP')
    modes.add_argument('--origin', help='External HTTPS origin served by a local reverse proxy')
    p.add_argument('--cloudflare', action='store_true', help='Use --origin with cloudflared on this host')
    opening = p.add_mutually_exclusive_group()
    opening.add_argument('--open-site', action='store_true', help='本机服务就绪后打开项目首页')
    opening.add_argument('--open-play', action='store_true', help='本机服务就绪后打开训练选择')
    p.add_argument('--tables', type=int, default=32)
    p.add_argument('--idle-minutes', type=int, default=60)
    p.add_argument('--inactive-seconds', type=int, default=180, help='无操作释放名额的秒数')
    p.add_argument('--absent-seconds', type=int, default=90, help='无有效请求释放名额的秒数')
    p.add_argument('--jobs', type=int, default=2)
    p.add_argument('--parallel', action='store_true', help='独立进程计算击球和 AI，正式出杆优先')
    p.add_argument('--save-key', type=Path, help='浏览器存档签名密钥路径，更新服务时保留同一私有文件')
    p.add_argument('--usage-dir', type=Path, help='在指定的私有目录记录每日汇总，仅用于 HTTPS 站点')
    args = p.parse_args()
    if not (1 <= args.jobs <= 8 and 1 <= args.tables <= 256 and 1 <= args.idle_minutes <= 1440):
        p.error('jobs 范围为 1–8，tables 为 1–256，idle-minutes 为 1–1440。')
    if not (30 <= args.absent_seconds <= args.inactive_seconds <= 86400):
        p.error('需要 30 ≤ absent-seconds ≤ inactive-seconds ≤ 86400。')
    try:
        address = choose_ip() if args.lan == 'ask' else args.lan
        if args.lan is not None and not address:
            raise ValueError('请选择有效的网卡编号或输入局域网地址。')
        site = site_for(args.port, address, args.origin, cloudflare=args.cloudflare)
    except ValueError as exc:
        p.error(str(exc))
    if (args.open_play or args.open_site) and (args.lan or args.origin):
        p.error('自动打开浏览器只用于本机试打。')
    if args.usage_dir is not None and not site.secure:
        p.error('--usage-dir 需要使用 --origin 指定 HTTPS 站点。')
    app = WebApp(site, Rooms(args.tables, args.idle_minutes * 60, args.jobs,
                             inactive=args.inactive_seconds, absent=args.absent_seconds),
                 usage=args.usage_dir is not None, save_key=args.save_key)
    collector = None
    if args.usage_dir is not None:
        from usage import Usage
        args.usage_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        collector = Usage(app, args.usage_dir, ROOT / 'runs' / f'usage-{site.port}.json')
    # Leave HTTP threads available for state reads, diagnostics and heartbeats.
    backlog = min(30, max(0, args.tables - args.jobs)) if args.parallel else 0
    threads = args.jobs + backlog + (10 if args.parallel else 6)
    proxy = {}
    if site.cloudflare:
        proxy = dict(trusted_proxy=site.bind, trusted_proxy_headers={'x-forwarded-proto'},
                     clear_untrusted_proxy_headers=True)
    try:
        server = create_server(collector or app, host=site.bind, port=site.port, threads=threads,
                               connection_limit=128, max_request_header_size=16384,
                               max_request_body_size=16385, channel_timeout=100 if args.parallel else 45,
                               expose_tracebacks=False, ident='DeepSnooker', **proxy)
    except OSError as exc:
        p.error(f'无法监听 {site.bind}:{site.port}。请检查网卡地址及端口是否被占用。{exc}')
    print(f'DeepSnooker Web  ·  Studio {STUDIO}\n'
          f'首页 {site.origin}/\n对战 {site.origin}/match\n训练 {site.origin}/practice\n'
          f'3D   {site.origin}/studio\n2D   {site.origin}/flat\n'
          f'监听 {site.bind}:{site.port}  ·  {args.tables} 桌上限  ·  无操作 {app.rooms.inactive} 秒或失联 {app.rooms.absent} 秒腾桌\n'
          f'进度最多暂存 {args.idle_minutes} 分钟，满桌时优先替换。查看本机 Monitor.html#{site.port}\n'
          '请保留窗口。按 Ctrl+C 停止，重启后可在原浏览器恢复已保存的进度。', flush=True)
    if args.open_play or args.open_site:
        import webbrowser
        webbrowser.open(site.origin + ('/practice' if args.open_play else '/'))
    try:
        with ExitStack() as stack:
            if args.parallel:
                from compute import Scheduler
                app.rooms.scheduler = stack.enter_context(Scheduler(args.jobs, backlog))
            stack.enter_context(TableWatch(app.rooms, site.port))
            if collector is not None:
                stack.enter_context(collector)
            server.run()
    finally:
        server.close()


if __name__ == '__main__':
    main()
