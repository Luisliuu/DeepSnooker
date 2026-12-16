"""Receding-horizon break planning. All branches are private referee states."""
from dataclasses import asdict

import sp_player as player
import sp_position as pos
import sp_cue_net as pot
from sp_rules import VALUES


def strength(s):
    """Value of keeping the table, in search units, after a legal pot."""
    if s['done'] or s['can_claim']:
        return 24.
    options=pos.direct(s)
    if not options:
        return 0.
    p,points=pos.evaluate(s,options)
    # Reward short pot lines with margin for error and a second way out.
    def quality(option):
        _,chance,value,_,_,_,_,_,x=option
        return (10*chance+1.6*chance**5+.28*value-1.12*min(2.,x[0])
                -1.35*x[4]-.7*x[2]-.65*x[0]*x[2])
    return .55*points+3*p+max(map(quality,options))


def root_shots(lies,budget):
    routes=[]
    for lie in lies:
        for r in player.routes(lie.state)[:8]:
            routes.append((r['cost']-.085*VALUES.get(r['target'],1),lie,r))
    routes.sort(key=lambda row:row[0])
    if not routes:
        return
    yield from player._learned_attacks(routes,budget-16)
    # Add pace and tip combinations for cue-ball control near the high colours.
    for mult,up in ((1.04,-3.),(1.26,-8.),(.97,1.),(1.12,-5.),(1.28,3.),(1.46,-9.),(1.62,-11.),(1.19,1.)):
        for _,lie,r in routes[:2]:
            if r['cut_deg']>=73:
                continue
            b=lie.state['balls']
            q,a=player.aim_at(b,r)
            q*=mult
            x,scale=pot.features(b,r,player.POCKET_AIM,q,a,up)
            curve=pot.predict(x,pot.network())
            i=int(curve.argmax())
            yield player.Candidate(lie,pot.stroke(q,a,up,scale,i),r['target'],'direct',prior=float(curve[i]))


def follow(s,simulate,width):
    """Expand high-probability continuations, legally nominating each colour."""
    if s['done'] or s['can_claim'] or s['tie_choice']:
        return [],0
    options=pos.direct(s)
    moves=[]
    tried=0
    for index,mult,up in ((0,1.,0.),(1,1.,0.),(0,1.18,-4.),(0,.92,3.),(2,1.,0.),
                          (1,1.18,-4.),(0,1.08,-7.),(2,.92,3.)):
        if index>=len(options):
            continue
        _,prob,val,r,q,a,scale,i,x=options[index]
        lie=player.Lie(s,[])
        if s['on']=='color':
            lie=lie.apply('nominate',ball=r['target'])
        if up:
            q*=mult
            x,scale=pot.features(s['balls'],r,player.POCKET_AIM,q,a,up)
            curve=pot.predict(x,pot.network())
            i=int(curve.argmax())
            prob=float(curve[i])*player._clearance(r)
        shot=pot.stroke(q,a,up,scale,i)
        tried+=1
        try:
            out=simulate(lie.state,shot)
        except ValueError:
            continue
        if out['points'] and out['pots'].get(r['target'])==r['pocket']:
            move=step(out,r['target'],shot,lie.decisions)
            future=strength(out['state'])
            score=prob*(out['points']+future)
            moves.append((score,move,out['state'],prob))
            if len(moves)>=width:
                break
    moves.sort(key=lambda m:-m[0])
    return moves,tried


def step(out,target,shot,decisions):
    s=out['state']
    return dict(target=target,pocket=out['pots'].get(target),points=out['points'],
                cue=s['balls']['cue'],action=out['action'],decisions=decisions)


def branch(out,candidate,simulate):
    """Beam search two strokes beyond the opening shot, then a learned leaf."""
    lead=step(out,candidate.target,candidate.stroke,candidate.lie.decisions)
    children,tried=follow(out['state'],simulate,4)
    best=0.
    route=[lead]
    for v,second,s,prob in children[:2]:
        leaves,count=follow(s,simulate,2)
        tried+=count
        value=prob*second['points']
        line=[lead,second]
        if leaves:
            value+=prob*leaves[0][0]
            line.append(leaves[0][1])
        elif s['done'] or s['can_claim']:
            value=v
        if value>best:
            best,route=value,line
    return best,route,tried


def search(lies,simulate,ctx,draws,budget):
    """Shortlist positional shots, test execution risk, and look ahead on good lines."""
    shortlist=[]
    tried=0
    for p in root_shots(lies,budget):
        tried+=1
        try:
            out=simulate(p.lie.state,p.stroke)
        except ValueError:
            continue
        if not out['points'] or p.target not in out['pots']:
            continue
        p.stroke=player.Stroke(**out['action'])
        p.pocket=out['pots'][p.target]
        p.value=out['points']+strength(out['state'])+7*p.prior
        shortlist.append((p,out))
    shortlist.sort(key=lambda item:-item[0].value)
    ranked=[]
    # Do not let six pace variants of a single target crowd out alternatives.
    diverse,extra=[],[]
    for item in shortlist:
        p=item[0]
        group=diverse if sum(q.target==p.target for q,_ in diverse)<3 else extra
        group.append(item)
    for p,out in (diverse+extra)[:7]:
        trial=player._trial(p,simulate,ctx,draws)
        consistency=trial['scored']/len(draws)
        trial['value']=round(trial['value']+3*p.prior-10*(1.-consistency),4)
        ranked.append((p,trial,out))
    ranked.sort(key=lambda item:-item[1]['value'])
    plans={}
    for p,trial,out in ranked[:3]:
        future,route,count=branch(out,p,simulate)
        tried+=count
        trial['value']=round(trial['value']+.24*(future-15.)*trial['scored']/len(draws),4)
        plans[id(p)]=route
    # Search the provisional winner as well if a weak continuation pushed
    # every initially expanded line below an unexpanded one.
    if ranked:
        p,trial,out=max(ranked,key=lambda item:item[1]['value'])
        if id(p) not in plans:
            _,route,count=branch(out,p,simulate)
            tried+=count
            plans[id(p)]=route
    return [(p,r) for p,r,_ in ranked],plans,tried
