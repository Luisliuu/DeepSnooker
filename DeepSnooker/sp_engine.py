"""Headless 1 ms SI trajectories with ball contacts, cushions, jaws and pockets."""
import argparse
from dataclasses import dataclass, field
from functools import partial
import json
import math
from pathlib import Path

import numpy as np
import sp_pocket as pocket
import sp_middle
import sp_schedule
from sp_clearance import resolve as cue_clearance
import sp_multiball as multi

from sp_lab import MAX_LAUNCH_SPEED, Ball, RADIUS, Trial, _contact, launch, cue_impact, endmass_for, CUE_PROFILES
from sp_impact import ADVANCE, DT, E, JUMP, SLIDE, SPIN_DECAY, approach
from sp_motion import G, SETTLE
from sp_rails import LIMITS, reflect, near_pocket


@dataclass
class Trajectory(Trial):
    banks: list
    contacts: list
    pots: list
    strike: dict | None = None
    flight: dict | None = None
    outs: list = field(default_factory=list)
    clearance: dict | None = None

    def at(self, ms):
        """Interpolate recorded 1 ms states. Never extrapolate beyond a stop."""
        t = np.asarray(ms, dtype=float)
        if not np.isfinite(t).all() or (t < 0).any() or (t > len(self.path)-1).any():
            raise ValueError('采样时间超出已模拟区间。')
        i = t.astype(int)
        f = (t-i)[..., None, None]
        return (1-f)*self.path[i]+f*self.path[np.minimum(i+1,len(self.path)-1)]

    def station(self, distance_mm, heading_deg):
        """First forward crossing relative to a chosen axis, before cue contact."""
        if not math.isfinite(distance_mm) or distance_mm < 0 or not math.isfinite(heading_deg):
            raise ValueError('前进距离须非负，参考方位须有限。')
        a = math.radians(heading_deg)
        forward = np.array([math.cos(a),math.sin(a)])
        ticks = [b['tick'] for b in self.banks if b['ball']=='cue']
        ticks.extend(p['tick'] for p in self.pots+self.outs if p['ball']=='cue')
        ticks.extend(c['tick'] for c in self.contacts if 0 in c['balls'])
        p = self.path[:min(ticks,default=len(self.path)),0,:2]
        delta = (p-p[0])*1000
        along = delta @ forward
        crossings = np.flatnonzero(along>=distance_mm)
        if not len(crossings):
            return None
        i = int(crossings[0])
        t = 0. if not i else i-1+(distance_mm-along[i-1])/(along[i]-along[i-1])
        xyz = self.at(t)[0,:3]
        offset = (xyz[:2]-p[0]) @ [-forward[1],forward[0]]
        return dict(time_ms=float(t),xyz_m=xyz.tolist(),left_mm=float(offset*1000))


def _wave(p,speed):
    return .031*math.sin(250*p)+min(.01772,.084*speed)*math.sin(50*p)


@dataclass(frozen=True)
class Cloth:
    """Uniform felt during supported motion. None preserves the replay model."""
    roll_m_s2: float = .125
    spin_rad_s2: float = 22.

    def __post_init__(self):
        if not all(math.isfinite(x) and x > 0 for x in (self.roll_m_s2,self.spin_rad_s2)):
            raise ValueError('滚动和侧旋减速度须为正的有限数。')

    def advance(self,x,y,vx,vy,bx,by,spin,dt):
        # At most two phases in one step. Integrate a partial sliding interval
        # before rolling. Never move backwards after reaching zero speed.
        spin = math.copysign(max(0.,abs(spin)-RADIUS*self.spin_rad_s2*dt),spin)
        ux,uy = vx-bx,vy-by
        slip = math.hypot(ux,uy)
        if slip:
            slide = min(dt,slip/(3.5*SLIDE))
            scale = SLIDE*slide/slip
            dx,dy = scale*ux,scale*uy
            x,y = x+(vx-.5*dx)*slide,y+(vy-.5*dy)*slide
            vx,vy = vx-dx,vy-dy
            dt -= slide
            if dt <= 0:
                return x,y,0.,vx,vy,0.,bx+2.5*dx,by+2.5*dy,spin
        speed = math.hypot(vx,vy)
        if speed:
            roll = min(dt,speed/self.roll_m_s2)
            ratio = max(0.,1.-dt*self.roll_m_s2/speed)
            travel = .5*(1+ratio)*roll
            x,y = x+vx*travel,y+vy*travel
            vx,vy = vx*ratio,vy*ratio
        return x,y,0.,vx,vy,0.,vx,vy,spin


