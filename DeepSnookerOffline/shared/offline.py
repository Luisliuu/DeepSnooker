"""A private, in-process game. Native shells supply the session cookie."""
import os
import sys
import json
import secrets
import socket
import threading
from pathlib import Path
os.environ['OPENBLAS_NUM_THREADS'] = '1'
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from waitress import create_server
from web_server import site_for, cookie_value
from language import OfflineGame
from rooms import Rooms

_session = None
_guard = threading.Lock()

def start(*, desktop=False):
    global _session
    with _guard:
        if _session is not None:
            return _session
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        elif os.name == 'posix':
            # Android WebView scopes its storage to the port. A quick restart can
            # leave accepted connections in TIME_WAIT. Reuse only those, never a
            # live listener (SO_REUSEPORT remains off).
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        # A stable origin preserves local preferences. If busy use a private free port.
        try:
            sock.bind(('127.0.0.1', 38671))
        except OSError:
            sock.bind(('127.0.0.1', 0))
        site = site_for(sock.getsockname()[1])
        sock.listen(16)
        token = secrets.token_hex(32)
        table = Rooms(capacity=1, jobs=1, idle=10**9, inactive=10**9, absent=10**9)
        storage=Path(os.environ.get('LOCALAPPDATA',str(Path(__file__).resolve().parent.parent))) / 'DeepSnookerOffline' / 'saves'
        if desktop:
            storage = (Path.home()/'Library/Application Support' if sys.platform == 'darwin'
                       else Path(os.environ['LOCALAPPDATA']))/'DeepSnookerStudio'/'practice'
        game = OfflineGame(site, table, save_key=storage/'resume.key')
        cookie = 'DSPractice'+str(site.port) if desktop else 'DSOffline'
        def private(env, respond):
            value = cookie_value(env.get('HTTP_COOKIE', ''), cookie) or ''
            if (env.get('REMOTE_ADDR') != '127.0.0.1' or not value.isascii()
                    or not secrets.compare_digest(token, value)):
                respond('403 Forbidden', [('Content-Length','0'),('Cache-Control','no-store')])
                return []
            if env['PATH_INFO']=='/duel' or env['PATH_INFO'].startswith('/api/friend/'):
                respond('404 Not Found', [('Content-Length','0'),('Cache-Control','no-store')])
                return []
            return game(env, respond)
        server = create_server(private, sockets=[sock], threads=4, channel_timeout=35,
                               max_request_body_size=16384, connection_limit=24,
                               outbuf_overflow=4*1024*1024, clear_untrusted_proxy_headers=True)
        threading.Thread(target=server.run, name='DeepSnooker', daemon=True).start()
        _session = site.origin + ' ' + token
        return _session

def self_test():
    from http.client import HTTPConnection
    from urllib.parse import urlsplit
    import numpy as np
    origin, secret = start().split()
    addr = urlsplit(origin)
    cookies = {}
    nonce = ''
    def request(path, body=None, expected=200):
        nonlocal nonce
        con = HTTPConnection(addr.hostname, addr.port, timeout=60)
        headers = {'Cookie': '; '.join(k+'='+v for k,v in cookies.items()),
                   'X-DeepSnooker-Room':nonce,'Origin': origin, 'Content-Type':'application/json'}
        con.request('GET' if body is None else 'POST',path,
                    None if body is None else json.dumps(body),headers)
        res = con.getresponse()
        payload = res.read()
        con.close()
        if res.status != expected:raise RuntimeError((path,res.status,payload[:300]))
        if res.getheader('Set-Cookie'):
            k,v=res.getheader('Set-Cookie').split(';')[0].split('=',1)
            cookies[k]=v
        if res.getheader('Content-Type','').startswith('application/json'):
            obj=json.loads(payload)
            if 'nonce' in obj:nonce=obj['nonce']
            return obj
        return payload
    request('/',expected=403)
    request('/en',expected=403)
    cookies['DSOffline']=secret
    for path in ('/', '/docs','/match','/practice','/vendor/three.js','/play/sound.js',
                 '/play/table.wav','/play/afterhours.mp3','/play/rainlight.mp3','/play/frame-three.mp3',
                 '/vendor/open-palm.glb','/api/layouts'):
        assert request(path),path
    request('/duel',expected=404)
    request('/api/friend/status',expected=404)
    assert b'English' in request('/')
    assert b'Tutorial' in request('/en')
    assert request('/tutorial').count(b'name="course"')==4
    assert b'Table controls' in request('/en/tutorial')
    assert b'friendMode' not in request('/en/match')
    v=request('/api/enter',{})['table']['version']
    for path in ('/game','/studio','/flat','/en/game','/en/studio','/en/flat'):assert nonce.encode() in request(path)
    action={'azimuth_deg':90, 'drive':2.6}
    assert request('/api/preview',dict(version=v,action=action))
    state=request('/api/step',dict(version=v,action=action))['state']
    assert state['version']==v+1
    v=state['version']
    state=request('/api/reset',dict(version=v,mode='match',preset='rack',cpu=0,level='club'))['state']
    shot=request('/api/cpu',dict(version=state['version']))['state']
    assert shot['version']>state['version'] and shot['shots']>=1
    state=request('/api/reset',dict(version=shot['version'],mode='match',preset='rack',cpu=None))['state']
    assert state['cpu'] is None
    return dict(ok=True,practice=True,private=True,ai_shots=shot['shots'],
                local_duel=True,numpy=np.__version__,versions=request('/api/versions'))

if __name__=='__main__':
    if '--self-test' in sys.argv:
        print(json.dumps(self_test(),ensure_ascii=True),flush=True)
    else:
        print(start(),flush=True)
        # The dedicated pipe closes automatically even on launcher failure.
        sys.stdin.buffer.read(1)
    os._exit(0)
