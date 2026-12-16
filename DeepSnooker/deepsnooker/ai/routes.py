"""Geometric pot routes, pocket aim, cue bearing and rail escapes."""
import math
from deepsnooker.common.geometry import direct_routes, segment_dist
from deepsnooker.physics.rails import LIMITS, near_pocket
from deepsnooker.rules.state import CX, CY, D, VALUES
from deepsnooker.common.stroke import POCKET, Stroke


POCKET_AIM = {k: (CX+(.95978 if k[1]=='M' else .91414)*(1 if k[0]=='R' else -1),
                  CY+dict(M=0, T=1.8095, B=-1.8095)[k[1]]) for k in POCKET.values()}


def bearing(a,b):
    return math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))%360


def routes(state):
    balls = state['balls']
    choices = ['red','color'] if state['on']=='any' else [state.get('nomination') or state['on']]
    # The original geometry screen assumes a slightly larger ball than the lab.
    out = []
    for on in choices:
        try:
            out += direct_routes(dict(on=on,balls=balls))
        except ValueError:
            continue
    return sorted(out,key=lambda r:r['cost']-.055*VALUES.get(r['target'],1))


def aim_at(balls,route):
    c,o = balls['cue'],balls[route['target']]
    pocket = POCKET_AIM[route['pocket']]
    ghost = [x+D*(x-y)/math.dist(o,pocket) for x,y in zip(o,pocket)]
    a = bearing(c,ghost)
    distance = math.dist(c,ghost)
    q = .75+.145*distance+.16*math.dist(o,pocket)+.00009*route['cut_deg']**2
    # Approximate cut-induced throw. The planner checks the actual result with the engine.
    side = math.sin(math.radians(a-bearing(o,pocket)))
    shift = math.degrees(.0019*side/max(.1,distance))
    return min(2.,q),(a+shift)%360


def escape_strokes(balls, targets):
    """Aim at reflected targets. Vary tangential travel to allow for rail friction."""
    c = balls['cue']
    routes = []
    for k in targets:
        t = balls[k]
        for axis,mid in enumerate((CX,CY)):
            other = 1-axis
            for sign in (-1,1):
                rail = mid+sign*LIMITS[axis]
                incoming,outgoing = sign*(rail-c[axis]),sign*(rail-t[axis])
                if min(incoming,outgoing) <= 0:
                    continue
                distance = math.hypot(incoming+outgoing,t[other]-c[other])
                routes.append((distance,axis,rail,incoming,outgoing,k))
    routes.sort()
    for ratio in (1.25,1.,1.50,1.12,1.37):
        for distance,axis,rail,inc,out,k in routes[:12]:
            t,other = balls[k],1-axis
            bank = [0.,0.]
            bank[axis] = rail
            bank[other] = c[other]+(t[other]-c[other])*inc/(inc+ratio*out)
            if near_pocket(axis,bank[other]-(CX,CY)[other]):
                continue
            if any(segment_dist(p,c,bank)<D for j,p in balls.items() if j!='cue'):
                continue
            yield Stroke(min(2.,.85+.24*distance),bearing(c,bank))


def _clearance(r):
    gap = r['clearance_mm']
    return 1. if gap is None else min(1.,.68+.08*gap)