def _free(state, weave=False, cloth=None, dt=DT):
    """Scalar equivalent of Ball.advance. Keep the 1 ms sample convention."""
    x,y,z,vx,vy,vz,bx,by,spin = state
    if cloth is not None and (vz or z>0):
        return multi.flight(state,dt,cloth)
    if vz < 0 and z+vz*dt <= 0:
        fly = ADVANCE*z/-vz
        x, y, z = x+vx*fly, y+vy*fly, z+vz*fly
        dt -= fly
        if -vz >= JUMP:
            seconds = -vz/G
            ux, uy = vx-bx, vy-by
            slip = math.hypot(ux,uy)
            if slip:
                scale = min(SLIDE*seconds/slip, 2/7)
                vx, vy = vx-scale*ux, vy-scale*uy
                bx, by = bx+2.5*scale*ux, by+2.5*scale*uy
            spin = math.copysign(max(0.,abs(spin)-SPIN_DECAY*seconds),spin)
            vz *= -.55
        else:
            vz = 0.
    if cloth is not None and not vz:
        return cloth.advance(x,y,vx,vy,bx,by,spin,dt)
    x, y = x+vx*dt, y+vy*dt
    if vz:
        return x,y,z+vz*dt,vx,vy,vz-G*dt,bx,by,spin
    ux, uy = vx-bx, vy-by
    slip = math.hypot(ux,uy)
    if slip >= .010:
        scale = min(SLIDE*dt/slip, 2/7)
        vx, vy = vx-scale*ux, vy-scale*uy
        bx, by = bx+2.5*scale*ux, by+2.5*scale*uy
    else:
        speed = math.hypot(vx,vy)
        braking = .089924 if vy >= 0 else .090904
        if weave and vy<0:
            braking -= .00049*(vx/speed)**2
        reduced = speed-dt*braking*min(1., .25+15.*speed)
        if reduced <= 0:
            vx = vy = 0.
        else:
            vx, vy = vx*(reduced/speed), vy*(reduced/speed)
            if weave and speed>=SETTLE:
                # Transverse acceleration measured during pure roll. Change
                # heading only. The directional rolling loss remains separate.
                da = dt*(vx*_wave(x,speed)+abs(vy)*_wave(y,speed))/(reduced*reduced)
                if vy<0:
                    # Perpendicular component of the same Y drag excess used
                    # in braking above. The two projections must stay paired.
                    da -= dt*.00049*vx*vy/reduced**3
                cs,sn = math.cos(da),math.sin(da)
                vx,vy = cs*vx-sn*vy,sn*vx+cs*vy
        bx, by = vx, vy
    spin = math.copysign(max(0.,abs(spin)-SPIN_DECAY*dt),spin)
    return x,y,z,vx,vy,vz,bx,by,spin


def _advance(s, tail, weave=False, *, cloth=None, dt=DT):
    if cloth is not None:
        return _free(s,cloth=cloth,dt=dt),None
    # At extremely low speeds the measurements follow a damped oscillator.
    # Track each ball's own anchor, dropping it on any external impulse.
    if dt!=DT:
        return _free(s,weave,dt=dt),None
    if tail is None:
        u = _free(s,weave)
        if (not u[5] and u[3:5] == u[6:8] and
                0 < u[3]*u[3]+u[4]*u[4] < SETTLE**2):
            # A damped spring anchored at the cushion would pull a slow
            # rebound back through the same plane. Keep rolling friction
            # within the undamped excursion bound of that plane.
            if weave:
                radius = SETTLE*math.sqrt(DT/.2)
                if any(abs(u[i])+radius>=LIMITS[i] for i in (0,1)):
                    return u,None
            tail = (u[0],u[1],566)
        return u,tail
    x,y,z,vx,vy,_,_,_,spin = s
    x0,y0,left = tail
    vx,vy = .99*vx-.2*(x-x0),.99*vy-.2*(y-y0)
    x,y = x+DT*vx,y+DT*vy
    spin = math.copysign(max(0.,abs(spin)-SPIN_DECAY*DT),spin)
    if left == 1:
        vx = vy = 0.
        tail = None
    else:
        tail = x0,y0,left-1
    return (x,y,z,vx,vy,0.,vx,vy,spin),tail


def _edge(s,dt=DT):
    return s[2]<0 or abs(s[0]+dt*s[3]) >= LIMITS[0] or abs(s[1]+dt*s[4]) >= LIMITS[1]


def supported_center(x, y, pockets=True):
    """Test a stationary centre against the actual jaws, including shelf positions."""
    x,y = abs(x),abs(y)
    if x < LIMITS[0] and y < LIMITS[1]:
        return True
    if pockets is not True or x >= .949 or y >= 1.840:
        return False
    if y < .13:
        return (sp_middle.rim(x,y)[0] <= 0 and
                LIMITS[0]-x-sp_middle.profile(y)[0] > 0)
    if x < LIMITS[0]-.12 or y < LIMITS[1]-.12 or pocket.opening(x,y):
        return False
    return all(pocket.gap(x,y,axis)[0] > 0 for axis in (0,1))


def _crosses_edge(s, pockets):
    if not _edge(s):
        return False
    return s[2] < 0 or not supported_center(s[0]+DT*s[3],s[1]+DT*s[4],pockets)


