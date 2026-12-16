"""Mechanics inferred from local cue-only records. SI units and table-centred axes."""
from dataclasses import dataclass
import math
import struct

import numpy as np

from sp_training import DT, PREFIX, SLOTS, Shot, measure, read_single

G = 9.8
SLOW = .050
SETTLE = .007


def norm(v):
    return np.linalg.norm(v, axis=-1)


def launch_hint(elevation, velocity):
    """Check the level-tip v6 launch hypothesis. Never used to predict impacts."""
    if (not 1e-6 < elevation < 85 or not np.isfinite(velocity).all()
            or velocity[2] >= 0 or not 0 < norm(velocity) < 25):
        return dict(elevation_deg=None, drive_scale=None, vertical_ratio=None)
    theta = math.radians(elevation)
    scale = float(norm(velocity[:2]))/math.cos(theta)
    if scale < 1e-6:
        return dict(elevation_deg=None, drive_scale=None, vertical_ratio=None)
    return dict(elevation_deg=elevation, drive_scale=scale,
                vertical_ratio=-float(velocity[2])/(scale*math.sin(theta)))


def surface_speed(q, radius):
    """World rotation increment q_next * conjugate(q_now), scalar-first.

    Returns R*(wy, -wx, wz) per interval. The first two components equal
    centre velocity at pure roll. Avoid acos precision loss near standstill.
    """
    q = q / norm(q)[:, None]
    a, b = q[:-1], q[1:]
    xyz = (a[:, :1]*b[:, 1:] - b[:, :1]*a[:, 1:]
           + np.cross(a[:, 1:], b[:, 1:]))
    dot = (a*b).sum(axis=1)
    xyz[dot < 0] *= -1
    mag = norm(xyz)
    angle = 2*np.arctan2(mag, abs(dot))
    factor = np.divide(angle, mag, out=np.zeros_like(mag), where=mag > 0)
    return xyz[:, [1, 0, 2]] * [1, -1, 1] * (radius/DT*factor[:, None])


def roll_start(slip, start, stop, length=12):
    """First sustained 12 ms of slip below 0.3 mm/s, allowing pose quantisation."""
    mask = slip[start:stop] < .0003
    if len(mask) >= length:
        found = np.flatnonzero(np.convolve(mask.astype(int), np.ones(length), 'valid') == length)
        if len(found):
            return start + int(found[0])
    raise ValueError('未找到持续纯滚动区间。')


def slope(values):
    t = np.arange(len(values)) * DT
    return np.polyfit(t, values, 1)[0]


def spin_decay(vertical):
    """Use a consecutive prefix, excluding the zero clamp and noisy last interval."""
    mag = np.abs(vertical)
    cutoff = np.flatnonzero(mag < .0001)
    keep = int(cutoff[0]) if len(cutoff) else len(mag)
    if keep < 5:
        return None
    return float(-slope(mag[:keep]))


def phase(shot, velocity, surface, slip, start, stop):
    roll = roll_start(slip, start, stop)
    z = shot.pose[:, 2]
    air = np.flatnonzero(z[start:roll] > 2e-6)
    if len(air) < 4 or air[0] > 1:
        raise ValueError('未检测到预期的短暂离台。')
    lo = start + int(air[-1]) + 3
    if roll-lo < 25 or roll+100 >= stop:
        raise ValueError('落台后可用的滑动或滚动样本不足。')
    take = slice(lo, roll-1)
    a = slope(velocity[take])
    alpha_r = slope(surface[take, :2])
    z6 = z[start:start+6]
    grav, vz, z0 = np.polyfit(np.arange(6)*DT, z6, 2)
    if abs(grav+G/2) > .05 or not 1 < norm(a) < 4:
        raise ValueError('高度曲线或滑动减速度不符合当前实验。')
    # Never use the transition itself to estimate the starting slip.
    observed_slip = float(norm((velocity[lo:lo+10]-surface[lo:lo+10, :2]).mean(axis=0)))
    return dict(event_tick=start, roll_tick=roll, window_start=lo, window_end_exclusive=roll-1,
                slip_start_m_s=observed_slip, gravity_m_s2=float(-2*grav),
                initial_spin_z_rad_s=float(surface[start, 2]/shot.radius),
                spin_surface_decay_m_s2=spin_decay(surface[take, 2]),
                peak_first_arc_mm=float((z0-vz*vz/(4*grav))*1000),
                slide_m_s2=float(norm(a)), angular_to_linear=float(-alpha_r @ a/(a @ a)),
                slip_rate_m_s2=float(-slope(slip[take])),
                slip_rms_first_100_ms_mm_s=float(1000*np.sqrt(np.mean(slip[roll:roll+100]**2))))


def decel_factor(speed):
    """Effective low-speed branch for this cloth, above the settling regime."""
    return np.minimum(1., .25 + 15.*speed)


