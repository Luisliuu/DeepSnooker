"""Score-aware player. All rollouts use the room solver and referee on private lies."""
from dataclasses import asdict, dataclass, replace
import math
import random
from itertools import islice

import sp_cue_net as net
from geometry import direct_routes, segment_dist
from sp_lab import MAX_DRIVE, MAX_ELEVATION, ROOM_TIP_MM
from sp_rails import LIMITS, near_pocket
from sp_rules import CX, CY, D, VALUES, decide, legal, remaining, sightlines, snookered, touching
from sp_spread import POCKET, Stroke, Player

# Execution spread (multiples of Player), paired trials, geometry search budget.
LEVELS = {'club': (2.6, 4, 12), 'standard': (1.25, 6, 18), 'expert': (.55, 9, 26),
          'master': (.55, 9, 26), 'century': (.55, 11, 48),
          'precise': (.25, 11, 48)}
POSITION_LEVELS = ('century','precise')
POCKET_AIM = {k: (CX+(.95978 if k[1]=='M' else .91414)*(1 if k[0]=='R' else -1),
                  CY+dict(M=0, T=1.8095, B=-1.8095)[k[1]]) for k in POCKET.values()}


def bearing(a,b):
    return math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))%360


def routes(state):
    balls = state['balls']
    choices = ['red','color'] if state['on']=='any' else [state.get('nomination') or state['on']]
    # The original geometry screen assumes a slightly larger ball than the lab.
    out = []
    for on in choices:
        try:
            out += direct_routes(dict(on=on,balls=balls))
        except ValueError:
            continue
    return sorted(out,key=lambda r:r['cost']-.055*VALUES.get(r['target'],1))


def aim_at(balls,route):
    c,o = balls['cue'],balls[route['target']]
    pocket = POCKET_AIM[route['pocket']]
    ghost = [x+D*(x-y)/math.dist(o,pocket) for x,y in zip(o,pocket)]
    a = bearing(c,ghost)
    distance = math.dist(c,ghost)
    q = .75+.145*distance+.16*math.dist(o,pocket)+.00009*route['cut_deg']**2
    # Approximate cut-induced throw. The planner checks the actual result with the engine.
    side = math.sin(math.radians(a-bearing(o,pocket)))
    shift = math.degrees(.0019*side/max(.1,distance))
    return min(2.,q),(a+shift)%360


def escape_strokes(balls, targets):
    """Aim at reflected targets. Vary tangential travel to allow for rail friction."""
    c = balls['cue']
    routes = []
    for k in targets:
        t = balls[k]
        for axis,mid in enumerate((CX,CY)):
            other = 1-axis
            for sign in (-1,1):
                rail = mid+sign*LIMITS[axis]
                incoming,outgoing = sign*(rail-c[axis]),sign*(rail-t[axis])
                if min(incoming,outgoing) <= 0:
                    continue
                distance = math.hypot(incoming+outgoing,t[other]-c[other])
                routes.append((distance,axis,rail,incoming,outgoing,k))
    routes.sort()
    for ratio in (1.25,1.,1.50,1.12,1.37):
        for distance,axis,rail,inc,out,k in routes[:12]:
            t,other = balls[k],1-axis
            bank = [0.,0.]
            bank[axis] = rail
            bank[other] = c[other]+(t[other]-c[other])*inc/(inc+ratio*out)
            if near_pocket(axis,bank[other]-(CX,CY)[other]):
                continue
            if any(segment_dist(p,c,bank)<D for j,p in balls.items() if j!='cue'):
                continue
            yield Stroke(min(2.,.85+.24*distance),bearing(c,bank))


@dataclass
class Lie:
    state: dict
    decisions: list

    def apply(self,decision,**params):
        command = dict(decision=decision,**params)
        return Lie(decide(self.state,**command),self.decisions+[command])


@dataclass
class Candidate:
    lie: Lie
    stroke: Stroke
    target: str
    via: str
    value: float = 0.
    pocket: str | None = None
    prior: float | None = None