# Ball bottom height above cloth. Effective top of the rail for large jumps.
RAIL_HEIGHT = .029


def _air_boundary(s,tick,ball,span,advance,weave):
    """Resolve an airborne crossing of the rectangular cushion envelope."""
    x,y,z,vx,vy,vz,bx,by,spin = s
    crossing = []
    for i,v in enumerate((vx,vy)):
        if v and abs(s[i])<=LIMITS[i]:
            t = (LIMITS[i]-math.copysign(1.,v)*s[i])/abs(v)
            if 0 <= t <= span+1.e-12:
                crossing.append((min(t,span),i))
    if not crossing:
        return None
    t,i = min(crossing)
    h = z+t*(vz-.5*G*t)
    if h<=.001:
        return None  # keep the fitted low-hop response
    sign = math.copysign(1.,s[i+3])
    nx,ny = (0.,sign) if i else (sign,0.)
    return _air_response(s,tick,ball,span,advance,weave,(t,nx,ny,i,'straight'))


def _air_response(s,tick,ball,span,advance,weave,hit):
    # The same airborne impulse works against a jaw's local tangent plane
    # when a short hop starts inside the pocket shelf.
    t,nx,ny,i,kind = hit
    x,y,z,vx,vy,vz,bx,by,spin = s
    px,py = x+t*vx,y+t*vy
    h = z+t*(vz-.5*G*t)
    event = dict(ball=ball,tick=tick,time_ms=tick-1+t/DT,point_m=[px,py],
                 height_m=h,rail='xy'[i]+('+' if s[i]>0 else '-'))
    if h>=RAIL_HEIGHT:
        event['off_table'] = True
        return (px,py,-RADIUS,0.,0.,0.,0.,0.,0.),None,event
    # Vertical plane, no bed reaction. Tangential impulse opposes the
    # two-dimensional slip at the surface, capped by Coulomb friction.
    vn,vt = nx*vx+ny*vy,nx*vy-ny*vx
    bn,bt = nx*bx+ny*by,nx*by-ny*bx
    down = vz-G*t
    a,b = vt+spin,down-bn
    scale = min(2/7,.15*1.72*vn/max(math.hypot(a,b),1.e-30))
    N,T,lift = -.72*vn,vt-scale*a,down-scale*b
    B,S = bn+2.5*scale*b,spin-2.5*scale*a
    ux,uy = nx*N-ny*T,ny*N+nx*T
    bounced = (px,py,h,ux,uy,lift,nx*B-ny*bt,ny*B+nx*bt,S)
    u,tail = advance(bounced,None,weave,dt=span-t)
    event.update(regime='air',surface=kind,normal=[nx,ny],incoming_m_s=[vx,vy],
                 outgoing_m_s=[ux,uy],lift_m_s=lift,off_slate=False)
    return u,tail,event


