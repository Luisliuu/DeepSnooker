"""Exercise the actual gateway routes with local certificates and ephemeral ports."""
from contextlib import ExitStack
from http.client import HTTPConnection
import json
from pathlib import Path
import re
import socket
import ssl
import subprocess
from tempfile import TemporaryDirectory
import time

from host import LOCAL, HERE, CADDY, GAME_PORT, check, running, backend, gateway_env


def choose_ports():
    with socket.socket() as one, socket.socket() as two:
        one.bind((LOCAL, 0))
        two.bind((LOCAL, 0))
        return one.getsockname()[1], two.getsockname()[1]


def setup(work, host, bind, game, tls):
    env = gateway_env(host, bind)
    for key in ('APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME'):
        env[key] = str(work)
    result = subprocess.run([CADDY, 'adapt', '--config', HERE / 'Caddyfile', '--validate'],
                            cwd=work, env=env, check=True, stdout=subprocess.PIPE, timeout=25)
    config = json.loads(result.stdout)
    apps = config['apps']
    server, = apps['http']['servers'].values()
    site, = server['routes']
    policy, = apps['tls']['automation']['policies']
    issuer, = policy['issuers']
    limit, proxy = site['handle'][0]['routes'][0]['handle']
    check(config['admin']['disabled'] and server['listen'] == [f'{bind}:443']
          and server['automatic_https']['disable_redirects'] and server['strict_sni_host']
          and server['protocols'] == ['h1', 'h2'] and site['match'] == [{'host': [host]}]
          and policy['subjects'] == [host] and issuer['module'] == 'acme'
          and issuer['challenges']['http']['disabled'] and limit['max_size'] == 16384
          and proxy['upstreams'] == [{'dial': f'{LOCAL}:{GAME_PORT}'}]
          and apps['pki']['certificate_authorities']['local']['install_trust'] is False
          and config['storage'] == {'module': 'file_system', 'root': './private'},
          '网关配置校验失败。')
    # Keep the proxy routes intact. No ACME clients, system trust changes or public listeners.
    server['listen'] = [f'{LOCAL}:{tls}']
    server['automatic_https'] = {'disable': True}
    server['tls_connection_policies'] = [{}]
    proxy['upstreams'] = [{'dial': f'{LOCAL}:{game}'}]
    apps['tls'] = {'certificates': {'automate': [host]},
                   'automation': {'policies': [{'issuers': [{'module': 'internal'}]}]}}
    (work / 'gateway.json').write_text(json.dumps(config), encoding='ascii')
    return env


def wait_for_tls(work, game, tls, processes, host):
    root = work / 'private/pki/authorities/local/root.crt'
    deadline = time.monotonic() + 25
    last = '临时根证书未生成'
    while time.monotonic() < deadline:
        check(all(p.poll() is None for p in processes), '本机测试进程提前结束。')
        if root.exists():
            try:
                ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
                # Pass PEM data directly so OpenSSL need not decode a Windows path.
                ctx.load_verify_locations(cadata=root.read_text(encoding='ascii'))
                with socket.create_connection((LOCAL, game), 1):
                    pass
                with socket.create_connection((LOCAL, tls), 1) as raw:
                    with ctx.wrap_socket(raw, server_hostname=host) as channel:
                        print('1/5  本机证书链、主机名验证通过', channel.version())
                return ctx
            except (PermissionError, ssl.SSLCertVerificationError):
                raise
            except OSError as exc:
                last = repr(exc)
        time.sleep(0.15)
    raise TimeoutError(f'本机 HTTPS 未能在 25 秒内就绪。{last}')


