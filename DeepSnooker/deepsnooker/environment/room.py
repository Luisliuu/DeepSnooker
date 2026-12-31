"""DeepSnooker local room. One Room per independent training environment."""
from copy import deepcopy
from dataclasses import asdict, replace
import math
import random

import numpy as np

from deepsnooker.ai.planning import policy as sp_policy
from deepsnooker.physics import clearance as sp_clearance
from deepsnooker.physics import pocket

from deepsnooker.common.geometry import L, COLORS, segment_dist
from deepsnooker.physics.engine import Cloth, trace, supported_center, first_contacts, named_flight
from deepsnooker.rules import referee as sp_rules
from deepsnooker.rules.referee import D, CX, CY, SPOTS, VALUES, check_balls, legal, next_on, rules
from deepsnooker.physics.schedule import scheduler
from deepsnooker.physics.cue import RADIUS, ROOM_TIP_MM, MAX_DRIVE, MAX_ELEVATION, launch, endmass_for
from deepsnooker.ai.planning import player as sp_player
from deepsnooker.ai.routes import bearing, routes, aim_at, escape_strokes
from deepsnooker.common.stroke import POCKET, Stroke, CrownedStroke, Player
from deepsnooker.ai.planning import practice
from deepsnooker.environment.presets import PRESETS, PRACTICE_SHOTS, preset

CLOTHS = {'standard': Cloth(), 'fast': Cloth(.10), 'replay': None}
FAIL = {'compound_contact':'复合碰撞求解未收敛，请微调方向或力度',
        'airborne_contact':'球在离台时发生碰撞，请降低仰角或力度',
        'timeout':'30 秒内未停稳，请减小力度'}


def action(data):
    if not isinstance(data,dict) or not {'drive','azimuth_deg'} <= data.keys():
        raise ValueError('请指定 drive 和 azimuth_deg。')
    cls = CrownedStroke if 'tip_crown_mm' in data else Stroke
    if not data.keys() <= cls.__dataclass_fields__.keys() or any(
            (type(x) not in (float,int) or not math.isfinite(x)) for key,x in data.items()
            if not (key=='deflection_deg' and x is None)):
        raise ValueError('未知或无效的出杆参数。')
    return cls(**{**data,'azimuth_deg':data['azimuth_deg']%360})


def clearance(s, shot):
    x,y=s['balls']['cue']
    return sp_clearance.clearance((x-CX,y-CY),shot.azimuth_deg,shot.left_mm,shot.up_mm,shot.elevation_deg,
                                  tip_crown_mm=getattr(shot,'tip_crown_mm',0.),
                                  obstacles={k:(u-CX,v-CY) for k,(u,v) in s['balls'].items() if k!='cue'})


def _impact_motion(event):
    """In-plane approach speeds in the local contact frame, including curved jaws."""
    vx, vy = event['incoming_m_s']
    nx, ny = event['normal']
    return dict(normal_m_s=round(abs(nx*vx+ny*vy), 6),
                tangent_m_s=round(abs(nx*vy-ny*vx), 6))


def _pocket_motion(path, event):
    """Measure the final approach before the pocket back removes horizontal speed."""
    end = event['ms']
    start = end
    while start > 0 and path[start, 2] < 0:
        start -= 1
    x, y, _, vx, vy = path[start, :5]
    speed = math.hypot(vx, vy)
    # Perpendicular miss at the nominal mouth, in table-centred coordinates.
    dx = math.copysign(CX, x) - x
    dy = (0. if event['pocket'].endswith('M') else math.copysign(CY, y)) - y
    miss = abs(dx*vy-dy*vx)/speed if speed else math.hypot(dx, dy)
    result = dict(entry_m_s=round(speed, 6), mouth_offset_mm=round(float(miss)*1000, 2))
    for tick in range(start, end):
        if pocket.escaped(*path[tick, :2]):
            result['back_ms'] = tick
            break
    return result


