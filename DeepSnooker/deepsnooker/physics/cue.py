"""Two-ball laboratory. No file reads, replay clocks or game connection in simulate()."""
import argparse
import csv
from dataclasses import dataclass
import json
import math
from pathlib import Path

import numpy as np

from deepsnooker.common.geometry import W, L
from deepsnooker.physics.impact import (ADVANCE, CENTRE_GAIN, DT, E, JUMP, SLIDE, SPIN_DECAY,
                       VERTICAL_GAIN, approach, pair_interval)
from deepsnooker.physics.motion import G, SETTLE, decel_factor

RADIUS = .02619375
# Optional operating envelope for the virtual room. About half a ball radius.
ROOM_TIP_MM = 13.
# Radius of curvature of the spherical part of the Studio leather tip.
TIP_CROWN_MM = 9.6
MAX_DRIVE = 8.
MAX_ELEVATION = 85.
MAX_LAUNCH_SPEED = CENTRE_GAIN*MAX_DRIVE



@dataclass
class Ball:
    p: np.ndarray  # xy in metres
    v: np.ndarray  # planar velocity in m/s
    b: np.ndarray  # R * (wy, -wx, wz) in m/s
    z: float = 0.
    vz: float = 0.

    def friction(self, seconds, impact=False):
        u = self.v-self.b[:2]
        speed = math.hypot(*u)
        if speed >= .010 or (impact and speed > 0):
            dv = -min(SLIDE*seconds/speed, 2/7)*u
            self.v += dv
            self.b[:2] -= 2.5*dv
        elif not impact:
            speed = math.hypot(*self.v)
            if speed:
                braking = .089924 if self.v[1] >= 0 else .090904
                self.v *= max(0., 1.-seconds*braking*decel_factor(speed)/speed)
                if math.hypot(*self.v) < SETTLE:
                    self.v[:] = 0.
            self.b[:2] = self.v
        self.b[2] = math.copysign(max(0., abs(self.b[2])-SPIN_DECAY*seconds), self.b[2])

    def rebound(self, down):
        if down >= JUMP:
            self.friction(down/G, impact=True)
            self.vz = .55*down
        else:
            self.vz = 0.

    def advance(self):
        # A v6 position sample uses the velocity at the start of the interval.
        t = DT
        if self.vz < 0 and self.z+self.vz*t <= 0:
            airborne = ADVANCE*self.z/(-self.vz)
            self.p += self.v*airborne
            self.z += self.vz*airborne
            t -= airborne
            self.rebound(-self.vz)
        self.p += self.v*t
        if self.vz:
            self.z += self.vz*t
            self.vz -= G*t
        else:
            self.friction(t)

    def snapshot(self):
        return (*self.p, self.z, *self.v, self.vz, *self.b)


@dataclass
class Trial:
    # shape (time, ball, state), where ball 0 is white and ball 1 is red
    path: np.ndarray
    event: dict | None
    stop: str

    def save(self, path):
        fields = ('x_m','y_m','z_m','vx_m_s','vy_m_s','vz_m_s','Rwy_m_s','minus_Rwx_m_s','Rwz_m_s')
        with Path(path).open('w', newline='', encoding='utf-8') as stream:
            writer = csv.writer(stream)
            names = ['cue','red'][:self.path.shape[1]]
            names.extend(f'ball_{i}' for i in range(2,self.path.shape[1]))
            writer.writerow(['ms']+[f'{ball}_{field}' for ball in names for field in fields])
            for i, frame in enumerate(self.path):
                writer.writerow([i, *frame.ravel()])


def _contact(cue, red, a, e, dirty):
    hit = a.hit(signed=True, e=e, dirty=dirty)
    states = pair_interval(a, hit, red_velocity=red.v, red_spin=red.b, red_height=red.z)
    up = hit.vertical-a.tilt*hit.normal
    remainder = DT-a.time
    cue.p += cue.v*a.time
    red.p += red.v*a.time
    point = cue.p.copy()
    for ball, (v, b, jump), vertical in zip((cue, red), states, (-up, up)):
        ball.v, ball.b = v, b
        ball.p += v*remainder
        if vertical < 0:
            fall = min(remainder, ADVANCE*ball.z/(-vertical))
            ball.z += vertical*fall
            remainder_air = remainder-fall
            ball.vz = -.55*vertical if jump else 0.
        else:
            remainder_air = remainder
            ball.vz = vertical
        if ball.vz:
            ball.z += ball.vz*remainder_air
            ball.vz -= G*remainder_air
    return dict(point_m=point.tolist(),
                cut_deg=math.degrees(math.atan2(a.v @ a.t, a.v @ a.n)),
                throw_deg=math.degrees(math.atan2(red.v @ a.t, red.v @ a.n)),
                normal=a.n.tolist(), incoming_m_s=a.v.tolist(),
                cue_m_s=cue.v.tolist(), red_m_s=red.v.tolist(),
                mu=float(hit.mu), capped=bool(hit.limited_by_seventh))


