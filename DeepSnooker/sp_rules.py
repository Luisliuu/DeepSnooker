"""Single-frame referee for DeepSnooker. WPBSA sections 2 and 3.

Coordinates in metres. Adjudication is separate from the kinematic solver so that
preview, training and replay share the same rules and never mutate a prior lie.
"""
import math
from copy import deepcopy

from geometry import W, L, COLORS
from sp_engine import supported_center
from sp_lab import RADIUS
from sp_multiball import SKIN

D = 2*RADIUS
CX, CY = W/2, L/2
BAULK, ARC = .737, .2964
SPOTS = dict(yellow=[CX+ARC, BAULK], green=[CX-ARC, BAULK], brown=[CX, BAULK],
             blue=[CX, CY], pink=[CX, .75*L], black=[CX, L-.324])
IDS = ['cue']+[f'red{i}' for i in range(1, 16)]+list(COLORS)
VALUES = {k: i+2 for i, k in enumerate(COLORS)}


def check_balls(balls):
    if not isinstance(balls, dict) or 'cue' not in balls or len(balls)>22:
        raise ValueError('球局须有一颗母球，至多 22 颗球。')
    out = {}
    for key, p in balls.items():
        if key not in IDS or not isinstance(p,(tuple,list)) or len(p)!=2 or any(
                type(v) not in (float,int) or not math.isfinite(v) for v in p):
            raise ValueError('球号或坐标无效。')
        x,y = p
        if not supported_center(x-CX,y-CY):
            raise ValueError('球心太靠近库边或超出台面。')
        if any(math.dist(q,p)<D-SKIN for q in out.values()):
            raise ValueError('球位重叠，请移动至相切或分开。')
        out[key] = list(p)
    return {k:out[k] for k in IDS if k in out}


def next_on(balls):
    if any(k.startswith('red') for k in balls):
        return 'red'
    return next((k for k in COLORS if k in balls),'red')


def legal(k,on):
    return bool(k and (k==on or (on=='red' and k.startswith('red')) or
                        (on=='color' and k in COLORS)))


def in_d(p):
    return p[1] <= BAULK+1.e-12 and math.dist(p,SPOTS['brown']) <= ARC+1.e-12


def hand_positions(balls):
    """Search the arc and diameter first, then the interior, excluding touching lies."""
    others = [q for k,q in balls.items() if k!='cue']
    def candidates():
        yield [CX, BAULK-.12]
        for i in range(181):
            a = math.pi*i/180
            yield [CX+ARC*math.cos(a), BAULK-ARC*math.sin(a)]
            yield [CX+ARC*(i/90-1), BAULK]
        for j in range(1,30):
            for i in range(-29,30):
                if i*i+j*j<900:
                    yield [CX+i*ARC/30, BAULK-j*ARC/30]
    for p in candidates():
        if all(math.dist(p,q)>D+SKIN for q in others):
            yield p


def place(balls,k):
    """Spot in descending order. On a blocked line, jump to the next gap."""
    if k=='cue':
        p = next(hand_positions(balls),None)
        if p is not None:
            balls[k] = p
            return
    else:
        for spot in (k,*reversed(COLORS)):
            p = SPOTS[spot]
            if all(math.dist(p,q)>D+SKIN for q in balls.values()):
                balls[k] = list(p)
                return
        x,y = SPOTS[k]
        for direction in ((1,-1) if k in ('pink','black') else (1,)):
            z = y
            for a,b in sorted(balls.values(),key=lambda q:direction*q[1]):
                if math.hypot(a-x,b-z) <= D+SKIN:
                    z = b+direction*math.sqrt((D+1.e-6)**2-(a-x)**2)
            if supported_center(x-CX,z-CY):
                balls[k] = [x,z]
                return
    raise ValueError('复位区域被占满，请先调整球形。')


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


def remaining(s):
    reds = sum(k.startswith('red') for k in s['balls'])
    colors = [VALUES[k] for k in s['balls'] if k in COLORS]
    high = max(colors,default=0)
    bonus = (1+high if s['on']=='red' else VALUES.get(s['on'],0)) if s.get('free_ball') else 0
    return sum(colors)+reds*(1+high)+(high if s['on']=='color' else 0)+bonus


