"""Create a Windows deployment from two verified archives, never from a live site."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from host import settings

CADDY = 'ad93112d335ee687100c4c9f11bced16ca590377976b7fe7883882b9e797e472'
NAME = 'DeepSnookerWeb'


def verify(file, expected):
    if sha256(file.read_bytes()).hexdigest() != expected:
        raise ValueError(f'SHA-256 mismatch: {file.name}')


def include_tls_data(runtime):
    # Some Windows builds load a bundled CA denylist relative to ssl.__file__.
    # The OS cannot open a PEM inside python312.zip. Keep this exact pair together.
    with ZipFile(runtime / 'python312.zip') as stdlib:
        source = stdlib.read('ssl.py')
    if b'codex-rejected-cas.pem' not in source:
        return
    lib = HERE.parents[1] / 'DeepSnooker/.runtime/Lib'
    pem = lib / 'codex-rejected-cas.pem'
    verify(pem, 'c916ce1b14ed8ca69e9b5c9fab22799a900dd610d6d4ec9b1347f4fd48e53718')
    dest = runtime / 'tls-stdlib'
    dest.mkdir()
    (dest / 'ssl.py').write_bytes(source)
    shutil.copyfile(pem, dest / pem.name)
    paths = runtime / 'python312._pth'
    paths.write_bytes(b'tls-stdlib\r\n' + paths.read_bytes())


def launcher(dst, name, mode):
    command = rf"""@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
runtime\python.exe -I -B -X utf8 -u deploy\host.py {mode}
if errorlevel 1 echo STOPPED - Please check the message above.
pause
"""
    (dst / name).write_bytes(command.replace('\n', '\r\n').encode('ascii'))


def build(args):
    host, bind = settings(args.host, args.bind)
    verify(args.web, args.sha256.lower())
    verify(args.caddy, CADDY)
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    with TemporaryDirectory(dir=out) as folder:
        work = Path(folder)
        dst = work / NAME
        with ZipFile(args.web) as base:
            for item in base.infolist():
                path = Path(item.filename)
                if path.is_absolute() or '..' in path.parts or path.parts[0] != NAME or 'deploy' in path.parts:
                    raise ValueError(f'Invalid base archive member: {item.filename}')
                base.extract(item, work)
        include_tls_data(dst / 'runtime')
        deploy = dst / 'deploy'
        deploy.mkdir()
        with ZipFile(args.caddy) as proxy:
            for src, target in (('caddy.exe', deploy / 'caddy.exe'), ('LICENSE', dst / 'licenses/Caddy.txt'),
                                ('README.md', dst / 'licenses/Caddy-README.md')):
                target.write_bytes(proxy.read(src))
        for name in ('Caddyfile', 'host.py', 'check_tls.py'):
            shutil.copyfile(HERE / name, deploy / name)
        config = dict(host=host, bind=bind)
        (deploy / 'site.json').write_text(json.dumps(config, indent=2) + '\n', encoding='ascii')
        guide = (HERE / 'START.md').read_text(encoding='utf8').replace('play.example.com', host)
        (dst / 'START-HERE.txt').write_text(guide.replace('192.168.1.23', bind), encoding='utf-8-sig')
        launcher(dst, 'Start-Server.cmd', 'lan')
        launcher(dst, 'Check-HTTPS.cmd', 'check')
        launcher(dst, 'Start-HTTPS.cmd', 'https')
        for args_ in (['app/check_web.py'], ['deploy/host.py', 'check']):
            subprocess.run([dst / 'runtime/python.exe', '-I', '-B', '-X', 'utf8', '-u', *args_],
                           cwd=dst, check=True, timeout=120)
        file = work / f'{NAME}-{host}-win-x64.zip'
        with ZipFile(file, 'x', compression=ZIP_DEFLATED, compresslevel=6) as package:
            for item in sorted(dst.rglob('*')):
                if not item.is_file():
                    continue
                denylist = item == dst / 'runtime/tls-stdlib/codex-rejected-cas.pem'
                if (not denylist and item.suffix.lower() in {'.key', '.crt', '.log', '.pyc', '.pem'}) or 'private' in item.relative_to(dst).parts:
                    raise ValueError(f'Unexpected private data: {item}')
                package.write(item, item.relative_to(work).as_posix())
        checksum = sha256(file.read_bytes()).hexdigest()
        (out / 'SHA256SUMS.txt').write_bytes(f'{checksum}  {file.name}\n'.encode('ascii'))
        file.rename(out / file.name)
        dst.rename(out / NAME)
    print(out / file.name, checksum)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--web', type=Path, required=True)
    parser.add_argument('--sha256', required=True)
    parser.add_argument('--caddy', type=Path, required=True)
    parser.add_argument('--host', required=True)
    parser.add_argument('--bind', required=True)
    parser.add_argument('--out', type=Path, required=True)
    build(parser.parse_args())
