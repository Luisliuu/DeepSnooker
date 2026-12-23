"""Deploy only on the existing HK host. Uses its atomic Caddy reload and health checks."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys
import time

work = Path(__file__).resolve().parent
assert work == Path('/root/ds080/english-1223')
sys.path.insert(0, '/root/ds080')
import deploy as d

app = Path('/opt/deepsnooker-english')
unit = Path('/etc/systemd/system/deepsnooker-english.service')
home = Path('/opt/deepsnooker-board/public/index.html')
feedback = home.parent / 'notices/feedback.js'
prior = work / 'prior.caddy'
candidate = work / 'english.caddy'
python = '/opt/deepsnooker-hk/venv/bin/python'
release = '/root/ds080/gear-1224/release.py'
marker = b'\tencode gzip\n'
digest = lambda data: hashlib.sha256(data).hexdigest()
get = d.get


def check_versions():
    assert digest(home.read_bytes()) == '658c837fafe61b96871d3d3149148f6b805d84421c7a7d819a4e04a3f5035b87'
    assert digest(feedback.read_bytes()) == 'c02645db1905d52c80943d77bb0275189939c028a5eb161eeee4843cb7e6fe92'
    assert not d.CONF.is_symlink() and d.CONF.read_bytes() == prior.read_bytes()
    assert digest(prior.read_bytes()) == '9506878cde24e4be5d41434e8d815df165d788de8d211a3ad45962e26ff971d9'
    assert get('/') == home.read_bytes()
    assert get('/notices/feedback.js') == feedback.read_bytes()
    assert get('/api/session') == b'null'
    assert b'viewUpdate' in get('/practice')
    subprocess.run(['systemctl', 'is-active', '--quiet', 'deepsnooker-gear.timer'],check=True)


def smoke(local):
    def read(path, code=200):
        return get(path, code, port=8816 if local else None)
    en = read('/en')
    assert b'lang="en-GB"' in en and b'/en/match#friends' in en and b'Play snooker online' in en
    assert b'/en/feedback.js' in en and en.count(b'href="/downloads/') == 5
    assert b'Sending' in read('/en/feedback.js')
    assert b'location.hash' in read('/en/switch.js')
    for page in ['/match', '/practice', '/docs']:
        assert b'id="language"' in read(page)
        text = read('/en'+page)
        assert b'lang="en-GB"' in text and b'id="language"' in text
        assert b'/en/static/f85d4b1fa8063d80ba2d008e/' in text
    for file, word in [('home/site.js', b'/en/duel'), ('client.js', b'displayMessages'),
                       ('play/game.js', b'Free practice'), ('play/play.js', b'/en/match'),
                       ('home/site.css', b'#setup')]:
        assert word in read('/en/static/f85d4b1fa8063d80ba2d008e/'+file), file
    assert b'Online table' in read('/en/ui/room.js')
    assert b'/en/ui/room.js' in read('/en/ui/main.js')
    read('/en/game',303)
    read('/en/duel',303)
    read('/en/api/state',404)
    read('/en/monitor',404)
    return True


def stage():
    if not prior.exists():
        prior.write_bytes(d.CONF.read_bytes())
    check_versions()
    before = prior.read_bytes()
    assert before.count(marker) == 1 and b'@english' not in before
    after = before.replace(marker, marker + (work/'gateway.caddy').read_bytes() + b'\n')
    candidate.write_bytes(after)
    result = subprocess.run([d.CADDY, 'validate','--adapter','caddyfile','--config',str(candidate)],
                            capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stderr[-400:])
    print('PASS Caddy validation')
    assert not app.is_symlink() and not unit.is_symlink()
    if not app.exists():
        assert not unit.exists()
        app.mkdir()
        app.chmod(0o755)
        (app/'owned').write_text(str(work))
    assert (app/'owned').read_text() == str(work)
    if unit.exists():
        assert not subprocess.run(['systemctl','is-enabled','--quiet',str(unit.name)]).returncode == 0
    for p in work.iterdir():
        if p.suffix in ('.css','.js','.json','.py') and p.name!='publish.py':
            shutil.copyfile(p,app/p.name)
            (app/p.name).chmod(0o644)
    sys.path.insert(0,str(app))
    import locale_ui
    dest = app/'public/notices/feedback.js'
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.parent.chmod(0o755)
    dest.parent.parent.chmod(0o755)
    assert feedback.read_text().strip() == locale_ui.FEEDBACK.strip()
    dest.write_text(locale_ui.ZH_ENTRY,encoding='utf8')
    dest.chmod(0o644)
    shutil.copyfile(work/unit.name,unit)
    unit.chmod(0o644)
    subprocess.run(['systemctl','daemon-reload'],check=True)
    subprocess.run(['systemctl','restart',unit.name],check=True)
    d.spin(lambda:smoke(True),7)
    check_versions()
    print('PASS local loopback English pages, lobby, redirects, UI scripts, isolated APIs')


def revert():
    d.put(candidate.read_bytes(),prior.read_bytes(),d.identity())
    d.spin(lambda: get('/notices/feedback.js') == feedback.read_bytes(),8)
    subprocess.run(['systemctl','disable','--now',unit.name],check=True)
    print('Restored prior Caddy routing and disabled English service')


def publish():
    check_versions()
    smoke(True)
    ids = d.identity()
    workers = d.identity(d.units)
    before,after = prior.read_bytes(),candidate.read_bytes()
    assert after == before.replace(marker,marker+(work/'gateway.caddy').read_bytes()+b'\n')
    subprocess.run(['systemctl','enable',unit.name],check=True)
    try:
        d.put(before,after,ids)
        d.spin(lambda: b'English' in get('/notices/feedback.js'),8)
        smoke(False)
        assert get('/') == home.read_bytes()
        for p in ['/healthz','/api/session','/api/friend/status']:get(p)
        get('/monitor/data',401)
        subprocess.run([python,'-IB','-X','utf8',release,'preflight'],check=True,timeout=24)
        assert d.identity() == ids and d.identity(d.units) == workers
        print('PASS public HTTPS, unchanged homepage, existing tables and gateways kept running')
        print('PASS active configuration',digest(after))
    except BaseException:
        if d.CONF.read_bytes()==after:
            revert()
        raise


if __name__=='__main__':
    {'stage':stage,'publish':publish,'rollback':revert}[sys.argv[1]]()
