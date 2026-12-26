"""Synthetic stress suite. Write a compact, reusable oracle outside the Web tree."""
import argparse
import json
import random
import math
from pathlib import Path
from benchmark import prepare, scenarios, Room, TABLE


def challenges(seed):
    rng = random.Random(seed)
    for i in range(40):
        speed = 3 + 5*(i%10)/9
        yield 'power', {'cue':[.83,.76], 'red1':[.83+rng.uniform(-.038,.038),1.38]}, dict(
            drive=speed, azimuth_deg=90, left_mm=rng.uniform(-8,8), up_mm=rng.uniform(-8,8),
            elevation_deg=rng.uniform(1,10), tip_crown_mm=9.6 if i%2 else 0)
        yield 'rails', {'cue':[rng.uniform(.4,1.38),rng.uniform(.65,2.92)]}, dict(
            drive=rng.uniform(2.1,4.2), azimuth_deg=rng.uniform(-65,65),
            up_mm=rng.uniform(-7,7), left_mm=rng.uniform(-6,6))
        if i%2:
            layout = 'pack'
        else:
            layout = Room('pack').observe()['balls']
            for key, p in layout.items():
                if key!='cue':
                    p[0] = .889+(p[0]-.889)*1.002
                    p[1] = 1.9845+(p[1]-1.9845)*1.002
        yield 'pack', layout, dict(drive=rng.uniform(1.6,4.1),
                                   azimuth_deg=90 if i<2 else rng.uniform(88,92),
                                   up_mm=rng.uniform(-6,6))


def irregular(seed):
    """Disordered clusters, different directions, loose balls and cushion proximity."""
    rng = random.Random(seed)
    for i in range(40):
        az = rng.uniform(-165, 165)
        c, s = math.cos(math.radians(az)), math.sin(math.radians(az))
        # Tile a jittered triangular lattice, rotate it and omit random sites.
        # Even the closest two sites are more than one diameter apart.
        cx, cy = rng.uniform(.71, 1.068), rng.uniform(1.12, 2.45)
        pitch = rng.uniform(.054, .095)
        balls = {'cue': [cx-.54*c, cy-.54*s], 'red1': [cx, cy]}
        for row in range(1, 5):
            for col in range(row+1):
                if rng.random() < .15:
                    continue
                x = row*pitch*math.sqrt(.75)+rng.uniform(-.0005, .0005)
                y = (col-row*.5)*pitch+rng.uniform(-.0005, .0005)
                balls[f'red{len(balls)}'] = [cx+c*x-s*y, cy+s*x+c*y]
        balls['black'] = [rng.choice((.033, 1.745)), rng.uniform(.4, 3.1)]
        yield 'scatter', balls, dict(drive=rng.uniform(2.6, 7.8), azimuth_deg=az+rng.uniform(-3, 3),
                                     elevation_deg=rng.uniform(1, 9), tip_crown_mm=9.6,
                                     left_mm=rng.uniform(-8, 8), up_mm=rng.uniform(-7, 7))


def oracle(seed, legacy, scatter):
    inputs = irregular(seed) if scatter else scenarios(random.Random(seed)) if legacy else challenges(seed)
    for group, layout, action in inputs:
        room, case = prepare(layout, action)
        try:
            ref = room.preview(action, frames='studio')
        except ValueError as exc:
            yield dict(group=group, error=str(exc))
            continue
        rails = sum(e['kind']=='rail' and e['ball']=='cue' for e in ref['events'])
        yield dict(group=group, case=case, first=ref['first'], pots=ref['pots'],
                   out=ref['off_table'], rails=rails,
                   end={k:v[-1][:2] for k,v in ref['paths'].items()})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('seed', type=int, nargs='+')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--legacy', action='store_true')
    mode.add_argument('--scatter', action='store_true')
    args = parser.parse_args()
    rows = [row for seed in args.seed for row in oracle(seed, args.legacy, args.scatter)]
    args.output.write_text(json.dumps(dict(table=TABLE, rows=rows, seeds=args.seed)), encoding='utf8')
    print(len(rows), 'cases, rejected by oracle:', sum('error' in row for row in rows))
