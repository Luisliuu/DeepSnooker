"""Equal solid spheres. SI units, velocities in the lab's (v, Rwy, -Rwx, Rwz) convention."""
from math import atan2, copysign, degrees, dist, hypot, sqrt

import numpy as np

from deepsnooker.physics.friction import ball_friction_candidate
from deepsnooker.physics.impact import E, JUMP, SLIDE, SPIN_DECAY
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.motion import G

D = 2*RADIUS
SKIN = 1.e-9            # simultaneous only within a nanometre at one instant
SPEED_EPS = 1.e-8
SETTLING = .002    # m/s, about one millisecond of sliding deceleration
MAX_WAVES = 96


def bed_time(z, vz):
    """Positive ballistic root, including an immediate downwards strike."""
    if z <= 0:
        return 2*vz/G if vz > 0 else 0.
    speed = sqrt(vz*vz+2*G*z)
    return 2*z/(speed-vz) if vz < 0 else (speed+vz)/G


def land(s):
    """Rebound once. Apply impact friction only above the calibrated bounce threshold."""
    x,y,_,vx,vy,vz,bx,by,w = s
    if -vz < JUMP:
        return x,y,0.,vx,vy,0.,bx,by,w
    dt = -vz/G
    dx,dy = vx-bx,vy-by
    scale = min(2/7, SLIDE*dt/max(hypot(dx,dy),1.e-30))
    w = copysign(max(0.,abs(w)-SPIN_DECAY*dt),w)
    return x,y,0.,vx-scale*dx,vy-scale*dy,-.55*vz,bx+2.5*scale*dx,by+2.5*scale*dy,w


def flight(s, dt, cloth):
    """Exact sub-frame arcs down to the last low-energy landing, then cloth only."""
    while s[2] > 0 or s[5]:
        x,y,z,vx,vy,vz,bx,by,w = s
        t = bed_time(z,vz)
        h = min(t,dt)
        s = (x+h*vx,y+h*vy,max(0.,z+h*(vz-.5*G*h)),vx,vy,vz-G*h,bx,by,w)
        if t > dt:
            return s
        s = land(s)
        dt -= t
    return cloth.advance(s[0],s[1],s[3],s[4],*s[6:],dt)


def normal(a,b):
    d = dist(a[:3],b[:3])
    return tuple((b[k]-a[k])/d for k in range(3))


def dot(a,b):
    return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]


def relative(a,b,n):
    # Contact velocity on i minus that on j. The spin term is (wi+wj) x n.
    dx,dy,dz = a[3]-b[3],a[4]-b[4],a[5]-b[5]
    bx,by,w = a[6]+b[6],a[7]+b[7],a[8]+b[8]
    x,y,z = n
    vn = dx*x+dy*y+dz*z
    return vn,(dx+bx*z-w*y-vn*x,dy+w*x+by*z-vn*y,dz-by*y-bx*x-vn*z)


def closing(a,b):
    return sum((b[k]-a[k])*(a[k+3]-b[k+3]) for k in range(3)) > D*SPEED_EPS


def _push(a,b,n,j):
    x,y,z = n
    dx,dy,dz = j
    # Same torque about the two centres. I = 2 m R^2 / 5.
    tx,ty,tz = 2.5*(x*dz-z*dx),2.5*(y*dz-z*dy),2.5*(y*dx-x*dy)
    for s,sign in ((a,-1),(b,1)):
        s[3] += sign*dx
        s[4] += sign*dy
        s[5] += sign*dz
        s[6] += tx
        s[7] += ty
        s[8] += tz


def support_network(balls, active):
    """Extend only resting contacts, so a fast impulse still propagates through a chain."""
    ids = {k for i,j in active if relative(balls[i],balls[j],normal(balls[i],balls[j]))[0]<=SETTLING
           for k in (i,j)}
    if not ids:
        return active
    known = {frozenset(ij) for ij in active}
    todo = list(ids)
    while todo:
        i = todo.pop()
        a = balls[i]
        for j,b in enumerate(balls):
            if i==j or b[2]<=-RADIUS or dist(a[:3],b[:3])>D+SKIN:
                continue
            key = frozenset((i,j))
            if key in known or abs(relative(a,b,normal(a,b))[0])>SETTLING:
                continue
            known.add(key)
            active.append((i,j))
            if j not in ids:
                ids.add(j)
                todo.append(j)
    return active


def _islands(edges):
    pending = list(edges)
    while pending:
        group = [pending.pop()]
        ids = set(group[0])
        while True:
            rest = []
            for edge in pending:
                if ids.intersection(edge):
                    ids.update(edge)
                    group.append(edge)
                else:
                    rest.append(edge)
            if len(pending)==len(rest):
                break
            pending = rest
        yield ids,group


