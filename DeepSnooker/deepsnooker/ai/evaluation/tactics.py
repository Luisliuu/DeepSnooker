"""Score a resulting lie, including the opponent reply and paired control errors."""
import math
from deepsnooker.ai.models import pot_net as net
from deepsnooker.rules.state import remaining
from deepsnooker.common.geometry import direct_routes
from deepsnooker.rules.visibility import sightlines, snookered
from deepsnooker.ai.evaluation.position import strength
from deepsnooker.ai.execution import execution
from deepsnooker.ai.routes import POCKET_AIM, routes, aim_at, _clearance
from deepsnooker.ai.candidates import _positions, _targets


def _chance(s,learned=False):
    """Estimate the best unobstructed direct continuation or opponent reply."""
    if s['done']:
        return 0.
    # For equal-value reds the non-learned score decreases with cost.
    # Keep the whole shortlist for colour choices and neural scoring.
    if not learned and s['on']=='red' and not s.get('nomination'):
        try:
            options=direct_routes(s,best_only=True)
        except ValueError:
            return 0.
    else:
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
