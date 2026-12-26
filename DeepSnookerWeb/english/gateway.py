"""Read-only English UI for the existing DeepSnooker Web origin."""
from functools import lru_cache
from http.client import HTTPConnection, HTTPException
from http import HTTPStatus
from pathlib import Path
import re

from locale_ui import PAGES, LOBBIES, FEEDBACK, SWITCH, document, script

HOST = 'direct.deepsnookerstudio.com'
HOME = Path('/opt/deepsnooker-board/public/index.html')
STATIC = re.compile(r'/static/([a-f0-9]{24})/((?:[a-zA-Z0-9_-]+/){0,3}[a-zA-Z0-9_.-]+)')
OLD = {'44f8c9d2b7303d54539fb323': 8794, '671698fe07054ded34cdd30c': 8797}
JS = 'text/javascript; charset=utf-8'
HTML = 'text/html; charset=utf-8'
LIMIT = 3 * 1024 * 1024
PASSTHROUGH = {'content-type', 'set-cookie', 'location', 'referrer-policy',
               'content-security-policy', 'permissions-policy', 'x-frame-options',
               'x-deepsnooker-build', 'cross-origin-opener-policy'}


def fetch(port, path, headers, method='GET'):
    conn = HTTPConnection('127.0.0.1', port, timeout=8)
    try:
        conn.request(method, path, headers=headers)
        res = conn.getresponse()
        data = res.read(LIMIT + 1)
        if len(data) > LIMIT or res.getheader('Content-Encoding'):
            raise ValueError('Unexpected representation')
        return res.status, res.getheaders(), data
    finally:
        conn.close()


def upstream(path, env, method):
    headers = {'Host': HOST, 'X-Real-IP': env.get('HTTP_X_REAL_IP', '127.0.0.1')}
    for name in ('Cookie', 'Origin', 'Sec-Fetch-Site', 'User-Agent'):
        value = env.get('HTTP_' + name.upper().replace('-', '_'))
        if value:
            headers[name] = value
    port = 8802 if path in ('/match', '/docs', '/duel') else 8801
    if (path in ('/game', '/studio', '/flat') or path.endswith(('.css', '.js'))) and '__Host-DeepSnooker=' in headers.get('Cookie', ''):
        status, meta, _ = fetch(8803, '/legacy', headers)
        if status != 200 and status != 204:
            raise ValueError('Cannot confirm table route')
        if any(k.lower() == 'x-ds-old' and v == '1' for k, v in meta):
            port = 8794
    return fetch(port, path, headers, method)


@lru_cache(maxsize=256)
def asset(path):
    match = STATIC.fullmatch(path)
    if not match:
        raise ValueError('Invalid asset')
    prefix, name = match.groups()
    if (name.startswith('vendor/') or not name.endswith(('.js', '.css'))):
        return 307, [('Location', path)], b''
    port = OLD.get(prefix, 8801)
    headers = {'Host': HOST, 'X-Real-IP': '127.0.0.1'}
    status, meta, data = fetch(port, path, headers)
    if status == 404 and port == 8801:
        status, meta, data = fetch(8802, path, headers)
    if status != 200:
        raise FileNotFoundError(path)
    mime = next((v for k, v in meta if k.lower() == 'content-type'), '')
    if mime.split(';')[0] not in ('text/css', 'application/javascript', 'text/javascript'):
        raise ValueError('Unexpected asset')
    body = script(path, data.decode('utf-8')).encode('utf-8')
    return 200, [('Content-Type', mime), ('Cache-Control', 'public, max-age=300')], body


