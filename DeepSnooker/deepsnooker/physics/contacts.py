"""Resolve groups of simultaneous ball contacts and substep events."""
from functools import partial
import math
import numpy as np
from deepsnooker.physics import pocket
from deepsnooker.physics import middle as sp_middle
from deepsnooker.physics import multiball as multi
from deepsnooker.physics.cue import Ball, RADIUS, _contact
from deepsnooker.physics.impact import ADVANCE, DT, SLIDE, approach
from deepsnooker.physics.motion import G
from deepsnooker.physics.rails import LIMITS
from deepsnooker.physics.flight import _advance
from deepsnooker.physics.boundary import _edge, _crosses_edge, _boundary

try:
    from deepsnooker.physics import _fastpairs
except ImportError:
    _fastpairs = None


def _ball(s):
    return Ball(np.array(s[:2]),np.array(s[3:5]),np.array(s[6:]),s[2],s[5])


def _touching(cue,red):
    dx,dy = red[0]-cue[0], red[1]-cue[1]
    vx,vy = cue[3]-red[3], cue[4]-red[4]
    dot = dx*vx+dy*vy
    if dot <= 0:
        return False
    t = min(DT,dot/(vx*vx+vy*vy))
    return (dx-t*vx)**2+(dy-t*vy)**2+(cue[2]-red[2])**2 < (2*RADIUS)**2


def _candidates(balls,moving,dt):
    """Reject distant pairs before doing per-pair motion lookups."""
    pairs = []
    bounds = {i:dt*(math.hypot(*balls[i][3:5])+SLIDE*dt) for i in moving}
    if _fastpairs is not None and type(balls) is list:
        result = _fastpairs.pairs(balls,bounds,multi.D,multi.SKIN,RADIUS)
        if result is not NotImplemented:
            return result
    widest = max(bounds.values(), default=0.) if len(moving)>1 else 0.
    for i in sorted(moving):
        a = balls[i]
        x,y = a[0], a[1]
        base = multi.D+bounds[i]
        outer = base+widest+multi.SKIN
        for j,b in enumerate(balls):
            dx = abs(b[0]-x)
            if dx>outer or i==j:
                continue
            dy = abs(b[1]-y)
            if dy>outer or (j<i and j in moving):
                continue
            limit = base+bounds.get(j,0.)+multi.SKIN
            if dx>limit or dy>limit or pocket.through(b):
                continue
            if dx*dx+dy*dy > limit*limit:
                continue
            if not any(a[3:8]) and not any(b[3:8]):
                continue
            pairs.append((i,j))
    return pairs


def _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,dt,elapsed):
    step = advance if dt==DT else partial(advance,dt=dt)
    for i in sorted(moving):
        if _edge(balls[i],dt):
            name = ('cue','red')[i] if i<2 else f'ball_{i}'
            u,tail,event = _boundary(balls[i],tick,name,tails[i],pockets,weave,step,dt)
            if u is None:
                return event
            balls[i],tails[i] = u,tail
            if event:
                if 'pocket' in event:
                    event['time_ms'] = tick-1+(elapsed+dt)/DT
                    pots.append(event)
                else:
                    event['time_ms'] += elapsed/DT
                    banks.append(event)
        else:
            balls[i],tails[i] = step(balls[i],tails[i],weave)
        if not any(balls[i][3:]):
            moving.remove(i)
    return None


def _horizon(s,dt,pockets,ballistic):
    """Bound a smooth segment by the next bed or cushion crossing."""
    x,y,z,vx,vy,vz = s[:6]
    if z>=0 and (vz or (ballistic and z)) and not (pockets and pocket.opening(x,y)):
        t = multi.bed_time(z,vz)
        if t>1.e-12:
            dt = min(dt,t)
    if not _edge(s,dt):
        return dt
    if pockets is True and abs(y)<.13 and abs(x)>.84:
        g0 = sp_middle._gap(x,y,z)
        g1 = sp_middle._gap(x+vx*dt,y+vy*dt,z+vz*dt)
        if g1<0<g0:
            dt = min(dt,dt*g0/(g0-g1)+1.e-10)
    elif pockets:
        hit = pocket.contact(s,dt)
        if hit and hit[0]>0:
            dt = min(dt,hit[0]/ADVANCE+1.e-10)
    else:
        for pos,v,limit in zip((x,y),(vx,vy),LIMITS):
            if v and abs(pos)<limit:
                dt = min(dt,(limit-math.copysign(1.,v)*pos)/abs(v)+1.e-10)
    return dt


