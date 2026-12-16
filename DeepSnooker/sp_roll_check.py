"""Compare Pooltool rolling predictions on two collision-free replay intervals."""
import argparse
import json
from pathlib import Path

import numpy as np
from physics import Simulator


def check(folder, origins_ms):
    report = json.loads((folder/'measurements.json').read_text(encoding='utf8'))
    first, second = report['shots'][:2]
    if report['assumed_dt_s'] != .001 or first['sha256'] == second['sha256']:
        raise ValueError('需要两份不同的 1 ms 采样回放。')
    data = np.loadtxt(folder/'shot-02.csv', delimiter=',', skiprows=1)
    if (len(data) != second['records']+1 or not np.array_equal(data[:, 0], np.arange(len(data)))
            or not np.isfinite(data).all()):
        raise ValueError('第二杆 CSV 帧序列异常。')
    xy = data[:, 2:4]
    sim = Simulator(dict(on='red', balls={'cue': xy[0]}))
    from pooltool.constants import rolling
    from pooltool.objects.ball.params import BallParams
    from pooltool.physics.evolve import evolve_ball_motion
    p = BallParams(**sim.params)
    windows = []
    for index, k in enumerate(origins_ms, 1):
        hit = second['rebounds'][index-1]['tick']
        end = second['rebounds'][1]['tick'] if index == 1 else len(xy)-1
        if k-100 < hit+300 or k+3000 >= end:
            raise ValueError('窗口与碰撞过渡段重叠或时长不足。')
        # Initial velocity uses only the 100 ms ending at the forecast origin.
        vel = np.polyfit(np.arange(-100, 1)*.001, xy[k-100:k+1], 2)[1]
        rvw = np.array([[*xy[k], p.R], [*vel, 0.], [-vel[1]/p.R, vel[0]/p.R, 0.]])
        if not np.sign(vel[1]) == (-1 if index == 1 else 1):
            raise ValueError('运动方向不符合本实验的两段滚动协议。')
        row = dict(origin_ms=k, position_m=xy[k].tolist(), velocity_m_s=vel.tolist())
        for key, coefficient in [('default', p.u_r),
                                 ('from_first', first['roll'][index]['decel_m_s2']/p.g)]:
            errors = []
            for dt in (1, 2, 3):
                state, mode = evolve_ball_motion(rolling, rvw, p.R, p.m, p.u_s, p.u_sp,
                                                 coefficient, p.g, float(dt))
                if mode != rolling:
                    raise ValueError('模拟在窗口内已停止滚动。')
                error = np.linalg.norm(state[0, :2] - xy[k+dt*1000])*1000
                errors.append(float(error))
            row[key] = dict(u_r=coefficient, error_mm=errors)
        windows.append(row)
    return dict(pooltool=sim.version, gravity=p.g, ball_radius_m=p.R,
                horizon_seconds=[1, 2, 3], windows=windows,
                fit_sha256=first['sha256'], evaluation_sha256=second['sha256'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--origins-ms', type=int, nargs=2, required=True)
    args = parser.parse_args()
    result = check(args.folder, args.origins_ms)
    print(json.dumps(result, indent=2, allow_nan=False))