def public_navigation(path, text, en):
    if path not in LOBBIES:
        return text
    # The normal renderer inserts the language switch immediately before
    # the repository link. Remove links only after it has finished.
    text = re.sub(r'(?im)^[ \t]*<a href="https://github\.com/Luisliuu/DeepSnooker(?:/[^"]*)?"[^>]*>.*?</a>[ \t]*\n?', '', text)
    if path == '/docs':
        text = text.replace('以下技术文档来自 GitHub，需要联网查看。', '')
        text = text.replace(' The technical guides below are on GitHub and require an internet connection.', '')
    if path == '/' and en and 'id="language"' not in text:
        link = '<a id="language" lang="zh-CN" hreflang="zh-CN" href="/">中文</a>'
        text = text.replace('<!--language-position-->', link, 1)
    return text


def route(env):
    method = env['REQUEST_METHOD']
    if method not in ('GET', 'HEAD'):
        return 405, [('Allow', 'GET, HEAD')], b''
    url = env['PATH_INFO']
    # The version router always serves the current lobby at /practice,
    # even for a browser that still owns a table on a previous release.
    if url == '/en/tutorial':
        return 307, [('Location', '/en/practice?mode=tutorial')], b''
    if url in ('/en/feedback.js', '/en/switch.js'):
        data = SWITCH if url.endswith('switch.js') else script(url, FEEDBACK)
        return 200, [('Content-Type', JS)], data.encode()
    en = url == '/en' or url.startswith('/en/')
    path = (url[3:] or '/') if en else url
    # Older tabs can still import modules after a catalogue change. Normalise
    # only the read-only static tree, never a page, session or API route.
    if en and path.startswith('/lang-'):
        path = re.sub(r'^/lang-[0-9a-f]{12}(?=/static/)', '', path)
    if en and STATIC.fullmatch(path):
        return asset(path)
    # Older rooms use unversioned modules. They must follow the same room
    # cookie as the document, with neither server nor shared browser caching.
    if en and re.fullmatch(r'/ui/(?:[\w-]+|play/(?:music|sound))\.(?:js|css)', path):
        status, meta, data = upstream(path[3:], env, method)
        mime = next((v for k, v in meta if k.lower() == 'content-type'), '')
        if status != 200 or mime.split(';')[0] not in ('text/css', 'application/javascript', 'text/javascript'):
            return 404, [], b''
        return 200, [('Content-Type', mime)], script(path[3:], data.decode()).encode()
    if en and re.fullmatch(r'/ui/(?:vendor|play)/[\w.-]+\.(?:js|glb|mp3|wav)', path):
        return 307, [('Location', path[3:])], b''
    if path not in PAGES or (not en and path not in LOBBIES):
        return 404, [], b''
    if path == '/':
        data = HOME.read_bytes()
        headers = [('Content-Type', HTML), ('X-DeepSnooker-Portal', '0.8.0')]
        status = 200
    else:
        status, meta, data = upstream(path, env, method)
        headers = [(k, '/en' + v if en and k.lower() == 'location' and
                    re.split('[?#]', v)[0] in PAGES else v)
                   for k, v in meta if k.lower() in PASSTHROUGH]
    if data and any(k.lower() == 'content-type' and 'text/html' in v for k, v in headers):
        data = public_navigation(path, document(path, data.decode('utf-8'), en), en).encode('utf-8')
        headers.append(('Content-Language', 'en-GB' if en else 'zh-CN'))
    return status, headers, data


def application(env, start):
    try:
        status, headers, data = route(env)
    except FileNotFoundError:
        status, headers, data = 404, [], b''
    except (OSError, ValueError, HTTPException):
        status, headers, data = 502, [('Content-Type', HTML)], b'<a href="/">DeepSnooker</a>'
    if not any(k.lower() == 'cache-control' for k, v in headers):
        headers.append(('Cache-Control', 'private, no-store'))
    headers.append(('X-Content-Type-Options', 'nosniff'))
    start(f'{status} {HTTPStatus(status).phrase}', headers)
    return [b'' if env['REQUEST_METHOD'] == 'HEAD' else data]


if __name__ == '__main__':
    from waitress import serve
    serve(application, host='127.0.0.1', port=8816, threads=10, channel_timeout=15,
          max_request_body_size=16384, max_request_header_size=32768)
