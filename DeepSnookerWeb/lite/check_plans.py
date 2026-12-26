"""Compare deterministic synthetic games between two independent source trees."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import statistics
import subprocess
import sys
import time


def digest(obj):
    raw = json.dumps(obj, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    return hashlib.sha256(raw.encode()).hexdigest()


def simulate(app):
    sys.path.insert(0, str(app.resolve()))
    from deepsnooker.environment.room import Room
    from deepsnooker.physics import contacts
    data, times = [], []
    for i in range(24):
        game = Room('rack', mode='match', cpu=1, seed=380+i)
        aim = dict(azimuth_deg=88.4+(i//8-.5)*.025, drive=round(2.6+.13*(i%8),2), elevation_deg=1.5)
        start = time.perf_counter()
        shot = game.step(aim, frames='studio')
        t = time.perf_counter()
        reply = game.player_step(frames='studio')
        times.append([t-start, time.perf_counter()-t])
        data.append((i, reply['plan']['tried'], digest(shot), digest(reply), digest(game._rng.getstate())))
    for level in ('club', 'standard', 'expert', 'master', 'century', 'precise'):
        game = Room('lineup', mode='match', level=level, seed=743)
        data.append((level, digest(game.player_step(frames='studio', seed=9283))))
    return dict(data=data, native=getattr(contacts, '_fastpairs', None) is not None,
                mean_ms=[round(statistics.mean(t)*1000, 1) for t in zip(*times)])


def capture(app):
    env = dict(os.environ, OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1', MKL_NUM_THREADS='1')
    proc = subprocess.run([sys.executable, '-IB', str(Path(__file__).resolve()),
                           '--snapshot', str(app.resolve())], env=env, check=True,
                          stdout=subprocess.PIPE, timeout=300)
    result = json.loads(proc.stdout)
    print('native', result['native'], 'mean ms [shot, reply]', result['mean_ms'])
    return result['data']


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('original', type=Path)
    parser.add_argument('candidate', type=Path, nargs='?')
    parser.add_argument('--snapshot', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.snapshot:
        print(json.dumps(simulate(args.original)))
    else:
        if args.candidate is None:
            parser.error('Supply both original and candidate directories.')
        baseline, candidate = capture(args.original), capture(args.candidate)
        changed = [a[0] for a,b in zip(baseline, candidate, strict=True) if a != b]
        if changed or len(baseline) != 30:
            raise SystemExit(f'Changed or missing cases: {changed}')
        print('24 paired openings and six difficulty cases match.', digest(baseline))
