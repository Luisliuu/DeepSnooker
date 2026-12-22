"""Continuous swept-cue clearance against a finite table, in table-centred SI coordinates.

Each padded shoulder is a series of sloping faces, not an infinite vertical wall.
At an obstacle point t metres behind the ball, z metres above the slate, the signed
shaft-normal gap is t sin(e) + (R-z) cos(e) + up - radius(t). Clipping each face
to the tapered lateral envelope gives a small finite set of angular constraints.
"""
from functools import lru_cache
import math

from deepsnooker.common.geometry import W, L
from deepsnooker.physics.cue import RADIUS, MAX_ELEVATION, ROOM_TIP_MM, crown_radius

LENGTH = 1.45
BACKSWING = .124  # 14 mm setup gap plus up to 110 mm in the animation
# Conservative upper envelope for the swept shaft, allowing for the sloping section.
TIP, TAPER, BUTT = .00585, .00765, .0155
KNEE = (BUTT-TIP)/TAPER
END = ((.034,.068),(.041,.044),(.055,.023),(.077,.008),(.100,.001),(.129,0.))
CORNER = ((.008,.065),(.024,.039),(.043,.020),(.064,.007),(.092,.001),(.116,0.))
PROFILE = ((.019,-.004),(.001,.026),(0.,.032),(.003,.038),(.038,.049),(.056,.049),(.056,0.))
POCKETS = [(s*(.91414 if i else .95978),i*1.8095,.067 if i else .067095,i,s)
           for s in (-1,1) for i in (-1,0,1)]
TABLE = dict(width=W,length=L,radius=RADIUS,end=END,corner=CORNER,profile=PROFILE,
             pockets=POCKETS,cue_length=LENGTH,backswing=BACKSWING)


def _surfaces():
    # Faces use x across the table and y along it, as in the physical solver.
    def bank(origin,along,outward,span,middle,label):
        def point(u,d,h):
            return (origin[0]+along[0]*u+outward[0]*d,origin[1]+along[1]*u+outward[1]*d,h)
        points = list(END if middle else CORNER) + [(span-u,d) for u,d in reversed(CORNER)]
        for (u,d),(v,f) in zip(points,points[1:]):
            def cross(r,h):
                return (point(u,d+r*max(0,1-d/.062),h),point(v,f+r*max(0,1-f/.062),h))
            front=cross(*PROFILE[2])
            for r,h in PROFILE[3:6]:
                back=cross(r,h)
                yield label,'jaw' if d or f else 'cushion',(*front,*reversed(back))
                front=back
        # Rounded cap and flush inlays of the wooden rail.
        lo,hi=(.084,span-.0825) if middle else (.080,span-.080)
        yield label,'wood',tuple(point(u,d,.0524) for u,d in
                                 ((lo,.046),(hi,.046),(hi,.155),(lo,.155)))
    for s in (-1,1):
        for j in (-1,1):
            yield from bank((s*W/2,0),(0,j),(s,0),L/2,True,'x-' if s<0 else 'x+')
        yield from bank((-W/2,s*L/2),(1,0),(0,s),W,False,'y-' if s<0 else 'y+')
    for x,y,r,i,s in POCKETS:
        center=math.atan2(s,i)
        arc=math.pi*(1.14 if i else .96)
        def arc_point(angle,rad,h):
            return (x+math.sin(angle)*rad,y+math.cos(angle)*rad,h)
        for j in range(20):
            a=center+arc*(j/20-.5)
            b=a+arc/20
            yield 'pocket','leather',(arc_point(a,r-.009,.0525),arc_point(b,r-.009,.0525),
                                      arc_point(b,r+.047,.0525),arc_point(a,r+.047,.0525))
        for j in (-1,1):
            a=center+j*arc*.5
            px,py,_=arc_point(a,r+.018,.051)
            yield 'pocket','leather',tuple(
                (px+.007*math.sin(center)+u*math.sin(a)+v*math.cos(a),
                 py+.007*math.cos(center)+u*math.cos(a)-v*math.sin(a),.051)
                for u,v in ((-.024,-.033),(.024,-.033),(.024,.033),(-.024,.033)))


def _bounds(label,part,points):
    xs,ys,_=zip(*points)
    return ((min(xs)+max(xs))*.5,(min(ys)+max(ys))*.5,
            (max(xs)-min(xs))*.5,(max(ys)-min(ys))*.5,label,part,points)


FACES=tuple(_bounds(*row) for row in _surfaces())