def _positions(lie):
    yield lie
    s = lie.state
    if not s['in_hand'] or s['miss_count']:
        return
    for x,y in ((-.22,.62),(.22,.62),(-.12,.70),(.12,.70),(0.,.49),(-.14,.54),(.14,.54)):
        point = [CX+x,y]
        if s['balls']['cue']!=point:
            try:
                yield lie.apply('place',position=point)
            except ValueError:
                continue


def _lies(lie):
    """A target choice applies before the stroke, also on noisy misses."""
    for pos in _positions(lie):
        s = pos.state
        if s['nomination']:
            yield pos
            continue
        if s['on']!='color':
            yield pos
        if s['free_ball'] or s['on']=='color':
            for k in VALUES:
                if k in s['balls'] and (s['on']=='color' or not legal(k,s['on'])):
                    yield pos.apply('nominate',ball=k)


def _targets(s):
    return [k for k in s['balls'] if legal(k,s['nomination'] or s['on'])]


def _round_robin(streams):
    live = [iter(stream) for stream in streams]
    while live:
        for stream in live[:]:
            item = next(stream,None)
            if item is None:
                live.remove(stream)
            else:
                yield item


def _learned_attacks(options,budget):
    """Propose aim corrections. All candidates still need a full physics check."""
    curves = []
    strokes = []
    for _,lie,r in options[:20]:
        if r['cut_deg']>=73:
            continue
        q,a = aim_at(lie.state['balls'],r)
        for mult,up in net.PACES:
            x,scale = net.features(lie.state['balls'],r,POCKET_AIM,q*mult,a,up)
            curves.append(x)
            strokes.append((lie,r,q*mult,a,up,scale))
    if not curves:
        return
    ranked = []
    for profile,(lie,r,q,a,up,scale) in zip(net.predict(curves,net.network()),strokes):
        i = int(profile.argmax())
        value = VALUES.get(lie.state['on'] if lie.state['free_ball'] else r['target'],1)
        # The network has not seen obstructing balls. Penalize tight corridors.
        score = float(profile[i])*_clearance(r)*(.82+.09*value)
        angle = net.stroke(q,a,up,scale,i)
        ranked.append((score,lie,r,angle,profile,scale,i))
    ranked.sort(key=lambda t:t[0],reverse=True)
    # Explore distinct pocket/target pairs before fine-tuning a promising route.
    seen = set()
    primary,extra = [],[]
    for entry in ranked:
        r = entry[2]
        pair = r['target'],r['pocket']
        (extra if pair in seen else primary).append(entry)
        seen.add(pair)
    ordered = primary[:6]+extra+primary[6:]
    for shift in (0,-1,1):
        for _,lie,r,angle,profile,scale,i in ordered:
            j = i+shift
            if not 0<=j<len(net.GRID):
                continue
            delta = (net.GRID[j]-net.GRID[i])*scale
            adjusted = replace(angle,azimuth_deg=(angle.azimuth_deg+delta)%360)
            yield Candidate(lie,adjusted,r['target'],'direct',prior=float(profile[j]))
            budget -= 1
            if not budget:
                return


def _clearance(r):
    gap = r['clearance_mm']
    return 1. if gap is None else min(1.,.68+.08*gap)


def _attacks(lies,budget,learned=False):
    # Price free balls at their acquired value. Diversify by target and pocket.
    options = []
    for lie in lies:
        for route in routes(lie.state)[:8]:
            value = VALUES.get(lie.state['on'] if lie.state['free_ball'] else route['target'],1)
            options.append((route['cost']-.085*value,lie,route))
    options.sort(key=lambda t:t[0])
    if learned:
        for p in _learned_attacks(options,budget-4):
            yield p
            budget -= 1
    seen = set()
    primary,extra = [],[]
    for _,lie,route in options:
        pair = route['target'],route['pocket']
        (extra if pair in seen else primary).append((lie,route))
        seen.add(pair)
    choices = primary[:5]+extra[:2]
    for adjustment,pace,up in ((0.,1.,0),(0.,1.17,-4),(0.,.90,3),
                               (-.095,1.,0),(.095,1.,0),(-.22,1.,0),(.22,1.,0)):
        for lie,route in (choices[:2] if up else choices):
            q,a = aim_at(lie.state['balls'],route)
            yield Candidate(lie,Stroke(q*pace,(a+adjustment)%360,up_mm=up),route['target'],'direct')
            budget -= 1
            if not budget:
                return