def tail_series(first, second, n):
    """Propagate the two-dimensional velocities with no subsequent observations."""
    if n < 2:
        raise ValueError('需要两个起始速度。')
    result = np.empty((n, 2))
    result[:2] = first, second
    for i in range(2, n):
        result[i] = 1.9898*result[i-1] - .99*result[i-2]
    return result


def slow_check(shot, surface, roll, braking):
    speed = norm(surface[:, :2])
    def first_below(threshold):
        hits = np.flatnonzero(speed[roll:] < threshold)
        if not len(hits):
            raise ValueError('缺少低速末段。')
        return roll+int(hits[0])
    lo, hi = first_below(SLOW), first_below(SETTLE)
    if hi-lo < 50 or len(speed)-hi < 15:
        raise ValueError('低速区间太短。')
    expected = [speed[lo]]
    for _ in range(hi-lo):
        expected.append(expected[-1]-braking*DT*decel_factor(expected[-1]))
    reference = speed[lo:hi+1]
    constant = np.maximum(0., reference[0]-braking*DT*np.arange(len(reference)))
    def rms(values):
        return float(1000*np.sqrt(np.mean((np.array(values[1:])-reference[1:])**2)))
    # Skip one sample at the heading change. Only two seeds are supplied.
    begin = hi+1
    tail = surface[begin:, :2]
    pred = tail_series(tail[0], tail[1], len(tail))
    displacement = DT*np.cumsum(pred, axis=0)
    observed = shot.xy[begin+1:]-shot.xy[begin]
    coef = np.linalg.lstsq(np.column_stack((tail[1:-1].ravel(), tail[:-2].ravel())),
                           tail[2:].ravel(), rcond=None)[0]
    return dict(slow_tick=lo, settle_tick=hi, slow_rms_mm_s=rms(expected),
                constant_rms_mm_s=rms(constant), tail_seed_tick=begin,
                tail_predictions=len(tail)-2, fitted_recurrence=coef.tolist(),
                max_surface_error_m_s=float(norm(pred[2:]-tail[2:]).max()),
                max_position_error_mm=float(1000*norm(displacement-observed).max()),
                max_excursion_mm=float(1000*norm(observed).max()))


@dataclass
class Trial:
    shot: Shot
    header: np.ndarray
    velocity: np.ndarray
    surface: np.ndarray
    phases: list
    rolling: list


def trial(raw):
    shot = read_single(raw)
    summary = measure(shot)
    slots = raw.index(SLOTS, len(PREFIX), 65536)
    azimuth, elevation = struct.unpack_from('<2d', raw, slots-280)
    v0 = struct.unpack_from('<3d', raw, slots-256)
    header = np.array([azimuth, elevation, *v0])
    velocity = np.diff(shot.xy, axis=0)/DT
    surface = surface_speed(shot.pose[:, 3:], shot.radius)
    slip = norm(velocity-surface[:, :2])
    first = velocity[:6].mean(axis=0)
    if (not np.isfinite(header).all() or not 0 < elevation < 10 or not -.5 < v0[2] < 0
            or abs(azimuth-math.degrees(math.atan2(v0[1], v0[0]))) > .001
            or abs(surface[0, 2]) > .001
            or norm(first-v0[:2]) > .1 or first[1] <= 0 or abs(first[0]) < .005):
        raise ValueError('未匹配正向、无明显偏塞的训练杆头字段。')
    phases = [phase(shot, velocity, surface, slip, a, b)
              for a, b in zip([0, *shot.impacts], [*shot.impacts, len(velocity)])]
    rolling = [x['decel_m_s2'] for x in summary['roll']]
    return Trial(shot, header, velocity, surface, phases, rolling)


def diagnose(record, slide, forward):
    phases = []
    for p in record.phases:
        # Intervals [k,k+1] have midpoint k+0.5. Ten intervals centre at lo+5.
        tick = p['window_start']+5 + p['slip_start_m_s']/(3.5*slide*DT)
        phases.append(dict(p, continuous_roll_tick=tick, difference_ms=tick-p['roll_tick']))
    speed = norm(record.velocity[:6].mean(axis=0))
    launch = record.header[2:]
    loss = norm(launch[:2])-speed
    # Preserve the old raw key for readers of earlier reports.
    return dict(azimuth_deg=float(record.header[0]), drive_field=float(record.header[1]),
                **launch_hint(float(record.header[1]), launch),
                initial_velocity_field=launch.tolist(), initial_planar_m_s=float(speed),
                initial_loss_m_s=float(loss), coulomb_estimate_m_s=float(slide/G*abs(launch[2])),
                phases=phases, roll_m_s2=record.rolling,
                slow=slow_check(record.shot, record.surface, phases[-1]['roll_tick'], forward))
