"""Direct scoring candidates, with optional pot-network ranking."""
from dataclasses import replace
from deepsnooker.ai.models import pot_net as net
from deepsnooker.rules.state import VALUES
from deepsnooker.common.stroke import Stroke
from deepsnooker.ai.routes import POCKET_AIM, routes, aim_at, _clearance
from deepsnooker.ai.candidates import Candidate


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
