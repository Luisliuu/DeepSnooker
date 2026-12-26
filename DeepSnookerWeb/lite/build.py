"""Rebuild the freestanding browser module, with no game or Python dependencies."""
import argparse
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
TARGET = ROOT.parent / 'play' / 'lite.wasm'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--zig', default='zig', help='path to Zig 0.13.0')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / TARGET.name
        subprocess.run([args.zig, 'cc', '-target', 'wasm32-freestanding', '-std=c11',
                        '-O3', '-fno-math-errno', '-nostdlib', '-Wall', '-Wextra', '-Werror',
                        '-Wl,--no-entry', '-Wl,--export-memory', '-Wl,--strip-all',
                        'lite.c', '-o', str(out)], cwd=ROOT, check=True)
        raw = out.read_bytes()
        if args.check:
            if raw != TARGET.read_bytes():
                raise SystemExit('play/lite.wasm differs from the build')
        else:
            TARGET.write_bytes(raw)
        print(f'{TARGET.name}: {len(raw)} bytes')


if __name__ == '__main__':
    main()
