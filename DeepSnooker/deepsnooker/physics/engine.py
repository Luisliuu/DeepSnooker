"""Headless trajectories, endpoints and shot summaries in SI units."""
import argparse
from dataclasses import dataclass, field
from functools import partial
import json
import math
from pathlib import Path

import numpy as np
from deepsnooker.physics import pocket
from deepsnooker.physics import middle as sp_middle
from deepsnooker.physics import schedule as sp_schedule
from deepsnooker.physics.clearance import resolve as cue_clearance
from deepsnooker.physics import multiball as multi

from deepsnooker.physics.cue import MAX_LAUNCH_SPEED, Ball, RADIUS, Trial, _contact, launch, cue_impact, endmass_for, CUE_PROFILES
from deepsnooker.physics.impact import ADVANCE, DT, E, JUMP, SLIDE, SPIN_DECAY, approach
from deepsnooker.physics.motion import G, SETTLE
from deepsnooker.physics.rails import LIMITS, reflect, near_pocket
from deepsnooker.physics.flight import _wave, Cloth, _free, _advance
from deepsnooker.physics.boundary import (
    _edge, supported_center, _crosses_edge, RAIL_HEIGHT, _air_boundary, _air_response,
    _boundary, _finish_boundary
)
from deepsnooker.physics.contacts import (
    _ball, _touching, _candidates, _integrate, _horizon, _separate, _events, _step_group, _fastpairs
)


@dataclass
class Trajectory(Trial):
    banks: list
    contacts: list
    pots: list
    strike: dict | None = None
    flight: dict | None = None
    outs: list = field(default_factory=list)
    clearance: dict | None = None

    def at(self, ms):
        """Interpolate recorded 1 ms states. Never extrapolate beyond a stop."""
        t = np.asarray(ms, dtype=float)
        if not np.isfinite(t).all() or (t < 0).any() or (t > len(self.path)-1).any():
            raise ValueError('采样时间超出已模拟区间。')
        i = t.astype(int)
        f = (t-i)[..., None, None]
        return (1-f)*self.path[i]+f*self.path[np.minimum(i+1,len(self.path)-1)]

    def station(self, distance_mm, heading_deg):
        """First forward crossing relative to a chosen axis, before cue contact."""
        if not math.isfinite(distance_mm) or distance_mm < 0 or not math.isfinite(heading_deg):
            raise ValueError('前进距离须非负，参考方位须有限。')
        a = math.radians(heading_deg)
        forward = np.array([math.cos(a),math.sin(a)])
        ticks = [b['tick'] for b in self.banks if b['ball']=='cue']
        ticks.extend(p['tick'] for p in self.pots+self.outs if p['ball']=='cue')
        ticks.extend(c['tick'] for c in self.contacts if 0 in c['balls'])
        p = self.path[:min(ticks,default=len(self.path)),0,:2]
        delta = (p-p[0])*1000
        along = delta @ forward
        crossings = np.flatnonzero(along>=distance_mm)
        if not len(crossings):
            return None
        i = int(crossings[0])
        t = 0. if not i else i-1+(distance_mm-along[i-1])/(along[i]-along[i-1])
        xyz = self.at(t)[0,:3]
        offset = (xyz[:2]-p[0]) @ [-forward[1],forward[0]]
        return dict(time_ms=float(t),xyz_m=xyz.tolist(),left_mm=float(offset*1000))


def _vec(v, n):
    out = tuple(map(float,v))
    if len(out) != n or not all(map(math.isfinite,out)):
        raise ValueError('请检查向量长度和数值。')
    return out


@dataclass
class EndState:
    """Endpoint-only result. A truncated trial has no final ball positions."""
    final: np.ndarray | None
    stop: str
    banks: list
    contacts: list
    pots: list
    strike: dict | None = None
    flight: dict | None = None
    outs: list = field(default_factory=list)
    clearance: dict | None = None


def named_flight(flight,ids):
    if not flight:
        return None
    return dict(flight,over=[dict(event,ball=ids[event['ball']]) for event in flight['over']])


def first_contacts(contacts,ids):
    """Direct strikes in the first cue impact, excluding induced later waves."""
    hits = [c for c in contacts if 0 in c['balls']]
    if not hits:
        return []
    first = hits[0]
    same = {j for c in hits if c['time_ms']==first['time_ms'] and
            c.get('wave',0)==first.get('wave',0) for j in c['balls'] if j}
    return [ids[i] for i in sorted(same)]