def _clip(face,a,b,c):
    """Clip a (backwards, lateral, height) polygon to a*t+b*l+c >= 0."""
    result=[]
    p=face[-1]
    m=a*p[0]+b*p[1]+c
    for q in face:
        n=a*q[0]+b*q[1]+c
        if (m<0)!=(n<0):
            f=m/(m-n)
            result.append((p[0]+f*(q[0]-p[0]),p[1]+f*(q[1]-p[1]),p[2]+f*(q[2]-p[2])))
        if n>=0:
            result.append(q)
        p,m=q,n
    return result


@lru_cache(maxsize=8192)
def _limit(x,y,azimuth,left,up,apex):
    a=math.radians(azimuth)
    c,s=math.cos(a),math.sin(a)
    ca,sa=abs(c),abs(s)
    x-=left*s
    y+=left*c
    axial=apex+LENGTH+BACKSWING
    reach=math.hypot(axial,abs(up)+BUTT)
    peak=0.
    reason=None
    for cx,cy,dx,dy,side,part,points in FACES:
        x0,y0=cx-x,cy-y
        if abs(-s*x0+c*y0)>sa*dx+ca*dy+BUTT:
            continue
        t=-c*x0-s*y0
        d=ca*dx+sa*dy
        if t+d<0 or t-d>reach:
            continue
        face=[(-c*(u-x)-s*(v-y),-s*(u-x)+c*(v-y),h) for u,v,h in points]
        for coeff in ((1,0,0),(-1,0,reach),(TAPER,1,TIP),(TAPER,-1,TIP),(0,1,BUTT),(0,-1,BUTT)):
            face=_clip(face,*coeff)
            if not face:
                break
        if not face:
            continue
        # Each half has an affine gap. Its minimum is attained at a vertex.
        if min(p[0] for p in face)<KNEE<max(p[0] for p in face):
            face=face+_clip(face,-1,0,KNEE)
        for t,b,z in face:
            h=z-RADIUS
            r=min(BUTT,TIP+TAPER*t)
            length=math.hypot(t,h)
            if r-up<=-h:
                angle=0.
            elif r-up>length:
                angle=math.pi
            else:
                angle=math.atan2(h,t)+math.asin((r-up)/length)
            if angle>peak:
                peak=angle
                reason=(side,part,t,h,r)
    # Round up to the control's resolution. Re-submitting the result is idempotent.
    return math.ceil(math.degrees(peak)*10-1e-9)/10,reason


# Axial positions measured from the leather dome. The union during a straight
# backswing has the same tapered front and a constant-radius tail extension.
SHAFT = ((0.,.00525),(.0165,.00536),(1.038,.01313),(1.060,.01335),
         (1.384,.015),(LENGTH+BACKSWING,.015))
SKIN=.00025  # dimensional allowance and grazing contacts
BALL=RADIUS+SKIN
SECTIONS=tuple((a,b,r,(s-r)/(b-a)) for (a,r),(b,s) in zip(SHAFT,SHAFT[1:]))
TABLE.update(shaft=SHAFT,ball_margin=SKIN)


def _expanded_radius(p):
    """Section of the swept shaft dilated by a ball, including the finite end disks."""
    if p < -BALL or p > SHAFT[-1][0]+BALL:
        return -1.
    best=-1.
    for a,b,r,m in SECTIONS:
        if a>p+BALL or b<p-BALL:
            continue
        # Max of linear radius + circular cross section, clamped to this frustum.
        u=max(a,min(b,p+BALL*m/math.sqrt(1+m*m)))
        best=max(best,r+(u-a)*m+math.sqrt(max(0.,BALL*BALL-(u-p)**2)))
    return best


@lru_cache(maxsize=16384)
def _blocked(t,b,up,contact):
    """Return all unsafe angle bands. Angles are not assumed to be monotonic."""
    radius=BALL+SHAFT[-1][1]
    if t<=0 or abs(b)>radius or t>math.hypot(contact+SHAFT[-1][0],abs(up)+SHAFT[-1][1])+BALL:
        return ()
    def sample(e):
        a=math.radians(e)
        p=t*math.cos(a)-contact
        v=up+t*math.sin(a)
        return p,v,math.hypot(b,v),_expanded_radius(p)

    # Bound distance and expanded radius independently over an angle interval.
    # p decreases, v increases. The dilated radius rises up to the butt and
    # falls after the end disk. This also detects narrow grazing bands.
    bands=[]
    def split(lo,hi,A,B):
        x,w,d,q=A
        y,z,f,r=B
        near=abs(b) if w<=0<=z else min(d,f)
        wide=radius if y<=SHAFT[-1][0]<=x else max(q,r)
        if near>wide:
            return
        if max(d,f)<=min(q,r) or hi-lo<.0001:
            if bands and bands[-1][1]==lo:
                bands[-1]=(bands[-1][0],hi)
            else:
                bands.append((lo,hi))
            return
        mid=(lo+hi)*.5
        M=sample(mid)
        split(lo,mid,A,M)
        split(mid,hi,M,B)
    split(0.,MAX_ELEVATION,sample(0.),sample(MAX_ELEVATION))
    return tuple(bands)


