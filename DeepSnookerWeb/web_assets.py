"""Public Web assets shared by the server and both packagers. No game imports."""
import gzip
import hashlib
from html import escape
import re

PORTAL = ('/', '/match', '/practice', '/tutorial', '/docs')
TABLE_PAGES = ('/studio', '/flat', '/game')

# Routes are explicit. Adding a file to home/ or play/ alone never exposes it.
HOME = {
    'online.js': 'text/javascript', 'online.css': 'text/css',
    'site.css': 'text/css', 'site.js': 'text/javascript',
    'arena.jpg': 'image/jpeg', 'arena-1920.webp': 'image/webp', 'mark.svg': 'image/svg+xml',
}
PLAY = (
    'tutorial.css', 'tutorial.js', 'lesson-data.js', 'coach.js', 'review.css', 'review.js',
    'play.css', 'controls.css', 'stroke.js', 'view.js', 'camera.js', 'spatial.js', 'views.js',
    'tools.js', 'game.js', 'input.js', 'guides.js', 'ruling.js', 'editor.js', 'match.css',
    'queue.js', 'queue.css', 'live.js', 'bulletin.js', 'options.js', 'scoreboard.js', 'play.js',
    'archive.js', 'archive.css', 'career.js', 'progress.js', 'prediction.js', 'predict-worker.js', 'predictor.js',
)


def routes():
    """Yield URL, path relative to the Web root, MIME type."""
    for url in PORTAL:
        yield url, 'home/docs.html' if url == '/docs' else 'home/index.html', 'text/html'
    for name, mime in HOME.items():
        yield '/home/' + name, 'home/' + name, mime
    yield '/game', 'play/index.html', 'text/html'
    yield '/play/lite.wasm', 'play/lite.wasm', 'application/wasm'
    yield '/table-use.js', 'table-use.js', 'text/javascript'
    for name in PLAY:
        mime = 'text/css' if name.endswith('.css') else 'text/javascript'
        yield '/play/' + name, 'play/' + name, mime


def public_files():
    """Only source paths owned by Web. Studio and the flat client stage their own files."""
    return tuple(dict.fromkeys(path for _, path, _ in routes()))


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


def build_assets(paths, root, table_json, *, usage=False, portal=None):
    """Merge the two clients with the Web shell, then version the static dependency graph."""
    paths = dict(paths)
    paths['/studio'] = paths.pop('/')
    for url, relative, mime in routes():
        path = root / relative
        if portal and relative.startswith('home/'):
            path = portal / relative.removeprefix('home/')
        paths[url] = (path, mime)
    assets = {}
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
            if url in ('/match','/practice'):
                scripts += (b'<link rel="stylesheet" href="/home/online.css">'
                            b'<script defer id="block-online" src="/home/online.js"></script>')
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
                # Public geometry for the renderer and local aiming worker.
                table = escape(table_json.decode()).encode()
                hints = preload(('stroke', 'game', 'input', 'guides', 'editor', 'ruling', 'sound', 'review',
                                 'views', 'camera', 'tools', 'view', 'options', 'scoreboard'))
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
    # Seatless playback shares the table markup, renderer and transport only.
    page = assets['/game'][1].replace(b' data-web="ROOM_NONCE"', b' class="archive"')
    page = page.replace(b'/play/play.js"', b'/play/archive.js"')
    page = page.replace(b'</head>', b'<link rel="stylesheet" href="' + prefix.encode() + b'/play/archive.css"></head>')
    page = page.replace(b'<script defer src="' + prefix.encode() + b'/table-use.js"></script>', b'')
    assets['/replays'] = ('text/html', page, None, None)
    return assets