def _finish(balls,duration_ms,e,dirty,pockets,weave,advance,cloth,schedule):
    banks,contacts,pots = [],[],[]
    tails = [None]*len(balls)
    moving = {0}
    tick = 0
    while moving and tick < duration_ms:
        if cloth is not None:
            n = schedule(balls,moving,duration_ms-tick,cloth)
            if n > 1:
                for i in tuple(moving):
                    balls[i] = _free(balls[i],cloth=cloth,dt=n*DT)
                    if not any(balls[i][3:]):
                        moving.remove(i)
                tick += n
                continue
        tick += 1
        reason = _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance)
        if reason:
            return EndState(None,reason,banks,contacts,pots)
    if moving:
        return EndState(None,'timeout',banks,contacts,pots)
    stop = 'potted' if len(balls)==1 and pots else 'rest'
    return EndState(np.asarray(balls),stop,banks,contacts,pots)


def _report(result,initial,duration_ms):
    """First uninterrupted flight only. Identical diagnostics for both solvers."""
    result.outs = [b for b in result.banks if b.get('off_table')]
    if result.outs:
        result.banks = [b for b in result.banks if not b.get('off_table')]
    x,y,_,vx,vy,vz = initial[0][:6]
    if vz<=0:
        return result
    end = min([duration_ms]+[e['time_ms'] for e in result.contacts if 0 in e['balls']]
              +[e['time_ms'] for e in result.banks+result.pots+result.outs if e['ball']=='cue'])*DT
    landing = 2*vz/G
    stop = min(landing,end)
    peak = min(vz/G,stop)
    over = []
    speed2 = vx*vx+vy*vy
    for i,other in enumerate(initial[1:],1):
        if not speed2:
            break
        dx,dy = other[0]-x,other[1]-y
        t = (dx*vx+dy*vy)/speed2
        side2 = (dx*vy-dy*vx)**2/speed2
        if side2>=multi.D**2 or t<=0:
            continue
        # The entire projected overlap must end before any collision or landing.
        half_width = math.sqrt(multi.D**2-side2)
        height = t*(vz-.5*G*t)
        if t+half_width/math.sqrt(speed2)<=stop and height>half_width:
            over.append(dict(ball=i,time_ms=t/DT,height_mm=height*1000))
    result.flight = dict(peak_mm=peak*(vz-.5*G*peak)*1000,peak_ms=peak/DT,
                         end_ms=stop/DT,end_height_mm=max(0.,stop*(vz-.5*G*stop)*1000),
                         landing_ms=landing/DT if landing<=end else None,
                         over=sorted(over,key=lambda e:e['time_ms']))
    return result


def _dense_path(rows):
    """Keep all 1 ms samples. Stationary balls reuse the same tuple until moved."""
    if len(rows)<100 or len(rows[0])<4:
        return np.asarray(rows)
    if _fastpairs is not None:
        raw = _fastpairs.dense(rows)
        if raw is not NotImplemented:
            return np.frombuffer(raw,dtype=float).reshape(len(rows),len(rows[0]),9)
    path = np.empty((len(rows),len(rows[0]),9),dtype=float)
    for i,track in enumerate(zip(*rows)):
        first = track[0]
        if all(p is first for p in track):
            path[:,i,:] = first
        else:
            path[:,i,:] = np.asarray(track)
    return path