def initial(in_hand=False):
    return dict(in_hand=in_hand,free_ball=False,nomination=None,pending=None,
                miss_count=0,winner=None,ending='',tie_choice=False,can_claim=False)


def _award(s,winner,reason):
    s.update(done=True,winner=winner,ending=reason,pending=None,in_hand=False,
             free_ball=False,tie_choice=False,can_claim=False)


def _after_foul(s,before,foul,penalty,failed):
    offender = before['turn']
    options = any(k!='cue' and not legal(k,s['on']) for k in s['balls'])
    s['free_ball'] = snookered(s['balls'],s['on'],hand=s['in_hand'])
    count = before.get('miss_count',0) if failed else 0
    visible,full = sightlines(before['balls'],before['on']) if failed else (False,False)
    needs = any(abs(t['scores'][0]-t['scores'][1])>remaining(t) for t in (before,s))
    if count>=2:
        _award(s,1-offender,'连续三次未先碰到应击球，警告后判负')
        return
    # A repeated failure after replacement with full ball available is mandatory.
    miss = bool(count or (visible and not needs))
    s['pending'] = dict(offender=offender,reason=foul,penalty=penalty,miss=miss,
                        failed=failed,visible=visible,full_ball=full,needs_snookers=needs,
                        count=count,free_review=options,
                        before=dict(balls=deepcopy(before['balls']),on=before['on'],
                                    in_hand=before.get('in_hand',False)))


def decide(state,decision,*,ball=None,position=None,value=None):
    """A decision is not a stroke. No change to points, shot number or best break."""
    if state['mode']!='match' or state['done']:
        raise ValueError('当前没有进行中的对局。')
    s = deepcopy(state)
    pending = s['pending']
    if s['tie_choice']:
        if decision!='choose_break' or type(value) is not int or value not in (0,1):
            raise ValueError('请先选择争黑球的开球方。')
        s.update(turn=value,tie_choice=False)
    elif pending:
        if decision in ('miss','free'):
            if type(value) is not bool:
                raise ValueError('判罚需要布尔值。')
            if decision=='miss':
                if not pending['failed'] or pending['count']:
                    raise ValueError('当前情形不能改判 Miss。')
                pending['miss'] = value
            else:
                if not pending['free_review']:
                    raise ValueError('台上没有可指定的自由球。')
                s['free_ball'] = value
            return s
        if decision=='replace' and pending['miss']:
            s.update(pending['before'])
            s['can_claim'] = False
            s.update(turn=pending['offender'],free_ball=False,
                     miss_count=pending['count']+1 if pending['full_ball'] else 0)
        elif decision=='play_again':
            s.update(turn=pending['offender'],free_ball=False)
            if s['can_claim']:
                _award(s,1-s['turn'],'仅余黑球，领先超过 7 分')
        elif decision!='accept':
            raise ValueError('请先处理犯规。仅判 Miss 后可要求复位重解。')
        s['pending'] = None
    elif decision=='place' and s['in_hand']:
        balls = check_balls({**s['balls'],'cue':position})
        p = balls['cue']
        if not in_d(p) or any(k!='cue' and math.dist(q,p)<=D+SKIN for k,q in balls.items()):
            raise ValueError('母球中心须在 D 区内或边线上，且不能贴住其他球。')
        if p!=s['balls']['cue']:
            s['miss_count'] = 0
        s['balls'] = balls
    elif decision=='nominate' and (s['free_ball'] or s['on']=='color'):
        if ball is not None:
            if not isinstance(ball,str) or ball=='cue' or ball not in s['balls']:
                raise ValueError('请指定台上的目标球。')
            if s['free_ball'] and legal(ball,s['on']):
                raise ValueError('不能指定原本应击的球为自由球。')
            if not s['free_ball'] and ball not in COLORS:
                raise ValueError('打进红球后请指定彩球。')
        s['nomination'] = ball
    elif decision=='claim' and s['can_claim']:
        _award(s,s['turn'],'仅余黑球，领先超过 7 分')
    else:
        raise ValueError('当前不能执行这项裁判操作。')
    return s


