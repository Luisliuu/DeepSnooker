"""Cloth sliding, rolling, spin and isolated ball flight."""
from dataclasses import dataclass
import math
from deepsnooker.physics import multiball as multi
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.impact import ADVANCE, DT, JUMP, SLIDE, SPIN_DECAY
from deepsnooker.physics.motion import G, SETTLE
from deepsnooker.physics.rails import LIMITS

try:
    from deepsnooker.physics import _fastpairs
except ImportError:
    _fastpairs = None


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
    if _fastpairs is not None and type(cloth) is Cloth and type(state) is tuple:
        result = _fastpairs.ground(state,dt,cloth.roll_m_s2,RADIUS*cloth.spin_rad_s2,SLIDE,math.hypot)
        if result is not NotImplemented:
            return result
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
