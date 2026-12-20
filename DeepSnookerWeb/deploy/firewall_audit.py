"""Read-only diagnostics for the DeepSnooker Windows host. No inbound listener."""
import datetime as dt
import http.client
import ipaddress as ip
import json
import ntpath
import os
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from firewall_query import QUERY

PORTS = (8798, 18443, 443)
ROLES = ('局域网球房', '上次转发的临时接收器', '正式 HTTPS 网关')
PROFILES = ('未知', '专用', '公用', '域')
BINDINGS = ('未读取', '无监听', '仅回环', '仅其他地址或 IPv6', '目标网卡', '所有 IPv4 网卡')
APPS = ('未知', '球房 Python', '测试包 Python', 'Caddy', '其他程序或路径未能确认')
GENERAL = ('admin', 'found', 'sameRoute', 'service', 'other', 'enabled', 'inbound', 'local',
           'log', 'excluded', 'rules', 'profile', 'default', 'wfp', 'wfpExternal', 'drops', 'dropsExternal')
DETAIL = ('bind', 'app', 'allow', 'block', 'lanAllow', 'lanBlock', 'limitedAllow', 'limitedBlock',
          'otherProfile', 'inferred', 'specific', 'appAny', 'appLan', 'appOther', 'appBlock')
PROFILE_NUM = {'Private': 1, 'Public': 2, 'Domain': 3}


def flag(v):
    return {'true': 1, 'false': 0}.get(str(v).lower(), -1)


def port_covers(values, port):
    for v in values:
        s = str(v).strip().lower()
        if s in ('*', 'any', str(port)):
            return True
        m = re.fullmatch(r'(\d+)-(\d+)', s)
        if m and int(m[1]) <= port <= int(m[2]):
            return True
    return False


def scope(addresses, target=None):
    """Only call a rule LAN-only if every supplied IPv4 scope is private."""
    local, other = False, False
    for val in addresses:
        s = str(val).strip().lower()
        if s in ('*', 'any', '0.0.0.0/0'):
            return 'any'
        if s == 'localsubnet':
            if target:
                return 'any'
            local = True
            continue
        try:
            if '-' in s:
                low, high = map(ip.ip_address, s.split('-', 1))
            else:
                net = ip.ip_network(s, strict=False)
                low, high = net.network_address, net.broadcast_address
            if low.version != 4 or high.version != 4:
                continue
            if target:
                if low <= target <= high:
                    return 'any'
            elif any(low in n and high in n for n in map(ip.ip_network, ('10.0.0.0/8',
                         '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8'))):
                local = True
            else:
                other = True
        except ValueError:
            other = True
    return 'limited' if other else 'lan' if local else 'none'


def application(path):
    path = ntpath.normcase(path)
    if ntpath.basename(path) == 'caddy.exe':
        return 3
    if path.endswith(r'\runtime\python.exe'):
        if 'deepsnooker-check443' in path:
            return 2
        if 'deepsnookerweb' in path:
            return 1
    return 4 if path else 0


def listener(raw, port, lan):
    if 'listeners' not in raw:
        return 0, ''
    found = []
    for row in raw['listeners']:
        if row['port'] != port:
            continue
        bind = row['bind']
        rank = (5 if bind == '0.0.0.0' else 4 if bind == lan else
                2 if bind in ('::1', '127.0.0.1') else 3)
        found.append((rank, ntpath.normcase(row.get('path') or '')))
    return max(found, default=(1, ''))