def propagate(cue, velocity, angular, *, red=None, targets=None, duration_ms=2500, e=E, dirty=5.,
              pockets=True, weave=False, cloth=None, endpoint=False, solver='hybrid'):
    """Pre-cloth SI launch vectors. endpoint=True returns EndState without a path."""
    schedule = sp_schedule.scheduler(solver)
    if pockets is not True and pockets is not False and pockets!='v3':
        raise ValueError('pockets 只接受 True、False 或 v3。')
    if cloth is not None and (weave or not isinstance(cloth,Cloth)):
        raise ValueError('cloth 只接受 Cloth 实例，且不能与回放横移同时启用。')
    advance = _advance if cloth is None else partial(_advance,cloth=cloth)
    p = _vec(cue,2)
    v = _vec(velocity,3)
    wx,wy,wz = _vec(angular,3)
    if (not isinstance(duration_ms,int) or not 1 <= duration_ms <= 30000 or
            not 0 <= e <= 1 or not 0 <= dirty <= 100 or not 0 < math.hypot(*v[:2]) <= MAX_LAUNCH_SPEED+1.e-9
            or abs(v[2]) > MAX_LAUNCH_SPEED or math.hypot(wx,wy,wz) > 1000):
        raise ValueError('请检查出杆速度、旋转、时长和碰撞参数。')
    white = _ball((*p,0.,*v,RADIUS*wy,-RADIUS*wx,RADIUS*wz))
    if v[2] < 0:
        white.rebound(-v[2])
    w = tuple(map(float,white.snapshot()))
    if targets is not None and red is not None:
        raise ValueError('red 与 targets 只能指定一项。')
    if targets is None:
        targets = [] if red is None else [red]
    balls = [w]
    for xy in targets:
        if len(balls) >= 22:
            raise ValueError('台上最多 22 颗球。')
        q = _vec(xy,2)
        if any(math.dist(q,s[:2]) < multi.D-multi.SKIN for s in balls):
            raise ValueError('起始球位重叠。')
        balls.append((*q,*(0.,)*7))
    if any(not supported_center(*s[:2],pockets) for s in balls):
        raise ValueError('起始球心超出台面有效区间。')
    initial = tuple(balls)
    if endpoint:
        result = _finish(balls,duration_ms,e,dirty,pockets,weave,advance,cloth,schedule)
        return _report(result,initial,duration_ms)
    path = [initial]
    banks,contacts,pots = [],[],[]
    stop = 'timeout'
    if len(balls)==1:
        tail = None
        for tick in range(1,duration_ms+1):
            if _edge(w):
                w,tail,event = _boundary(w,tick,'cue',tail,pockets,weave,advance)
                if w is None:
                    stop = event
                    break
                if event:
                    (pots if 'pocket' in event else banks).append(event)
            else:
                w,tail = advance(w,tail,weave)
            path.append((w,))
            if not any(w[3:]):
                stop = 'potted' if pots else 'rest'
                break
    else:
        tails = [None]*len(balls)
        moving = {0}
        for tick in range(1,duration_ms+1):
            reason = _step_group(balls,moving,tails,tick,banks,contacts,e,dirty,pockets,pots,weave,advance)
            if reason:
                stop = reason
                break
            path.append(tuple(balls))
            if not moving:
                stop = 'rest'
                break
    result = Trajectory(_dense_path(path),contacts[0] if contacts else None,stop,banks,contacts,pots)
    return _report(result,initial,len(path)-1)


def cue_response(drive, left_mm, up_mm, azimuth_deg, elevation_deg, *, deflection_deg=None,
                 extended_tip=False, cue_profile='auto',cloth=None,tip_crown_mm=0.):
    """Separate cue impulse, immediate cloth response and sliding curvature."""
    s,info = cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,deflection_deg=deflection_deg,
                        extended_tip=extended_tip,endmass_fraction=endmass_for(cue_profile,cloth),
                        tip_crown_mm=tip_crown_mm,half_squirt=cue_profile=='auto')
    deflection_deg = info['deflection_deg']
    v = s['velocity']
    b = RADIUS*s['angular'][[1,0,2]]*[1.,-1.,1.]
    ball = Ball(np.zeros(2),v[:2].copy(),b,vz=v[2])
    if v[2]<0:
        ball.rebound(-v[2])
    f = v[:2]/math.hypot(*v[:2])
    left = np.array([-f[1],f[0]])
    slip = ball.v-ball.b[:2]
    speed = math.hypot(*slip)
    sliding = speed>0 if cloth is not None else speed>=.01
    acc = -SLIDE*slip/speed if sliding and not ball.vz else np.zeros(2)
    change = math.degrees(math.atan2(ball.v@left,ball.v@f))
    # First sampled direction also includes slip accumulated during that millisecond.
    delta = _free(ball.snapshot(),cloth=cloth)[:2]
    first = deflection_deg+math.degrees(math.atan2(left@delta,f@delta))
    return dict(strike=info,velocity_m_s=v.tolist(),angular_rad_s=s['angular'].tolist(),
                cue_deflection_deg=deflection_deg,cloth_change_deg=change,
                first_ms_deg=first,after_cloth_m_s=[*ball.v,ball.vz],
                initial_lateral_accel_m_s2=float(acc@left))