def exercise(port, ctx, host):
    origin = 'https://' + host

    def call(path, seat=None, data=None, status=200, **extra):
        headers = {'Host': host, 'X-Real-IP': 'not-an-ip', **extra}
        if seat:
            headers.update({'Cookie': seat[0], 'X-DeepSnooker-Room': seat[1]})
        body = None
        if data is not None:
            headers.setdefault('Origin', origin)
            headers['Content-Type'] = 'application/json'
            body = json.dumps(data).encode()
        # Like a local port forward. No external name resolution or proxy.
        with socket.create_connection((LOCAL, port), 10) as raw:
            with ctx.wrap_socket(raw, server_hostname=host) as channel:
                conn = HTTPConnection(LOCAL, port, timeout=10)
                conn.sock = channel
                try:
                    conn.request('GET' if body is None else 'POST', path, body, headers)
                    response = conn.getresponse()
                    content = response.read()
                    check(response.status == status, f'{path} HTTP {response.status}，预期 {status}')
                    if path.startswith('/api/') or response.getheader('Set-Cookie'):
                        check('no-store' in response.getheader('Cache-Control', ''), '动态响应被缓存')
                    if response.getheader('Content-Type', '').startswith('application/json') and content:
                        content = json.loads(content)
                    return content, response.getheader('Set-Cookie', '')
                finally:
                    conn.close()

    def credentials(cookie, nonce):
        check(cookie.startswith('__Host-DeepSnooker=') and
              all(x in cookie.split('; ') for x in ('Secure', 'Path=/', 'HttpOnly', 'SameSite=Lax')),
              '安全会话 Cookie 缺少必要属性')
        return cookie.split(';')[0], nonce

    def join(path, old=None):
        page, cookie = call(path, old)
        return credentials(cookie, re.search(rb'data-web="([^"]+)"', page)[1].decode())

    health = call('/healthz')[0]
    check(health['ok'] is True, '健康检查失败')
    check(len(call('/vendor/three.js')[0]) > 1000, '3D 资源异常')
    print('2/5  HTTPS 反向代理、客户端地址覆盖、3D 资源正常  Studio', health['studio'])
    for path in ('/', '/practice', '/match', '/tutorial', '/docs'):
        body, cookie = call(path)
        check(not cookie and b'DeepSnooker' in body, '首页导航异常')
    check(set(call('/api/layouts')[0]) == {'practice','longpot','lineup','pink_t','around_black','cushions'}, '训练球形异常')
    entry, cookie = call('/api/enter', data={})
    a = credentials(cookie, entry['nonce'])
    b = join('/studio')
    check(a != b and join('/game', a) == a and join('/flat', a) == a, '跨视图会话异常')
    match = call('/api/reset', b, dict(version=1, mode='match', preset='rack', level='expert', cpu=1))[0]
    check(len(match['state']['balls']) == 22, '对战开球异常')
    call('/api/reset', a, dict(version=1, mode='practice', preset='draw'))
    before = call('/api/state', b)[0]
    print('3/5  安全 Cookie、同桌 3D / 2D 切换、两位访客独立建桌通过')
    shot = dict(version=2, action=dict(drive=1.3, azimuth_deg=90))
    preview = call('/api/preview', a, shot)[0]
    played = call('/api/step', a, shot)[0]
    check(played['paths'] and preview['paths'] == played['paths']
          and played['state']['version'] == 3 and call('/api/state', b)[0] == before,
          '预览、击球或访客隔离不符合预期')
    print('4/5  预览与实际模拟轨迹一致，另一桌状态保持不变')
    call('/api/reset', a, {'version': 3}, status=403, Origin='https://other.invalid')
    call('/api/state', (a[0], b[1]), status=410)
    call('/api/undo', a, {'version': 3})
    call('/api/redo', a, {'version': 4})
    check(call('/api/state', a)[0]['state']['version'] == 5, '撤销重做版本异常')
    print('5/5  跨站写入和错桌请求被拒绝，撤销与重做通过')


def verify(host, bind):
    game, tls = choose_ports()
    with TemporaryDirectory(prefix='ds-loopback-') as folder:
        work = Path(folder)
        env = setup(work, host, bind, game, tls)
        with ExitStack() as stack:
            def start(name, argv):
                output = stack.enter_context((work / (name + '.log')).open('wb'))
                return stack.enter_context(running(argv, cwd=work, env=env, stdout=output,
                                                   stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL))
            web = start('web', backend(game, '--origin', 'https://' + host))
            gateway = start('gateway', [CADDY, 'run', '--config', 'gateway.json'])
            try:
                ctx = wait_for_tls(work, game, tls, [web, gateway], host)
                exercise(tls, ctx, host)
            except Exception:
                for file in sorted(work.glob('*.log')):
                    print(file.read_text(encoding='utf8', errors='replace')[-1200:])
                raise
    for port in (game, tls):
        with socket.socket() as s:
            s.settimeout(.3)
            check(s.connect_ex((LOCAL, port)) != 0, '临时端口仍有响应')
    check(not work.exists(), '请检查自检临时目录')
    print(f'PASS  {host} 本机 HTTPS 自检通过。进程与临时证书已清理，公网连通性待验证。')