def summarize(raw, lan):
    """Only numeric fields leave this function. Never include paths, addresses or rule text."""
    fw = raw.get('fw', {})
    d = {k: flag(raw.get(field)) for k, field in (
        ('admin', 'elevated'), ('found', 'found'), ('sameRoute', 'sameRoute'),
        ('service', 'service'), ('other', 'otherFirewall'))}
    d.update({k: flag(fw.get(k)) for k in ('enabled', 'inbound', 'local', 'log', 'excluded')})
    d.update(profile=PROFILE_NUM.get(raw.get('profile'), 0),
             default={'Block': 0, 'Allow': 1}.get(fw.get('default'), -1),
             rules=int('rules' in raw))
    for source in ('wfp', 'drops'):
        addresses = raw.get(source)
        d[source] = -1 if addresses is None else len(addresses)
        d[source+'External'] = -1 if addresses is None else sum(
            ip.ip_address(x).is_global for x in addresses if isinstance(x, str) and re.fullmatch(
                r'(?:\d{1,3}\.){3}\d{1,3}', x))
    target = ip.IPv4Address(lan)
    game = listener(raw, 8798, lan)[1]
    for idx, port in enumerate(PORTS):
        rec = dict.fromkeys(DETAIL, 0)
        binding, live = listener(raw, port, lan)
        rec['bind'], rec['app'] = binding, application(live)
        expected = live if rec['app'] == idx + 1 else ''
        if port == 443 and not expected and application(game) == 1:
            expected = ntpath.join(ntpath.dirname(ntpath.dirname(game)), 'deploy', 'caddy.exe')
        for r in raw.get('rules', []):
            action = r['action']
            if action not in ('Block', 'Allow') or not port_covers(r['ports'], port):
                continue
            prog = ntpath.normcase(r['program'])
            specific = prog not in ('any', '*')
            if specific and ((expected and prog != expected) or (not expected and application(prog) != idx + 1)):
                continue
            profiles = {s.strip() for s in r['profiles'].split(',')}
            if 'Any' not in profiles and raw.get('profile') not in profiles:
                rec['otherProfile'] += 1
                continue
            local = scope(r['local'], target)
            remote = scope(r['remote'])
            if 'none' in (local, remote):
                continue
            if specific:
                rec['specific'] += 1
                category = {'any': 'appAny', 'lan': 'appLan', 'limited': 'appOther'}
                rec['appBlock' if action == 'Block' else category[remote]] += 1
                if not expected:
                    rec['inferred'] += 1
            if (r['limited'] or local == 'limited' or r['enforcement'] != 'Full' or
                    (r['fromLocal'] and d['local'] == 0) or (specific and not expected)):
                remote = 'limited'
            key = action.lower() if remote == 'any' else remote + action
            rec[key] += 1
        d.update({str(port)+'_'+k: v for k, v in rec.items()})
    return d


def valid(d):
    fields = set(GENERAL) | {f'{port}_{field}' for port in PORTS for field in DETAIL}
    return (isinstance(d, dict) and set(d) == fields
            and all(type(x) is int and -1 <= x <= 1000000 for x in d.values())
            and 0 <= d['profile'] < len(PROFILES)
            and all(0 <= d[f'{p}_bind'] < len(BINDINGS) and 0 <= d[f'{p}_app'] < len(APPS)
                    for p in PORTS))


