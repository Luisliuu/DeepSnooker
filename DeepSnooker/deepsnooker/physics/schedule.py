"""Conservative event scheduling for endpoint simulations on uniform cloth.

An event is either a change of motion phase or the first *possible* contact.
Only whole intervals provably clear of contacts can be advanced analytically.
The normal contact solver owns the remaining fraction and all impulses.
"""
from math import hypot, sqrt

from deepsnooker.physics.impact import DT, SLIDE
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.motion import G
from deepsnooker.physics.multiball import D, SKIN, bed_time
from deepsnooker.physics.rails import LIMITS

try:
    from deepsnooker.physics import _fastpairs
except ImportError:
    _fastpairs = None

SOLVERS = ('hybrid','legacy')
ZERO = (0.,0.,0.)


def legacy(balls,moving,remaining,cloth):
    """0.7 endpoint scheduler, retained as an independent comparison."""
    seconds = remaining*DT
    for i in moving:
        s = balls[i]
        if s[2] or s[5] or s[3:5]!=s[6:8]:
            return 0
        for axis in (0,1):
            gap = LIMITS[axis]-abs(s[axis])
            if gap <= 0:
                return 0
            if s[3+axis]:
                seconds = min(seconds,gap/abs(s[3+axis]))
        speed = hypot(*s[3:5])
        for j,v in enumerate(balls):
            if i==j or (j<i and j in moving) or v[2]<=-RADIUS:
                continue
            closing = speed+hypot(*v[3:5])
            if closing:
                seconds = min(seconds,(hypot(s[0]-v[0],s[1]-v[1])-D)/closing)
    return min(remaining,int(seconds/DT)-1)


def _bound(gap,v,a,limit):
    """First time v*t + a*t²/2 can close gap, or limit if out of range."""
    if gap<=0:
        return 0.
    # A direction that is initially separating can reverse under acceleration.
    # The positive part is an upper bound even before the turning point.
    if (max(0.,v)+.5*max(0.,a)*limit)*limit < gap:
        return limit
    if a==0:
        return min(limit,gap/v) if v>0 else limit
    disc = v*v+2*a*gap
    if disc < 0:
        return limit
    root = sqrt(disc)
    # Stable smaller positive root for either sign of v.
    t = (root-v)/a if v<0 else 2*gap/(root+v)
    return min(limit,t)


def hybrid(balls,moving,remaining,cloth):
    """Predict motion transitions, rail crossings and pair separating planes."""
    if remaining<2:
        return 0
    limit = remaining*DT
    acc = [ZERO]*len(balls)
    for i in moving:
        x,y,z,vx,vy,vz,bx,by,_ = balls[i]
        if z<0 or abs(x)>=LIMITS[0] or abs(y)>=LIMITS[1]:
            return 0   # pocket shelves, falling, or already on a cushion
        if z or vz:
            limit = min(limit,bed_time(z,vz))
            acc[i] = (0.,0.,-G)
        elif vx!=bx or vy!=by:
            ux,uy = vx-bx,vy-by
            slip = hypot(ux,uy)
            limit = min(limit,slip/(3.5*SLIDE))
            acc[i] = (-SLIDE*ux/slip,-SLIDE*uy/slip,0.)
        elif vx or vy:
            speed = hypot(vx,vy)
            limit = min(limit,speed/cloth.roll_m_s2)
            k = -cloth.roll_m_s2/speed
            acc[i] = (vx*k,vy*k,0.)
        if limit<=2*DT:
            return 0

    if _fastpairs is not None and type(balls) is list:
        bound = _fastpairs.horizon(balls,acc,tuple(moving),limit,D,SKIN,RADIUS,DT,*LIMITS)
        if bound is not NotImplemented:
            return min(remaining,int(bound/DT-1.e-8)) if bound>2*DT else 0

    for i in moving:
        s = balls[i]
        ax,ay,az = acc[i]
        # The existing edge detector extrapolates linearly over its last tick.
        # Reserve its maximum possible disagreement with the curved trajectory.
        for pos,v,a,wall in ((s[0],s[3],ax,LIMITS[0]),(s[1],s[4],ay,LIMITS[1])):
            wall -= .5*abs(a)*DT*DT+SKIN
            if abs(pos)+(abs(v)+.5*abs(a)*limit)*limit >= wall:
                limit = _bound(wall-pos,v,a,limit)
                limit = _bound(wall+pos,-v,-a,limit)
        if limit<=2*DT:
            return 0
        for j,b in enumerate(balls):
            if i==j or (j<i and j in moving) or b[2]<=-RADIUS:
                continue
            dx,dy,dz = b[0]-s[0],b[1]-s[1],b[2]-s[2]
            ux,uy,uz = s[3]-b[3],s[4]-b[4],s[5]-b[5]
            X,Y,Z = acc[j]
            rx,ry,rz = ax-X,ay-Y,az-Z
            # A contact requires overlap of the projections onto every axis.
            # First reject cheap axis-aligned swept boxes, then project onto
            # the initial line of centres. Units in the last test are m².
            if abs(dx)>D+SKIN+(abs(ux)+.5*abs(rx)*limit)*limit:
                continue
            if abs(dy)>D+SKIN+(abs(uy)+.5*abs(ry)*limit)*limit:
                continue
            d2 = dx*dx+dy*dy+dz*dz
            gap = d2-(D+SKIN)*sqrt(d2)
            v = dx*ux+dy*uy+dz*uz
            a = dx*rx+dy*ry+dz*rz
            if gap<=0:
                # Leave the first instant of any touching group to the solver.
                if v<0 and v+.5*max(0.,a)*limit<0 and d2>=D*D:
                    continue
                return 0
            limit = _bound(gap,v,a,limit)
            if limit<=2*DT:
                return 0
    return min(remaining,int(limit/DT-1.e-8))


def scheduler(name):
    if name not in SOLVERS:
        raise ValueError('求解模式只支持 hybrid 和 legacy。')
    return hybrid if name=='hybrid' else legacy