def trace(cue=(0.,0.), drive=1.2, left_mm=0., up_mm=0., azimuth_deg=90.,
          elevation_deg=1.5, *, deflection_deg=None, extended_tip=False,cue_profile='auto',
          strict_clearance=False,target_names=None,tip_crown_mm=0.,**options):
    if options.get('targets') is not None:
        positions=options['targets']=list(options['targets'])
    else:
        positions=[] if options.get('red') is None else [options['red']]
    names=list(target_names) if target_names is not None else ['red' if i==0 else f'ball_{i+1}' for i in range(len(positions))]
    if len(names)!=len(positions) or len(set(names))!=len(names):
        raise ValueError('目标球标识须唯一，并与坐标一一对应。')
    limit=cue_clearance(cue,azimuth_deg,left_mm,up_mm,elevation_deg,strict_clearance,
                        obstacles=dict(zip(names,positions)),tip_crown_mm=tip_crown_mm)
    elevation_deg=limit['effective_deg']
    result=recorded_trace(cue,drive,left_mm,up_mm,azimuth_deg,elevation_deg,
                          deflection_deg=deflection_deg,extended_tip=extended_tip,
                          cue_profile=cue_profile,tip_crown_mm=tip_crown_mm,**options)
    result.clearance=limit
    return result


def recorded_trace(cue,drive,left_mm,up_mm,azimuth_deg,elevation_deg,*,deflection_deg=None,
                   extended_tip=False,cue_profile='auto',tip_crown_mm=0.,**options):
    """Lab calibration only. Preserve a measured impulse without re-planning its cue pose."""
    fraction = endmass_for(cue_profile,options.get('cloth'))
    vectors,info = cue_impact(drive,left_mm,up_mm,azimuth_deg,elevation_deg,
                              deflection_deg=deflection_deg,extended_tip=extended_tip,
                              endmass_fraction=fraction,tip_crown_mm=tip_crown_mm,half_squirt=cue_profile=='auto')
    result = propagate(cue,**vectors,**options)
    result.strike = info
    return result


def batch(settings):
    """Stream one result per mapping, bounding memory for large parameter sweeps."""
    for row in settings:
        yield trace(**row)


def main():
    parser = argparse.ArgumentParser(description='斯诺克轨迹后端，返回时间采样和碰库记录。')
    parser.add_argument('--cue',type=float,nargs=2,default=(.17,.956))
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--red',type=float,nargs=2)
    group.add_argument('--target',type=float,nargs=2,action='append',help='重复使用以增加目标球')
    parser.add_argument('--drive',type=float,default=1.25)
    parser.add_argument('--tip',type=float,nargs=2,default=(3.5,0.))
    parser.add_argument('--aim',type=float,default=93.75)
    parser.add_argument('--elevation',type=float,default=17.5)
    parser.add_argument('--strict-clearance',action='store_true',help='仰角不足时拒绝执行')
    parser.add_argument('--deflection',type=float,help='手动偏角会覆盖球杆模型')
    parser.add_argument('--cue-profile',choices=CUE_PROFILES,default='auto')
    parser.add_argument('--ms',type=int,default=2500)
    parser.add_argument('--at',type=float,nargs='+',default=[])
    parser.add_argument('--distance-mm',type=float,nargs='+',default=[])
    parser.add_argument('--csv',type=Path)
    parser.add_argument('--weave',action='store_true',help='启用按台面坐标标定的滚动横移')
    args = parser.parse_args()
    try:
        r = trace(args.cue,args.drive,*args.tip,args.aim,args.elevation,red=args.red,
                  targets=args.target,deflection_deg=args.deflection,duration_ms=args.ms,weave=args.weave,
                  cue_profile=args.cue_profile,extended_tip=True,strict_clearance=args.strict_clearance)
        cue = cue_response(args.drive,*args.tip,args.aim,r.clearance['effective_deg'],deflection_deg=args.deflection,
                           cue_profile=args.cue_profile,extended_tip=True)
        stations = [dict(distance_mm=d,station=r.station(d,cue['strike']['heading_deg']))
                    for d in args.distance_mm]
        samples = [dict(ms=t,xyz_m=r.at(t)[:,:3].tolist() if t<=len(r.path)-1 else None)
                   for t in args.at if math.isfinite(t)]
        if len(samples) != len(args.at):
            raise ValueError('采样时间必须为有限数。')
        if args.csv:
            args.csv.parent.mkdir(parents=True,exist_ok=True)
            r.save(args.csv)
    except (ValueError,OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(dict(stop=r.stop,ms=len(r.path)-1,contacts=r.contacts,banks=r.banks,pots=r.pots,outs=r.outs,flight=r.flight,
                          launch=cue,clearance=r.clearance,samples=samples,stations=stations),ensure_ascii=False,indent=2))


if __name__ == '__main__':
    main()
