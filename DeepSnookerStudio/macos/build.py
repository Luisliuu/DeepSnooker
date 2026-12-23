"""Make a self-contained DeepSnooker Studio .app on a Mac of the target architecture."""
import argparse
import platform
import plistlib
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from studio import pack

base = pack.base
PYTHON = '3.12.16'
STAMP = '20261215'
NUMPY = '2.3.5'
APP = 'DeepSnooker Studio'
PINS = {
    'arm64': ('aarch64', '608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255',
              '612a95a17655e213502f60cfb9bf9408efdc9eb1d5f50535cc6eb365d11b42b5'),
    'x86_64': ('x86_64', 'c6383b7e07bfda82bde259e716b1a66b57e794601bc883c4a60a14d5685fa995',
               '3101e5177d114a593d79dd79658650fe28b5a0d8abeb8ce6f437c0e6df5be1a4'),
}


def run(*args):
    subprocess.run(args, check=True, timeout=180)


def runtime(resources, arch, cache):
    target, py_sha, np_sha = PINS[arch]
    cache.mkdir(parents=True, exist_ok=True)
    name = f'cpython-{PYTHON}+{STAMP}-{target}-apple-darwin-install_only_stripped.tar.gz'
    archive = cache/name
    if not archive.exists():
        url = f'https://github.com/astral-sh/python-build-standalone/releases/download/{STAMP}/{quote(name)}'
        with urlopen(url, timeout=90) as stream, tempfile.NamedTemporaryFile(dir=cache, delete=False) as f:
            shutil.copyfileobj(stream, f)
        if base.sha(Path(f.name)) != py_sha:
            raise ValueError('Downloaded CPython did not match its SHA-256')
        Path(f.name).replace(archive)
    if base.sha(archive) != py_sha:
        raise ValueError('Wrong CPython SHA-256 in cache')
    wheel = cache/f'numpy-{NUMPY}-cp312-cp312-macosx_14_0_{arch}.whl'
    if not wheel.exists():
        run(sys.executable, '-m', 'pip', 'download', '--only-binary=:all:', '--no-deps',
            '--platform', f'macosx_14_0_{arch}', '--python-version', '312', '--abi', 'cp312',
            '--implementation', 'cp', '--dest', cache, f'numpy=={NUMPY}')
    if base.sha(wheel) != np_sha:
        raise ValueError('Wrong NumPy wheel SHA-256')

    stdlib = resources/'python/lib/python3.12'
    with tarfile.open(archive) as source:
        for item in source:
            if not item.isfile():
                continue
            path = Path(item.name)
            if item.name not in ('python/bin/python3.12', 'python/lib/libpython3.12.dylib'):
                if not item.name.startswith('python/lib/python3.12/'):
                    continue
                if set(path.parts) & {'site-packages', 'ensurepip', 'tkinter', 'idlelib', '__pycache__'}:
                    continue
                if path.name.startswith('_tkinter'):
                    continue
            source.extract(item, resources, filter='data')
    packages = stdlib/'site-packages'
    with ZipFile(wheel) as source:
        for member in source.infolist():
            parts = Path(member.filename).parts
            if not parts or parts[0] not in ('numpy', 'numpy.libs', f'numpy-{NUMPY}.dist-info') or '..' in parts:
                raise ValueError(member.filename)
            if not member.is_dir() and 'tests' not in parts:
                source.extract(member, packages)
    notices = resources/'licenses'
    base.copy(stdlib/'LICENSE.txt', notices/'Python.txt')
    base.copy(packages/f'numpy-{NUMPY}.dist-info/LICENSE.txt', notices/'NumPy.txt')
    (notices/'NOTICE.txt').write_text(
        f'{APP} {pack.VERSION} / DeepSnooker {base.VERSION} / macOS {arch}\n'
        f'CPython {PYTHON} (Astral python-build-standalone {STAMP}, selected runtime files) {py_sha}\n'
        f'NumPy {NUMPY} (macOS wheel, tests omitted) {np_sha}\n'
        'Three.js 0.166.1 and helpers, mp4-muxer 5.2.2 (MIT), Open Palm Hand by Mint (CC0).\n'
        'Edited billiards recordings (CC0 1.0). See Billiards-Audio.md.\n'
        'See Python.txt, NumPy.txt, three.txt, mp4.txt and open-palm.txt.\n', encoding='utf8')