def _windows(floor,hits):
    """Conservative intervals on the controls' 0.1 degree grid, endpoints included."""
    current=int(round(floor*10))
    last=int(MAX_ELEVATION*10)
    result=[]
    for a,b,_ in hits:
        if b*10<current:
            continue
        end=math.ceil(10*a)-1
        if current<=end:
            result.append([current/10,end/10])
        current=max(current,math.floor(b*10)+1)
    if current<=last:
        result.append([current/10,last/10])
    return result


def clearance(cue,azimuth_deg,left_mm=0.,up_mm=0.,elevation_deg=1.5,*,obstacles=None,tip_crown_mm=0.):
    """Centred SI coordinates. Pass {ball_id: (x,y)} for every non-cue ball."""
    x,y=cue
    if (not all(map(math.isfinite,(x,y,azimuth_deg,left_mm,up_mm,elevation_deg)))
            or not 0<=elevation_deg<=MAX_ELEVATION or math.hypot(left_mm,up_mm)>ROOM_TIP_MM):
        raise ValueError('请检查母球位置、打点和仰角。')
    left,up=left_mm*.001,up_mm*.001
    # Keep the shaft on its original axis. A rounded tip reaches the
    # sphere with the apex slightly farther back than a point tip would.
    crown=crown_radius(tip_crown_mm)
    apex=math.sqrt((RADIUS+crown)**2-left**2-up**2)-crown
    rail,reason=_limit(float(x),float(y),azimuth_deg%360,left,up,apex)
    a=math.radians(azimuth_deg%360)
    c,s=math.cos(a),math.sin(a)
    hits=[]
    for name,(u,v) in (obstacles or {}).items():
        if not math.isfinite(u) or not math.isfinite(v):
            raise ValueError('障碍球位置无效。')
        dx,dy=float(u-x),float(v-y)
        t=-dx*c-dy*s
        b=-dx*s+dy*c-left
        if t<=0 or abs(b)>BALL+BUTT:
            continue
        for start,end in _blocked(t,b,up,apex):
            if end>=rail:
                hits.append((start,end,dict(ball=name,from_deg=round(start,5),to_deg=round(end,5),
                                            behind_mm=round(t*1000,3),lateral_mm=round(b*1000,3))))
    hits.sort(key=lambda h:(h[0],h[1],str(h[2]['ball'])))
    ranges=_windows(rail,hits)
    actual=next((max(elevation_deg,lo) for lo,hi in ranges if elevation_deg<=hi),None)
    valid=actual is not None
    minimum=ranges[0][0] if ranges else None
    # Identify the final limiting obstacle, even when several bands overlap.
    goal=actual if valid else MAX_ELEVATION
    cause=max((h for h in hits if h[0]<=goal and h[1]>=goal-.101),
              default=None,key=lambda h:h[1])
    if not cause and hits and minimum is not None and minimum>rail:
        cause=max((h for h in hits if h[0]<=minimum),key=lambda h:h[1],default=None)
    limit=dict(min_deg=minimum,max_deg=ranges[-1][-1] if ranges else None,ranges_deg=ranges,
               rail_min_deg=rail if rail<=MAX_ELEVATION else None,
               blockers=[h[2] for h in hits],ball=cause[2]['ball'] if cause else None,
               requested_deg=elevation_deg,effective_deg=actual,allowed=valid,
               raised=valid and elevation_deg<actual,rail=None,part=None,at_mm=None)
    if reason:
        side,part,t,h,r=reason
        limit.update(rail=side,part=part,at_mm=round(t*1000,2))
    return limit


def resolve(cue,azimuth_deg,left_mm,up_mm,elevation_deg,strict=False,*,obstacles=None,tip_crown_mm=0.):
    limit=clearance(cue,azimuth_deg,left_mm,up_mm,elevation_deg,obstacles=obstacles,tip_crown_mm=tip_crown_mm)
    if not limit['allowed']:
        raise ValueError('球杆受阻，请提高打点或改变方向。')
    if strict and limit['raised']:
        reason='障碍球' if limit['ball'] else '库边'
        spans='、'.join(f'{lo:g}°–{hi:g}°' for lo,hi in limit['ranges_deg'])
        raise ValueError(f'球杆受{reason}阻挡，当前可用仰角为 {spans}。')
    return limit
