"""Single-frame referee. Apply elections and adjudicate a shot on a copy of the state."""
import math
from copy import deepcopy
from deepsnooker.common.geometry import W, L, COLORS
from deepsnooker.physics.boundary import supported_center
from deepsnooker.physics.cue import RADIUS
from deepsnooker.physics.multiball import SKIN
from deepsnooker.rules.state import (
    D, CX, CY, BAULK, ARC, SPOTS, IDS, VALUES, check_balls, next_on, legal, in_d, remaining,
    initial
)
from deepsnooker.rules.placement import hand_positions, place
from deepsnooker.rules.visibility import _obstacles, _blocked, snookered, sightlines, touching


def _award(s,winner,reason):
    s.update(done=True,winner=winner,ending=reason,pending=None,in_hand=False,
             free_ball=False,tie_choice=False,can_claim=False)


def concede(state, player, *, disconnected=False):
    """End an unfinished match, preserving score and shot history."""
    if state['mode'] != 'match' or state['done'] or type(player) is not int or player not in (0, 1):
        raise ValueError('当前不能认输。')
    s = deepcopy(state)
    _award(s, 1-player, '掉线超时' if disconnected else '认输')
    return s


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


def expire_clock(state):
    """Optional friend-room clock. A missed deadline never invents a stroke."""
    if state['mode'] != 'match' or state['done']:
        raise ValueError('当前没有计时比赛。')
    if state['pending']:
        return decide(state, 'accept')
    if state['tie_choice']:
        return decide(state, 'choose_break', value=state['turn'])
    # Use the existing foul valuation, final black and free ball rules.
    result, _ = rules(state, state['balls'], None, (), timed_out=True)
    return result


def rules(state,final,hit,pots,*,hits=None,over=(),off_table=(),pushed=False,timed_out=False):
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
    s.update(initial(match and (scratch or timed_out and state['in_hand'])))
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
        # Casual play: only an unambiguous first contact can stand in for a
        # declaration. Never infer from a subsequent collision or a pocket.
        if state.get('free_ball') and not nominated and on!='color' and not timed_out:
            options = {k for k in hits if k in COLORS and k in state['balls'] and not legal(k,on)}
            if len(options)==1:
                free = next(iter(options))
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
        if timed_out:
            foul, failed = '击球超时', False
        if foul:
            # A nominated free ball acquires the value of the ball on, even on a foul.
            involved = hits+objects+list(off_table)
            penalty = max([4,value]+[VALUES.get(k,0) for k in involved if k!=free])
            if on=='color' and target=='color':
                penalty = 7
            gain = 0
        else:
            gain = len(objects) if on=='red' else (value if objects else 0)
    # Practice keeps the colours available even after the last red. Reuse
    # match placement, highest value first, before replacing a scratched cue.
    for k in reversed(COLORS):
        if k in off_table or (k in pots and (not match or on in ('red','color') or foul or k==free)):
            place(final,k)
    if scratch:
        place(final,'cue')
    s['scores'][turn] += gain
    s['scores'][1-turn] += penalty
    s['break_score'] = s['break_score']+gain if gain else 0
    s['best'] = max(s['best'],s['break_score'])
    if not timed_out:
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
    result = dict(points=gain,penalty=penalty,foul=foul,reward=gain-penalty,
                  player=turn,scratch=scratch)
    if match and free and not timed_out:
        result.update(free_ball_used=free, free_ball_on=on)
    return s,result
