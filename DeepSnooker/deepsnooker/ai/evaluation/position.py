"""Estimate the value of keeping the table after a legal pot."""
from deepsnooker.ai.models import position_net as pos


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