def _separate(balls,pairs):
    """Project small residual gaps, including any sleeping neighbours displaced by a correction."""
    tol = multi.SKIN*.1
    if not any(math.dist(balls[i][:3],balls[j][:3])<multi.D-tol for i,j in pairs):
        return True
    neighbours = [(i,j) for i,a in enumerate(balls) if not pocket.through(a)
                  for j,b in enumerate(balls[:i]) if abs(a[0]-b[0])<multi.D+.0001
                  and abs(a[1]-b[1])<multi.D+.0001 and not pocket.through(b)
                  and math.dist(a[:3],b[:3])<multi.D+.0001]
    neighbours.sort(key=lambda ij: sorted(balls[k][:3] for k in ij))
    for _ in range(128):
        changed = False
        for i,j in neighbours:
            a,b = balls[i],balls[j]
            overlap = multi.D-math.dist(a[:3],b[:3])
            if overlap<=tol:
                continue
            # No velocity injection, no deep pass-through repair, no vertical drift.
            length = math.hypot(b[0]-a[0],b[1]-a[1])
            if overlap>1.e-5 or length<1.e-9:
                return False
            scale = .5*(overlap+tol)*multi.D/(length*length)
            dx,dy = scale*(b[0]-a[0]),scale*(b[1]-a[1])
            balls[i] = a[0]-dx,a[1]-dy,*a[2:]
            balls[j] = b[0]+dx,b[1]+dy,*b[2:]
            changed = True
        if not changed:
            return True
    return False


def _events(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance,pairs):
    elapsed = 0.
    wave = 0
    # Guarantee a bounded exit for pathological sustained constraints.
    for _ in range(512):
        active = [(i,j) for i,j in pairs
                  if math.dist(balls[i][:3],balls[j][:3])<=multi.D+multi.SKIN
                  and multi.closing(balls[i],balls[j])]
        if active:
            if wave>=multi.MAX_WAVES:
                return 'compound_contact'
            active = multi.support_network(balls,active)
            records = multi.impact(balls,active,e,dirty,tick,tick-1+elapsed/DT,wave)
            if not records:
                return 'compound_contact'
            contacts.extend(records)
            for i in {k for c in records for k in c['balls']}:
                s = balls[i]
                if 0<=s[2]<=1.e-12 and s[5] and s[5]<math.sqrt(2*G*multi.SKIN) and not (pockets and pocket.opening(*s[:2])):
                    balls[i] = multi.land(s)
                moving.add(i)
                tails[i] = None
            wave += 1
            pairs = _candidates(balls,moving,DT-elapsed)
            continue
        remaining = DT-elapsed
        if remaining<=1.e-13:
            break
        dt = remaining
        for i in moving:
            dt = _horizon(balls[i],dt,pockets,advance is not _advance)
        def at(s,t):
            # Below a pocket lip the cloth solver would project the ball back
            # onto the bed even at t=0. Use the same rim path as _integrate so
            # bisection finds a physical contact instead of a zero-time loop.
            if pockets and s[2]<0:
                return _boundary(s,tick,'cue',None,pockets,weave,partial(advance,dt=t),t)[0]
            return advance(s,None,weave,dt=t)[0]
        forecasts = {k:at(balls[k],dt) for k in {i for pair in pairs for i in pair}}
        h = dt
        for i,j in pairs:
            t = multi.crossing(balls[i],balls[j],forecasts[i],forecasts[j],dt,at)
            if t is not None:
                h = min(h,t)
        if h<=0:
            return 'compound_contact'
        reason = _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,h,elapsed)
        if reason:
            return reason
        elapsed += h
        wave = 0
        if not _separate(balls,pairs):
            return 'compound_contact'
        pairs = _candidates(balls,moving,DT-elapsed)
    else:
        return 'compound_contact'
    for i in tuple(moving):
        if not any(balls[i][3:]):
            moving.remove(i)
    return None


def _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance=_advance):
    pairs = _candidates(balls,moving,DT)
    if not pairs:
        return _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,DT,0.)
    # Preserve the calibrated, isolated two-ball replay convention exactly.
    if len(balls)==2 and advance is _advance:
        i,j = pairs[0]
        a,b = balls[i],balls[j]
        if not _touching(a,b) and not _edge(a) and not _edge(b) and (
                not a[5] and not b[5] or not multi.closing(a,b)):
            return _integrate(balls,moving,tails,tick,banks,pots,pockets,weave,advance,DT,0.)
        if (not a[5] and not b[5] and abs(a[2]-b[2])<.002*RADIUS and
                math.dist(a[:3],b[:3])>multi.D+multi.SKIN and _touching(a,b)
                and not _crosses_edge(a,pockets) and not _crosses_edge(b,pockets)):
            first,second = _ball(a),_ball(b)
            hit = approach(second.p-first.p,first.v-second.v,first.b+second.b,a[2]-b[2],RADIUS)
            details = _contact(first,second,hit,e,dirty)
            balls[i],balls[j] = (tuple(map(float,c.snapshot())) for c in (first,second))
            tails[i] = tails[j] = None
            contacts.append(dict(tick=tick,time_ms=tick-1+hit.time/DT,balls=[i,j],
                                 moving_pair=bool(any(b[3:])),**details))
            moving.update((i,j))
            return None
    old = len(banks),len(contacts),len(pots)
    reason = _events(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance,pairs)
    if reason:
        del banks[old[0]:]
        del contacts[old[1]:]
        del pots[old[2]:]
    return reason