def _boundary(s, tick, ball, tail, pockets, weave=False, advance=_advance, span=DT):
    """Use the hit normal at the jaw, including for balls outside the rail rectangle."""
    if s[2]>.001 or (s[2]>=0 and s[5]>0):
        air = _air_boundary(s,tick,ball,span,advance,weave)
        if air is not None:
            return air
    if pockets is True and abs(s[1])<.13 and abs(s[0])>.84:
        u,tail,event = sp_middle.step(s,tick,ball,tail,advance,weave,span)
        return _finish_boundary(u,tail,event,tick,ball,pockets)
    x,y,z,vx,vy,vz,bx,by,spin = s
    event = None
    cloth = advance.keywords.get('cloth') if isinstance(advance,partial) else None
    unsupported = pockets and (pocket.opening(x,y) or z<-.004 or pocket.escaped(x,y))
    if pockets:
        hit = pocket.contact(s,span)
    else:
        # Keep v2's analytic time of contact for the rectangular baseline.
        axis = int(abs(x+span*vx)<LIMITS[0])
        sign = math.copysign(1.,s[3+axis])
        nx,ny = (0.,sign) if axis else (sign,0.)
        dt = ADVANCE*(LIMITS[axis]-sign*s[axis])/(nx*vx+ny*vy)
        if near_pocket(axis,x+vx*dt if axis else y+vy*dt):
            return None,None,'pocket_zone'
        hit = dt,nx,ny,axis,'straight'
    if hit and z>-.017:
        dt,nx,ny,axis,kind = hit
        if not unsupported and (vz or z>.000005):
            if z+vz*dt-.5*G*dt*dt > .001:
                return _air_response(s,tick,ball,span,advance,weave,hit)
            landing = multi.bed_time(z,vz)
            if cloth is not None and 0 < landing < dt:
                # A bed impulse can change the speed or avert the rail entirely.
                landed = multi.flight(s,landing,cloth)
                rest = span-landing
                step = partial(advance,dt=rest)
                if not _edge(landed,rest):
                    return step(landed,None,weave)+(None,)
                u,tail,event = _boundary(landed,tick,ball,None,pockets,weave,step,rest)
                if u is not None and event and 'pocket' not in event:
                    event['time_ms'] += landing/DT
                return u,tail,event
            z = max(0.,z+vz*dt-.5*G*dt*dt)
        vn, vt = nx*vx+ny*vy, nx*vy-ny*vx
        px,py = x+vx*dt, y+vy*dt
        response,regime = reflect(vn,vt,nx*bx+ny*by,nx*by-ny*bx,spin,legacy=not pockets)
        N,T,lift,B,C,S = response
        left = span-dt
        if unsupported or (pockets and kind!='straight' and pocket.opening(px,py)):
            # Below the lip there is no upward bed reaction. Fit normal
            # restitution against fall speed, retaining most tangent speed.
            unsupported = True
            regime = 'falling_jaw'
            N = -vn*max(.24,.618+.29*min(vz,0.)/vn)
            T = vt-.05*vn*math.tanh((vt+spin)/(.4*vn))
            z += vz*dt
            lift = .32*min(vz,0.)-G*dt
        ux,uy = nx*N-ny*T, ny*N+nx*T
        u = (px+ux*left,py+uy*left,z+lift*left,ux,uy,lift-G*left,nx*B-ny*C,ny*B+nx*C,S)
        if cloth is not None and not unsupported:
            u = multi.flight((px,py,z,ux,uy,lift,*u[6:]),left,cloth)
        tail = None
        event = dict(tick=tick,time_ms=tick-1+dt/DT,ball=ball,
                     rail='xy'[axis]+('+' if s[axis]>0 else '-'),regime=regime,
                     surface=kind,normal=[nx,ny],point_m=[px,py],incoming_m_s=[vx,vy],
                     outgoing_m_s=[ux,uy],lift_m_s=lift,off_slate=unsupported)
    elif unsupported:
        u,tail = pocket.falling(s,span),None
    else:
        if z<0:
            # A shallow lip crossing can return over the cloth.
            s = x,y,0.,vx,vy,0.,bx,by,spin
        u,tail = advance(s,tail,weave)
    return _finish_boundary(u,tail,event,tick,ball,pockets)


def _finish_boundary(u,tail,event,tick,ball,pockets):
    if pockets and pocket.escaped(*u[:2]):
        u = pocket.backstop(u)
    if pockets and pocket.through(u):
        event = dict(ball=ball,pocket=pocket.pocket_id(*u[:2]),time_ms=float(tick),
                     tick=tick,point_m=list(u[:3]),criterion='depth')
        u = (u[0],u[1],-RADIUS,0.,0.,0.,0.,0.,0.)
        tail = None
    return u,tail,event


def _ball(s):
    return Ball(np.array(s[:2]),np.array(s[3:5]),np.array(s[6:]),s[2],s[5])


def _touching(cue,red):
    dx,dy = red[0]-cue[0], red[1]-cue[1]
    vx,vy = cue[3]-red[3], cue[4]-red[4]
    dot = dx*vx+dy*vy
    if dot <= 0:
        return False
    t = min(DT,dot/(vx*vx+vy*vy))
    return (dx-t*vx)**2+(dy-t*vy)**2+(cue[2]-red[2])**2 < (2*RADIUS)**2


def _vec(v, n):
    out = tuple(map(float,v))
    if len(out) != n or not all(map(math.isfinite,out)):
        raise ValueError('请检查向量长度和数值。')
    return out


@dataclass
class EndState:
    """Endpoint-only result. A truncated trial has no final ball positions."""
    final: np.ndarray | None
    stop: str
    banks: list
    contacts: list
    pots: list
    strike: dict | None = None
    flight: dict | None = None
    outs: list = field(default_factory=list)
    clearance: dict | None = None


def named_flight(flight,ids):
    if not flight:
        return None
    return dict(flight,over=[dict(event,ball=ids[event['ball']]) for event in flight['over']])


def first_contacts(contacts,ids):
    """Direct strikes in the first cue impact, excluding induced later waves."""
    hits = [c for c in contacts if 0 in c['balls']]
    if not hits:
        return []
    first = hits[0]
    same = {j for c in hits if c['time_ms']==first['time_ms'] and
            c.get('wave',0)==first.get('wave',0) for j in c['balls'] if j}
    return [ids[i] for i in sorted(same)]


def _finish(balls,duration_ms,e,dirty,pockets,weave,advance,cloth,schedule):
    banks,contacts,pots = [],[],[]
    tails = [None]*len(balls)
    moving = {0}
    tick = 0
    while moving and tick < duration_ms:
        if cloth is not None:
            n = schedule(balls,moving,duration_ms-tick,cloth)
            if n > 1:
                for i in tuple(moving):
                    balls[i] = _free(balls[i],cloth=cloth,dt=n*DT)
                    if not any(balls[i][3:]):
                        moving.remove(i)
                tick += n
                continue
        tick += 1
        reason = _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance)
        if reason:
            return EndState(None,reason,banks,contacts,pots)
    if moving:
        return EndState(None,'timeout',banks,contacts,pots)
    stop = 'potted' if len(balls)==1 and pots else 'rest'
    return EndState(np.asarray(balls),stop,banks,contacts,pots)