def touching(s):
    if s['mode']!='match' or s['in_hand']:
        return []
    balls = s['balls']
    return [k for k,p in balls.items() if k!='cue' and math.dist(p,balls['cue'])<=D+SKIN
            and legal(k,s.get('nomination') or s['on'])]


def rules(state,final,hit,pots,*,hits=None,over=(),off_table=(),pushed=False):
    """Resolve one actual stroke. Headless play without a decision takes the lie."""
    s = deepcopy(state)
    final = dict(final)
    on,turn = s['on'],s['turn']
    match = s['mode']=='match'
    nominated = s.get('nomination')
    free = nominated if s.get('free_ball') else None
    hits = list(hits) if hits is not None else ([hit] if hit else [])
    objects = [k for k in pots if k!='cue']
    scratch = 'cue' in pots or 'cue' in off_table
    foul = '母球落袋' if 'cue' in pots else ''
    if off_table:
        foul = '母球飞出台面' if 'cue' in off_table else '目标球飞出台面'
    penalty = 0
    gain = 0 if foul else sum(VALUES.get(k,1) for k in objects)
    s.update(initial(match and scratch))
    if match:
        # A declared colour is binding. With no explicit declaration an obvious
        # first colour is inferred, preserving the direct training API.
        target = on
        if on=='color':
            target = nominated or next((k for k in hits if k in COLORS),'color')
        value = VALUES.get(target,1)
        def permitted(k):
            return k==free or legal(k,target)
        touching_on = touching(state)
        if on=='color' and not nominated:
            touching_on = []
        if touching_on:
            hits = [touching_on[0]]
        failed = not hits or not any(k==free if free else legal(k,target) for k in hits)
        simultaneous = len(hits)>1 and not (
            (free and free in hits and all(permitted(k) for k in hits)) or
            (not free and on=='red' and all(legal(k,on) for k in hits)))
        if not foul:
            if pushed:
                foul = '贴球未打离，推杆犯规'
            elif over:
                foul = '跳球越过目标球'
            elif failed:
                foul = '首碰错误' if hits else '未碰目标球'
            elif simultaneous:
                foul = '同时首碰非应击球'
            elif any(not permitted(k) for k in objects):
                foul = '误进其他球'
            elif (free and not objects and not (len(final)==3 and 'black' in final)
                  and snookered(final,on,by=free)):
                foul = '用指定自由球做成斯诺克'
        if foul:
            # A nominated free ball acquires the value of the ball on, even on a foul.
            involved = hits+objects+list(off_table)
            penalty = max([4,value]+[VALUES.get(k,0) for k in involved if k!=free])
            if on=='color' and target=='color':
                penalty = 7
            gain = 0
        else:
            gain = len(objects) if on=='red' else (value if objects else 0)
        for k in reversed(COLORS):
            if k in off_table or (k in pots and (on in ('red','color') or foul or k==free)):
                place(final,k)
    if scratch:
        place(final,'cue')
    s['scores'][turn] += gain
    s['scores'][1-turn] += penalty
    s['break_score'] = s['break_score']+gain if gain else 0
    s['best'] = max(s['best'],s['break_score'])
    s['shots'] += 1
    if match:
        if not gain:
            s['turn'] = 1-turn
        s['on'] = 'color' if on=='red' and gain and any(k in final for k in COLORS) else next_on(final)
        delta = s['scores'][0]-s['scores'][1]
        last_black = len(state['balls'])==2 and on=='black'
        if last_black and (gain or foul) and not delta:
            final = {'black':list(SPOTS['black'])}
            place(final,'cue')
            s.update(on='black',tie_choice=True,in_hand=True)
        elif len(final)==1 or (last_black and (gain or foul)):
            _award(s,int(delta<0) if delta else None,'末黑结束' if last_black else '台面已清')
        elif len(final)==2 and 'black' in final and abs(delta)>7:
            if s['turn']==int(delta<0):
                s['can_claim'] = True
            else:
                _award(s,1-s['turn'],'仅余黑球，领先超过 7 分')
    s['balls'] = check_balls(final)
    if match and foul and not s['done'] and not s['tie_choice']:
        _after_foul(s,state,foul,penalty,failed)
    return s,dict(points=gain,penalty=penalty,foul=foul,reward=gain-penalty,
                  player=turn,scratch=scratch)
