"""Compare two trusted source trees in separate processes with the same interpreter."""
import argparse
from dataclasses import asdict
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def snapshot(core):
    sys.path.insert(0, str(core))
    from snooker_room import Room, PRESETS, PRACTICE_SHOTS
    from sp_player import LEVELS

    results = {}

    def record(tag, data):
        serialized = json.dumps(data, sort_keys=True, ensure_ascii=False, allow_nan=False,
                                separators=(',', ':'))
        results[tag] = hashlib.sha256(serialized.encode()).hexdigest()

    for name in PRESETS:
        for solver in ('legacy', 'hybrid'):
            room = Room(name, seed=1812, solver=solver)
            shot = (asdict(PRACTICE_SHOTS[name]) if name in PRACTICE_SHOTS else
                    dict(drive=1.6, azimuth_deg=87, left_mm=2., up_mm=-3.))
            record(name + '-' + solver, room.step(shot, frames=True))

    for level in LEVELS:
        room = Room('line', mode='match', seed=31901)
        record('ai-' + level, room.player_step(level=level, seed=1031901, frames=True))
    for preset in ('freeball', 'rack', 'cut'):
        room = Room(preset, mode='match', seed=5)
        record('tactics-' + preset, room.tactics(level='master'))
    record('suggest', Room('cut').suggest(noise=1, samples=3))
    return results


def capture(core):
    env = dict(os.environ, OPENBLAS_NUM_THREADS='1', MKL_NUM_THREADS='1', OMP_NUM_THREADS='1')
    output = subprocess.check_output([sys.executable, '-I', '-B', '-X', 'utf8',
                                      str(Path(__file__).resolve()), '--snapshot', str(core)],
                                     cwd=core, env=env, timeout=300)
    return json.loads(output)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('core', type=Path, help='Trusted reference folder containing snooker_room.py')
    cli.add_argument('--snapshot', action='store_true', help='Emit individual SHA-256 digests')
    args = cli.parse_args()
    baseline = args.core.resolve()
    if not (baseline / 'snooker_room.py').is_file():
        cli.error('Expected a core source directory')
    if args.snapshot:
        print(json.dumps(snapshot(baseline), sort_keys=True))
        return
    reference = capture(baseline)
    current = capture(Path(__file__).resolve().parents[1])
    changed = [k for k in sorted(set(reference) | set(current)) if reference.get(k) != current.get(k)]
    if changed or not reference:
        raise SystemExit(f'Behavior mismatch in {changed}')
    print(f'All {len(current)} behavior snapshots match the reference.')


if __name__ == '__main__':
    main()