def _report(result,initial,duration_ms):
    """First uninterrupted flight only. Identical diagnostics for both solvers."""
    result.outs = [b for b in result.banks if b.get('off_table')]
    if result.outs:
        result.banks = [b for b in result.banks if not b.get('off_table')]
    x,y,_,vx,vy,vz = initial[0][:6]
    if vz<=0:
        return result
    end = min([duration_ms]+[e['time_ms'] for e in result.contacts if 0 in e['balls']]
              +[e['time_ms'] for e in result.banks+result.pots+result.outs if e['ball']=='cue'])*DT
    landing = 2*vz/G
    stop = min(landing,end)
    peak = min(vz/G,stop)
    over = []
    speed2 = vx*vx+vy*vy
    for i,other in enumerate(initial[1:],1):
        if not speed2:
            break
        dx,dy = other[0]-x,other[1]-y
        t = (dx*vx+dy*vy)/speed2
        side2 = (dx*vy-dy*vx)**2/speed2
        if side2>=multi.D**2 or t<=0:
            continue
        # The entire projected overlap must end before any collision or landing.
        half_width = math.sqrt(multi.D**2-side2)
        height = t*(vz-.5*G*t)
        if t+half_width/math.sqrt(speed2)<=stop and height>half_width:
            over.append(dict(ball=i,time_ms=t/DT,height_mm=height*1000))
    result.flight = dict(peak_mm=peak*(vz-.5*G*peak)*1000,peak_ms=peak/DT,
                         end_ms=stop/DT,end_height_mm=max(0.,stop*(vz-.5*G*stop)*1000),
                         landing_ms=landing/DT if landing<=end else None,
                         over=sorted(over,key=lambda e:e['time_ms']))
    return result


def propagate(cue, velocity, angular, *, red=None, targets=None, duration_ms=2500, e=E, dirty=5.,
              pockets=True, weave=False, cloth=None, endpoint=False, solver='hybrid'):
    """Pre-cloth SI launch vectors. endpoint=True returns EndState without a path."""
    schedule = sp_schedule.scheduler(solver)
    if pockets is not True and pockets is not False and pockets!='v3':
        raise ValueError('pockets 只接受 True、False 或 v3。')
    if cloth is not None and (weave or not isinstance(cloth,Cloth)):
        raise ValueError('cloth 只接受 Cloth 实例，且不能与回放横移同时启用。')
    advance = _advance if cloth is None else partial(_advance,cloth=cloth)
    p = _vec(cue,2)
    v = _vec(velocity,3)
    wx,wy,wz = _vec(angular,3)
    if (not isinstance(duration_ms,int) or not 1 <= duration_ms <= 30000 or
            not 0 <= e <= 1 or not 0 <= dirty <= 100 or not 0 < math.hypot(*v[:2]) <= MAX_LAUNCH_SPEED+1.e-9
            or abs(v[2]) > MAX_LAUNCH_SPEED or math.hypot(wx,wy,wz) > 1000):
        raise ValueError('请检查出杆速度、旋转、时长和碰撞参数。')
    white = _ball((*p,0.,*v,RADIUS*wy,-RADIUS*wx,RADIUS*wz))
    if v[2] < 0:
        white.rebound(-v[2])
    w = tuple(map(float,white.snapshot()))
    if targets is not None and red is not None:
        raise ValueError('red 与 targets 只能指定一项。')
    if targets is None:
        targets = [] if red is None else [red]
    balls = [w]
    for xy in targets:
        if len(balls) >= 22:
            raise ValueError('台上最多 22 颗球。')
        q = _vec(xy,2)
        if any(math.dist(q,s[:2]) < multi.D-multi.SKIN for s in balls):
            raise ValueError('起始球位重叠。')
        balls.append((*q,*(0.,)*7))
    if any(not supported_center(*s[:2],pockets) for s in balls):
        raise ValueError('起始球心超出台面有效区间。')
    initial = tuple(balls)
    if endpoint:
        result = _finish(balls,duration_ms,e,dirty,pockets,weave,advance,cloth,schedule)
        return _report(result,initial,duration_ms)
    path = [initial]
    banks,contacts,pots = [],[],[]
    stop = 'timeout'
    if len(balls)==1:
        tail = None
        for tick in range(1,duration_ms+1):
            if _edge(w):
                w,tail,event = _boundary(w,tick,'cue',tail,pockets,weave,advance)
                if w is None:
                    stop = event
                    break
                if event:
                    (pots if 'pocket' in event else banks).append(event)
            else:
                w,tail = advance(w,tail,weave)
            path.append((w,))
            if not any(w[3:]):
                stop = 'potted' if pots else 'rest'
                break
    else:
        tails = [None]*len(balls)
        moving = {0}
        for tick in range(1,duration_ms+1):
            reason = _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance)
            if reason:
                stop = reason
                break
            path.append(tuple(balls))
            if not moving:
                stop = 'rest'
                break
    result = Trajectory(np.asarray(path),contacts[0] if contacts else None,stop,banks,contacts,pots)
    return _report(result,initial,len(path)-1)


