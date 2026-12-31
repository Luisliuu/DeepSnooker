"""Compare two trusted source trees in separate processes with the same interpreter."""
import argparse
from dataclasses import asdict
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def phase_one_scores(state):
    # Phase 1 reported only remaining. Derive the two new display fields
    # independently for these opening shots (no free ball in this suite).
    if state['mode'] == 'practice':
        return dict(table_points=None, chase_points=None)
    if state['free_ball'] or state['on'] not in ('red','color'):
        raise ValueError('New comparison position requires a scoring fixture')
    values = dict(yellow=2, green=3, brown=4, blue=5, pink=6, black=7)
    balls = state['balls']
    colours = [v for k,v in values.items() if k in balls]
    table = sum(colours) + sum(k.startswith('red') for k in balls) * (1 + max(colours))
    behind = state['scores'][state['turn']] < state['scores'][1-state['turn']]
    return dict(table_points=table, chase_points=state['remaining'] if behind else table)


def snapshot(core):
    sys.path.insert(0, str(core))
    from snooker_room import Room, PRESETS, PRACTICE_SHOTS
    from sp_player import LEVELS

    # Pin the common physical cue, independently of changes to the auto
    # gameplay preset. The default and its WASM counterpart have separate tests.
    from functools import partial
    room_for_comparison = partial(Room, cue_profile='standard')
    phase_one = not (core / 'deepsnooker').is_dir()
    results = {}

    def record(tag, data):
        if phase_one and isinstance(data,dict) and 'state' in data:
            state = data['state']
            for key,value in phase_one_scores(state).items():
                state.setdefault(key,value)
        serialized = json.dumps(data, sort_keys=True, ensure_ascii=False, allow_nan=False,
                                separators=(',', ':'))
        results[tag] = hashlib.sha256(serialized.encode()).hexdigest()

    for name in PRESETS:
        for solver in ('legacy', 'hybrid'):
            room = room_for_comparison(name, seed=1812, solver=solver)
            shot = (asdict(PRACTICE_SHOTS[name]) if name in PRACTICE_SHOTS else
                    dict(drive=1.6, azimuth_deg=87, left_mm=2., up_mm=-3.))
            record(name + '-' + solver, room.step(shot, frames=True))

    for level in LEVELS:
        room = room_for_comparison('line', mode='match', seed=31901)
        record('ai-' + level, room.player_step(level=level, seed=1031901, frames=True))
    for preset in ('freeball', 'rack', 'cut'):
        room = room_for_comparison(preset, mode='match', seed=5)
        record('tactics-' + preset, room.tactics(level='master'))
    record('suggest', room_for_comparison('cut').suggest(noise=1, samples=3))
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