def _contacts(lie):
    s = lie.state
    b = s['balls']
    c = b['cue']
    targets = sorted(_targets(s),key=lambda k:math.dist(b[k],c))
    for k in touching(s):
        away = bearing(b[k],c)
        for offset in (0.,65.,-65.,85.,-85.):
            yield Candidate(lie,Stroke(.63,(away+offset)%360),k,'away')
    # Different contact fractions alter both the separation and the cover left.
    for offset,pace in ((.045,1.),(-.045,1.),(0.,.85),(.032,1.35),(-.032,1.35),
                        (.050,1.6),(-.050,1.6),(0.,1.3),(.02,.9),(-.02,.9)):
        for k in targets:
            dist = math.dist(b[k],c)
            angle = bearing(c,b[k])+math.degrees(math.asin(offset/dist))
            length = math.sqrt(dist*dist-offset*offset)-math.sqrt(D*D-offset*offset)
            if length<=1.e-8:
                continue
            end = [x+length*f for x,f in zip(c,(math.cos(math.radians(angle)),math.sin(math.radians(angle))))]
            if any(segment_dist(p,c,end)<D-1.e-8 for j,p in b.items() if j not in ('cue',k)):
                continue
            q = (.34+.6*math.sqrt(dist))*pace
            yield Candidate(lie,Stroke(q,angle%360),k,'contact')


def _breaks(lies):
    # Clip the outside red and send the white back towards baulk, rather
    # than driving into the pack. Reject obstructed paths in the solver.
    for fraction,q in ((.81,2.36),(.88,2.19),(.73,2.42),(.92,2.11)):
        for lie in lies:
            b = lie.state['balls']
            c = b['cue']
            if abs(c[0]-CX)<.05:
                continue
            k,sign = ('red11',1) if c[0]<CX else ('red15',-1)
            a = bearing(c,b[k])+sign*math.degrees(math.asin(fraction*D/math.dist(c,b[k])))
            yield Candidate(lie,Stroke(q,a),k,'break')


def _banks(lie):
    b = lie.state['balls']
    targets = _targets(lie.state)
    for stroke in escape_strokes(b,targets):
        yield Candidate(lie,stroke,targets[0],'rail')


def _long_escapes(lie):
    """Reflected targets on a two-cushion unfolded table. Solver checks the route."""
    b = lie.state['balls']
    c = b['cue']
    for k in sorted(_targets(lie.state),key=lambda k:math.dist(c,b[k]))[:3]:
        target = b[k]
        for i,j in ((-1,1),(1,-1),(-1,-1),(1,1),(0,2),(0,-2),(2,0),(-2,0)):
            ghost = [mid+2*n*reach+(-1)**n*(x-mid)
                     for mid,n,reach,x in zip((CX,CY),(i,j),LIMITS,target)]
            a = bearing(c,ghost)
            q = min(2.45,.95+.23*math.dist(c,ghost))
            for shift in (0.,-2.,2.,-5.,5.):
                yield Candidate(lie,Stroke(q,(a+shift)%360),k,'two_rails')


def _chance(s,learned=False):
    """Estimate the best unobstructed direct continuation or opponent reply."""
    if s['done']:
        return 0.
    options = routes(s)
    if learned and options:
        shortlist = [r for r in options[:6] if r['cut_deg']<73]
        if shortlist:
            x = [net.features(s['balls'],r,POCKET_AIM,*aim_at(s['balls'],r),0.)[0] for r in shortlist]
            scores = net.predict(x,net.network()).max(axis=1)
            return max(float(p)*_clearance(r) for p,r in zip(scores,shortlist))
    return max((min(1.,1.65/(.64+r['cost'])**1.15) for r in options[:4]),default=0.)


