"""Local straight-cushion response fitted to measured v6 trajectories."""
import math
from deepsnooker.physics.cue import RADIUS

LIMITS = .889142857-RADIUS, 1.7845-RADIUS


def near_pocket(axis, along):
    # Exclude jaw and pocket neighbourhoods. This does not predict pots.
    return abs(along) > LIMITS[1-axis]-.095 or (axis == 0 and abs(along) < .095)


def _clip(x, r):
    return min(r, max(-r, x))


def _sliding(a,b,c,s):
    """Empirical impulses in units of incoming normal speed."""
    slip = a-c
    spin_slip = a+.1071*c+.99425*s
    # Tangential contribution of the bed, strongest before rolling.
    f = -.101*math.tanh(4.6*slip+.32*a-.5*s)/(1+1.75*spin_slip**2)
    # A second jaw can see overspin left over from the opposite shoulder.
    if slip*c < 0 and b>0:
        weight = min(1.,-slip*c/.08)*min(1.,b/.5)
        f += weight*(-.104*math.tanh(5*c)-f)
    limit = .409+.069*max(0.,1-1.45*b)
    C = c
    for _ in range(3):
        j = _clip(-(a+f+.1071*C+.99425*s)/(1+2.485625*.99425),limit)
        T = a+j+f
        C = c+.26775*j
        C -= _clip(C+.1071*T,.155)
    S = s+2.485625*j
    B = b-min(1.10508,1.04+1.55*max(b,0.))
    if b<0:
        B = b+(B-b)*max(0.,1+10*b)
    recovery = max(0.,min(1.,(b-.18)/.68))
    N = -.7045-.023*recovery+.008*abs(j)-.006*math.exp(-6*abs(a))
    lift = .006+.060*recovery**3/(1+2*spin_slip**2)+.026*math.exp(-6*abs(a))
    return N,T,lift,B,C,S


def reflect(vn, vt, bn, bt, side, *, legacy=False):
    """Return vx,vy,vz,bx,by,bz in outward normal and CCW tangent axes, plus regime.

    Normalize by positive inbound normal speed. The last three quantities are
    R*(wy,-wx,wz). Symmetry under (vt,bt,side) -> -(vt,bt,side) is exact.
    """
    if not vn > 0:
        raise ValueError('入库法向速度须为正。')
    a, s = vt/vn, side/vn
    sliding = math.hypot(vn-bn,vt-bt) > .01*vn
    if not legacy and sliding and -.6 <= bn/vn <= 1.02 and abs(a)<6:
        N,T,lift,B,C,S = (v*vn for v in _sliding(a,bn/vn,bt/vn,s))
        kind = 'sliding'
    elif not sliding and 1.13 < abs(a) < 5 and (abs(s) < .1 or
            (not legacy and abs(a+s) > 1.75 and abs(s)<.85)):
        # Grazing pure roll. Regress normalized impulses on cot(incidence).
        d = 1/abs(a)
        direction = math.copysign(vn,a)
        N = vn*(-.68247+d*(-.08651+.03819*d))
        T = vt+direction*(-.48705+d*(.09765+.05941*d))
        lift = vn*(.04962+d*(-.15715+.23704*d))
        B = vn*(-.13610+d*(.07656-.04643*d))
        C = vt+direction*(-.29565+d*(.05240-.00035*d))
        S = side+direction*(-1.20234+d*(.26244+.13633*d))
        kind = 'grazing_roll'
    elif sliding or abs(a) > 1.15 or abs(s) > (1. if legacy else 1.2) or abs(.78*a+.98*s) > .89:
        # Limited friction impulse outside the rolling/sticking measurements.
        # Avoid polynomial extrapolation at grazing incidence.
        impulse = _clip((vt + .1071*bt + .99425*side)/3.5, .437*vn)
        B = bn - _clip(1.10508*vn, abs(bn)+.5*vn)
        T, C, S = vt-impulse, bt-.26775*impulse, side-2.485625*impulse
        N, lift = -.709*vn, .022*vn
        kind = 'sliding_approx' if sliding else 'grazing_approx'
    else:
        # Odd cubic for the nearly normal shots. Even terms for rebound and hop.
        T = .60936*a-.25482*s+.37693*a**3-.22735*a*a*s+.11369*a*s*s-.02661*s**3
        N = -.72675-.01117*a*a+.00261*a*s-.00334*s*s
        lift = .07633+.08516*a*a-.01179*a*s+.02120*s*s
        C = -.1071*T
        kind = 'normal' if abs(s) <= .44 else 'spin_extrapolation'
        # Once the tangential spin no longer saturates, use the oblique fit.
        sign = math.copysign(1., a-.05*s)
        x, y = sign*a, sign*s
        weight = min(1.,max(0.,(x-.05*y-.14)/.04))
        if weight:
            def blend(value, target):
                return value+weight*(target-value)
            T = blend(T,sign*(-.00259+.61595*x+.10454*x*x-.03838*x**3
                              -.27567*y+.02241*x*y+.01407*y*y))
            N = blend(N,-.72606-.00682*x+.00644*x*x-.00270*x**3
                      +.00074*y-.00152*x*y-.00032*y*y)
            lift = blend(lift,.07243+.04192*x-.03809*x*x+.01563*x**3
                         -.00501*y+.01183*x*y+.00348*y*y)
            C = blend(C,sign*(-.15441+.92192*x-.01026*x*x+.00367*x**3
                              -.07686*y-.00243*x*y-.00134*y*y))
            kind = 'oblique' if weight == 1 else 'transition'
        S = -(T+.1071*C)/.99425
        N,T,lift,B,C,S = (x*vn for x in (N,T,lift,-.10508,C,S))
    # Kinetic energy per half mass for a homogeneous solid sphere.
    incoming = vn*vn+vt*vt+.4*(bn*bn+bt*bt+side*side)
    outgoing = N*N+T*T+lift*lift+.4*(B*B+C*C+S*S)
    scale = min(1., math.sqrt(incoming/outgoing))
    return tuple(v*scale for v in (N,T,lift,B,C,S)), kind