def assemble(bundle, arch, cache):
    contents = bundle/'Contents'
    resources = contents/'Resources'
    exe = contents/'MacOS/DeepSnookerStudio'
    exe.parent.mkdir(parents=True)
    pack.stage_application(resources)
    runtime(resources, arch, cache)
    pack.stage_practice(resources)
    info = dict(CFBundleIdentifier='io.github.luisliuu.deepsnooker.studio',
                CFBundleDisplayName=APP, CFBundleName=APP, CFBundleExecutable=exe.name,
                CFBundleIconFile='Studio.icns', CFBundlePackageType='APPL',
                CFBundleShortVersionString=pack.VERSION, CFBundleVersion=pack.VERSION,
                LSMinimumSystemVersion='14.0', NSHighResolutionCapable=True)
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    run('xcrun', 'swiftc', '-swift-version', '5', '-O', '-target', f'{arch}-apple-macosx14.0',
        HERE/'Launcher.swift', '-o', exe)
    iconset = bundle.parent/'Studio.iconset'
    run('xcrun', 'swift', HERE/'Icon.swift', iconset)
    run('iconutil', '-c', 'icns', iconset, '-o', resources/'Studio.icns')
    # Local ad-hoc signatures, without Apple Developer ID credentials or notarization.
    for file in sorted((resources/'python').rglob('*')):
        if file.is_file() and (file.suffix in ('.dylib', '.so') or file.name == 'python3.12'):
            run('codesign', '--force', '--sign', '-', '--timestamp=none', file)
    run('codesign', '--force', '--sign', '-', '--timestamp=none', bundle)
    run('codesign', '--verify', '--deep', '--strict', bundle)


def build(out, cache, arch):
    if sys.platform != 'darwin' or arch not in PINS or arch != platform.machine():
        raise RuntimeError('Run on a Mac matching the target architecture')
    base.ds_versions.sync()
    name = f'DeepSnookerStudio-{pack.VERSION}-macOS-{arch}'
    out.mkdir(parents=True, exist_ok=True)
    archive = out/(name+'.zip')
    sums = out/(name+'.sha256')
    if archive.exists() or sums.exists():
        raise FileExistsError('Use a new output directory to preserve previous builds')
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        work = Path(tmp)
        bundle = work/(APP+'.app')
        assemble(bundle, arch, cache)
        folder = work/name
        folder.mkdir()
        bundle.rename(folder/bundle.name)
        base.copy(HERE/'Readme.txt', folder/'使用说明.txt')
        run('ditto', '-c', '-k', '--norsrc', '--keepParent', folder, work/archive.name)
        # Test the relocated ZIP, including non-ASCII names and spaces in the path.
        unpack = work/'验收 Test'
        run('ditto', '-x', '-k', work/archive.name, unpack)
        restored = unpack/name/bundle.name
        run('codesign', '--verify', '--deep', '--strict', restored)
        exe = restored/'Contents/MacOS/DeepSnookerStudio'
        run(exe, '--check')
        run(exe, '--ui-check')
        (work/archive.name).rename(archive)
    sums.write_text(base.sha(archive)+'  '+archive.name+'\n', encoding='utf8')
    print(sums.read_text(encoding='utf8'))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--arch', default=platform.machine(), choices=PINS)
    cli.add_argument('--out', type=Path, default=HERE.parent/'dist/macOS')
    cli.add_argument('--cache', type=Path, default=HERE.parent/'.cache/macOS')
    args = cli.parse_args()
    build(args.out.resolve(), args.cache.resolve(), args.arch)