def _candidates(balls,moving,dt):
    """Conservative planar broad phase. Final crossing tests use all three axes."""
    pairs = []
    bounds = {i:dt*(math.hypot(*balls[i][3:5])+SLIDE*dt) for i in moving}
    for i in sorted(moving):
        a = balls[i]
        for j,b in enumerate(balls):
            if i==j or (j<i and j in moving):
                continue
            # A bounce can change direction inside this interval.
            dx = abs(b[0]-a[0])
            limit = multi.D+bounds[i]+bounds.get(j,0.)+multi.SKIN
            if dx>limit:
                continue
            dy = abs(b[1]-a[1])
            if dy>limit or pocket.through(b):
                continue
            if dx*dx+dy*dy > limit*limit:
                continue
            if not any(a[3:8]) and not any(b[3:8]):
                continue
            pairs.append((i,j))
    return pairs


def _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,dt,elapsed):
    step = advance if dt==DT else partial(advance,dt=dt)
    for i in sorted(moving):
        if _edge(balls[i],dt):
            name = ('cue','red')[i] if i<2 else f'ball_{i}'
            u,tail,event = _boundary(balls[i],tick,name,tails[i],pockets,weave,step,dt)
            if u is None:
                return event
            balls[i],tails[i] = u,tail
            if event:
                if 'pocket' in event:
                    event['time_ms'] = tick-1+(elapsed+dt)/DT
                    pots.append(event)
                else:
                    event['time_ms'] += elapsed/DT
                    banks.append(event)
        else:
            balls[i],tails[i] = step(balls[i],tails[i],weave)
        if not any(balls[i][3:]):
            moving.remove(i)
    return None


def _horizon(s,dt,pockets,ballistic):
    """Bound a smooth segment by the next bed or cushion crossing."""
    x,y,z,vx,vy,vz = s[:6]
    if z>=0 and (vz or (ballistic and z)) and not (pockets and pocket.opening(x,y)):
        t = multi.bed_time(z,vz)
        if t>1.e-12:
            dt = min(dt,t)
    if not _edge(s,dt):
        return dt
    if pockets is True and abs(y)<.13 and abs(x)>.84:
        g0 = sp_middle._gap(x,y,z)
        g1 = sp_middle._gap(x+vx*dt,y+vy*dt,z+vz*dt)
        if g1<0<g0:
            dt = min(dt,dt*g0/(g0-g1)+1.e-10)
    elif pockets:
        hit = pocket.contact(s,dt)
        if hit and hit[0]>0:
            dt = min(dt,hit[0]/ADVANCE+1.e-10)
    else:
        for pos,v,limit in zip((x,y),(vx,vy),LIMITS):
            if v and abs(pos)<limit:
                dt = min(dt,(limit-math.copysign(1.,v)*pos)/abs(v)+1.e-10)
    return dt


def _separate(balls,pairs):
    """Project small residual gaps, including any sleeping neighbours displaced by a correction."""
    tol = multi.SKIN*.1
    if not any(math.dist(balls[i][:3],balls[j][:3])<multi.D-tol for i,j in pairs):
        return True
    neighbours = [(i,j) for i,a in enumerate(balls) if not pocket.through(a)
                  for j,b in enumerate(balls[:i]) if not pocket.through(b)
                  and math.dist(a[:3],b[:3])<multi.D+.0001]
    neighbours.sort(key=lambda ij: sorted(balls[k][:3] for k in ij))
    for _ in range(128):
        changed = False
        for i,j in neighbours:
            a,b = balls[i],balls[j]
            overlap = multi.D-math.dist(a[:3],b[:3])
            if overlap<=tol:
                continue
            # No velocity injection, no deep pass-through repair, no vertical drift.
            length = math.hypot(b[0]-a[0],b[1]-a[1])
            if overlap>1.e-5 or length<1.e-9:
                return False
            scale = .5*(overlap+tol)*multi.D/(length*length)
            dx,dy = scale*(b[0]-a[0]),scale*(b[1]-a[1])
            balls[i] = a[0]-dx,a[1]-dy,*a[2:]
            balls[j] = b[0]+dx,b[1]+dy,*b[2:]
            changed = True
        if not changed:
            return True
    return False


