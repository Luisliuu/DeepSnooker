"""Build a relocatable Windows server from the same payload as Studio."""
import argparse
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
sys.path.insert(0, str(REPO / 'DeepSnookerStudio'))
sys.path.insert(0, str(HERE))
from studio import pack
from web_assets import public_files

base = pack.base
NAME = 'DeepSnookerWeb'
WHEEL = 'waitress-3.0.2-py3-none-any.whl'


def stage_web(dst, *, private=False):
    shared = ('web_server.py', 'web_assets.py', 'rooms.py', 'friends.py', 'records.py', 'career.py', 'coach.py', 'saves.py', 'solver_pool.py')
    server = ('check_web.py', 'table_watch.py', 'compute.py', 'usage.py', 'round_store.py',
              'rollout.py', 'rollout_worker.py', 'check_rollout.py', 'check_friends.py')
    scripts = shared if private else shared + server
    for file in (*scripts, *public_files()):
        base.copy(HERE / file, dst / 'app' / file)


def build(out, wheel):
    base.ds_versions.sync()
    expected = (HERE / 'requirements.txt').read_text(encoding='ascii').partition('--hash=sha256:')[2].strip()
    if base.sha(wheel) != expected:
        raise ValueError('Unexpected web dependency hash')
    archive = out / f'{NAME}-{pack.VERSION}-win-x64.zip'
    if (out / NAME).exists() or archive.exists() or (out / 'SHA256SUMS.txt').exists():
        raise FileExistsError('Select a new output path to preserve previous builds')
    out.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as d:
        work = Path(d)
        dst = work / NAME
        pack.stage_application(dst)
        base.build_runtime(pack.ROOT / '.runtime', dst / 'runtime', pack.ROOT / '.wheels' / base.WHEEL)
        with ZipFile(wheel) as lib:
            for item in lib.infolist():
                p = Path(item.filename)
                if not item.is_dir() and p.parts[0] == 'waitress' and p.suffix == '.py' and '..' not in p.parts:
                    lib.extract(item, dst / 'runtime/packages')
            (dst / 'licenses/Waitress.txt').write_bytes(lib.read('waitress-3.0.2.dist-info/LICENSE.txt'))
        with (dst / 'licenses/NOTICE.txt').open('a', encoding='utf8') as notice:
            notice.write(f'Studio {pack.VERSION} Web. Waitress 3.0.2 (ZPL 2.1). See Waitress.txt.\n'
                         'Three.js 0.166.1 and helpers (MIT), mp4-muxer 5.2.2 (MIT), Open Palm Hand by Mint (CC0).\n'
                         'Edited billiards recordings (CC0 1.0). See Billiards-Audio.md.\n')
        stage_web(dst)
        for name in ('combined.py','monitor.py','ui.css','ui.js','index.html'):
            base.copy(HERE/'monitor'/name,dst/'monitor'/name)
        for file in ('Start-Local.cmd','Start-LAN.cmd','Start-Play.cmd','Start-Site.cmd','Check.cmd','Monitor.html'):
            base.copy(HERE / file, dst / file)
        for src, name in [(HERE / 'README.md','README.txt'),(HERE / 'ROLLOUT.md','ROLLOUT.md'),
                          (pack.HERE / 'README.md','Studio-Guide.txt')]:
            (dst / name).write_text(src.read_text(encoding='utf8'),encoding='utf-8-sig')
        for test in ('check_web', 'check_friends'):
            subprocess.run([str(dst / 'runtime/python.exe'),'-I','-B','-X','utf8',f'app/{test}.py'],
                           cwd=dst, check=True, timeout=120)
        base.archive(dst,work / archive.name)
        dst.rename(out / NAME)
        (work / archive.name).rename(archive)
    digest = base.sha(archive)
    (out / 'SHA256SUMS.txt').write_bytes(f'{digest}  {archive.name}\n'.encode())
    print(archive, digest)


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--out', required=True, type=Path)
    cli.add_argument('--wheel', type=Path, default=REPO / '.cache/web-deps' / WHEEL)
    args = cli.parse_args()
    build(args.out.resolve(), args.wheel)
