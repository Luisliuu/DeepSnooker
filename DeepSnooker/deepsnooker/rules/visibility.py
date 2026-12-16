"""Obstruction, full-ball visibility and touching-ball tests."""
import math
from deepsnooker.physics.multiball import SKIN
from deepsnooker.rules.state import D, legal
from deepsnooker.rules.placement import hand_positions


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


def touching(s):
    if s['mode']!='match' or s['in_hand']:
        return []
    balls = s['balls']
    return [k for k,p in balls.items() if k!='cue' and math.dist(p,balls['cue'])<=D+SKIN
            and legal(k,s.get('nomination') or s['on'])]