def _trace(s,shot,ids,frames,strict_clearance):
    xy = [(s['balls'][k][0]-CX,s['balls'][k][1]-CY) for k in ids]
    return trace(cue=xy[0], strict_clearance=strict_clearance, targets=xy[1:], target_names=ids[1:], **asdict(shot), cloth=CLOTHS[s['cloth']],
              cue_profile=s['cue_profile'],solver=s.get('solver','hybrid'),weave=s['cloth']=='replay', duration_ms=30000, endpoint=not frames, extended_tip=True)


def calculate(s, shot, *, frames=False, strict_clearance=False):
    if s['done']:
        raise ValueError('本局已结束，请重新开局。')
    s = sp_rules.prepare_stroke(s,shot.azimuth_deg)
    ids = list(s['balls'])
    t = _trace(s,shot,ids,frames,strict_clearance)
    if t.stop not in ('rest','potted'):
        raise ValueError(FAIL.get(t.stop,'当前接触超出模型范围。'))
    labels = dict(zip(['cue','red']+[f'ball_{j}' for j in range(2,len(ids))],ids))
    pots = {labels[p['ball']]:POCKET[p['pocket']] for p in t.pots}
    events = [dict(ms=e['tick'],time_ms=e['time_ms'],kind='pot',ball=labels[e['ball']],
                   pocket=POCKET[e['pocket']]) for e in t.pots]
    # Keep stored Python replays unchanged. In the browser, sampled positions
    # alone lose the approach angle if several contacts fall between frames.
    browser = frames in ('room','studio')
    if browser:
        for event in events:
            event.update(_pocket_motion(t.path[:, ids.index(event['ball'])], event))
    for e in t.banks:
        rail = dict(ms=e['tick'],time_ms=e['time_ms'],kind='rail',ball=labels[e['ball']])
        if browser:
            rail.update(_impact_motion(e), surface=e['surface'])
        events.append(rail)
    off_table = [labels[e['ball']] for e in t.outs]
    events += [dict(ms=e['tick'],time_ms=e['time_ms'],kind='out',ball=labels[e['ball']])
               for e in t.outs]
    flight = named_flight(t.flight,ids)
    hits = first_contacts(t.contacts,ids)
    first = hits[0] if hits else None
    # A continuing compression is a constraint, not another audible strike.
    supported = {}
    for c in t.contacts:
        pair = tuple(sorted(c['balls']))
        previous = supported.get(pair,-1)
        supported[pair] = c['tick']
        if c.get('support') and previous>=c['tick']-1:
            continue
        hit = dict(ms=c['tick'],time_ms=c['time_ms'],kind='contact',
                   balls=[ids[j] for j in c['balls']],wave=c.get('wave',0),
                   support=c.get('support',False))
        if browser:
            hit.update(_impact_motion(c))
            if 'normal_impulse_m_s' in c:
                hit['normal_impulse_m_s'] = round(c['normal_impulse_m_s'], 6)
        events.append(hit)
    events.sort(key=lambda e:e['time_ms'])
    end = t.path[-1] if frames else t.final
    final = {k:[float(p[0]+CX),float(p[1]+CY)] for k,p in zip(ids,end) if k not in pots and k not in off_table}
    touching = sp_rules.touching(s)
    pushed = bool(touching and any(0 in c['balls'] and c['time_ms']<=.001 and
                                 any(ids[j] in touching for j in c['balls']) for c in t.contacts))
    actual=replace(shot,elevation_deg=t.clearance['effective_deg'])
    def unblocked_hit():
        # Exceptional, enclosed lies only. Keep the actual cue elevation,
        # power, spin and cushions, with just the obstructing balls removed.
        targets = ['cue']+[k for k in ids[1:] if legal(k,s['nomination'] or s['on'])]
        try:
            probe = _trace(s,actual,targets,False,False)
        except ValueError:
            return False
        return bool(first_contacts(probe.contacts,targets))

    after,score = rules(s,final,first,pots,hits=hits,over=flight and flight['over'],
                        off_table=off_table,pushed=pushed,unblocked_hit=unblocked_hit)
    out = dict(action=asdict(actual),clearance=t.clearance,strike=t.strike,pots=pots,off_table=off_table,flight=flight,
               first=first,first_contacts=hits,events=events,stop=t.stop,
               done=after['done'],state=after,**score)
    if frames:
        # Measured along the original aim, before any contact or cushion.
        station = t.station(550.,shot.azimuth_deg)
        out['left_at_550_mm'] = station['left_mm'] if station else None
        duration = len(t.path)-1
        ticks = {*range(0,duration,16),duration,*(e['ms'] for e in events)}
        if flight and flight['peak_mm']>=1:
            ticks.update(range(0,min(duration,math.ceil(flight['end_ms'])),4))
            ticks.update(round(ms) for ms in (flight['peak_ms'],flight['end_ms']))
        ticks = sorted(ticks)
        paths = {}
        for i,k in enumerate(ids):
            p = t.path[ticks,i,:3]
            if i and np.all(p==p[0]):
                continue
            if k in off_table:
                # Never interpolate towards the engine's removed-ball sentinel.
                exit_event = next(e for e in t.outs if labels[e['ball']]==k)
                p[ticks.index(exit_event['tick']):,2] = exit_event['height_m']
            paths[k] = np.round(p+[CX,CY,0],6).tolist()
        out.update(duration=duration,ticks=ticks,paths=paths,start=s['balls'])
        # Include the speed in browser responses without changing recorded Python replays.
        if browser:
            out['initial_speed_m_s'] = round(math.hypot(*t.path[0,0,3:6]),6)
        if frames=='room':
            # Flat clients need only the scalar slip at the contact patch,
            # not three angular velocity channels for rendering the balls.
            out['slip_m_s'] = {}
            for i, k in enumerate(ids):
                if k in paths:
                    v = t.path[ticks,i,3:5]-t.path[ticks,i,6:8]
                    slip = np.hypot(v[:,0], v[:,1])
                    if np.any(slip>.085):
                        out['slip_m_s'][k] = np.round(slip,4).tolist()
        if frames=='studio':
            # R*wy, -R*wx, R*wz in the solver. Preserve rotation even on a stationary centre.
            out['cue_velocity'] = np.round(t.path[ticks,0,3:6],6).tolist()
            out['omega'] = {
                k:np.round(t.path[ticks,i,6:9][:,[1,0,2]]*[-1.,1.,1.]/RADIUS,5).tolist()
                for i,k in enumerate(ids) if np.any(t.path[:,i,6:9])
            }
    return out