def _context(s):
    side = s['turn']
    lead = s['scores'][side]-s['scores'][1-side]
    left = remaining(s)
    pressure = max(-1.,min(1.,lead/max(8,left*.48)))
    return dict(lead=lead,remaining=left,pressure=pressure,needs_snookers=lead < -left,
                warning=s['miss_count']>=2,opening=s['preset']=='rack' and not s['shots'])


def _value(result,ctx):
    """Estimate the resulting turn from the striker's side, not the incoming side."""
    s = result['state']
    me = result['player']
    if s['done']:
        won = s['winner']
        return (0. if won is None else 35. if won==me else -35.),0.,False
    if s['tie_choice']:
        return 0.,0.,False
    if s['can_claim']:
        return (30. if s['turn']==me else -30.),0.,False
    if result['foul']:
        return -result['penalty']-3.-2.*s['free_ball']-10.*ctx['warning'],0.,False
    lead = ctx['pressure']
    if result['points'] and ctx.get('position'):
        from sp_breaks import strength
        return result['points']+strength(s),0.,False
    chance = _chance(s,ctx.get('learned'))
    if result['points']:
        value = result['points']*(1.-.22*lead)+.88+3.65*chance
        if ctx['needs_snookers'] and len(s['balls'])<=3:
            value -= 5.
        return value,0.,False
    b = s['balls']
    hooked = snookered(b,s['on'])
    hidden = hooked and not sightlines(b,s['on'])[0]
    distance = min(math.dist(b[k],b['cue']) for k in _targets(s))
    safety = .34*min(3.,distance) - (5.6+1.65*lead)*chance
    if hooked:
        safety += (1.8 if hidden else .68) + (2.9 if ctx['needs_snookers'] else .3*lead)
    if ctx['opening']:
        safety += .75*max(0.,1.4-b['cue'][1])
    return safety,chance,hooked


def _screen(lies,simulate,ctx,budget):
    """Search nominal strokes first. Keep misses separate from executable shots."""
    pots,other,misses = [],[],[]
    tried = 0

    def test(candidate):
        nonlocal tried
        tried += 1
        try:
            r = simulate(candidate.lie.state,candidate.stroke)
        except ValueError:
            return
        candidate.stroke=Stroke(**r['action'])
        candidate.value,_,_ = _value(r,ctx)
        if r['foul']:
            # No deliberate fouls. Only consult these if all contact searches fail.
            misses.append(candidate)
            return
        if r['first'] and candidate.via!='away':
            candidate.target = r['first']
        if r['points']:
            if candidate.prior is not None:
                candidate.value += 2.5*(candidate.prior-.5)
            candidate.pocket = r['pots'].get(candidate.target) or next(iter(r['pots'].values()))
            pots.append(candidate)
        else:
            other.append(candidate)

    for p in _attacks(lies,budget,ctx.get('learned')):
        test(p)
    if ctx['opening']:
        for p in islice(_breaks(lies),budget):
            test(p)
    contacts = list(islice(_round_robin(_contacts(l) for l in lies),budget))
    for p in contacts[:6] if ctx['opening'] else contacts:
        test(p)
    if ctx['needs_snookers']:
        # Broaden cue-ball placement search when a clearance cannot catch up.
        for factor,up in ((.78,-4.),(1.32,4.),(1.6,-7.),(1.92,0.)):
            for p in contacts[:8]:
                test(replace(p,stroke=replace(p.stroke,drive=p.stroke.drive*factor,up_mm=up)))
    if not pots and not other:
        for p in islice(_round_robin(_banks(l) for l in lies),40):
            test(p)
            if len(other)+len(pots)>=4:
                break
        if not other and not pots:
            for p in islice(_round_robin(_long_escapes(l) for l in lies),48):
                test(p)
                if len(other)+len(pots)>=2:
                    break
    if not pots and not other:
        # Narrow the angular interval around near misses, retaining a genuine
        # attempt even if every sampled path is blocked.
        for p in misses[:14]:
            for shift in (-.6,.6,-1.2,1.2):
                test(replace(p,stroke=replace(p.stroke,azimuth_deg=(p.stroke.azimuth_deg+shift)%360)))
            if pots or other:
                break
    def best(group,n):
        return sorted(group,key=lambda c:c.value,reverse=True)[:n]
    if ctx['opening']:
        # Do not let a handful of near-identical, very thin cuts monopolise trials.
        shortlist = []
        for item in best(other,len(other)):
            if all(abs(item.stroke.drive-p.stroke.drive)>.01 for p in shortlist):
                shortlist.append(item)
        other = shortlist[:5]+[p for p in best(other,4) if p not in shortlist]
    return best(pots,4)+(other[:5] if ctx['opening'] else best(other,4)),best(misses,4),tried


