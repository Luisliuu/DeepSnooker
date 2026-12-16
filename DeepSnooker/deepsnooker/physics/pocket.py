"""Effective cushion surfaces for a *ball centre*, in table-centred metres.

Smallest gap is inward positive. These contours already account for ball
radius. Do not dilate them a second time.
"""
from math import copysign, hypot, radians, sqrt, tan

from deepsnooker.physics.impact import DT, ADVANCE
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.rails import LIMITS

# (distance along the end rail, inward clearance, inclination). Fold all
# four corners and both shoulders to the same coordinate frame.
PROFILE = (
    (103.61, -.031, .56),
    (88.795, -.279, 1.41),
    (72.05, -1.304, 4.344),
    (65.15, -1.999, 6.34),
    (50.375, -4.227, 12.67),
    (38.282, -7.402, 17.34),
    (25.094, -12.530, 26.06),
    (21.7, -14.307, 27.948),
    (4., -25.33, 38.),
    (-6.17, -33.94, 43.),
    (-22.85, -50.56, 45.)
)
FACETS = tuple((a*.001,b*.001,tan(radians(angle))) for a,b,angle in PROFILE)


def corner(a):
    """Concave piecewise-linear envelope and local tangent slope."""
    value = slope = 0.
    for base,depth,m in FACETS:
        z = depth+m*(a-base)
        if z < value:
            value,slope = z,m
    return value,slope


def middle(a):
    """Round shoulder, with measured planar sections near the throat."""
    c,r = .11702,.09363
    if a>=c:
        return 0.,0.
    if a<=c-r:
        return -1.,0.
    if a<.048:
        h = sqrt(r*r-(a-c)**2)
        return h-.09331,(c-a)/h
    return min((b+m*(a-u),m) for u,b,m in SIDE_FACETS)


SIDE_FACETS = ((.048,sqrt(.09363**2-.06902**2)-.09331,.993),) + tuple(
    (a*.001,b*.001,tan(radians(angle))) for a,b,angle in (
    (56.193,-22.091,40.374),(59.463,-19.312,39.825),
    (70.288,-11.984,28.853),(86.697,-4.733,19.732),
    (98.,-1.87,11.5),(108.,-.405,5.4),(117.02,0.,0.)))


def gap(x,y,axis):
    # x,y absolute. a increases away from the pocket along the cushion.
    if axis==0 and y<.13:
        b,m = middle(y)
        return LIMITS[0]-x-b,m,'middle'
    along = LIMITS[1-axis]-(x if axis else y)
    b,m = corner(along) if along<.12 else (0.,0.)
    return LIMITS[axis]-(y if axis else x)-b,-m,'corner' if m else 'straight'


def contact(state, span=DT):
    """Find the first inward crossing of either jaw or a straight rail."""
    x,y,_,vx,vy = state[:5]
    X,Y = abs(x+vx*span),abs(y+vy*span)
    sx,sy = copysign(1.,x),copysign(1.,y)
    best = None
    for axis in (0,1):
        if (Y if axis else X)<LIMITS[axis]:
            continue
        g1,_,_ = gap(X,Y,axis)
        if g1>0:
            continue
        g0,_,_ = gap(abs(x),abs(y),axis)
        if g1>=g0:
            continue
        t = ADVANCE*span*max(0.,g0)/(g0-g1)
        _,m,kind = gap(abs(x+vx*t),abs(y+vy*t),axis)
        norm = hypot(1.,m)
        nx,ny = (m*sx/norm,sy/norm) if axis else (sx/norm,m*sy/norm)
        if nx*vx+ny*vy>0 and (best is None or t<best[0]):
            best = t,nx,ny,axis,kind
    return best


def pocket_id(x,y):
    return ('X+' if x>=0 else 'X-')+('M' if abs(y)<1 else ('Y+' if y>=0 else 'Y-'))


def opening(x,y):
    """Centre unsupported by the slate. A temporary crossing is not yet a pot."""
    X,Y = abs(x),abs(y)
    if Y<.13:
        return (X-.956)**2+Y*Y<.0638**2
    return (X-.91414)**2+(Y-1.8095)**2<.0615**2


def falling(s, dt=DT):
    x,y,z,vx,vy,vz,bx,by,spin = s
    x,y,z = x+dt*vx,y+dt*vy,z+dt*vz
    return x,y,z,vx,vy,vz-9.8*dt,bx,by,spin


def escaped(x,y):
    return abs(x)>=.949 or abs(y)>=1.840


def backstop(s):
    """Dissipative pocket back. Keep the vertical fall until a full radius."""
    x,y,z,vx,vy,vz,*spin = s
    if abs(x)>=.949:
        x,vx = copysign(.949,x),0.
    if abs(y)>=1.840:
        y,vy = copysign(1.840,y),0.
    return x,y,z,vx,vy,vz,*spin


def through(s):
    return s[2]<=-RADIUS
