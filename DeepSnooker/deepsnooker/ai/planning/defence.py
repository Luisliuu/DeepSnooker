"""Contact, opening, cushion and escape candidates."""
import math
from deepsnooker.common.geometry import segment_dist
from deepsnooker.physics.rails import LIMITS
from deepsnooker.rules.state import CX, CY, D
from deepsnooker.rules.visibility import touching
from deepsnooker.common.stroke import Stroke
from deepsnooker.ai.routes import bearing, escape_strokes
from deepsnooker.ai.candidates import Candidate, _targets


def _contacts(lie):
    s = lie.state
    b = s['balls']
    c = b['cue']
    targets = sorted(_targets(s),key=lambda k:math.dist(b[k],c))
    for k in touching(s):
        away = bearing(b[k],c)
        for offset in (0.,65.,-65.,85.,-85.):
            yield Candidate(lie,Stroke(.63,(away+offset)%360),k,'away')
    # Different contact fractions alter both the separation and the cover left.
    for offset,pace in ((.045,1.),(-.045,1.),(0.,.85),(.032,1.35),(-.032,1.35),
                        (.050,1.6),(-.050,1.6),(0.,1.3),(.02,.9),(-.02,.9)):
        for k in targets:
            dist = math.dist(b[k],c)
            angle = bearing(c,b[k])+math.degrees(math.asin(offset/dist))
            length = math.sqrt(dist*dist-offset*offset)-math.sqrt(D*D-offset*offset)
            if length<=1.e-8:
                continue
            end = [x+length*f for x,f in zip(c,(math.cos(math.radians(angle)),math.sin(math.radians(angle))))]
            if any(segment_dist(p,c,end)<D-1.e-8 for j,p in b.items() if j not in ('cue',k)):
                continue
            q = (.34+.6*math.sqrt(dist))*pace
            yield Candidate(lie,Stroke(q,angle%360),k,'contact')


def _breaks(lies):
    # Clip the outside red and send the white back towards baulk, rather
    # than driving into the pack. Reject obstructed paths in the solver.
    for fraction,q in ((.81,2.36),(.88,2.19),(.73,2.42),(.92,2.11)):
        for lie in lies:
            b = lie.state['balls']
            c = b['cue']
            if abs(c[0]-CX)<.05:
                continue
            k,sign = ('red11',1) if c[0]<CX else ('red15',-1)
            a = bearing(c,b[k])+sign*math.degrees(math.asin(fraction*D/math.dist(c,b[k])))
            yield Candidate(lie,Stroke(q,a),k,'break')


def _banks(lie):
    b = lie.state['balls']
    targets = _targets(lie.state)
    for stroke in escape_strokes(b,targets):
        yield Candidate(lie,stroke,targets[0],'rail')


def _long_escapes(lie):
    """Reflected targets on a two-cushion unfolded table. Solver checks the route."""
    b = lie.state['balls']
    c = b['cue']
    for k in sorted(_targets(lie.state),key=lambda k:math.dist(c,b[k]))[:3]:
        target = b[k]
        for i,j in ((-1,1),(1,-1),(-1,-1),(1,1),(0,2),(0,-2),(2,0),(-2,0)):
            ghost = [mid+2*n*reach+(-1)**n*(x-mid)
                     for mid,n,reach,x in zip((CX,CY),(i,j),LIMITS,target)]
            a = bearing(c,ghost)
            q = min(2.45,.95+.23*math.dist(c,ghost))
            for shift in (0.,-2.,2.,-5.,5.):
                yield Candidate(lie,Stroke(q,(a+shift)%360),k,'two_rails')
