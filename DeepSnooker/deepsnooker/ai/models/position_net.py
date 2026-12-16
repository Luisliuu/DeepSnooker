"""Six-stroke break value on a legal, settled lie. Inputs use pre-shot information only."""
from functools import lru_cache
import math
from deepsnooker.ai.models import WEIGHTS_DIR

import numpy as np
from deepsnooker.ai.models import pot_net as pot
from deepsnooker.rules.state import CX, CY, VALUES
from deepsnooker.ai import routes as paths

WEIGHTS=WEIGHTS_DIR/'position_v1.npz'
VERSION=1
HORIZON=6


def direct(s,limit=8):
    b=s['balls']
    data=[]
    for r in paths.routes(s)[:limit]:
        if r['cut_deg']>=73:
            continue
        q,a=paths.aim_at(b,r)
        x,scale=pot.features(b,r,paths.POCKET_AIM,q,a,0.)
        data.append((r,q,a,x,scale))
    if not data:
        return []
    estimates=pot.predict([d[3] for d in data],pot.network())
    ranked=[]
    for (r,q,a,x,scale),p in zip(data,estimates):
        i=int(p.argmax())
        prob=float(p[i])*paths._clearance(r)
        value=VALUES.get(r['target'],1)
        ranked.append((prob*(.70+.065*value),prob,value,r,q,a,scale,i,x))
    return sorted(ranked,key=lambda item:-item[0])


def features(s,options=None):
    """Colour, red-cluster and clearance descriptors plus the top three pot routes."""
    if options is None:
        options=direct(s)
    b=s['balls']
    cue=b['cue']
    reds=[p for k,p in b.items() if k.startswith('red')]
    near=[math.dist(p,cue) for p in reds]
    x=[float(s['on']=='red'),float(s['on']=='color'),VALUES.get(s['on'],0),
       len(reds),len(b),abs(cue[0]-CX),cue[1],min(near,default=0.),
       sum(d<.65 for d in near),sum(d<1.1 for d in near),
       len(options),sum(u[1]>.70 for u in options),sum(u[1] for u in options)]
    for name in ('blue','pink','black'):
        p=b.get(name)
        x.extend([math.dist(cue,p) if p else 0.,
                  sum(math.dist(p,t)<.86 for t in reds) if p else 0,
                  max((u[1] for u in options if u[3]['target']==name),default=0.)])
    for j in range(3):
        if len(options)<=j:
            x.extend([0.]*9)
            continue
        _,prob,value,r,q,a,scale,i,v=options[j]
        x.extend([prob,value,v[0],v[2],v[4],v[7],v[9],paths._clearance(r),q])
    return x


@lru_cache(maxsize=1)
def network():
    with np.load(WEIGHTS,allow_pickle=False) as z:
        if int(z['version'])!=VERSION or int(z['horizon'])!=HORIZON:
            raise ValueError('走位网络版本不匹配。')
        return {k:z[k] for k in ('mean','std','w0','b0','w1','b1','w2','b2')}


def evaluate(s,options=None):
    if s['done'] or s['can_claim'] or s['tie_choice']:
        return 0.,0.
    if options is None:
        options=direct(s)
    if not options:
        return 0.,0.
    y=pot.predict(features(s,options),network())
    return float(y[0]),float(7*y[1:].sum())
