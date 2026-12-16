"""SI motion primitives shared with the offline analysis tools."""
import numpy as np

DT = .001  # solver tick, seconds
G = 9.8
SLOW = .050
SETTLE = .007


def norm(v):
    return np.linalg.norm(v, axis=-1)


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


def decel_factor(speed):
    """Effective low-speed branch for this cloth, above the settling regime."""
    return np.minimum(1., .25 + 15.*speed)