def render(d):
    if not valid(d):
        raise ValueError('invalid summary')
    def show(k, yes='是', no='否'):
        return {1: yes, 0: no}.get(d[k], '未知')
    lines = [
        'DeepSnooker  |  Windows 入站防火墙检查',
        f"目标网卡 {show('found','已找到','未找到')}    网络类型 {PROFILES[d['profile']]}    管理员 {show('admin')}",
        f"普通 IPv4 出站选用同一网卡 {show('sameRoute')}    Windows 防火墙服务运行 {show('service')}",
        f"当前网络防火墙 {show('enabled','开启','关闭')}    入站默认 {show('default','允许','阻止')}",
        f"允许入站例外 {show('inbound')}    合并本地规则 {show('local')}    当前接口被排除 {show('excluded')}",
        f"系统安全中心有防火墙产品登记 {show('other')}    阻止日志开启 {show('log')}",
        '']
    if d['found'] != 1:
        lines.append('目标地址未确认。请在指定的闲置服务器上运行，并检查网卡地址是否变化。')
    if not d['rules']:
        lines.append('未能读取有效规则。可在服务器上用管理员身份重新运行本检查。')
    elif d['enabled'] == 0 or d['excluded'] == 1:
        lines.append('当前配置未启用 Windows 防火墙或该网卡被排除。仍可能有其他过滤软件。')
    elif d['inbound'] == 0:
        lines.append('当前配置禁止入站例外。单独的允许规则可能不起作用。')
    for p, title in zip(PORTS, ROLES):
        r = {k:d[f'{p}_{k}'] for k in DETAIL}
        lines.append(f"TCP {p}  {title}    {BINDINGS[r['bind']]}    {APPS[r['app']] if r['bind'] > 1 else ''}".rstrip())
        if not d['rules']:
            continue
        lines.append(f"  不限来源  允许 {r['allow']}  阻止 {r['block']}     仅私网  允许 {r['lanAllow']}  阻止 {r['lanBlock']}")
        lines.append(f"  有条件或未生效  允许 {r['limitedAllow']}  阻止 {r['limitedBlock']}    其他网络类型 {r['otherProfile']}")
        lines.append(f"  指定程序的候选规则 {r['specific']}    其中仅按目录推断 {r['inferred']}")
        if r['specific']:
            lines.append(f"  程序候选的来源范围（含未生效项）  任意允许 {r['appAny']}  私网允许 {r['appLan']}  其他允许 {r['appOther']}  阻止 {r['appBlock']}")
        if d['enabled'] == 1 and d['excluded'] == 0:
            if r['block']:
                lines.append('  有明确阻止候选，需优先复核。')
            elif not r['allow'] and d['default'] == 0 and d['inbound'] != 0:
                lines.append('  未发现明确适用于任意外部来源的放行。需结合条件规则和日志判断。')
    lines += ['', '最近两小时到本机 TCP 18443 的阻止记录']
    for k, name in [('wfp', 'Windows 筛选平台事件'), ('drops', '防火墙日志尾部')]:
        lines.append('  '+name+'  '+('未读取' if d[k] < 0 else
                     f"{d[k]} 条，其中公网来源 {d[k+'External']} 条"))
    lines += ['事件和日志可能重复。未记录或无法读取不代表连接已获准。',
              '测试接收器和 HTTPS 网关停止时，18443 和 443 无监听属于正常情况。',
              '规则统计仅作排查。没有开启端口、调整设置或尝试从公网连接。']
    return '\n'.join(lines)


def collect(lan):
    exe = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    result = subprocess.run([exe, '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', QUERY],
                            env=dict(os.environ, DS_AUDIT_IP=str(ip.IPv4Address(lan))),
                            capture_output=True, timeout=180, check=True)
    return summarize(json.loads(result.stdout.decode('utf-8-sig')), lan)


def send(d, address, port, ticket):
    if not valid(d) or not ip.IPv4Address(address).is_private or not re.fullmatch('[0-9a-f]{40}', ticket):
        raise ValueError('Invalid delivery settings')
    c = http.client.HTTPConnection(address, port, timeout=6)
    try:
        c.request('POST', '/report/'+ticket, json.dumps(d).encode('ascii'), {'Content-Type':'application/json'})
        return c.getresponse().status == 204
    finally:
        c.close()


def main():
    cfg = json.loads((HERE/'audit.json').read_text(encoding='utf8'))
    lan = cfg['target']
    print(f'正在检查 {lan} 的 Windows 防火墙、入站条件和监听端口，请稍等。')
    print('此检查不更改网络或安全设置。个人路径、设备名、地址和日志原文不会写入摘要。')
    d = collect(lan)
    report = render(d)
    print('\n'+report+'\n')
    name = 'Firewall-'+dt.datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.txt'
    try:
        with (HERE/name).open('x', encoding='utf-8-sig') as file:
            file.write(report+'\n')
        print('已在本目录保存 '+name)
    except OSError:
        print('本目录不能写入。仍可查看上方结果。')
    if 'delivery' in cfg and d['found'] == 1:
        dest = cfg['delivery']
        print(f"可选：通过局域网 HTTP 明文把上面的状态和计数发回 {dest['address']}，不发送原始记录。")
        if input('发送请输入 Y 后回车，仅保存在本机请直接回车。 ').strip().lower() == 'y':
            try:
                if send(d, **dest):
                    print('已送达检查摘要。')
                    return
            except (OSError, ValueError, http.client.HTTPException):
                pass
            print('未能发送。请通过聊天提供上方结果或本地 TXT 文件。')


if __name__ == '__main__':
    try:
        main()
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, EOFError):
        sys.exit('检查未完成。请完整解压并确认可以运行 Windows PowerShell。没有修改系统设置。')
