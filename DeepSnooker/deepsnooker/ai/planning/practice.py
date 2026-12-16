"""Practice-mode pot and safety search with a caller-supplied simulator."""
import math
from deepsnooker.common.geometry import segment_dist
from deepsnooker.rules.state import D, legal
from deepsnooker.ai.routes import bearing, routes, aim_at, escape_strokes
from deepsnooker.common.stroke import Stroke


def choose(s, budget, *, alternatives, simulate, practice_shots):
    """Bounded direct-pot search, then a legal contact directly or off a cushion."""
    if s['done']:
        raise ValueError('本局已结束。')
    balls = s['balls']
    if s['mode']=='practice' and not s['shots'] and s['preset'] in practice_shots:
        demo = practice_shots[s['preset']]
        trial=simulate(s,demo)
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
                result = simulate(s,stroke)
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
                    result = simulate(s,stroke)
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
            result = simulate(s,stroke)
        except ValueError:
            continue
        if not result['foul'] and result['first']:
            return dict(action=result['action'],target=result['first'],
                        pocket=result['pots'].get(result['first']),via='rail')
    raise ValueError('直线和一库试算均未找到可执行方案，请手动解球。')