def _solve(before, ids, edges, e, dirty):
    # Geometric order makes the sweep independent of the numbering of red balls.
    states = {i:list(before[i]) for i in ids}
    edges.sort(key=lambda ij: sorted(before[i][:3] for i in ij))
    constraints = []
    for i,j in edges:
        a,b = before[i],before[j]
        n = normal(a,b)
        vn,slip = relative(a,b,n)
        # Retain the measured translational weighting of the horizontal slip.
        sx,sy,sz = slip
        speed = hypot(sx+(E-1)*(a[3]-b[3]-vn*n[0]),sy+(E-1)*(a[4]-b[4]-vn*n[1]),sz)
        mu = ball_friction_candidate(speed,mean_dirty_percent=dirty)
        constraints.append((i,j,n,e*vn if vn>SETTLING else 0.,mu))
    impulses = [(0.,(0.,0.,0.)) for _ in edges]
    if len(edges)>=6:
        # Long resting chains converge slowly from zero. Warm-start with the
        # least-squares normal solution, then enforce one-sided frictional contact.
        J = np.zeros((len(edges),3*len(before)))
        rhs = np.zeros(len(edges))
        for k,(i,j,n,target,_) in enumerate(constraints):
            J[k,3*i:3*i+3] = n
            J[k,3*j:3*j+3] = tuple(-x for x in n)
            rhs[k] = relative(before[i],before[j],n)[0]+target
        guess = np.linalg.lstsq(J@J.T,rhs,rcond=1.e-10)[0]
        for k,(i,j,n,_,_) in enumerate(constraints):
            p = max(0.,float(guess[k]))
            impulses[k] = p,(0.,0.,0.)
            _push(states[i],states[j],n,tuple(p*x for x in n))
    for sweep in range(min(2400,max(256,len(edges)**2*5))):
        change = 0.
        for k in (range(len(edges)) if sweep%2==0 else reversed(range(len(edges)))):
            i,j,n,target,mu = constraints[k]
            a,b = states[i],states[j]
            vn,slip = relative(a,b,n)
            old,t = impulses[k]
            # Accumulate and project. Restitution uses the original speed only once.
            p = max(0.,old+.5*(vn+target))
            f = tuple(t[m]+slip[m]/7 for m in range(3))
            bound = mu*p*2/(1+E)
            factor = min(1.,bound/max(hypot(*f),1.e-30))
            f = tuple(u*factor for u in f)
            delta = tuple((p-old)*n[m]+f[m]-t[m] for m in range(3))
            _push(a,b,n,delta)
            impulses[k] = p,f
            change = max(change,hypot(*delta))
        if change < 1.e-11 or len(edges)==1:
            break
    else:
        return None
    # An overconstrained frictional restitution target can inject energy. Retry
    # only this island inelastically, never scale unrelated balls or momentum.
    def energy(s):
        return sum(x*x for x in s[3:6])+.4*sum(x*x for x in s[6:])
    if sum(energy(states[i])-energy(before[i]) for i in ids)>1.e-11:
        return _solve(before,ids,edges,0.,dirty) if e else None
    return states,constraints,impulses,sweep+1


def impact(balls, edges, e, dirty, tick, time_ms, wave):
    """Resolve all currently closing edges. Neighbours at rest activate on the next wave."""
    records = []
    for ids,group in _islands(edges):
        result = _solve(balls,ids,group,e,dirty)
        if result is None:
            return None
        states,constraints,impulses,iterations = result
        for (i,j,n,_,mu),(p,f) in zip(constraints,impulses):
            if p<=0:
                continue
            a,b = balls[i],balls[j]
            dx,dy = a[3]-b[3],a[4]-b[4]
            records.append(dict(tick=tick,time_ms=time_ms,balls=[i,j],moving_pair=bool(any(b[3:])),
                point_m=list(a[:2]),normal=list(n[:2]),normal_3d=list(n),
                incoming_m_s=[dx,dy],cue_m_s=states[i][3:5],red_m_s=states[j][3:5],
                cut_deg=degrees(atan2(n[0]*dy-n[1]*dx,n[0]*dx+n[1]*dy)),
                throw_deg=degrees(atan2(n[0]*f[1]-n[1]*f[0],p)),mu=mu,
                capped=hypot(*f)<mu*p*2/(1+E),normal_impulse_m_s=p,tangent_impulse_m_s=list(f),
                heights_m=[a[2],b[2]],wave=wave,island_size=len(ids),iterations=iterations,
                support=relative(a,b,n)[0]<=SETTLING))
        for i,s in states.items():
            balls[i] = tuple(s)
    return records


def crossing(a,b,u,v,dt,at):
    """Earliest contact within a smooth segment. Refine a swept chord against actual motion."""
    r = [b[k]-a[k] for k in range(3)]
    gap = dot(r,r)-D*D
    if gap <= 2*D*SKIN and closing(a,b):
        return 0.
    d = [(u[k]-v[k])+r[k] for k in range(3)]
    approach = dot(r,d)
    if approach<=0 or dot(d,d)==0:
        return None
    f = min(1.,approach/dot(d,d))
    hi = f*dt
    if dist(u[:3],v[:3])<=D:
        hi = dt
    elif f==1 or dist(at(a,hi)[:3],at(b,hi)[:3])>D:
        return None
    # At a tangent with zero normal speed friction may close the gap later.
    if gap<=2*D*SKIN:
        return hi
    lo = 0.
    for _ in range(30):
        mid = (lo+hi)*.5
        if dist(at(a,mid)[:3],at(b,mid)[:3])>D:
            lo = mid
        else:
            hi = mid
    return hi
