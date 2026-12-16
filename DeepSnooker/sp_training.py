"""Read local, single-shot ShootersPool v6 practice exports. No game process access."""
from dataclasses import dataclass
import argparse
import hashlib
import json
from pathlib import Path
import struct

import numpy as np

from geometry import L, W

PREFIX = b'\x09\0\0\0version:6\x10\0\0\0Snooker training'
SLOTS = struct.pack('<I', 22) + bytes(6)
POSE = struct.Struct('<3f4d')
DT = .001  # inferred seconds per replay tick, not a claim about engine integration
LIMIT = 16 * 1024 * 1024


@dataclass
class Shot:
    pose: np.ndarray  # table-centred x,y, relative height, four rotation components
    impacts: list[int]
    radius: float

    @property
    def xy(self):
        return self.pose[:, :2]


def read_single(raw):
    """Restricted to the layout verified on two single-ball training files.

    Player strings have variable sizes. Locate the 22 slots, cross-check the
    initial position in two places, and reject unrecognised event/frame layouts.
    """
    if len(raw) > LIMIT or not raw.startswith(PREFIX):
        raise ValueError('只支持单杆 Snooker training v6 回放，最大 16 MiB。')
    slots = raw.find(SLOTS, len(PREFIX), 65536)
    if slots < 304 or slots + 1174 > len(raw):
        raise ValueError('未找到完整的初始球位。')
    x0, y0, radius = struct.unpack_from('<3d', raw, slots-304)
    n, = struct.unpack_from('<I', raw, slots+10)
    start = slots + 14
    if not (2 <= n <= (len(raw)-start)//103 and .025 <= radius <= .027):
        raise ValueError('帧数或半径字段异常。')
    poses = np.empty((n, 7))
    impacts = []
    offset = start
    for tick in range(n):
        if offset+36 > len(raw) or struct.unpack_from('<I', raw, offset)[0] != tick:
            raise ValueError(f'第 {tick} 帧截断或序号不连续。')
        count, = struct.unpack_from('<I', raw, offset+32)
        if count not in (0, 1) or (not tick and not count):
            raise ValueError('不支持该事件布局。')
        if tick and count:
            impacts.append(tick)
        offset += 36 + 112*count
        if (raw[offset:offset+2] != b'\0\0' or offset+46 > len(raw)):
            raise ValueError(f'第 {tick} 帧缺少台上母球。')
        poses[tick] = POSE.unpack_from(raw, offset+2)
        offset += 46
        if tick == 0:
            for _ in range(21):
                if raw[offset:offset+2] != b'\0\1':
                    raise ValueError('请先用 F5 只留母球，再保存当前单杆。')
                offset += 46
        else:
            if raw[offset:offset+21] != b'\1'*21:
                raise ValueError('其余球的状态有变化，停止解析。')
            offset += 21
    if offset != len(raw):
        raise ValueError('存在额外数据，请导出当前单杆。')
    if (not np.isfinite(poses).all()
            or not np.allclose(poses[0, :2], [x0, y0], rtol=0, atol=1e-6)
            or np.any(np.abs(poses[:, :2]) > [W/2, L/2])
            or np.any(np.abs(poses[:, 2]) > .1)
            or np.any(np.abs(np.linalg.norm(poses[:, 3:], axis=1)-1) > 1e-5)
            or np.max(np.linalg.norm(np.diff(poses[:, :2], axis=0), axis=1)) > .025):
        raise ValueError('坐标、速度或旋转一致性检查失败。')
    return Shot(poses, impacts, radius)


def segment(shot, start, stop):
    """Least-squares constant acceleration over a preselected interval."""
    xy = shot.xy[start:stop]
    t = np.arange(len(xy))*DT
    design = np.column_stack((np.ones(len(t)), t, .5*t*t))
    params = np.linalg.lstsq(design, xy, rcond=None)[0]
    velocity, acceleration = params[1:]
    if np.linalg.norm(velocity) < 1e-6:
        raise ValueError('区间没有足够的位移。')
    decel = -float(velocity @ acceleration) / float(np.linalg.norm(velocity))
    residual = np.linalg.norm(design @ params-xy, axis=1)
    return dict(start=start, stop_exclusive=stop, decel_m_s2=decel,
                rms_mm=float(1000*np.sqrt(np.mean(residual**2))))


def measure(shot):
    """This calibration protocol is for near-normal hits on opposite end rails."""
    n = len(shot.pose)
    if len(shot.impacts) != 2:
        raise ValueError('本实验要求仅碰两次短库。')
    a, b = shot.impacts
    if a < 700 or b-a < 1000 or n-b < 2300:
        raise ValueError('运动区间太短，无法用本实验的取样窗口拟合。')
    steps = np.diff(shot.xy, axis=0)/DT
    rebounds = []
    for i in shot.impacts:
        before = steps[i-5:i-1].mean(axis=0)
        after = steps[i:i+3].mean(axis=0)
        if (abs(abs(shot.xy[i, 1]) - (L/2-shot.radius)) > .006
                or before[1]*after[1] >= 0 or abs(before[0]) > .1*abs(before[1])):
            raise ValueError('该杆未满足近正撞短库条件。')
        rebounds.append(dict(tick=i, normal_in_m_s=abs(float(before[1])),
                             normal_out_m_s=abs(float(after[1])),
                             ratio=abs(float(after[1]/before[1]))))
    if shot.xy[a, 1]*shot.xy[b, 1] >= 0:
        raise ValueError('两次反弹须位于相对的短库。')
    slide = segment(shot, 30, 240)
    roll = [segment(shot, 410, a-60), segment(shot, a+320, b-60),
            segment(shot, b+300, n-1600)]
    # Independent radius estimate in the long middle roll using v / angular speed.
    q = shot.pose[:, 3:]
    window = slice(a+500, b-100)
    cos_half = np.abs((q[1:]*q[:-1]).sum(axis=1))[window]
    omega = 2*np.arccos(np.clip(cos_half, 0, 1))/DT
    speed = np.linalg.norm(steps[window], axis=1)
    if (np.any(omega < .01) or not all(0 < p['decel_m_s2'] < 10 for p in [slide, *roll])
            or max(p['rms_mm'] for p in [slide, *roll]) > 3):
        raise ValueError('该杆不符合当前分段模型，请重新检查滑动、滚动和旋转。')
    return dict(records=n-1, seconds=(n-1)*DT, initial_xy_m=shot.xy[0].tolist(),
                final_xy_m=shot.xy[-1].tolist(), radius_field_m=shot.radius,
                rolling_radius_m=float(np.median(speed/omega)),
                initial_planar_m_s=float(np.linalg.norm(steps[:5].mean(axis=0))),
                slide=slide, roll=roll, rebounds=rebounds)


def first_contact_check(reference, other):
    """Transfer only the first shot's displacement curve to the second start."""
    a = reference.impacts[0]
    path = reference.xy[:a] - reference.xy[0]
    direction = np.sign(path[-1, 1])
    if (abs(reference.radius-other.radius) > 1e-6 or
            np.linalg.norm((other.xy[5]-other.xy[0]) - path[5]) > .00001):
        return None
    required = L/2 - reference.radius - direction*other.xy[0, 1]
    travel = direction*path[:, 1]
    if required <= 0 or required > travel[-1] or not np.all(np.diff(travel) > 0):
        return None
    t = float(np.interp(required, travel, np.arange(a)))
    return dict(predicted_ms=t, observed_tick=other.impacts[0],
                difference_ms=t-other.impacts[0])


def export(paths, folder):
    summary = dict(format='Snooker training v6', assumed_dt_s=DT,
                   dimensions_m=[W, L], shots=[])
    plots = []
    reference = None
    for number, path in enumerate(paths, 1):
        if path.stat().st_size > LIMIT:
            raise ValueError('回放文件过大。')
        raw = path.read_bytes()
        shot = read_single(raw)
        result = measure(shot)
        result.update(sha256=hashlib.sha256(raw).hexdigest(), csv=f'shot-{number:02d}.csv')
        if reference is None:
            reference = shot
        else:
            result['first_contact_check'] = first_contact_check(reference, shot)
        n = len(shot.pose)
        hits = np.zeros(n, dtype=int)
        hits[shot.impacts] = 1
        ticks = np.arange(n)
        table_xy = shot.xy + [W/2, L/2]
        data = np.column_stack((ticks, ticks*DT, table_xy, shot.pose, hits))
        np.savetxt(folder/result['csv'], data, delimiter=',', comments='',
                   header='tick,time_s,x_m,y_m,centered_x_m,centered_y_m,z_relative_m,q0,q1,q2,q3,rail',
                   fmt=['%d', '%.3f'] + ['%.12g']*9 + ['%d'])
        summary['shots'].append(result)
        indices = np.unique(np.r_[ticks[::10], shot.impacts, n-1])
        speed = np.linalg.norm(np.diff(shot.xy, axis=0), axis=1)/DT
        # Downsample only for display. Include the event points in the path.
        values = np.column_stack((ticks, table_xy*1000, np.r_[speed, speed[-1]]))
        plots.append(values[indices].round(4).tolist())
        print(f'第 {number} 杆，{n-1} 条运动记录，碰库帧 {shot.impacts}')
    (folder/'measurements.json').write_text(
        json.dumps(summary, indent=2, allow_nan=False), encoding='utf8')
    template = Path(__file__).parent/'templates/training.html'
    payload = json.dumps(dict(**summary, plots=plots), allow_nan=False, separators=(',', ':'))
    (folder/'training.html').write_text(
        template.read_text(encoding='utf8').replace('/*EXPERIMENT*/', payload), encoding='utf8')
    print(folder/'training.html')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs='+')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    try:
        export(args.sources, args.out)
    except (OSError, ValueError) as error:
        parser.error(str(error))
