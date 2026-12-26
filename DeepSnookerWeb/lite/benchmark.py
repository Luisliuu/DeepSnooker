"""Synthetic, deterministic comparison. No listening sockets, user data or production imports in JS."""
import argparse
from bisect import bisect_left
from collections import defaultdict
import json
import math
from pathlib import Path
import random
import subprocess
import sys
from time import perf_counter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'DeepSnooker'))
from deepsnooker.environment.room import Room
from deepsnooker.physics.clearance import TABLE


def pct(values):
    if not values:
        return None
    data = sorted(values)
    return [round(data[math.ceil(p*len(data))-1], 4) for p in (.5, .95)]


def scenarios(rng):
    for i in range(20):
        speed = rng.uniform(.34, .88)
        yield 'free', {'cue': [.86, 1.]}, dict(azimuth_deg=rng.uniform(72, 108), drive=speed)
        cue = [.87, 1.]
        red = [.87 + rng.uniform(-.038, .038), rng.uniform(1.28, 1.58)]
        yield 'cut', dict(cue=cue, red1=red), dict(azimuth_deg=90, drive=rng.uniform(.62, 1.45))
        yield 'spin', dict(cue=cue, red1=red), dict(azimuth_deg=90, drive=rng.uniform(.8, 2.1),
              up_mm=rng.uniform(-9, 9), left_mm=rng.uniform(-8, 8), elevation_deg=rng.uniform(1, 12))
        yield 'banks', {'cue': [.52, 1.24]}, dict(azimuth_deg=rng.uniform(-35, 37), drive=rng.uniform(1., 2.6))
        yield 'pocket', 'draw', dict(azimuth_deg=rng.uniform(-.27, .27), drive=rng.uniform(.81, 1.95),
                                     up_mm=rng.uniform(-7, 6))
        name = ('practice', 'lineup', 'around_black', 'rack', 'cushions')[i % 5]
        balls = Room(name).observe()['balls']
        target = balls['red1']
        x, y = balls['cue']
        az = math.degrees(math.atan2(target[1]-y, target[0]-x))
        yield 'layout', name, dict(azimuth_deg=az+rng.uniform(-1, 1), drive=rng.uniform(1.1, 3.2))
    for name in ('jump', 'masse', 'rail', 'bridge'):
        yield 'special', name, Room(name).observe()['practice_shot']
    # Additional stress cases use an independent stream to keep the existing
    # poses identical across benchmark revisions.
    extra = random.Random(0)
    extra.setstate(rng.getstate())
    for i in range(12):
        yield 'corner', 'longpot', dict(azimuth_deg=math.degrees(math.atan2(1.84, .92))+extra.uniform(-.08,.08),
                                        drive=extra.uniform(1.2, 2.35))
        yield 'power', dict(cue=[.86,.84], red1=[.86+extra.uniform(-.04,.04),1.54]), dict(
            drive=3+i*5/11, azimuth_deg=90, left_mm=extra.uniform(-7, 7), up_mm=extra.uniform(-8,8),
            elevation_deg=extra.uniform(2, 12), tip_crown_mm=9.6)


def poses(rng):
    for i in range(1000):
        az = rng.uniform(-180, 180)
        if i % 4 == 0:
            layout = ('rack', 'lineup', 'practice')[i % 3]
        elif i % 4 == 1:
            layout = {'cue': [rng.uniform(.027, .13), rng.uniform(.14, 3.42)]}
            az = rng.uniform(-55, 55)
        else:
            a = math.radians(az)
            x, y = .889, 1.7845
            layout = {'cue': [x, y]}
            for j, t in enumerate([rng.uniform(.053, .19), rng.uniform(.26, .69)]):
                b = rng.uniform(-.052, .052)
                layout[f'red{j+1}'] = [x-t*math.cos(a)-b*math.sin(a), y-t*math.sin(a)+b*math.cos(a)]
        yield layout, dict(azimuth_deg=az, up_mm=rng.uniform(-10, 10), left_mm=rng.uniform(-8, 8),
                           elevation_deg=round(rng.uniform(0, 35), 1), tip_crown_mm=rng.choice((0, 9.6)))


def point(result, ms):
    ticks, track = result['ticks'], result['paths']['cue']
    i = bisect_left(ticks, ms)
    if i == len(ticks):
        return track[-1]
    p = (ms-ticks[i-1]) / (ticks[i]-ticks[i-1])
    return [x+(y-x)*p for x, y in zip(track[i-1], track[i])]