def choose(s, budget=14, *, alternatives=None):
    """Run the practice planner with the same simulator used for live play."""
    return practice.choose(s, budget, alternatives=alternatives, simulate=calculate,
                           practice_shots=PRACTICE_SHOTS)


class UnsupportedStroke(ValueError):
    """Expose the sampled action for reproducing a trial without committing it."""
    def __init__(self, error, intended, actual):
        super().__init__(str(error))
        self.intended = asdict(intended)
        self.actual = asdict(actual)


class Room:
    """Pure Python environment. Changing actions commit only on successful simulation."""
    def __init__(self, name='practice', *, mode='practice', cloth='standard', seed=42, cue_profile='auto',solver='hybrid',cpu=None,level='standard'):
        scheduler(solver)
        self._solver = solver
        self._rng = random.Random(seed)
        self._lots = random.Random(str(seed)+"/black")
        self.version = 0
        self._past, self._future = [], []
        self._state = None
        self.reset(name,mode=mode,cloth=cloth,cue_profile=cue_profile,cpu=cpu,level=level)

    def observe(self):
        demo = PRACTICE_SHOTS.get(self._state['preset']) if not self._state['shots'] else None
        s = deepcopy(self._state)
        if s.get('pending'):
            sp_rules.upgrade_pending(s)
        return dict(**s,version=self.version,
                    touching=sp_rules.touching(self._state),tip_radius_mm=ROOM_TIP_MM,
                    remaining=sp_rules.remaining(s) if s['mode']=='match' else None,
                    table_points=sp_rules.remaining(s,include_turn=False) if s['mode']=='match' else None,
                    chase_points=sp_rules.chase_points(s)[1] if s['mode']=='match' else None,
                    max_drive=MAX_DRIVE,max_elevation_deg=MAX_ELEVATION,
                    practice_shot=asdict(demo) if demo else None,can_undo=bool(self._past),
                    can_redo=bool(self._future))

    def _commit(self,new):
        if self._state:
            self._past = (self._past+[self._state])[-100:]
        self._future.clear()
        self._state = new
        self.version += 1
        return self.observe()

    def reset(self,name='practice', *, balls=None, mode=None, cloth=None, on=None, cue_profile=None,
              cpu=None, level='standard'):
        previous = self._state or {}
        if mode is None:
            mode = previous.get('mode','practice')
        if cloth is None:
            cloth = previous.get('cloth','standard')
        if mode not in ('match','practice') or cloth not in CLOTHS:
            raise ValueError('未知球局模式或台呢。')
        if cpu is not None and (type(cpu) is not int or cpu not in (0,1) or mode!='match'):
            raise ValueError('人机对战需要计分模式和有效的 AI 座位。')
        if not isinstance(level,str) or level not in sp_player.LEVELS:
            raise ValueError('未知的球手等级。')
        if cue_profile is None:
            cue_profile = previous.get('cue_profile','auto')
        endmass_for(cue_profile,CLOTHS[cloth])
        layout = check_balls(preset(name) if balls is None else balls)
        if mode=='match':
            if len(layout)<2:
                raise ValueError('计分对局至少需要一颗目标球。')
            on = on or next_on(layout)
            if on not in ('color','red',*COLORS) or not any(legal(k,on) for k in layout):
                raise ValueError('台上没有对应的应击球。')
        else:
            on = 'any'
        return self._commit(dict(balls=layout,mode=mode,cpu=cpu,level=level,cloth=cloth,cue_profile=cue_profile,solver=self._solver,
                                 preset=name if balls is None else 'custom',
                                 setup=deepcopy(layout) if balls is not None else None,initial_on=on,
                                 scores=[0,0],turn=0,shots=0,break_score=0,best=0,on=on,done=False,
                                 **sp_rules.initial(mode=='match' and balls is None and name=='rack')))

    def decide(self,decision,*,ball=None,position=None,value=None):
        return self._commit(sp_rules.decide(self._state,decision,ball=ball,position=position,value=value))

    def concede(self, player, *, disconnected=False):
        return self._commit(sp_rules.concede(self._state, player, disconnected=disconnected))

    def expire_clock(self):
        result = sp_rules.expire_clock(self._state)
        if result['tie_choice']:
            result['turn'] = self._lots.randrange(2)
        return self._commit(result)

    def set_level(self,level):
        if not isinstance(level,str) or level not in sp_player.LEVELS:
            raise ValueError('未知的球手等级。')
        return self._commit(dict(self._state,level=level))

    def set_cloth(self,cloth,*,cue_profile=None):
        if cloth not in CLOTHS:
            raise ValueError('未知台呢。')
        if cue_profile is None:
            cue_profile = self._state['cue_profile']
        endmass_for(cue_profile,CLOTHS[cloth])
        return self._commit({**self._state,'cloth':cloth,'cue_profile':cue_profile})

    def undo(self,redo=False):
        source,dest = (self._future,self._past) if redo else (self._past,self._future)
        if not source:
            raise ValueError('无可恢复的操作。')
        dest.append(self._state)
        self._state = source.pop()
        self.version += 1
        return self.observe()

    def clearance(self,values):
        return clearance(self._state,action(dict({'drive':1.},**values)))

    def preview(self,values, *, frames=False, strict_clearance=False):
        return calculate(self._state, action(values), frames=frames, strict_clearance=strict_clearance)

    def evaluate(self,actions,*,noise=1.,samples=16,seed=8021,zone=None):
        """Compare planned strokes under common errors without committing a move."""
        if self._state['done']:
            raise ValueError('本局已结束。')
        strokes = [action(values) for values in actions]
        for shot in strokes:
            launch(**asdict(shot),extended_tip=True)
        def opportunity(state):
            future = routes(state)
            return 1/(1+future[0]['cost']) if future else 0.
        return sp_policy.evaluate(strokes,lambda shot:calculate(self._state,shot),opportunity,
                                  noise=noise,samples=samples,seed=seed,zone=zone)

    def suggest(self,*,noise=0.,samples=8,seed=8021):
        """Use the exact planner for noiseless shots and scripted exercises."""
        sp_policy.check_budget(noise,samples,seed)
        direct = []
        base = choose(self._state,alternatives=direct)
        if not noise or not samples or not direct:
            return base
        # Reserve room for both different routes and different cue actions.
        plans = [base]
        plans.extend([p for p in direct if p!=base][:2])
        for shot in sp_policy.variations(action(base['action'])):
            try:
                trial = calculate(self._state,shot)
            except ValueError:
                continue
            if (not trial['foul'] and trial['first']==base['target'] and
                    trial['pots'].get(base['target'])==base['pocket']):
                plans.append(dict(base,action=trial['action']))
                if len(plans)>=6:
                    break
        draw_seed = seed+self._state['shots']
        reports = self.evaluate([p['action'] for p in plans],noise=noise,samples=samples,seed=draw_seed)
        index = sp_policy.select(reports)
        return dict(plans[index],evaluation=reports[index],candidates=len(plans),
                    planning_seed=draw_seed,baseline=reports[0])

    def tactics(self,*,level=None,seed=8021):
        level = self._state['level'] if level is None else level
        cache = getattr(self, '_plan_cache', None)
        if cache is None or type(level) is not str or type(seed) is not int:
            return sp_player.plan(self._state,calculate,level=level,seed=seed)
        # Built-in state only. Preserve order, full float precision, elections
        # and scores. Never reuse a physical shot or an execution RNG draw.
        key = repr((self._state,level,seed))
        if key in cache:
            cache.move_to_end(key)
            return deepcopy(cache[key])
        result = sp_player.plan(self._state,calculate,level=level,seed=seed)
        if len(key)<=32768:
            cache[key] = deepcopy(result)
            if len(cache)>64:
                cache.popitem(last=False)
        return result

    def player_step(self,*,frames=False,level=None,seed=8021):
        # Validate the entire election + shot against one lie and publish it once.
        plan = self.tactics(level=level,seed=seed)
        prepared = self._state
        for command in plan['decisions']:
            prepared = sp_rules.decide(prepared,**command)
        if plan['action'] is None:
            return dict(plan=plan,player=plan['player'],action=None,state=self._commit(prepared),
                        done=prepared['done'],reward=0)
        if prepared['turn']!=plan['player'] or prepared['pending'] or prepared['tie_choice']:
            raise ValueError('裁判决定与当前出杆方不一致。')
        shot = self._strike(prepared,plan['action'],frames,plan['noise'],tactical=True)
        return dict(shot,plan=plan)

    def step(self,values, *, frames=False, noise=0.,strict_clearance=False):
        return self._strike(self._state,values,frames,noise,strict_clearance=strict_clearance)

    def _strike(self,prepared,values,frames,noise,*,tactical=False,strict_clearance=False):
        if type(noise) not in (int,float) or not 0<=noise<=5:
            raise ValueError('出杆波动倍数须在 0 至 5 之间。')
        intended = shot = action(values)
        # An execution error must never change the intended ball.
        prepared = sp_rules.prepare_stroke(prepared,intended.azimuth_deg)
        if noise:
            launch(**asdict(intended),extended_tip=True)
            delta = [self._rng.gauss(0,noise) for _ in range(5)]
            shot = sp_player.execution(shot,delta) if tactical else Player().draw(shot,delta)
        try:
            result = calculate(prepared,shot,frames=frames,strict_clearance=strict_clearance)
        except ValueError as exc:
            raise UnsupportedStroke(exc,intended,shot) from exc
        return self._commit_shot(result)

    def _commit_shot(self,result):
        """Publish an already validated shot, including a possible tie decision."""
        if result['state']['tie_choice']:
            result['state']['turn'] = self._lots.randrange(2)
        result['state'] = self._commit(result['state'])
        return result

    def ai_step(self,*,samples=8,seed=8021,**options):
        plan = self.suggest(noise=options.get('noise',0.),samples=samples,seed=seed)
        return dict(**self.step(plan['action'],**options),plan=plan)