def execution(stroke,delta):
    """Model physical control limits identically in planning and execution."""
    shot = Player().draw(stroke,delta)
    scale = min(1.,(ROOM_TIP_MM-1.e-9)/max(1.,math.hypot(shot.left_mm,shot.up_mm)))
    return replace(shot,drive=max(.05,min(MAX_DRIVE,shot.drive)),
                   elevation_deg=max(0.,min(MAX_ELEVATION,shot.elevation_deg)),
                   left_mm=shot.left_mm*scale,up_mm=shot.up_mm*scale)


def _trial(candidate,simulate,ctx,draws):
    """Every candidate faces the same errors, independent of the match RNG."""
    value = opponent = 0.
    scored = fouls = hooks = failed = 0
    for delta in draws:
        try:
            r = simulate(candidate.lie.state,execution(candidate.stroke,delta))
        except ValueError:
            failed += 1
            continue
        v,exposure,hook = _value(r,ctx)
        value += v
        opponent += exposure
        hooks += hook
        scored += bool(r['points'])
        fouls += bool(r['foul'])
    n = len(draws)
    # Penalize unresolved rollouts in ranking, never record a synthetic score.
    return dict(value=round((value-14*failed)/n,4),samples=n,completed=n-failed,scored=scored,
                fouls=fouls,snookers=hooks,opponent=round(opponent/n,3))


def _leave_to_opponent(lie,ctx):
    """How hard is their easiest response, including moving a ball in hand?"""
    if lie.state['done']:
        return 35. if lie.state['winner']!=lie.state['turn'] else -35.
    def estimate(pos):
        s = pos.state
        visible,full = sightlines(s['balls'],s['on'])
        difficulty = (2.65 if not visible else .95 if not full else -.32)
        if s['miss_count']>=2:
            difficulty += 1.55
        if ctx['needs_snookers'] and not visible:
            difficulty += 2.4
        return difficulty-6.6*_chance(s,ctx.get('learned'))
    return min(estimate(p) for p in _positions(lie))


def _description(kind,ctx,chosen,report):
    if kind=='attack':
        return '比较进球和下一杆走位，选择进攻'
    if kind=='escape':
        if ctx['warning']:
            return '已有判负警告，优先确保先碰应击球'
        return '直线受阻，尝试借库解球' if chosen.via in ('rail','two_rails') else '优先解到应击球，减少漏球'
    if ctx['needs_snookers']:
        return '台面分数不够追平，争取做成斯诺克'
    if ctx['opening']:
        return '控制开球力度，减少留给对手的进攻机会'
    if report['snookers']:
        return '利用遮挡防守，争取限制对手的直线路线'
    return '利用距离和角度，降低对手的进攻机会'


