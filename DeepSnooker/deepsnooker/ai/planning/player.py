"""Score-aware decision controller. The caller provides the shot simulator."""
from dataclasses import asdict, dataclass, replace
import math
import random
from itertools import islice
from deepsnooker.ai.models import pot_net as net
from deepsnooker.common.geometry import direct_routes, segment_dist
from deepsnooker.physics.cue import MAX_DRIVE, MAX_ELEVATION, ROOM_TIP_MM
from deepsnooker.physics.rails import LIMITS, near_pocket
from deepsnooker.rules.state import CX, CY, D, VALUES, legal, remaining
from deepsnooker.rules.referee import decide, can_replace
from deepsnooker.rules.visibility import sightlines, snookered, touching
from deepsnooker.common.stroke import POCKET, Stroke, Player
from deepsnooker.ai.planning.breaks import search
from deepsnooker.ai.execution import LEVELS, POSITION_LEVELS, execution
from deepsnooker.ai.routes import POCKET_AIM, bearing, routes, aim_at, escape_strokes, _clearance
from deepsnooker.ai.candidates import Lie, Candidate, _positions, _lies, _targets, _round_robin
from deepsnooker.ai.planning.attack import _learned_attacks, _attacks
from deepsnooker.ai.planning.defence import _contacts, _breaks, _banks, _long_escapes
from deepsnooker.ai.evaluation.tactics import _chance, _context, _value, _trial, _leave_to_opponent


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
            if can_replace(state):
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
