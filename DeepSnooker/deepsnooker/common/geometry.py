"""Direct-pot screen in metres. No spin, throw, jaws or cushion model."""
import argparse
import json
import math as m
import re
from pathlib import Path

W, L, D = 1.778, 3.569, .0525
R = D/2
COLORS = ('yellow', 'green', 'brown', 'blue', 'pink', 'black')
POCKETS = dict(LB=(0,0), RB=(W,0), LM=(0,L/2), RM=(W,L/2), LT=(0,L), RT=(W,L))

def sub(a,b): return a[0]-b[0], a[1]-b[1]
def shift(a,d,t): return a[0]+t*d[0], a[1]+t*d[1]
def dot(a,b): return a[0]*b[0]+a[1]*b[1]
def unit(v):
    n=m.hypot(*v)
    if n<1e-12: raise ValueError('zero vector')
    return v[0]/n,v[1]/n

def inside(q):
    return R<=q[0]<=W-R and R<=q[1]<=L-R

def segment_dist(q,a,b):
    ab=sub(b,a)
    t=max(0,min(1,dot(sub(q,a),ab)/dot(ab,ab)))
    return m.dist(q,shift(a,ab,t))

def validate(s, *, diameter=D):
    b=s['balls']
    if 'cue' not in b or s['on'] not in (*COLORS,'red','color'):
        raise ValueError('cue or ball-on missing')
    for k,p in b.items():
        if k not in ('cue',*COLORS) and not re.fullmatch(r'red(?:[1-9]|1[0-5])',k):
            raise ValueError('bad id '+k)
        if len(p)!=2 or not inside(p): raise ValueError('off table '+k)
        for j,q in b.items():
            if k<j and m.dist(p,q)<diameter-1e-10: raise ValueError('overlap '+k+' '+j)

def candidates(s, margin=0):
    """Conservative at tangency. No claims about eligibility beyond ball-on."""
    validate(s)
    return direct_routes(s, margin)

def _gap(balls,target,a,b,margin,best):
    # Same projection and rounding as segment_dist, with invariant arithmetic
    # outside the obstacle loop. Once blocked, the route cannot be retained.
    x,y = a
    dx,dy = sub(b,a)
    dd = dx*dx+dy*dy
    for j,q in balls.items():
        if j=='cue' or j==target:
            continue
        t = ((q[0]-x)*dx+(q[1]-y)*dy)/dd
        t = 0 if t<=0 else 1 if t>=1 else t
        gap = m.dist(q,(x+t*dx,y+t*dy))-D
        if gap<=margin+1e-10:
            return -m.inf
        if gap<best:
            best=gap
    return best


def direct_routes(s, margin=0, *, best_only=False):
    """Screen a prevalidated layout. The room uses its own rounded jaw boundaries."""
    if margin<0: raise ValueError('negative margin')
    b,on=s['balls'],s['on']
    c=b['cue']
    out=[]
    best_cost=m.inf
    for k,t in b.items():
        if not (on==k or (on=='red' and k.startswith('red')) or
                (on=='color' and k in COLORS)): continue
        for label,p in POCKETS.items():
            u=unit(sub(p,t))
            g=shift(t,u,-D)
            if not inside(g) or m.dist(g,c)<1e-9: continue
            d=unit(sub(g,c))
            cos=dot(d,u)
            if cos<=1e-9: continue
            cost=(m.dist(c,g)+m.dist(t,p))/cos
            if best_only and cost>best_cost:
                continue
            gap=_gap(b,k,t,p,margin,m.inf)
            if gap==-m.inf: continue
            gap=_gap(b,k,c,g,margin,gap)
            if gap==-m.inf: continue
            if best_only and cost<best_cost:
                best_cost=cost
                out.clear()
            # Heuristic: penalize thin cuts and long shots. Not a probability.
            out.append(dict(target=k,pocket=label,ghost_m=g,
                      azimuth_deg=m.degrees(m.atan2(d[1],d[0]))%360,
                      cut_deg=m.degrees(m.acos(min(1,cos))),
                      clearance_mm=1000*gap if gap!=m.inf else None,
                      cost=cost))
    out.sort(key=lambda x:(x['cost'],x['pocket'],x['ghost_m']))
    return out[:1] if best_only else out

def impact(c,t,d):
    """First intersection of cue-centre ray and the expanded object ball."""
    h=sub(t,c)
    a=dot(h,d)
    disc=D**2-(dot(h,h)-a*a)
    if a<=0 or disc<=0: return None
    return shift(c,d,a-m.sqrt(disc))

def first_roll(c,t,d,speed,decel=.18):
    """Ideal sliding-free point model. Stop at first rail or rest, no bounces."""
    if speed<=0 or decel<=0: raise ValueError('positive parameters required')
    x=impact(c,t,d)
    if x is None: return None
    v2=speed**2-2*decel*m.dist(x,c)
    if v2<=0: return None
    n=unit(sub(t,x))
    v=m.sqrt(v2)
    # Equal mass, perfectly elastic, no tangential impulse
    obj=shift((0,0),n,v*dot(d,n))
    cue=sub(shift((0,0),d,v),obj)
    def end(q,velocity):
        speed=m.hypot(*velocity)
        if speed<1e-10: return dict(xy=q,event='rest')
        direction=unit(velocity)
        rail=min(((lim-R if e>0 else R)-a)/e
                 for a,e,lim in zip(q,direction,(W,L)) if abs(e)>1e-12)
        stop=speed**2/(2*decel)
        return dict(xy=shift(q,direction,min(rail,stop)),
                    event='boundary' if rail<=stop else 'rest')
    return dict(impact_m=x,cue=end(x,cue),target=end(t,obj))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('scene',nargs='?',default='examples/straight.json')
    parser.add_argument('--margin-mm',type=float,default=0)
    args=parser.parse_args()
    scene=json.loads(Path(args.scene).read_text(encoding='utf8'))
    print(json.dumps(candidates(scene,args.margin_mm/1000),indent=2))


if __name__ == '__main__':
    main()
