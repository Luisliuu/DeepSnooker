"""Local two-ball contact model. SI units, nearly level approach.

The replay clock enters only in incoming() and cue_interval(). The impulse law
can be used without a replay. The vertical response is an empirical fit.
"""
from dataclasses import dataclass
import math

import numpy as np

from deepsnooker.physics.friction import ball_friction_candidate
from deepsnooker.physics.motion import DT, G, surface_speed, norm

E = .95
DIRTY = 5.0
ADVANCE = .98
SLIDE = 2.137752
SPIN_DECAY = .179848
JUMP = .05
ROLL_FACTOR = 1.255
CENTRE_GAIN = 1.305  # m/s per unit of the v6 field at -328, current cue only
VERTICAL_GAIN = .6


def centre_launch(scale, elevation_deg):
    """Candidate first tick of a centre strike. Not a slider-to-speed map.

    Return planar speed, first vertical displacement / DT and forward Rw.
    Checked at small positive cue elevations only.
    """
    if not (math.isfinite(scale) and scale > 0 and 0 <= elevation_deg < 10):
        raise ValueError('需要正的有限速度尺度和小于 10° 的非负仰角。')
    theta = math.radians(elevation_deg)
    down = VERTICAL_GAIN*scale*math.sin(theta)
    loss = SLIDE/9.8*down if down >= JUMP else 0.
    return scale*math.cos(theta)-loss, .55*down if down >= JUMP else 0., 2.5*loss


@dataclass(frozen=True)
class CentreLaunch:
    xy: float  # launch fields before table response, m/s
    vz: float
    first: tuple  # first interval (xy, vz, forward Rw), m/s


def centre_from_field(drive, elevation_deg, tip_m):
    """Predict from cue settings alone. Skip unknown or off-centre strokes."""
    scale = CENTRE_GAIN*drive
    if not (0 < scale <= 100 and 0 <= elevation_deg < 10 and tuple(tip_m) == (0., 0.)):
        return None
    theta = math.radians(elevation_deg)
    return CentreLaunch(scale*math.cos(theta), -VERTICAL_GAIN*scale*math.sin(theta),
                        centre_launch(scale, elevation_deg))


@dataclass(frozen=True)
class Impact:
    normal: float
    tangent: float
    vertical: float  # signed positive when friction lifts the red
    slip: float
    friction_speed: float
    mu: float
    limited_by_seventh: bool

    @property
    def throw_deg(self):
        return math.degrees(math.atan2(self.tangent, self.normal))


def resolve(vn, vt, forward, side=0., *, tilt=0., e=E, dirty=DIRTY,
            speed_scale=E, use_cap=True, normal_factor=1., signed=False):
    """Local axes n from cue to red, t = z cross n. Spin supplied as R*omega.

    forward = (R*wy,-R*wx) dot n, side = R*wz. Impulses divided by mass.
    For two moving balls, use relative velocity and the SUM of spins.
    signed=True opts into the exploratory negative-slip branch.
    """
    if (not all(math.isfinite(x) for x in
                (vn, vt, forward, side, tilt, e, dirty, speed_scale, normal_factor))
            or vn <= 0 or (not signed and (forward < 0 or tilt < 0))
            or abs(tilt) >= .001 or not 0 <= e <= 1
            or speed_scale < 0 or normal_factor < 0):
        raise ValueError('须为近水平接近状态，负滚转或反向高差需显式开启 signed。')
    u = vt + side
    h = forward + tilt*vn
    slip = math.hypot(u, h)
    # Translation and spin share the slip direction, but only translation
    # receives the 0.95 weight in the friction coefficient.
    speed = math.hypot(speed_scale*vt + side, h)
    mu = ball_friction_candidate(speed, mean_dirty_percent=dirty)
    available = normal_factor*mu*vn
    capped = use_cap and slip/7 <= available
    scale = 1/7 if capped else (available/slip if slip else 0.)
    return Impact((1+e)*vn/2, scale*u, scale*h, slip, speed, mu, capped)


@dataclass(frozen=True)
class Approach:
    v: np.ndarray
    b: np.ndarray
    n: np.ndarray
    t: np.ndarray
    time: float  # predicted contact time after the final input frame
    height: float  # relative to the red
    tilt: float

    def hit(self, **options):
        return resolve(self.v @ self.n, self.v @ self.t, self.b[:2] @ self.n,
                       self.b[2], tilt=self.tilt, **options)


def incoming(before, radius, *, advance=ADVANCE):
    """Expects ONLY the 16 poses ending one tick before the contact record.

    Midpoint of the crossing interval is the nominal velocity epoch. No event
    coordinates, deflection or post-impact motion are used to choose axes.
    """
    if (before.shape != (16, 2, 7) or not np.isfinite(before).all()
            or not .025 <= radius <= .027 or not 0 < advance <= 1):
        raise ValueError('碰前窗口或球径无效。')
    cue, red = before.transpose(1, 0, 2)
    if (np.max(np.abs(red-red[0])) > 1e-8 or np.max(abs(before[:, :, 2])) > 2e-6
            or np.any(abs(norm(before[:, :, 3:])-1) > 1e-5)):
        raise ValueError('须为红球静止、两球贴近台面的首次接触。')
    co = np.polyfit(np.arange(-16, 0)*DT, cue[:, :2], 2)
    v = co[1]-DT*co[0]
    w = surface_speed(cue[-6:, 3:], radius)
    b = np.polyfit(np.arange(-5, 0), w, 1)[1]
    height = float(cue[-1, 2]-red[-1, 2])
    if height < 0:
        raise ValueError('静止红球高于母球。')
    return approach(red[-1, :2]-cue[-1, :2], v, b, height, radius, advance)