def _events(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance,pairs):
    elapsed = 0.
    wave = 0
    # Guarantee a bounded exit for pathological sustained constraints.
    for _ in range(512):
        active = [(i,j) for i,j in pairs
                  if math.dist(balls[i][:3],balls[j][:3])<=multi.D+multi.SKIN
                  and multi.closing(balls[i],balls[j])]
        if active:
            if wave>=multi.MAX_WAVES:
                return 'compound_contact'
            active = multi.support_network(balls,active)
            records = multi.impact(balls,active,e,dirty,tick,tick-1+elapsed/DT,wave)
            if not records:
                return 'compound_contact'
            contacts.extend(records)
            for i in {k for c in records for k in c['balls']}:
                s = balls[i]
                if 0<=s[2]<=1.e-12 and s[5] and s[5]<math.sqrt(2*G*multi.SKIN) and not (pockets and pocket.opening(*s[:2])):
                    balls[i] = multi.land(s)
                moving.add(i)
                tails[i] = None
            wave += 1
            pairs = _candidates(balls,moving,DT-elapsed)
            continue
        remaining = DT-elapsed
        if remaining<=1.e-13:
            break
        dt = remaining
        for i in moving:
            dt = _horizon(balls[i],dt,pockets,advance is not _advance)
        def at(s,t):
            # Below a pocket lip the cloth solver would project the ball back
            # onto the bed even at t=0. Use the same rim path as _integrate so
            # bisection finds a physical contact instead of a zero-time loop.
            if pockets and s[2]<0:
                return _boundary(s,tick,'cue',None,pockets,weave,partial(advance,dt=t),t)[0]
            return advance(s,None,weave,dt=t)[0]
        forecasts = {k:at(balls[k],dt) for k in {i for pair in pairs for i in pair}}
        h = dt
        for i,j in pairs:
            t = multi.crossing(balls[i],balls[j],forecasts[i],forecasts[j],dt,at)
            if t is not None:
                h = min(h,t)
        if h<=0:
            return 'compound_contact'
        reason = _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,h,elapsed)
        if reason:
            return reason
        elapsed += h
        wave = 0
        if not _separate(balls,pairs):
            return 'compound_contact'
        pairs = _candidates(balls,moving,DT-elapsed)
    else:
        return 'compound_contact'
    for i in tuple(moving):
        if not any(balls[i][3:]):
            moving.remove(i)
    return None


def _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance=_advance):
    pairs = _candidates(balls,moving,DT)
    if not pairs:
        return _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,DT,0.)
    # Preserve the calibrated, isolated two-ball replay convention exactly.
    if len(balls)==2 and advance is _advance:
        i,j = pairs[0]
        a,b = balls[i],balls[j]
        if not _touching(a,b) and not _edge(a) and not _edge(b) and (
                not a[5] and not b[5] or not multi.closing(a,b)):
            return _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,DT,0.)
        if (not a[5] and not b[5] and abs(a[2]-b[2])<.002*RADIUS and
                math.dist(a[:3],b[:3])>multi.D+multi.SKIN and _touching(a,b)
                and not _crosses_edge(a,pockets) and not _crosses_edge(b,pockets)):
            first,second = _ball(a),_ball(b)
            hit = approach(second.p-first.p,first.v-second.v,first.b+second.b,a[2]-b[2],RADIUS)
            details = _contact(first,second,hit,e,dirty)
            balls[i],balls[j] = (tuple(map(float,c.snapshot())) for c in (first,second))
            tails[i] = tails[j] = None
            contacts.append(dict(tick=tick,time_ms=tick-1+hit.time/DT,balls=[i,j],
                                 moving_pair=bool(any(b[3:])),**details))
            moving.update((i,j))
            return None
    old = len(banks),len(contacts),len(pots)
    reason = _events(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance,pairs)
    if reason:
        del banks[old[0]:]
        del contacts[old[1]:]
        del pots[old[2]:]
    return reason


def cue_response(drive, left_mm, up_mm, azimuth_deg, elevation_deg, *, deflection_deg=None,
                 extended_tip=False, cue_profile='auto',cloth=None):
    """Separate cue impulse, immediate cloth response and sliding curvature."""
    s,info = cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,deflection_deg=deflection_deg,
                        extended_tip=extended_tip,endmass_fraction=endmass_for(cue_profile,cloth))
    deflection_deg = info['deflection_deg']
    v = s['velocity']
    b = RADIUS*s['angular'][[1,0,2]]*[1.,-1.,1.]
    ball = Ball(np.zeros(2),v[:2].copy(),b,vz=v[2])
    if v[2]<0:
        ball.rebound(-v[2])
    f = v[:2]/math.hypot(*v[:2])
    left = np.array([-f[1],f[0]])
    slip = ball.v-ball.b[:2]
    speed = math.hypot(*slip)
    sliding = speed>0 if cloth is not None else speed>=.01
    acc = -SLIDE*slip/speed if sliding and not ball.vz else np.zeros(2)
    change = math.degrees(math.atan2(ball.v@left,ball.v@f))
    # First sampled direction also includes slip accumulated during that millisecond.
    delta = _free(ball.snapshot(),cloth=cloth)[:2]
    first = deflection_deg+math.degrees(math.atan2(left@delta,f@delta))
    return dict(strike=info,velocity_m_s=v.tolist(),angular_rad_s=s['angular'].tolist(),
                cue_deflection_deg=deflection_deg,cloth_change_deg=change,
                first_ms_deg=first,after_cloth_m_s=[*ball.v,ball.vz],
                initial_lateral_accel_m_s2=float(acc@left))


