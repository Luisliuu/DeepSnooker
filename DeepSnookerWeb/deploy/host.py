"""Portable Windows host. Public TLS has a separate, explicit start path."""
from contextlib import contextmanager, ExitStack
from hashlib import sha256
from http.client import HTTPConnection
import ipaddress
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
APP = ROOT / 'app/web_server.py'
CADDY = HERE / 'caddy.exe'
LOCAL = '127.0.0.1'
GAME_PORT = 8792
LAN_PORT = 8798


def check(ok, detail):
    if not ok:
        raise RuntimeError(detail)


def settings(host, bind):
    check(len(host) <= 253 and re.fullmatch(
        r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}', host), '域名格式错误。')
    ip = ipaddress.IPv4Address(bind)
    check(any(ip in ipaddress.ip_network(n) for n in ('192.168.0.0/16', '10.0.0.0/8', '172.16.0.0/12')),
          '请使用固定的局域网 IPv4 地址。')
    return host, str(ip)


def gateway_env(host, bind):
    check(sha256(CADDY.read_bytes()).hexdigest() ==
          '2622e239c79df700b0eb92cbd950d1edee365e155a7859f358f0e55f002df591',
          'Caddy 校验失败，请重新解压。')
    host, bind = settings(host, bind)
    return dict(os.environ, DS_HOST=host, DS_BIND=bind)


def backend(port, *args):
    return [sys.executable, '-I', '-B', '-X', 'utf8', '-u', APP, '--port', str(port), *args]


@contextmanager
def running(args, **opts):
    p = subprocess.Popen(args, **opts)
    try:
        yield p
    finally:
        if p.poll() is None:
            p.terminate()
        p.wait(timeout=10)


def check_port(address, port):
    with socket.socket() as sock:
        try:
            sock.bind((address, port))
        except OSError as exc:
            raise RuntimeError(f'无法使用 {address}:{port}，请核实网卡地址和端口占用。') from exc


def wait_ready(p, addr, port, name):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        check(p.poll() is None, '球房进程提前退出。')
        conn = HTTPConnection(addr, port, timeout=2)
        try:
            conn.request('GET', '/healthz', headers={'Host': name, 'X-Real-IP': LOCAL})
            reply = conn.getresponse()
            check(reply.status == 200 and json.loads(reply.read())['ok'], '服务健康检查失败。')
            return
        except OSError:
            time.sleep(.2)
        finally:
            conn.close()
    raise RuntimeError('球房未能在 30 秒内就绪。')


def serve_lan(bind):
    check_port(bind, LAN_PORT)
    with running(backend(LAN_PORT, '--lan', bind), cwd=ROOT) as game:
        wait_ready(game, bind, LAN_PORT, f'{bind}:{LAN_PORT}')
        print(f'局域网服务已就绪  http://{bind}:{LAN_PORT}/\n请保持此窗口开启。')
        check(game.wait() == 0, '局域网服务异常退出。')


def validate_dns(answers):
    addresses = {ipaddress.ip_address(x[4][0]) for x in answers}
    check(len(addresses) == 1, '本直连包要求根域名仅解析到一个公网 IPv4。请核实 A 和 AAAA 记录。')
    ip, = addresses
    check(ip.version == 4 and ip.is_global and not ip.is_multicast and
          ip not in ipaddress.ip_network('192.0.0.0/24'), '解析地址不是可用于本包的公网 IPv4。')
    return ip


def serve_tls(host, bind):
    env = gateway_env(host, bind)
    check_port(bind, 443)
    check_port(LOCAL, GAME_PORT)
    try:
        addresses = socket.getaddrinfo(host + '.', 443, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise RuntimeError('域名暂时无法解析，未启动 HTTPS。') from exc
    target = validate_dns(addresses)
    print(f'域名 {host} 将通过 {bind}:443 提供公众访问。请先核对宽带、备案和对外运营条件。')
    print('请确认路由器的 TCP 443 已转发到本机 443。仅在本机输入路由器的公网 WAN IPv4 核对，留空退出。')
    check(input('WAN IPv4  ').strip() == str(target), 'WAN 地址与域名解析不匹配，已取消。')
    print("Caddy 会向 Let's Encrypt 申请并续签公开证书。请阅读 https://letsencrypt.org/repository/ 。")
    check(input('如同意其订户协议并确认公开网站，请输入 HTTPS  ').strip() == 'HTTPS', '已取消。')
    subprocess.run([CADDY, 'validate', '--config', HERE / 'Caddyfile'], cwd=HERE, env=env,
                   check=True, timeout=30)
    with ExitStack() as stack:
        game = stack.enter_context(running(backend(GAME_PORT, '--origin', 'https://' + host), cwd=ROOT))
        wait_ready(game, LOCAL, GAME_PORT, host)
        gateway = stack.enter_context(running([CADDY, 'run', '--config', HERE / 'Caddyfile'],
                                              cwd=HERE, env=env))
        print(f'网关启动中。等证书签发成功后，请用手机蜂窝网络检查 https://{host}/healthz 和首页。')
        while game.poll() is None and gateway.poll() is None:
            time.sleep(.5)
        raise RuntimeError('有进程提前退出，本次托管已停止。')


def main(mode):
    opts = json.loads((HERE / 'site.json').read_text(encoding='utf8'))
    host, bind = settings(**opts)
    if mode == 'lan':
        serve_lan(bind)
    elif mode == 'check':
        sys.path.insert(0, str(HERE))
        from check_tls import verify
        verify(host, bind)
    elif mode == 'https':
        serve_tls(host, bind)
    else:
        raise ValueError('mode: lan | check | https')


if __name__ == '__main__':
    try:
        main(sys.argv[1])
    except KeyboardInterrupt:
        print('已停止。')
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as exc:
        sys.exit(f'未能启动或完成检查。{exc}')
