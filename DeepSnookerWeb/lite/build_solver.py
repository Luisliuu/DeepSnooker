"""Build the optional CPython solver in a staging app, before manifest generation."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import sysconfig
import tempfile


def build(app, zig=None):
    if sys.implementation.name != 'cpython' or sysconfig.get_config_var('Py_GIL_DISABLED'):
        raise SystemExit('Use the regular GIL build of CPython.')
    folder = app.resolve() / 'deepsnooker' / 'physics'
    source = folder / '_fastpairs.c'
    if not source.is_file():
        raise SystemExit(f'No source at {source}')
    name = '_fastpairs' + sysconfig.get_config_var('EXT_SUFFIX')
    flags = ['-O3', '-ffp-contract=off', '-fno-fast-math', '-shared',
             '-I' + sysconfig.get_path('include'), str(source)]
    if os.name == 'nt':
        if not zig or sysconfig.get_platform() != 'win-amd64':
            raise SystemExit('Windows requires --zig PATH and CPython x64.')
        lib = Path(sys.base_prefix) / 'libs' / ('python%d%d.lib' % sys.version_info[:2])
        command = [str(zig.resolve()), 'cc', '-target', 'x86_64-windows-gnu', *flags, str(lib)]
    elif sys.platform.startswith('linux'):
        command = ['gcc', '-fPIC', *flags, '-lm']
    else:
        raise SystemExit('Use the default Python solver on this platform.')
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        target = Path(tmp) / name
        subprocess.run([*command, '-o', str(target)], check=True, cwd=tmp)
        subprocess.run([sys.executable, '-IB', '-c',
                        'import sys; sys.path.insert(0, sys.argv[1]); import _fastpairs as f; '
                        'assert all(callable(getattr(f,n)) for n in ("dense","pairs","ground","horizon"))',
                        tmp], check=True)
        os.replace(target, folder / name)
    print(folder / name)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app', type=Path, help='Staging directory containing deepsnooker/')
    parser.add_argument('--zig', type=Path, help='Windows only. Path to zig.exe')
    args = parser.parse_args()
    build(args.app, args.zig)