def plan(state,simulate,*,level='standard',seed=8021):
    """Return a pure plan for one turn, including any pre-stroke elections."""
    if state['mode']!='match' or state['done']:
        raise ValueError('需要尚未结束的计分对局。')
    if not isinstance(level,str) or level not in LEVELS or type(seed) is not int:
        raise ValueError('未知的球手等级或无效的种子。')
    noise,samples,budget = LEVELS[level]
    base = Lie(state,[])
    ctx = _context(state)
    side = state['turn']
    result = dict(player=side,level=level,noise=noise,context=ctx,alternatives=[],tried=0)

    if level=='master' or level in POSITION_LEVELS:
        ctx['learned'] = True
        result['model'] = 'pot_v1'
    if level in POSITION_LEVELS:
        result['position_model']='position_v1'

    def election(lie,kind,reason):
        return dict(**result,strategy=kind,reason=reason,decisions=lie.decisions,action=None)

    if state['pending']:
        base = base.apply('accept')
    if base.state['can_claim']:
        return election(base.apply('claim'),'claim','只余黑球且领先超过 7 分，确认获胜')
    if state['tie_choice']:
        base = base.apply('choose_break',value=side)

    lies = list(_lies(base))
    rng = random.Random(f"tactics/{seed}/{side}/{state['shots']}")
    draws = [[rng.gauss(0,noise) for _ in range(5)] for _ in range(samples)]
    ranked,plans=[],{}
    if level in POSITION_LEVELS and not ctx['opening'] and not ctx['needs_snookers'] and not ctx['warning']:
        from sp_breaks import search
        # Pair the tails of the aim distribution so a thin margin on either side is exposed.
        for i,(aim,power) in enumerate(((2.,0.),(0.,2.),(1.3,1.3),(1.3,-1.3))):
            draws[2*i]=[aim*noise,power*noise,0.,0.,0.]
            draws[2*i+1]=[-v for v in draws[2*i]]
        ranked,plans,tried=search(lies,simulate,dict(ctx,position=True),draws,budget)
        result['tried']+=tried
    choices=bool(ranked)
    if not ranked or max(r['scored'] for _,r in ranked)<.70*samples:
        plans={}
        choices,misses,tried = _screen(lies,simulate,ctx,LEVELS['master'][2] if level in POSITION_LEVELS else budget)
        result['tried']+=tried
        ranked = [(p,_trial(p,simulate,ctx,draws)) for p in choices or misses]
    ranked.sort(key=lambda pair:(pair[1]['completed']>0,pair[1]['value'],-pair[1]['fouls'],pair[0].value),reverse=True)
    for p,r in ranked:
        result['alternatives'].append(dict(target=p.target,pocket=p.pocket,via=p.via,
                                            action=asdict(p.stroke),decisions=p.lie.decisions,**r))
    own = ranked[0][1]['value'] if ranked else -math.inf
    if state['pending'] or state['tie_choice']:
        original = Lie(state,[])
        if state['tie_choice']:
            options = [original.apply('choose_break',value=1-side)]
        else:
            options = [original.apply('play_again')]
            if state['pending']['miss']:
                options.append(original.apply('replace'))
        values = [_leave_to_opponent(o,ctx) for o in options]
        result['elections'] = {'play':own if ranked else None}
        for o,v in zip(options,values):
            result['elections'][o.decisions[0]['decision']] = round(v,4)
        index = max(range(len(values)),key=values.__getitem__)
        if values[index]>own+.12:
            option = options[index]
            kind = option.decisions[0]['decision']
            reason = {'play_again':'现位难打，让犯规方继续打',
                      'replace':'恢复原位对我更有利，要求对方重新解球',
                      'choose_break':'争黑进攻把握不大，让对方先开球'}[kind]
            return election(option,kind,reason)
    if not ranked:
        raise ValueError('所有候选球路均超出求解范围，请暂停并调整球形。')
    p,r = ranked[0]
    if id(p) in plans:
        result['sequence']=plans[id(p)]
    s = p.lie.state
    blocked = p.via!='away' and not sightlines(s['balls'],s['nomination'] or s['on'])[1]
    kind = ('attack' if p.pocket else
            'escape' if not choices or blocked or ctx['warning'] or p.via in ('rail','two_rails')
            else 'safety')
    reason = _description(kind,ctx,p,r)
    if not choices:
        reason = '试算未找到合法首碰，尝试解球，可能被罚分'
    return dict(**result,strategy=kind,reason=reason,decisions=p.lie.decisions,
                action=asdict(p.stroke),target=p.target,pocket=p.pocket,via=p.via,
                evaluation=r,free_ball=s['nomination'] if s['free_ball'] else None)
