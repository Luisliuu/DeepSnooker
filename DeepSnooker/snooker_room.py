"""DeepSnooker local room. One Room per independent training environment."""
from copy import deepcopy
from dataclasses import asdict, replace
import math
import random

import numpy as np

import sp_policy
import sp_clearance

from geometry import L, COLORS, segment_dist
from sp_engine import Cloth, trace, supported_center, first_contacts, named_flight
import sp_rules
from sp_rules import D, CX, CY, SPOTS, VALUES, check_balls, legal, next_on, rules
from sp_schedule import scheduler
from sp_lab import ROOM_TIP_MM, MAX_DRIVE, MAX_ELEVATION, launch, endmass_for
import sp_player
from sp_player import bearing, routes, aim_at, escape_strokes
from sp_spread import POCKET, Stroke, Player

PRESETS = {'practice':'自由练习', 'line':'红球排阵', 'rack':'标准球局','freeball':'自由球练习','pack':'炸球练习',
           'cut':'中袋练习', 'draw':'低杆练习', 'spin':'加塞练习', 'masse':'扎杆练习',
           'jump':'跳球练习', 'rail':'贴库练习', 'bridge':'越球架杆', 'solo':'只留母球'}
PRACTICE_SHOTS = {
    'bridge': Stroke(1.45,90.,up_mm=-4.),
    'rail': Stroke(1.22,0.,up_mm=-5.),
    'masse': Stroke(5.,90.,left_mm=6.,up_mm=-11.,elevation_deg=80.),
    'jump': Stroke(4.,90.,elevation_deg=50.),
}
CLOTHS = {'standard': Cloth(), 'fast': Cloth(.10), 'replay': None}
FAIL = {'compound_contact':'复合碰撞求解未收敛，请微调方向或力度',
        'airborne_contact':'球在离台时发生碰撞，请降低仰角或力度',
        'timeout':'30 秒内未停稳，请减小力度'}


def preset(name):
    if name not in PRESETS:
        raise ValueError('未知球形。')
    balls = {'cue':[CX-.18, .58], **deepcopy(SPOTS)}
    if name == 'practice':
        balls['cue'] = [.615, 1.09]
        positions = [(1.17,1.795), (.55,2.10), (1.26,2.33), (.72,2.52), (1.01,2.78),
                     (.65,2.92), (1.21,3.06), (.37,2.74), (1.48,2.64), (.44,1.56)]
    elif name == 'freeball':
        # A weak opening stroke leaves the red hidden behind the blue.
        balls['cue'] = [.44,CY]
        positions = [(1.46,CY+.064)]
    elif name == 'line':
        balls['cue'] = [1.24, 2.96]
        positions = [(CX,CY+.11*i) for i in (-4,-3,-2,-1,1,2,3,4,5,6,7,9,10,11,12)]
    elif name in ('rack','pack'):
        # The practice triangle is tangent. The full rack has a slight loose fit.
        spacing = D + (.0001 if name=='rack' else 0.)
        apex = .75*L+.061
        if name=='pack':
            balls = {'cue':[CX,CY-.35]}
            apex = CY+.2
        positions = [(CX+spacing*(col-row/2),apex+spacing*math.sqrt(.75)*row)
                     for row in range(5) for col in range(row+1)]
    elif name == 'masse':
        return {'cue':[CX+.12,CY-.4], 'blue':[CX-.08,CY-.335], 'red1':[CX-.28,CY-.27]}
    elif name == 'jump':
        return {'cue':[CX,CY-1.12], 'blue':[CX,CY-.72], 'red1':[CX,CY-.26]}
    elif name == 'bridge':
        return {'cue':[CX,CY-.26],'blue':[CX,CY-.376],'red1':[CX,CY+.30]}
    elif name == 'rail':
        return {'cue':[.04,1.34], 'red1':[.525,1.34]}
    elif name == 'spin':
        return {'cue':[CX,CY-.55]}
    elif name == 'draw':
        balls = {'cue':[.58, CY]}
        positions = [(1.03, CY)]
    else:
        balls = {'cue':[.36, CY]}
        positions = [(1.03, CY)] if name=='cut' else []
    balls.update({f'red{i}':list(p) for i,p in enumerate(positions,1)})
    return balls


