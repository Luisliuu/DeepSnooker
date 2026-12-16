"""Search direct centre-ball strokes in Pooltool, then check on fresh perturbations."""
import argparse
import json
from pathlib import Path
import random

from geometry import R, candidates
from physics import Simulator, events, final_state, outcome, trace_data

SPEEDS = (.5, .6, .7, .8, .9, 1., 1.15, 1.3, 1.55, 1.85, 2.15)
# Screen the corners of a small execution-error box. These are design parameters.
STRESS = [(angle, scale) for angle in (-.10, .10) for scale in (.95, 1.05)]
CHECKS = 64
SEED = 20261214
SIGMA_ANGLE = .10
SIGMA_SPEED = .03


def trial(sim, route, speed, angle_error=0, scale=1):
    azimuth = (route['azimuth_deg'] + angle_error) % 360
    shot = sim.simulate(azimuth, speed * scale)
    final = final_state(shot)
    result = outcome(events(shot), final, route)
    return dict(azimuth_deg=azimuth, speed=speed * scale, cue=final['cue'], **result)


def search(sim, routes):
    """Prefer more successful perturbations, then easier geometry and lower speed."""
    attempts = []
    viable = []
    for index, route in enumerate(routes):
        for speed in SPEEDS:
            entry = trial(sim, route, speed)
            entry['route_index'] = index
            attempts.append(entry)
            if entry['success']:
                entry['stress_hits'] = sum(trial(sim, route, speed, da, factor)['success']
                                           for da, factor in STRESS)
                viable.append(entry)
    best = min(viable, default=None, key=lambda t: (-t['stress_hits'],
               routes[t['route_index']]['cost'], t['speed']))
    return attempts, best


def replay(sim, route, speed):
    angle = route['azimuth_deg']
    data = trace_data(sim.simulate(angle, speed, trace=True))
    return dict(route=route, azimuth_deg=angle, arguments=dict(speed=speed, left=0, top=0, elevation=0),
                outcome=outcome(data['events'], data['final'], route), **data)


def plan(scene):
    routes = candidates(scene)
    sim = Simulator(scene)
    attempts, best = search(sim, routes)
    report = dict(scene=scene, version=sim.version, preset_R=sim.preset_radius, configured_R=R,
                  routes=routes, speeds=SPEEDS, stress=STRESS, trials=attempts,
                  baseline=None, selected=None, check=None)
    if routes:
        report['baseline'] = replay(sim, routes[0], 1.3)
    if best is None:
        return report
    route = routes[best['route_index']]
    selected = replay(sim, route, best['speed'])
    if not selected['outcome']['success'] or selected['final']['cue'] != best['cue']:
        raise RuntimeError('Replay disagrees with the search result')
    report['selected'] = selected
    # Never optimize on the random check or change the chosen shot after seeing it.
    rng = random.Random(SEED)
    noise = [(rng.gauss(0, SIGMA_ANGLE), rng.gauss(1, SIGMA_SPEED)) for _ in range(CHECKS)]
    draws = [trial(sim, route, best['speed'], da, factor) for da, factor in noise]
    baseline = [trial(sim, routes[0], 1.3, da, factor) for da, factor in noise]
    report['check'] = dict(seed=SEED, angle_sd_deg=SIGMA_ANGLE, relative_speed_sd=SIGMA_SPEED,
                           baseline_successes=sum(t['success'] for t in baseline), baseline_trials=baseline,
                           successes=sum(t['success'] for t in draws), count=len(draws), trials=draws)
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('scenes', nargs='+', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    reports = []
    for path in args.scenes:
        report = plan(json.loads(path.read_text(encoding='utf-8-sig')))
        report['name'] = path.stem
        report['source'] = 'example' if path.parent == Path(__file__).parent/'examples' else 'custom'
        reports.append(report)
        selected = report['selected']
        print(path.name, len(report['routes']), '条候选', len(report['trials']), '组参数', flush=True)
        if selected:
            print(selected['route']['target'], selected['route']['pocket'],
                  selected['arguments']['speed'], 'm/s', report['check']['successes'], '/', CHECKS)
        else:
            print('当前搜索范围内没有通过物理检查的直攻方案。')
    args.out.write_text(json.dumps(reports, ensure_ascii=False, allow_nan=False), encoding='utf8')
