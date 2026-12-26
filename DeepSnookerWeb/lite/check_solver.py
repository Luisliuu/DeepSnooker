"""Strict differential checks on the optional CPython extension in a staging app."""
import argparse
import random
import struct
import sys
from pathlib import Path
from unittest.mock import patch


def check(app, cases):
    sys.path.insert(0, str(app.resolve()))
    from deepsnooker.physics import _fastpairs, contacts, engine, flight, schedule
    from deepsnooker.common import geometry
    for module in (contacts, engine, flight, schedule):
        if module._fastpairs is not _fastpairs:
            raise RuntimeError(f'Native module not active in {module.__name__}')
    print('Module', _fastpairs.__file__)
    rng = random.Random(73451)
    cloth = flight.Cloth()
    u = rng.uniform
    def compare(module, fn, *args, raw=False):
        actual = fn(*args)
        with patch.object(module, '_fastpairs', None):
            expected = fn(*args)
        if raw:
            actual, expected = actual.tobytes(), expected.tobytes()
        if actual != expected:
            raise AssertionError((i, fn.__name__, actual, expected))

    for i in range(cases):
        n = rng.randint(1, 22)
        moving = set(rng.sample(range(n), rng.randint(1, n)))
        balls = []
        spread = .09 if i % 3 == 0 else .85
        for j in range(n):
            x, y = u(-spread, spread), u(-2*spread, 2*spread)
            if j not in moving:
                balls.append((x, y, rng.choice([0., 0., -.04]), *([0.] * 6)))
                continue
            vx, vy = u(-8, 8), u(-8, 8)
            z, vz = (u(.001, .04), u(-1, 2)) if i % 7 == 0 else (0., 0.)
            bx, by = (vx, vy) if i % 2 else (u(-8, 8), u(-8, 8))
            balls.append((x, y, z, vx, vy, vz, bx, by, u(-9, 9)))
        dt = rng.choice((.0001, .001, .008, .02))
        compare(contacts, contacts._candidates, balls, moving, dt)
        compare(schedule, schedule.hybrid, balls, moving, rng.randint(2, 16000), cloth)
        x, y, _, vx, vy, _, bx, by, spin = balls[next(iter(moving))]
        s = (x, y, 0., vx, vy, 0., bx, by, spin)
        interval = rng.choice((dt, .1, 1., 25.))
        exact = cloth.advance(x, y, vx, vy, bx, by, spin, interval)
        result = flight._free(s, cloth=cloth, dt=interval)
        if struct.pack('9d', *result) != struct.pack('9d', *exact):
            raise AssertionError((i, 'motion', exact, result))

        if i % 50 == 0:
            row = [s] * 22
            frames = []
            for k in range(150):
                row[k % 22] = (rng.random(), *s[1:])
                frames.append(tuple(row))
            compare(engine, engine._dense_path, frames, raw=True)

        if i % 5 == 0:
            state = dict(on='red', balls={name: (u(.04, 1.74), u(.04, 3.53))
                for name in ['cue', *geometry.COLORS, *(f'red{k}' for k in range(1,16))]})
            routes = geometry.direct_routes(state)
            if routes[:1] != geometry.direct_routes(state, best_only=True):
                raise AssertionError((i, 'best route'))
    print('Verified', cases, 'states with exact pair order, event steps and binary64 motion.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app', type=Path)
    parser.add_argument('--cases', type=int, default=10000)
    args = parser.parse_args()
    check(args.app, args.cases)