def simulate(cue, red, velocity, angular, radius=RADIUS, *, duration_ms=1200, e=E, dirty=5.):
    """Propagate from launch vectors. End before an unmodelled boundary or second hit."""
    p, q, v, w = (np.array(x, dtype=float) for x in (cue, red, velocity, angular))
    if (p.shape != (2,) or q.shape != (2,) or v.shape != (3,) or w.shape != (3,)
            or not np.isfinite(np.r_[p, q, v, w]).all() or not .025 <= radius <= .027
            or not isinstance(duration_ms, int) or not 1 <= duration_ms <= 30000
            or not 0 <= e <= 1 or not 0 <= dirty <= 100 or not 0 < math.hypot(*v[:2]) <= MAX_LAUNCH_SPEED+1.e-9
            or abs(v[2]) > MAX_LAUNCH_SPEED or math.hypot(*w) > 1000 or math.dist(p, q) <= 2*radius):
        raise ValueError('请检查球位、初速度、角速度、球径、时长和碰撞参数。')
    bounds = np.array([W, L])/2-radius
    if (np.maximum(abs(p),abs(q)) >= bounds).any():
        raise ValueError('起始球心超出台面有效区间。')
    white = Ball(p, v[:2].copy(), radius*w[[1, 0, 2]]*[1, -1, 1], vz=v[2])
    target = Ball(q, np.zeros(2), np.zeros(3))
    if v[2] < 0:
        white.rebound(-v[2])
    path = [(white.snapshot(), target.snapshot())]
    event, stop = None, 'timeout'
    for tick in range(1, duration_ms+1):
        d = target.p-white.p
        relative = white.v-target.v
        height = white.z-target.z
        dot = d @ relative
        # The path can enter and leave the contact circle in the same millisecond.
        near = d-relative*min(DT, dot/(relative @ relative)) if dot > 0 else d
        gap2 = near @ near+height**2-(2*radius)**2
        if dot > 0 and (gap2 < 0 or (gap2 == 0 and near @ relative > 0)):
            if event:
                stop = 'second_contact'
                break
            if white.vz or abs(height) >= .001*2*radius:
                stop = 'airborne_contact'
                break
            a = approach(d, white.v.copy(), white.b.copy(), height, radius)
            event = dict(tick=tick, time_ms=tick-1+a.time/DT, **_contact(white, target, a, e, dirty))
        else:
            white.advance()
            if event:
                target.advance()
        if (np.maximum(abs(white.p),abs(target.p)) >= bounds).any():
            if event and event['tick'] == tick:
                event = None
            stop = 'boundary'
            break
        path.append((white.snapshot(), target.snapshot()))
        if all(not ball.vz and not ball.v.any() and not ball.b.any() for ball in (white, target)):
            stop = 'rest'
            break
    return Trial(np.array(path), event, stop)


# Effective transverse shaft end mass / ball mass. Scenario values, not a fit to a cue.
ENDMASS = {'off':0.,'low':.025,'standard':.04,'high':.06}
CUE_PROFILES = ('auto',*ENDMASS)


def endmass_for(profile,cloth):
    """Auto uses the calibrated legacy launch for replay cloth only."""
    if profile=='auto':
        profile = 'off' if cloth is None else 'standard'
    if not isinstance(profile,str) or profile not in ENDMASS:
        raise ValueError('未知的球杆挤压设置。')
    return ENDMASS[profile]


def lateral_impulse(x,y,pitch,fraction):
    """Return horizontal deflection (rad) and the spin lever (mm).

    Alciatore TP A.31 eq. 13 and TP B.7, extended to combined offsets.
    Project only sideways: the measured launch pitch already includes vertical
    response. Use the actual surface depth for a high/low tip.
    """
    if not x or not fraction:
        return 0.,x
    radius = 1000*RADIUS
    c = math.sqrt(1-(x*x+y*y)/(radius*radius))
    tangent = -2.5*fraction*(x/radius)*c/(1+fraction*(1+2.5*c*c))
    angle = math.atan2(tangent,math.cos(pitch))
    # The torque about the centre is set by the contact point and the
    # resultant impulse. Use the signed angle in the local transverse plane.
    lever = (x+radius*c*tangent)/math.hypot(1.,tangent)
    return angle,lever


def crown_radius(tip_crown_mm):
    """Metres. Only the modelled tip and the legacy point are supported."""
    if type(tip_crown_mm) not in (float,int) or tip_crown_mm not in (0.,TIP_CROWN_MM):
        raise ValueError('皮头曲率半径只支持 9.6 mm 或原始点模型 0。')
    return tip_crown_mm*.001


def cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,*,deflection_deg=None,
               extended_tip=False,endmass_fraction=0.,tip_crown_mm=0.,half_squirt=False):
    """Launch vectors and separate pre-cloth diagnostics. A numeric override
    preserves the old direction-only correction, including an explicit zero.
    """
    x,y = left_mm,up_mm
    radius = math.hypot(x,y)
    tip_ok = radius <= ROOM_TIP_MM if extended_tip else radius <= 9.5 and -6.2 <= y <= 4.5
    if (not 0 < drive <= MAX_DRIVE or not math.isfinite(azimuth_deg) or not 0 <= elevation_deg <= MAX_ELEVATION
            or not tip_ok or type(endmass_fraction) not in (int,float) or not 0<=endmass_fraction<=1
            or (deflection_deg is not None and (type(deflection_deg) not in (int,float)
                                               or not -10<=deflection_deg<=10))):
        raise ValueError('请检查出杆力度、仰角、击点、杆头质量比和偏角。')
    # Check the shaft envelope first. At tangency the contact is on the
    # line of centres. Only these local components enter the impulse model.
    crown = crown_radius(tip_crown_mm)
    if crown:
        k = RADIUS/(RADIUS+crown)
        x,y,radius = x*k,y*k,radius*k
    a,el = map(math.radians,(azimuth_deg,elevation_deg))
    ca,sa,ce,se = math.cos(a),math.sin(a),math.cos(el),math.sin(el)
    rho2 = x*x+y*y
    scale = drive/(1+rho2*(.001391596+rho2*(3.394e-7+rho2*1.833e-10)))
    magnitude = CENTRE_GAIN*scale*math.hypot(ce,VERTICAL_GAIN*se)
    pitch = -math.atan2(VERTICAL_GAIN*se,ce)
    pitch -= math.radians(y*((.48990 if y >= 0 else .27441)-.000057*y*y))
    if deflection_deg is None:
        delta,lever = lateral_impulse(x,y,pitch,endmass_fraction)
        # Gameplay tuning is applied after projection. Keep the original spin arm.
        if half_squirt:
            delta *= .5
        mode = 'endmass' if endmass_fraction else 'off'
    else:
        delta,lever,mode = math.radians(deflection_deg),x,'manual'
    spin = 3.1294157*scale*np.array([-sa*y-se*ca*lever,ca*y-se*sa*lever,-ce*lever])
    direction = a+delta
    planar = magnitude*math.cos(pitch)
    velocity = np.array([planar*math.cos(direction),planar*math.sin(direction),magnitude*math.sin(pitch)])
    # Beyond the measured pitch range model a glancing, eccentric strike.
    # Attenuate only the downward impulse. Match the calibrated law and its
    # first derivative at 30 degrees. A centred jump keeps full transfer.
    transfer = 1.
    if elevation_deg > 30 and velocity[2] < 0 and radius:
        obliquity = (math.tan(el)-math.tan(math.pi/6))*radius/(1000*RADIUS)
        transfer = 1/(1+2.5*obliquity**2)
        velocity[2] *= transfer
    info = dict(vertical_transfer=transfer,mode=mode,endmass_fraction=endmass_fraction if mode=='endmass' else 0.,
                deflection_deg=math.degrees(delta),effective_left_mm=lever,
                heading_deg=(azimuth_deg+math.degrees(delta))%360,side_rad_s=float(spin[2]))
    if crown:
        info.update(contact_left_mm=x,contact_up_mm=y)
    return dict(velocity=velocity,angular=spin),info


def launch(drive,left_mm,up_mm,azimuth_deg,elevation_deg,*,deflection_deg=None,
           extended_tip=False,endmass_fraction=0.,tip_crown_mm=0.):
    """Low-level replay default. Pass endmass_fraction explicitly for a physical shaft."""
    return cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,deflection_deg=deflection_deg,
                      extended_tip=extended_tip,endmass_fraction=endmass_fraction,tip_crown_mm=tip_crown_mm)[0]


def stroke(cue, red, drive=1.2, left_mm=0., up_mm=0., azimuth_deg=90., elevation_deg=1.5,
           *, deflection_deg=0., **options):
    state = launch(drive, left_mm, up_mm, azimuth_deg, elevation_deg, deflection_deg=deflection_deg)
    return simulate(cue, red, **state, **options)


def main():
    parser = argparse.ArgumentParser(description='独立双球试验台，台心为原点，长度用米。')
    parser.add_argument('--cue', type=float, nargs=2, default=[0., -.25])
    parser.add_argument('--red', type=float, nargs=2, default=[.02, .05])
    parser.add_argument('--drive', type=float, default=1.2, help='回放力度字段 q')
    parser.add_argument('--tip', type=float, nargs=2, default=[0.,0.], metavar=('LEFT_MM','UP_MM'))
    parser.add_argument('--aim', type=float, default=90., help='从 +x 逆时针量的方位角，单位为度')
    parser.add_argument('--elevation', type=float, default=1.5)
    parser.add_argument('--deflection', type=float, default=0., help='假设的额外出杆偏角，单位为度')
    parser.add_argument('--ms', type=int, default=1200)
    parser.add_argument('--csv', type=Path)
    args = parser.parse_args()
    try:
        result = stroke(args.cue, args.red, args.drive, *args.tip, args.aim, args.elevation,
                        deflection_deg=args.deflection, duration_ms=args.ms)
        if args.csv:
            args.csv.parent.mkdir(parents=True, exist_ok=True)
            result.save(args.csv)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(dict(contact=result.event, stop=result.stop, ms=len(result.path)-1),
                     ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