def prepare(source, action):
    room = Room(source) if isinstance(source, str) else Room()
    s = room.observe() if isinstance(source, str) else room.reset(balls=source)
    return room, dict(state={k:s[k] for k in ('balls', 'cloth', 'cue_profile')}, action=action)


def compare(seeds):
    shots, poses_in, names, refs, limits, errors = [], [], [], [], [], []
    ref_ms, pose_ms = [], []
    Room('draw').preview(dict(azimuth_deg=0, drive=1), frames='studio')
    def inputs():
        for index, seed in enumerate(seeds):
            rng = random.Random(seed)
            for group, layout, action in scenarios(rng):
                if not index or group != 'special':
                    yield group, layout, action
            for layout, action in poses(rng):
                room, case = prepare(layout, action)
                start = perf_counter()
                limits.append(room.clearance(action))
                pose_ms.append(1000*(perf_counter()-start))
                poses_in.append(case)

    for group, layout, action in inputs():
        room, case = prepare(layout, action)
        try:
            start = perf_counter()
            ref = room.preview(action, frames='studio')
            ref_ms.append(1000*(perf_counter()-start))
        except ValueError as exc:
            errors.append([group, str(exc)])
            continue
        names.append(group)
        shots.append(case)
        refs.append(ref)
    data = json.dumps(dict(shots=shots, poses=poses_in, table=TABLE))
    proc = subprocess.run(['node', 'measure.mjs'], input=data, cwd=HERE, encoding='utf8',
                          stdout=subprocess.PIPE, check=True)
    measured = json.loads(proc.stdout)
    issues = defaultdict(int)
    for ref, est in zip(limits, measured['poses']['results'], strict=True):
        for field in ('allowed', 'effective_deg', 'ranges_deg', 'rail_min_deg', 'ball'):
            if ref[field] != est[field]:
                issues[field] += 1
        if est['allowed'] and not any(lo<=est['effective_deg']<=hi for lo,hi in ref['ranges_deg']):
            issues['unsafe'] += 1
    rows = []
    for name, ref, est in zip(names, refs, measured['shots']['results'], strict=True):
        def exits(r):
            return set(r['pots']) | set(r['off_table'])
        contact = next((e['time_ms'] for e in ref['events'] if e['kind']=='contact'), None)
        first = ref['first'] == est['first']
        row = dict(group=name, first=first, hit=bool(ref['first']), pots=ref['pots']==est['pots'],
                   potted=bool(ref['pots']), truncated=est['truncated'])
        if contact is not None and first and ref['first']:
            row['first_ms'] = abs(contact-est['firstMs'])
            ball = ref['first']
            if not est['truncated'] and ball not in exits(ref)|exits(est):
                row['target_mm'] = 1000*math.dist(ref['paths'][ball][-1][:2], est['paths'][ball][-1][:2])
        if not est['truncated'] and 'cue' not in exits(ref)|exits(est):
            row['end_mm'] = math.dist(ref['paths']['cue'][-1][:2], est['paths']['cue'][-1][:2])*1000
        if not any(e['ms']<=250 and e['ball']=='cue' for r in (ref,est)
                   for e in r['events'] if e['kind'] in ('pot','out')):
            row['at250_mm'] = math.dist(point(ref, 250), point(est, 250))*1000
        rows.append(row)
    groups = {}
    for name in ['all', *dict.fromkeys(names)]:
        group = [r for r in rows if r['group']==name or name=='all']
        stats = dict(n=len(group), stops=sum('end_mm' in r for r in group),
                     targets=sum('target_mm' in r for r in group))
        for key in ('first', 'hit', 'pots', 'potted', 'truncated'):
            stats[key] = sum(r[key] for r in group)
        for key in ('first_ms', 'at250_mm', 'end_mm', 'target_mm'):
            stats[key] = pct([r[key] for r in group if key in r])
        groups[name] = stats
    return dict(seeds=seeds, bytes=measured['size'], init_ms=round(measured['init'], 3),
                reference_errors=errors, poses=len(limits), mismatches=dict(issues),
                timing_ms=dict(server_preview=pct(ref_ms), wasm_preview=pct(measured['shots']['ms']),
                               server_pose=pct(pose_ms), wasm_pose=pct(measured['poses']['ms'])),
                groups=groups)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--seed', type=int, nargs='+', default=[4081])
    args = parser.parse_args()
    result = compare(args.seed)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if (result['mismatches'].get('unsafe') or result['groups']['free']['end_mm'][1] > 10 or
            result['reference_errors'] or result['groups']['all']['truncated']):
        sys.exit('Check targeting regression')