def action(data):
    if not isinstance(data,dict) or not {'drive','azimuth_deg'} <= data.keys():
        raise ValueError('请指定 drive 和 azimuth_deg。')
    if not data.keys() <= Stroke.__dataclass_fields__.keys() or any(
            (type(x) not in (float,int) or not math.isfinite(x)) for key,x in data.items()
            if not (key=='deflection_deg' and x is None)):
        raise ValueError('未知或无效的出杆参数。')
    return Stroke(**{**data,'azimuth_deg':data['azimuth_deg']%360})


def clearance(s, shot):
    x,y=s['balls']['cue']
    return sp_clearance.clearance((x-CX,y-CY),shot.azimuth_deg,shot.left_mm,shot.up_mm,shot.elevation_deg,
                                  obstacles={k:(u-CX,v-CY) for k,(u,v) in s['balls'].items() if k!='cue'})


def calculate(s, shot, *, frames=False, strict_clearance=False):
    if s['done']:
        raise ValueError('本局已结束，请重新开局。')
    ids = list(s['balls'])
    xy = [(x-CX,y-CY) for x,y in s['balls'].values()]
    t = trace(cue=xy[0], strict_clearance=strict_clearance, targets=xy[1:], target_names=ids[1:], **asdict(shot), cloth=CLOTHS[s['cloth']],
              cue_profile=s['cue_profile'],solver=s.get('solver','hybrid'),weave=s['cloth']=='replay', duration_ms=30000, endpoint=not frames, extended_tip=True)
    if t.stop not in ('rest','potted'):
        raise ValueError(FAIL.get(t.stop,'当前接触超出模型范围。'))
    labels = dict(zip(['cue','red']+[f'ball_{j}' for j in range(2,len(ids))],ids))
    pots = {labels[p['ball']]:POCKET[p['pocket']] for p in t.pots}
    events = [dict(ms=e['tick'],time_ms=e['time_ms'],kind='pot',ball=labels[e['ball']],
                   pocket=POCKET[e['pocket']]) for e in t.pots]
    events += [dict(ms=e['tick'],time_ms=e['time_ms'],kind='rail',ball=labels[e['ball']])
               for e in t.banks]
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
        events.append(dict(ms=c['tick'],time_ms=c['time_ms'],kind='contact',
                           balls=[ids[j] for j in c['balls']],wave=c.get('wave',0),
                           support=c.get('support',False)))
    events.sort(key=lambda e:e['time_ms'])
    end = t.path[-1] if frames else t.final
    final = {k:[float(p[0]+CX),float(p[1]+CY)] for k,p in zip(ids,end) if k not in pots and k not in off_table}
    touching = sp_rules.touching(s)
    pushed = bool(touching and any(0 in c['balls'] and c['time_ms']<=.001 and
                                 any(ids[j] in touching for j in c['balls']) for c in t.contacts))
    after,score = rules(s,final,first,pots,hits=hits,over=flight and flight['over'],
                        off_table=off_table,pushed=pushed)
    actual=replace(shot,elevation_deg=t.clearance['effective_deg'])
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
        out.update(duration=duration,ticks=ticks,paths=paths,start=s['balls'],
                   initial_speed_m_s=round(math.hypot(*t.path[0,0,3:6]),6))
        if frames=='studio':
            # R*wy, -R*wx, R*wz in the solver. Preserve rotation even on a stationary centre.
            from sp_lab import RADIUS
            out['cue_velocity'] = np.round(t.path[ticks,0,3:6],6).tolist()
            out['omega'] = {
                k:np.round(t.path[ticks,i,6:9][:,[1,0,2]]*[-1.,1.,1.]/RADIUS,5).tolist()
                for i,k in enumerate(ids) if np.any(t.path[:,i,6:9])
            }
    return out


