"""Obstruction, full-ball visibility and touching-ball tests."""
import math
from deepsnooker.physics.multiball import SKIN
from deepsnooker.physics.rails import LIMITS, near_pocket
from deepsnooker.rules.state import CX, CY, D, legal
from deepsnooker.rules.placement import hand_positions


def direct_target(balls, azimuth_deg):
    """First ball on the intended line, before execution noise or cue impact.

    A narrow cone guards against grazing another ball or a near-double hit.
    Keep the same tolerances in DeepSnookerWeb/play/game.js. Distances in m.
    """
    x,y = balls['cue']
    def ray(angle):
        theta = math.radians(angle)
        dx,dy = math.cos(theta),math.sin(theta)
        rail = min((math.copysign(limit,axis)-offset)/axis
                   for axis,limit,offset in ((dx,CX-D/2,x-CX),(dy,CY-D/2,y-CY))
                   if abs(axis)>1.e-9)
        first,second,hit = rail,math.inf,None
        for k,(u,v) in balls.items():
            if k=='cue':
                continue
            u,v = u-x,v-y
            forward,side = u*dx+v*dy,u*dy-v*dx
            if forward<=0 or abs(side)>=D:
                continue
            t = forward-math.sqrt(D*D-side*side)
            if t<first:
                first,second,hit = t,first,k
            else:
                second = min(second,t)
        return hit if second-first>.0005 else None

    hit = ray(azimuth_deg)
    if hit and ray(azimuth_deg-.12)==hit and ray(azimuth_deg+.12)==hit:
        return hit
    return None


def _obstacles(cue,target,others):
    """Expanded circles for the cue centre, in the target's local frame."""
    x,y = target[0]-cue[0], target[1]-cue[1]
    distance = math.hypot(x,y)
    x,y = x/distance,y/distance
    blockers = []
    for k,q in others:
        a,b = q[0]-cue[0],q[1]-cue[1]
        r = math.hypot(a,b)
        if r < distance+D:
            blockers.append((k,r,a*x+b*y,b*x-a*y))
    return distance,blockers


def _blocked(blockers,cosine,sine,length):
    # Only the segment up to contact counts, not the infinite tangent line.
    for k,r,x,y in blockers:
        t = min(length,max(0.,x*cosine+y*sine))
        if (x-t*cosine)**2+(y-t*sine)**2 < (D-SKIN)**2:
            yield k,r


def snookered(balls,on,*,hand=False,by=None):
    """2.17: both edges of one ball on must be clear of balls NOT on."""
    targets = [p for k,p in balls.items() if legal(k,on)]
    others = [(k,p) for k,p in balls.items() if k!='cue' and not legal(k,on)]
    if not others or not targets:
        return False
    for cue in (hand_positions(balls) if hand else [balls['cue']]):
        for target in targets:
            d,obs = _obstacles(cue,target,others)
            length = math.sqrt(max(0.,d*d-D*D))
            obstructions = dict(_blocked(obs,length/d,D/d,length))
            obstructions.update(_blocked(obs,length/d,-D/d,length))
            if not obstructions:
                return False
            if by and obstructions.get(by,math.inf)>min(obstructions.values())+SKIN:
                return False
    return True


def sightlines(balls,on):
    """3.14(c,d): distinguish a full-ball path from a thin direct contact.

    A cue ray can change its first collision at a tangent or the intersection
    of two expanded discs. Test one ray in each such interval of the target.
    """
    cue = balls['cue']
    others = [(k,p) for k,p in balls.items() if k!='cue' and not legal(k,on)]
    visible = False
    for k,p in balls.items():
        if not legal(k,on):
            continue
        d,obs = _obstacles(cue,p,others)
        if d<=D+SKIN or not any(_blocked(obs,1.,0.,d-D)):
            return True,True
        if visible:
            continue
        limit = math.asin(D/d)
        edges = [-limit,limit]
        for _,r,x,y in obs:
            mid = math.atan2(y,x)
            width = math.asin(min(1.,D/r))
            edges.extend(a for a in (mid-width,mid+width) if -limit<a<limit)
            gap = math.hypot(x-d,y)
            if gap<2*D:
                ratio = math.sqrt((D/gap)**2-.25)
                for sign in (-1,1):
                    angle = math.atan2(y/2+sign*(x-d)*ratio,(x+d)/2-sign*y*ratio)
                    if -limit<angle<limit:
                        edges.append(angle)
        edges.sort()
        for a,b in zip(edges,edges[1:]):
            if b-a<1.e-10:
                continue
            sin,cos = math.sin((a+b)/2),math.cos((a+b)/2)
            length = d*cos-math.sqrt(max(0.,D*D-(d*sin)**2))
            if not any(_blocked(obs,cos,sin,length)):
                visible = True
                break
    return visible,False


def _sealed(centre,blockers):
    """Prove that the entire circle one diameter away is inaccessible on the bed.

    Merge blocked arcs, not a fixed ray sample. Leave tangencies and pocket
    jaws open so a very narrow possible escape is not called impossible.
    """
    arcs = []
    def add(angle,half):
        start = (angle-half)%math.tau
        end = start+2*half
        arcs.append((start,end))
        if end>math.tau:
            arcs.append((0.,end-math.tau))

    for q in blockers:
        r = math.dist(centre,q)
        if r<2*D-SKIN:
            cosine = (r*r+D*D-(D-SKIN)**2)/(2*r*D)
            add(math.atan2(q[1]-centre[1],q[0]-centre[0]),math.acos(min(1.,cosine)))
    xy = centre[0]-CX,centre[1]-CY
    for axis,offset in enumerate(xy):
        gap = LIMITS[axis]-abs(offset)
        along = xy[1-axis]
        if 0<=gap<D and not any(near_pocket(axis,along+t) for t in (-D,0.,D)):
            add(axis*math.pi/2+(math.pi if offset<0 else 0),math.acos(gap/D))
    end = 0.
    for a,b in sorted(arcs):
        if a>end:
            return False
        end = max(end,b)
    return end>=math.tau


def enclosed(balls,on):
    """Sufficient, not necessary, evidence of an impossible escape (3.14a.ii)."""
    targets = [p for k,p in balls.items() if legal(k,on)]
    blockers = [p for k,p in balls.items() if k!='cue' and not legal(k,on)]
    if not targets or len(blockers)<2:
        return False
    cue = balls['cue']
    return (all(_sealed(p,blockers) for p in targets) or
            (all(math.dist(cue,p)>2*D for p in targets) and _sealed(cue,blockers)))


def touching(s):
    if s['mode']!='match' or s['in_hand']:
        return []
    balls = s['balls']
    return [k for k,p in balls.items() if k!='cue' and math.dist(p,balls['cue'])<=D+SKIN
            and legal(k,s.get('nomination') or s['on'])]