def trace(cue=(0.,0.), drive=1.2, left_mm=0., up_mm=0., azimuth_deg=90.,
          elevation_deg=1.5, *, deflection_deg=None, extended_tip=False,cue_profile='auto',
          strict_clearance=False,target_names=None,**options):
    if options.get('targets') is not None:
        positions=options['targets']=list(options['targets'])
    else:
        positions=[] if options.get('red') is None else [options['red']]
    names=list(target_names) if target_names is not None else ['red' if i==0 else f'ball_{i+1}' for i in range(len(positions))]
    if len(names)!=len(positions) or len(set(names))!=len(names):
        raise ValueError('目标球标识须唯一，并与坐标一一对应。')
    limit=cue_clearance(cue,azimuth_deg,left_mm,up_mm,elevation_deg,strict_clearance,
                        obstacles=dict(zip(names,positions)))
    elevation_deg=limit['effective_deg']
    result=recorded_trace(cue,drive,left_mm,up_mm,azimuth_deg,elevation_deg,
                          deflection_deg=deflection_deg,extended_tip=extended_tip,
                          cue_profile=cue_profile,**options)
    result.clearance=limit
    return result


def recorded_trace(cue,drive,left_mm,up_mm,azimuth_deg,elevation_deg,*,deflection_deg=None,
                   extended_tip=False,cue_profile='auto',**options):
    """Lab calibration only. Preserve a measured impulse without re-planning its cue pose."""
    fraction = endmass_for(cue_profile,options.get('cloth'))
    vectors,info = cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,
                              deflection_deg=deflection_deg,extended_tip=extended_tip,
                              endmass_fraction=fraction)
    result = propagate(cue,**vectors,**options)
    result.strike = info
    return result


def batch(settings):
    """Stream one result per mapping, bounding memory for large parameter sweeps."""
    for row in settings:
        yield trace(**row)


def main():
    parser = argparse.ArgumentParser(description='斯诺克轨迹后端，返回时间采样和碰库记录。')
    parser.add_argument('--cue',type=float,nargs=2,default=(.17,.956))
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--red',type=float,nargs=2)
    group.add_argument('--target',type=float,nargs=2,action='append',help='重复使用以增加目标球')
    parser.add_argument('--drive',type=float,default=1.25)
    parser.add_argument('--tip',type=float,nargs=2,default=(3.5,0.))
    parser.add_argument('--aim',type=float,default=93.75)
    parser.add_argument('--elevation',type=float,default=17.5)
    parser.add_argument('--strict-clearance',action='store_true',help='仰角不足时拒绝执行')
    parser.add_argument('--deflection',type=float,help='手动偏角会覆盖球杆模型')
    parser.add_argument('--cue-profile',choices=CUE_PROFILES,default='auto')
    parser.add_argument('--ms',type=int,default=2500)
    parser.add_argument('--at',type=float,nargs='+',default=[])
    parser.add_argument('--distance-mm',type=float,nargs='+',default=[])
    parser.add_argument('--csv',type=Path)
    parser.add_argument('--weave',action='store_true',help='启用按台面坐标标定的滚动横移')
    args = parser.parse_args()
    try:
        r = trace(args.cue,args.drive,*args.tip,args.aim,args.elevation,red=args.red,
                  targets=args.target,deflection_deg=args.deflection,duration_ms=args.ms,weave=args.weave,
                  cue_profile=args.cue_profile,extended_tip=True,strict_clearance=args.strict_clearance)
        cue = cue_response(args.drive,*args.tip,args.aim,r.clearance['effective_deg'],deflection_deg=args.deflection,
                           cue_profile=args.cue_profile,extended_tip=True)
        stations = [dict(distance_mm=d,station=r.station(d,cue['strike']['heading_deg']))
                    for d in args.distance_mm]
        samples = [dict(ms=t,xyz_m=r.at(t)[:,:3].tolist() if t<=len(r.path)-1 else None)
                   for t in args.at if math.isfinite(t)]
        if len(samples) != len(args.at):
            raise ValueError('采样时间必须为有限数。')
        if args.csv:
            args.csv.parent.mkdir(parents=True,exist_ok=True)
            r.save(args.csv)
    except (ValueError,OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(dict(stop=r.stop,ms=len(r.path)-1,contacts=r.contacts,banks=r.banks,pots=r.pots,outs=r.outs,flight=r.flight,
                          launch=cue,clearance=r.clearance,samples=samples,stations=stations),ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