def choose(s, budget=14, *, alternatives=None):
    """Bounded direct-pot search, then a legal contact directly or off a cushion."""
    if s['done']:
        raise ValueError('本局已结束。')
    balls = s['balls']
    if s['mode']=='practice' and not s['shots'] and s['preset'] in PRACTICE_SHOTS:
        demo = PRACTICE_SHOTS[s['preset']]
        trial=calculate(s,demo)
        if trial['first']=='red1':
            return dict(action=trial['action'],target='red1',pocket=None,via=s['preset'])
    options = routes(s)
    attempts = 0
    best = None
    for adjustment in (0., -.085, .085, -.19, .19):
        for r in options[:5]:
            if attempts>=budget:
                break
            q,a = aim_at(balls,r)
            stroke = Stroke(round(q,3),round((a+adjustment)%360,5))
            attempts += 1
            try:
                result = calculate(s,stroke)
            except ValueError:
                continue
            if (result['foul'] or result['first']!=r['target'] or
                    result['pots'].get(r['target'])!=r['pocket']):
                continue
            future = routes(result['state'])
            value = result['points'] + (2/(1+future[0]['cost']) if future else 0.)-.16*r['cost']
            plan = dict(action=result['action'],target=r['target'],pocket=r['pocket'])
            if alternatives is not None:
                alternatives.append(plan)
            if best is None or value>best[0]:
                best = value,plan
        if best:
            return best[1]
    c = balls['cue']
    targets = [k for k in balls if k!='cue' and (s['on']=='any' or legal(k,s.get('nomination') or s['on']))]
    if not targets:
        raise ValueError('台上没有目标球，请先摆球。')
    fallback = None
    fewest = math.inf
    for k in sorted(targets,key=lambda k:math.dist(c,balls[k])):
        dist = math.dist(c,balls[k])
        packed = any(math.dist(p,balls[k])<D+.01 for j,p in balls.items() if j not in ('cue',k))
        offsets = (.043,-.043,.049,-.049,0.) if packed else (0.,.043,-.043)
        for offset in offsets:
            a = (bearing(c,balls[k])+math.degrees(math.asin(offset/dist)))%360
            end = [x+(dist-D*.5)*f for x,f in zip(c,(math.cos(math.radians(a)),math.sin(math.radians(a))))]
            if any(segment_dist(p,c,end)<D for j,p in balls.items() if j not in ('cue',k)):
                continue
            # Approach tightly grouped reds with less residual speed.
            drives = (.11+.56*math.sqrt(dist),.09+.52*math.sqrt(dist)) if packed else (max(.86,.2+.51*math.sqrt(dist)),)
            for drive in drives:
                stroke = Stroke(max(.28,drive),a)
                try:
                    result = calculate(s,stroke)
                except ValueError:
                    continue
                if result['foul'] or not result['first']:
                    continue
                if result['pots']:
                    return dict(action=result['action'],target=result['first'],
                                pocket=result['pots'].get(result['first']))
                if len(result['events'])<fewest:
                    fewest = len(result['events'])
                    fallback = dict(action=result['action'],target=result['first'],pocket=None)
                break
        if fallback and (not packed or fewest<=3):
            return fallback
    if fallback:
        return fallback
    for i,stroke in enumerate(escape_strokes(balls,targets)):
        if i>=24:
            break
        try:
            result = calculate(s,stroke)
        except ValueError:
            continue
        if not result['foul'] and result['first']:
            return dict(action=result['action'],target=result['first'],
                        pocket=result['pots'].get(result['first']),via='rail')
    raise ValueError('直线和一库试算均未找到可执行方案，请手动解球。')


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
        return dict(**deepcopy(self._state),version=self.version,
                    touching=sp_rules.touching(self._state),tip_radius_mm=ROOM_TIP_MM,
                    remaining=sp_rules.remaining(self._state) if self._state['mode']=='match' else None,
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
        return sp_player.plan(self._state,calculate,level=self._state['level'] if level is None else level,seed=seed)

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
        if noise:
            launch(**asdict(intended),extended_tip=True)
            delta = [self._rng.gauss(0,noise) for _ in range(5)]
            shot = sp_player.execution(shot,delta) if tactical else Player().draw(shot,delta)
        try:
            result = calculate(prepared,shot,frames=frames,strict_clearance=strict_clearance)
        except ValueError as exc:
            raise UnsupportedStroke(exc,intended,shot) from exc
        if result['state']['tie_choice']:
            result['state']['turn'] = self._lots.randrange(2)
        result['state'] = self._commit(result['state'])
        return result

    def ai_step(self,*,samples=8,seed=8021,**options):
        plan = self.suggest(noise=options.get('noise',0.),samples=samples,seed=seed)
        return dict(**self.step(plan['action'],**options),plan=plan)
