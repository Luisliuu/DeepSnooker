"""Table support, three-dimensional rail and pocket contacts."""
from functools import partial
import math
from deepsnooker.physics import pocket
from deepsnooker.physics import middle as sp_middle
from deepsnooker.physics import multiball as multi
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.impact import ADVANCE, DT
from deepsnooker.physics.motion import G
from deepsnooker.physics.rails import LIMITS, reflect, near_pocket
from deepsnooker.physics.flight import _advance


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
