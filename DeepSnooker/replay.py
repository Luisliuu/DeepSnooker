"""Build an offline replay without a server or access to the original scene file."""
import json
import math
from pathlib import Path


def playback_data(shot, scene):
    if shot is None:
        return None
    paths = shot['trace_t_xyz_status']
    duration = shot['events'][-1]['t']
    if not math.isfinite(duration) or duration <= 0:
        raise ValueError('Invalid shot duration')
    compact = {}
    for key, start in scene['balls'].items():
        path = paths[key]
        end = shot['final'][key]
        if (not path or path[0][0] != 0 or math.dist(path[0][1:3], start) > 1e-8
                or abs(path[-1][0] - duration) > 1e-8
                or math.dist(path[-1][1:4], end['xyz_m']) > 1e-8
                or path[-1][4] != end['status']
                or any(b[0] < a[0] for a, b in zip(path, path[1:]))):
            raise ValueError('Invalid trajectory for ' + key)
        # Stationary balls need only their endpoints. Keep full precision in the JSON log.
        samples = path if any(p[4] != 0 for p in path) else [path[0], path[-1]]
        compact[key] = [[round(t, 6), round(x, 6), round(y, 6), status]
                        for t, x, y, z, status in samples]
    args = shot['arguments']
    return dict(paths=compact, duration=duration, angle=shot['azimuth_deg'],
                stroke={k: args[k] for k in ('speed', 'left', 'top', 'elevation')},
                events=shot['events'], final=shot['final'], route=shot['route'], outcome=shot['outcome'])


def write_replay(folder, reports):
    scenes = []
    for report in reports:
        scene = report['scene']
        check = report['check']
        trials = report['trials']
        scenes.append(dict(name=report['name'], version=report['version'], source=report.get('source'),
                           manual=report.get('manual', False), scene=scene,
                           selected=playback_data(report['selected'], scene),
                           baseline=playback_data(report['baseline'], scene),
                           check={k: v for k, v in check.items() if not k.endswith('trials')} if check else None,
                           routes=report['routes'], trials=len(trials),
                           successes=sum(t['success'] for t in trials)))
    template = (Path(__file__).parent/'templates/replay.html').read_text(encoding='utf8')
    payload = json.dumps(scenes, ensure_ascii=False, allow_nan=False).replace('<', r'\u003c')
    target = folder/'replay.html'
    target.write_text(template.replace('/*SCENES*/', payload), encoding='utf8')
    print('球桌回放', target)
