"""Side-pocket solver. SI units. R*w is stored as (R*wy,-R*wx,R*wz)."""
from math import copysign, hypot, radians, sqrt, tan, tanh

from deepsnooker.physics.impact import DT, ADVANCE
from deepsnooker.physics.cue import RADIUS as R
from deepsnooker.physics.motion import G
from deepsnooker.physics.rails import LIMITS, reflect

# Effective circular opening, and radius of the ball centre's path over the rim.
CENTER, OPENING, ARC = .95978, .067095, .03038
NOSE = .00280625
# The measured curvature in the cloth plane is R. Preserve it at z=0.
PLAN = R


def _facets(rows):
    """Convert measured ball-centre tangents (mm, degrees) to nose segments."""
    lines = []
    for a,g,angle in rows:
        m = tan(radians(angle))
        k = hypot(1.,m)
        b = (g-m*a)*.001-PLAN*k
        lines.append((m,b,k))
    result = []
    for (m,b,k),(s,c,l) in zip(lines,lines[1:]):
        a = (c-b)/(m-s)
        result.append((a,b+m*a,m,k,s/l))
    return result


VERTICES = _facets((
    (26.7,-67.1,74.),(29.1,-59.95,68.),
    (30.839,-55.98,63.05),(35.138,-47.81,61.11),
    (38.471,-42.436,57.56),(40.835,-38.97,54.54),
    (45.754,-32.65,49.635),(52.151,-25.7604,45.68),
    (56.193,-22.096,40.374),(63.566,-16.39,33.924),
    (73.501,-10.3534,26.76),(86.697,-4.7281,19.732),
    (99.3745,-1.4352,12.073),(108.,-.405,5.4),(117.51,-.021,.604),
    (120.,0.,0.)))


def profile(a, z=0.):
    """Clearance and dg/da for |y|=a. Radius of each fillet varies with height."""
    if abs(NOSE-z)>=R:
        return -1.,0.
    r = sqrt(PLAN*PLAN+z*(2*NOSE-z))
    # Continue around the final vertex into the open throat. The location
    # of this last, unobserved turn is extrapolated behind the measured jaw.
    A,B,m,k,_ = VERTICES[0]
    end = A+(-.080-B)/m
    if a <= end-r:
        return -1.,0.
    if a < end-r*m/k:
        h = sqrt(r*r-(end-a)**2)
        return -.080+h,(end-a)/h
    for A,B,m,k,s in VERTICES:
        if a < A-r*m/k:
            return B+m*(a-A)+r*k,m
        if a < A-r*s:
            u = A-a
            h = sqrt(r*r-u*u)
            return B+h,u/h
    return r-PLAN,0.


def _gap(x,y,z):
    return LIMITS[0]-abs(x)-profile(abs(y),z)[0]


def rim(x,y):
    """Penetration into the hole and horizontal direction toward its centre."""
    dx = copysign(CENTER,x)-x
    rho = hypot(dx,y)
    return (OPENING-rho,dx/rho,-y/rho) if rho else (OPENING,0.,0.)


def support(s, dt=DT):
    """One-sided rim reaction after free flight. Return state and Jn/m (m/s)."""
    x,y,z,vx,vy,vz,bx,by,side = s
    x,y,z = x+dt*vx,y+dt*vy,z+dt*vz
    vz -= dt*G
    d,ex,ey = rim(x,y)
    d = max(0.,d)
    j = 0.
    if d<ARC and z>=-R:
        height = sqrt(ARC**2-d*d)
        if z <= height-ARC:
            nx,ny,nz = ex*d/ARC,ey*d/ARC,height/ARC
            z = height-ARC
            j = max(0.,-vx*nx-vy*ny-vz*nz)
            vx,vy,vz = vx+j*nx,vy+j*ny,vz+j*nz
            # Surface slip v - (R omega) x n; remove normal part even on separation.
            ux = vx-bx*nz+side*ny
            uy = vy-by*nz-side*nx
            uz = vz+by*ny+bx*nx
            normal = nx*ux+ny*uy+nz*uz
            ux,uy,uz = ux-nx*normal,uy-ny*normal,uz-nz*normal
            scale = -min(2/7,.22*j/max(hypot(ux,uy,uz),1e-15))
            tx,ty,tz = scale*ux,scale*uy,scale*uz
            vx,vy,vz = vx+tx,vy+ty,vz+tz
            bx -= 2.5*(nz*tx-nx*tz)
            by += 2.5*(ny*tz-nz*ty)
            side -= 2.5*(nx*ty-ny*tx)
            if not d and j:
                vz = 0.
            elif j:
                # Additional rim loss grows with the inclination. It vanishes
                # on separation. Do not damp free fall or impose a pot timer.
                speed = max(.001,hypot(vx,vy,vz))
                q = max(0.,1-.31*j*(d/ARC)/speed)
                vx,vy,vz,bx,by = vx*q,vy*q,vz*q,bx*q,by*q
    return (x,y,z,vx,vy,vz,bx,by,side),j


