"""One fixed stroke from another position. No replay input during propagation."""
import math

import numpy as np

from geometry import L, W
from sp_motion import DT, G, SETTLE, SLOW, decel_factor, norm


def calibrate(reference):
    """Estimate launch and a local response for rolling, near-normal short-rail hits."""
    slide = reference.phases[0]['slide_m_s2']
    initial = reference.header[2:]
    # Hypothesis for this strike only, tested separately against the first 6 ms.
    direction = initial[:2]/norm(initial[:2])
    impulse = abs(initial[2])*slide/G
    launch = initial[:2]-impulse*direction
    spin = 2.5*impulse*direction
    blends, delays, ratios, rotations = [], [], [], []
    for phase in reference.phases:
        i, j = phase['event_tick'], phase['roll_tick']
        v, w = launch, spin
        if i:
            # No interval intersecting the collision is used.
            before = reference.surface[i-2, :2]
            if abs(before[0]) < .002 or abs(before[1]) < .1:
                raise ValueError('入库横向或法向速度不足，无法可靠估计。')
            v = reference.velocity[i:i+6].mean(axis=0)
            w = reference.surface[i, :2]
            ratios.append(v/before)
            rotations.append(w/before)
        slip = v-w
        loss = v-reference.surface[j, :2]
        blends.append(float(loss @ slip/(slip @ slip)))
        delay = (j-i)*DT-norm(loss)/slide
        delays.append(float(delay/abs(before[1]) if i else delay))
    if min(delays) < 0 or not all(.2 < x < .4 for x in blends):
        raise ValueError('滑滚过渡偏离标定范围。')
    return dict(radius_m=reference.shot.radius, slide_m_s2=slide,
                forward_m_s2=reference.rolling[0], backward_m_s2=reference.rolling[1],
                launch_m_s=launch.tolist(), launch_surface_m_s=spin.tolist(),
                launch_delay_s=delays[0], launch_blend=blends[0],
                rail_velocity_gain=np.mean(ratios, axis=0).tolist(),
                rail_surface_gain=np.mean(rotations, axis=0).tolist(),
                rail_blend=float(np.mean(blends[1:])), rail_delay_s2_m=float(np.mean(delays[1:])))


def predict(origin, model):
    """Planar estimate for a lone ball. Constant-acceleration arcs between events."""
    p = np.array(origin, dtype=float)
    t = 0.
    edge = L/2-model['radius_m']
    side = W/2-model['radius_m']
    if p.shape != (2,) or not np.isfinite(p).all() or abs(p[0]) >= side or abs(p[1]) >= edge:
        raise ValueError('起点须位于有效台面内。')
    path = [p.copy()]
    hits, rolls = [], []

    def arc(v, a, duration):
        nonlocal p, t
        if not 0 <= duration <= 30 or t+duration > 60:
            raise ValueError('无效的区间时长。')
        # Sample at absolute integer ticks. Boundary times need not be integral.
        grid = np.arange(len(path), math.floor((t+duration)/DT)+1)
        u = (grid*DT-t)[:, None]
        path.extend(p+u*(v+.5*u*a))
        p = p+duration*(v+.5*duration*a)
        t += duration
        if abs(p[0]) >= side or abs(p[1]) > edge+1e-7:
            raise ValueError('预测超出短库模型，未建模长库或滑动中碰撞。')
        return v+duration*a

    v = np.array(model['launch_m_s'])
    w = np.array(model['launch_surface_m_s'])
    blend, delay = model['launch_blend'], model['launch_delay_s']
    for _ in range(4):
        # Airborne and multiple brief landings are reduced to a horizontal delay.
        loss = blend*(v-w)
        arc(v, 0., delay)
        duration = norm(loss)/model['slide_m_s2']
        if duration < 1e-6:
            raise ValueError('当前实验需要可测量的滑动。')
        v = arc(v, -loss/duration, duration)
        rolls.append(t/DT)
        speed = norm(v)
        if speed <= SLOW or abs(v[1]) < .9*speed:
            raise ValueError('入滚速度或方向超出标定范围。')
        unit = v/speed
        braking = model['forward_m_s2'] if v[1] > 0 else model['backward_m_s2']
        distance = (edge-np.sign(unit[1])*p[1])/abs(unit[1])
        residual = speed**2 - 2*braking*distance
        if residual < SLOW**2:
            v = arc(v, -braking*unit, (speed-SLOW)/braking)
            break
        if abs(unit[0]) > .1:
            raise ValueError('超出近正撞标定范围。')
        incoming = arc(v, -braking*unit, 2*distance/(speed+math.sqrt(residual)))
        hits.append(t/DT)
        v = incoming*model['rail_velocity_gain']
        w = incoming*model['rail_surface_gain']
        blend = model['rail_blend']
        delay = abs(incoming[1])*model['rail_delay_s2_m']
    else:
        raise ValueError('碰库次数超出模型范围。')
    slow_tick = t/DT
    for _ in range(3000):
        if norm(v) < SETTLE:
            break
        v = arc(v, -braking*decel_factor(norm(v))*unit, DT)
    else:
        raise ValueError('低速衰减未收敛。')
    settle_tick = t/DT
    # Empirical stopping rule in the two records, not an engine termination test.
    previous, flips = v.copy(), 0
    for k in range(1500):
        arc(v, 0., DT)
        if v @ previous < 0:
            flips += 1
        if flips == 3:
            break
        previous, v = v, .99*v if k == 0 else 1.9898*v-.99*previous
    else:
        raise ValueError('末段未收敛。')
    return np.array(path), dict(rail_ms=hits, roll_ms=rolls, slow_ms=slow_tick,
                                settle_ms=settle_tick, end_ms=t/DT, end_xy_m=p.tolist())


def score(path, forecast, observed):
    """The earlier finisher stays at its last position on the common time grid."""
    n = max(len(path), len(observed.xy))
    ids = np.arange(n)
    predicted = path[np.minimum(ids, len(path)-1)]
    actual = observed.xy[np.minimum(ids, len(observed.xy)-1)]
    err = 1000*norm(predicted-actual)
    final = 1000*(forecast['end_xy_m']-observed.xy[-1])
    return (dict(rms_mm=float(np.sqrt(np.mean(err**2))), max_mm=float(err.max()),
                 max_tick=int(err.argmax()), end_mm=float(norm(final)), end_delta_mm=final.tolist(),
                 actual_rail_ticks=observed.impacts, actual_end_tick=len(observed.xy)-1,
                 actual_end_xy_m=observed.xy[-1].tolist()),
            np.column_stack((ids, predicted, actual, err)))
