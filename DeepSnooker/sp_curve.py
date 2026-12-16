"""Separate cue heading, curved travel and object-ball throw, keeping sources apart."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from physics import Simulator
from sp_impact import E, SLIDE, SPIN_DECAY, incoming
from sp_motion import norm
from sp_pair import read_pairs
from sp_spin import RADIUS, SPEEDS
from sp_training import DT, LIMIT

SCENE = {'on': 'red', 'balls': {'cue': [.86, .40], 'red1': [.86, 1.15]}}
ELEVATIONS = (0., 1.643, 5.)
OFFSETS = (-.25, 0., .25)


def left(d):
    return np.array([-d[1], d[0]])


def signed_angle(u, v):
    return math.degrees(math.atan2(left(u) @ v, u @ v))


def decompose(displacements, azimuth, launch, arrival, normal, red):
    """Use a common station along the cue axis for both straight and bent paths."""
    d = np.asarray(displacements, dtype=float)
    if (d.ndim != 2 or d.shape[1] != 2 or len(d) < 2 or not np.isfinite(d).all()
            or not math.isfinite(azimuth) or norm(d[0]) > 1e-7):
        raise ValueError('需要有效的出杆方位与从零开始的平面位移。')
    for w in (launch, arrival, normal, red):
        if np.shape(w) != (2,) or not np.isfinite(w).all() or norm(w) < 1e-8:
            raise ValueError('方向向量无效。')
    angle = math.radians(azimuth)
    axis = np.array([math.cos(angle), math.sin(angle)])
    x, y = 1000*(d @ axis), 1000*(d @ left(axis))
    if np.any(np.diff(x) <= 0) or axis @ launch <= 0:
        raise ValueError('仅支持沿瞄准线向前的单调路径。')
    line = x * (left(axis) @ launch)/(axis @ launch)
    bend = y-line
    chord = y-x*y[-1]/x[-1]
    return dict(initial_deg=signed_angle(axis, launch), speed_m_s=norm(launch),
                turn_deg=signed_angle(launch, arrival), throw_deg=signed_angle(normal, red),
                red_heading_deg=signed_angle(axis, red), end_mm=x[-1],
                straight_mm=line[-1], bend_mm=bend[-1], net_mm=y[-1],
                max_chord_mm=max(abs(chord)),
                bend_600_mm=float(np.interp(600., x, bend)) if x[-1] >= 600 else None,
                net_600_mm=float(np.interp(600., x, y)) if x[-1] >= 600 else None,
                path=np.column_stack((x, line, bend, y)).tolist())


def replay(c):
    if c.rail_ticks:
        raise ValueError('碰库会改变母球方向，请使用直撞单红球回放。')
    i = c.tick
    p = c.pose[:i, 0, :2]
    a = incoming(c.pose[i-16:i], c.radius)
    vr = (c.pose[i+1, 1, :2]-c.pose[i, 1, :2])/DT
    v = np.asarray(c.launch_field[:2])
    row = decompose(p-p[0], c.azimuth_field, v, a.v, a.n, vr)
    # Fit only the observed path. Keep all collision-interval positions out.
    along = v/norm(v)
    transverse = (p-p[0]) @ left(along)
    row['transverse_mm'] = transverse[-1]*1000
    row['contact_tick'] = i
    row['azimuth_deg'] = c.azimuth_field
    row['elevation'] = c.elevation_field
    if not math.isfinite(row['elevation']):
        raise ValueError('回放仰角字段无效。')
    row['mean_curve_accel'] = 2*np.polyfit(np.arange(3, i)*DT, transverse[3:], 2)[0]
    # Geometric comparison at the same target, with the straight launch ray.
    delta = c.pose[0, 1, :2]-p[0]
    sine = (delta @ left(along))/(2*c.radius)
    row['normal_shift_deg'] = None
    if abs(sine) < 1 and delta @ along > 0:
        ray_normal = along*math.sqrt(1-sine*sine)+left(along)*sine
        row['normal_shift_deg'] = signed_angle(ray_normal, a.n)
    return row


def game_rows(paths):
    rows, files, seen = [], [], set()
    for number, path in enumerate(paths, 1):
        with path.open('rb') as stream:
            raw = stream.read(LIMIT+1)
        files.append(hashlib.sha256(raw).hexdigest())
        for index, c in enumerate(read_pairs(raw, allow_banks=True), 1):
            if c.record_id in seen:
                continue
            seen.add(c.record_id)
            rows.append(dict(source='ShootersPool', file=number, index=index, record_id=c.record_id, **replay(c)))
    return rows, files


def simulation(shot):
    launch = None
    for event in shot.events:
        kind = str(event.event_type)
        if kind == 'ball_ball':
            break
        if kind in ('ball_linear_cushion', 'ball_circular_cushion', 'ball_pocket'):
            raise ValueError('首次碰球前发生其他接触。')
        if event.time == 0 and kind in ('stick_ball', 'ball_table'):
            # Match the line actually followed after immediate table contact.
            cue = next(a for a in event.agents if a.id == 'cue')
            launch = cue.final.state.rvw[1, :2]
    else:
        raise ValueError('未直接撞到红球。')
    if launch is None:
        raise ValueError('未取得发射速度。')
    agents = {a.id:a for a in event.agents}
    p, v, _ = agents['cue'].initial.state.rvw
    red = agents['red1']
    normal = red.initial.state.rvw[0, :2]-p[:2]
    history, _, times = shot.balls['cue'].history_cts.vectorize()
    samples = history[times < event.time-1e-9, 0, :2]
    path = np.vstack((samples, p[:2]))
    return decompose(path-path[0], 90., launch, v[:2], normal, red.final.state.rvw[1, :2])


def grid():
    engine = Simulator(SCENE)
    engine.params.update(R=RADIUS, g=9.8, u_s=SLIDE/9.8, u_r=.089924/9.8,
                         u_sp_proportionality=SPIN_DECAY/(2.5*9.8*RADIUS), e_b=E)
    rows = []
    for elevation in ELEVATIONS:
        for top in OFFSETS:
            for side in OFFSETS:
                for speed in SPEEDS:
                    shot = engine.simulate(90., speed, left=side, top=top, elevation=elevation, trace=True)
                    rows.append(dict(source='Pooltool', stick_m_s=speed, top=top, left=side,
                                     elevation=elevation, **simulation(shot)))
    return rows, engine.version, engine.params


def export(paths, out):
    records, files = game_rows(paths)
    trials, version, params = grid()
    data = dict(files=files, measured=records, simulated=trials, pooltool_version=version,
                params=params, scene=SCENE, path_mm=['along', 'straight', 'bend', 'net'],
                sample_s=dict(measured=DT, simulated=.02))
    out.mkdir(exist_ok=True, parents=True)
    rows = records+trials
    keys = list(dict.fromkeys(k for row in rows for k in row if k != 'path'))
    with (out/'curve.csv').open('w', newline='', encoding='utf-8-sig') as stream:
        writer = csv.DictWriter(stream, fieldnames=keys, extrasaction='ignore')
        writer.writeheader()
        writer.writerows(rows)
    payload = json.dumps(data, ensure_ascii=False, allow_nan=False)
    (out/'curve.json').write_text(payload, encoding='utf8')
    page = (Path(__file__).parent/'templates/curve.html').read_text(encoding='utf8')
    (out/'curve.html').write_text(page.replace('{{data}}', payload.replace('<', r'\u003c')), encoding='utf8')
    print(f'游戏回放 {len(records)} 杆，独立仿真 {len(trials)} 杆。', out/'curve.html')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs='*')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    try:
        export(args.sources, args.out)
    except (OSError, ValueError) as error:
        parser.error(str(error))