def response(vn,vt,vz,bn,bt,spin,z,inner):
    """Local axes n,t,z. Separate soft inner nose, sticking roll and regular cushion."""
    a,b,c,s = vt/vn,bn/vn,bt/vn,spin/vn
    slip = a+.1071*c+.99425*s
    if inner:
        # Fit effective impulses at the inner lining, including support from
        # below. Only spin about z isolates the jaw's tangential contribution.
        fall = max(0.,-vz/vn)
        j = -.11*tanh(.98*slip)/(1+fall*.5)
        N = -max(.23,.657-.105*abs(j)/.11-.21*fall)
        T = a+j
        h = max(-.95,min(.95,(NOSE-z)/R))
        B = b-.343*max(-1.,min(1.,b*2))
        C = c+2.5*h*j-.154*tanh(6*c)
        S = s+2.5*sqrt(1-h*h)*j
        lift = -.32*fall
        kind = 'inner_jaw'
    elif (hypot(1-b,a-c)<.01 and abs(a)>.4 and abs(slip)<1.24
          and (abs(s)>1.2 or abs(a)>1.15 or abs(.78*a+.98*s)>.89)):
        sign = copysign(1.,a)
        f = -sign*max(0.,.040-.028*abs(slip)**1.5)
        base = c-.15675*sign
        j = -(a+f+.1071*base+.99425*s)/(1+.1071*.26775+.99425*2.485625)
        j = max(-.40,min(.40,j))
        T,C,S = a+j+f,base+.26775*j,s+2.485625*j
        N,lift,B = -.7289,.090,-.10508
        kind = 'sticking_roll'
    else:
        return reflect(vn,vt,bn,bt,spin)
    before = 1+a*a+(vz/vn)**2+.4*(b*b+c*c+s*s)
    after = N*N+T*T+lift*lift+.4*(B*B+C*C+S*S)
    scale = vn*min(1.,sqrt(before/after))
    return tuple(u*scale for u in (N,T,lift,B,C,S)),kind


def step(s, tick, ball, tail, advance, weave, span=DT):
    """One interval inside either side pocket or on its shoulder."""
    x,y,z,vx,vy,vz,bx,by,spin = s
    x1,y1,z1 = x+span*vx,y+span*vy,z+span*vz
    g0,g1 = _gap(x,y,z),_gap(x1,y1,z1)
    event = None
    if g1<=0 and g1<g0 and z>-.017:
        dt = ADVANCE*span*max(0.,g0)/(g0-g1)
        px,py,pz = x+vx*dt,y+vy*dt,z+vz*dt
        _,m = profile(abs(py),pz)
        k = hypot(1.,m)
        nx,ny = copysign(1/k,px),copysign(m/k,py)
        vn,vt = nx*vx+ny*vy,nx*vy-ny*vx
        if vn>1.e-8:
            free = rim(px,py)[0]>0 or pz<0
            # Material follows the shoulder, not a constant world x.
            # Midpoint between the 45.68 and 49.635 degree facets.
            inner = free or m>tan(radians(47.6575))
            (N,T,lift,B,C,S),regime = response(
                vn,vt,vz,nx*bx+ny*by,nx*by-ny*bx,spin,pz,inner)
            ux,uy = nx*N-ny*T,ny*N+nx*T
            left = span-dt
            u = px,py,pz,ux,uy,lift,nx*B-ny*C,ny*B+nx*C,S
            if free:
                u,_ = support(u,left)
            else:
                u = (px+left*ux,py+left*uy,pz+left*lift,ux,uy,
                     lift-left*G if lift else 0.,*u[6:])
            tail = None
            h = max(-1.,min(1.,(NOSE-pz)/R))
            f = sqrt(1-h*h)
            event = dict(tick=tick,time_ms=tick-1+dt/DT,ball=ball,
                         rail='x+' if x>0 else 'x-',regime=regime,
                         surface='middle',normal=[nx,ny],point_m=[px,py],
                         normal_3d=[f*nx,f*ny,h],z_m=pz,
                         incoming_m_s=[vx,vy],outgoing_m_s=[ux,uy],
                         impulse_per_mass=[ux-vx,uy-vy,lift-vz],
                         spin_impulse_m_s=(S-spin)/(2.5*max(f,1e-9)),
                         tangent_delta_m_s=T-vt,lift_m_s=lift,off_slate=free)
    if not event:
        if rim(x,y)[0]>0 or z<0:
            u,_ = support(s,span)
            tail = None
        else:
            u,tail = advance(s,tail,weave)
    return u,tail,event