def approach(d, v, b, height, radius, advance=ADVANCE):
    """Construct contact axes from pre-contact separation, velocity difference
    and spin sum. Height is cue z minus red z.
    """
    dot = d @ v
    gap = d @ d + height**2 - (2*radius)**2
    disc = dot**2 - (v @ v)*gap
    if dot <= 0 or disc <= 0 or gap <= 0:
        raise ValueError('未满足本次非贴球、前向碰撞条件。')
    root = gap/(dot+math.sqrt(disc))
    if root > DT*1.001:
        raise ValueError('几何求交与事件时刻不符。')
    time = advance*root
    axis = d-time*v
    n = axis/norm(axis)
    t = np.array([-n[1], n[0]])
    return Approach(v, b, n, t, time, height, height/norm(axis))


def direct_slide(cue, red, radius, velocity, angular):
    """Predict (contact tick, approach) solely from the launch state.

    Positions are flat xy, velocity is xyz in m/s and angular is xyz in
    rad/s. Requires a tiny upward launch that lands during tick two, a
    stationary red, no intervening cushion and impact while still sliding.
    Return None outside this regime. No event time or future poses needed.
    """
    pos = np.array(cue, dtype=float)
    target = np.asarray(red, dtype=float)
    v0 = np.asarray(velocity, dtype=float)
    w = np.asarray(angular, dtype=float)
    if (pos.shape != (2,) or target.shape != (2,) or v0.shape != (3,) or w.shape != (3,)
            or not .025 <= radius <= .027 or not np.isfinite(np.r_[pos, target, v0, w]).all()):
        raise ValueError('需要两球初始平面位置、球径、三维初速度与角速度。')
    if not 0 < v0[2] < .5*G*DT or not .05 < norm(v0[:2]) < 25:
        return None
    b0 = radius*w[[1, 0, 2]]*[1, -1, 1]
    slip = v0[:2]-b0[:2]
    speed = norm(slip)
    if not 0 < speed < 25:
        return None
    accel = SLIDE*slip/speed
    landing = ADVANCE*v0[2]/(G*DT-v0[2])
    height = (1-ADVANCE)*v0[2]*DT
    for j in range(2000):
        elapsed = max(0., j-1-landing)*DT
        if 3.5*SLIDE*elapsed >= speed:
            return None
        v = v0[:2]-accel*elapsed
        d = target-pos
        if d @ v <= 0 or norm(d) <= 2*radius:
            return None
        if (d-v*DT) @ (d-v*DT)+height**2 <= (2*radius)**2:
            if j < 2:
                return None
            side = math.copysign(max(0., abs(b0[2])-SPIN_DECAY*elapsed), b0[2])
            b = np.r_[b0[:2]+2.5*accel*elapsed, side]
            return j+1, approach(d, v, b, height, radius)
        pos += v*DT
    return None


def cue_interval(a, hit):
    """Static target convenience wrapper for the white ball."""
    return pair_interval(a, hit)[0]


def rotation_fraction(a, hit):
    """Predicted fraction of the i -> i+1 quaternion step in a v6 replay.

    Static red only. If the lifted ball returns to the cloth within that
    interval, both recorded rotations appear to retain only the final
    substep. This affects the observation, not either physical spin.
    """
    lift = hit.vertical-a.tilt*hit.normal
    remaining = DT-a.time
    height = (a.height if lift < 0 else 0.)+abs(lift)*remaining
    # If the white started slightly above the table, a downward impulse
    # can cause an earlier cloth event in the contact tick. The rising
    # red's height uses the full remainder, but gravity on its next
    # velocity appears to use only the time since that event.
    split = ADVANCE*a.height/lift if lift > 0 else 0.
    gravity_time = remaining-split if 0 < split < remaining else remaining
    fall = (G*gravity_time-abs(lift))*DT
    if 0 < height <= fall:
        return 1.-ADVANCE*height/fall
    return 1.


def pair_interval(a, hit, *, red_velocity=None, red_spin=None, red_height=0.,
                  weight_downward=False):
    """First full interval for each ball. Supply the red's pre-impact motion
    for a moving pair. The downward ball receives the empirical cloth term.
    Each tuple holds planar velocity, surface spin, and whether the downward
    bounce exceeded threshold. Upward flight duration is not modeled.
    """
    vr = np.zeros(2) if red_velocity is None else red_velocity
    br = np.zeros(3) if red_spin is None else red_spin
    impulse = hit.normal*a.n+hit.tangent*a.t
    torque = 2.5*np.r_[hit.vertical*a.n, hit.tangent]
    cue, red = a.v+vr-impulse, vr+impulse
    bc, br = a.b-br-torque, br-torque
    up = hit.vertical-a.tilt*hit.normal
    # Only two moving-pair observations. Compare this tentative assignment
    # against weighting the ball driven down regardless of initial speed.
    weight_red = (up < 0) if weight_downward else norm(vr) > norm(a.v+vr)
    weighted = br if weight_red else bc
    weighted[:2] -= (ROLL_FACTOR-1)*torque[:2]
    if up < 0:
        return (cue, bc, False), _cloth(red, br, -up, red_height, a.time)
    return _cloth(cue, bc, up, a.height+red_height, a.time), (red, br, False)


def _cloth(velocity, spin, down, height, time):
    remaining = max(0., DT-time-(ADVANCE*height/down if down else 0.))
    jump = down >= JUMP
    delta = SLIDE*(down/9.8 if jump else remaining)
    slip = velocity-spin[:2]
    length = norm(slip)
    impulse = min(delta, 2*length/7)
    dv = -impulse*slip/length if length else np.zeros(2)
    decay = SPIN_DECAY*delta/SLIDE
    wz = math.copysign(max(0., abs(spin[2])-decay), spin[2])
    return velocity+dv, np.r_[spin[:2]-2.5*dv, wz], bool(jump)
