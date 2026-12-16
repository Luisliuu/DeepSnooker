"""Angular-only sampling audit, NOT a Pooltool simulator.
Uses only nominally feasible pairs; ignores secondary collisions, jaws and spin.
"""
from pathlib import Path
import json, statistics
import numpy as np
from geometry import D,POCKETS,candidates

def probability(s,shots,angles):
    # In coordinates along and across the cue direction, compute the
    # first intersection and the object ball's departure angle.
    c=np.array(s['balls']['cue'])
    tgt=np.array([s['balls'][a['target']] for a in shots])
    pocket=np.array([POCKETS[a['pocket']] for a in shots])
    theta=np.radians(np.array([a['azimuth_deg'] for a in shots])[:,None]+angles)
    dx,dy=(tgt-c).T
    along=dx[:,None]*np.cos(theta)+dy[:,None]*np.sin(theta)
    cross=dy[:,None]*np.cos(theta)-dx[:,None]*np.sin(theta)
    q=pocket-tgt
    delta=theta+np.arcsin((cross/D).clip(-1,1))-np.arctan2(q[:,1],q[:,0])[:,None]
    hit=(along>0)&(abs(cross)<D)&(np.cos(delta)>0)
    err=abs(np.tan(delta))*np.linalg.norm(q,axis=1)[:,None]
    return (hit&(err<=.010)).mean(1)

def main():
    folder=Path('results')
    cases=json.loads((folder/'test_cases.json').read_text(encoding='utf8'))
    assert len(cases)==200 and all(a['split']=='test' for a in cases)
    rng=np.random.default_rng(3603)
    grid=np.array([statistics.NormalDist(0,.1).inv_cdf((i+.5)/4096) for i in range(4096)])
    records=[]
    for row in cases:
        s=row['layout']
        shots=candidates(s)
        assert (shots[0]['target'],shots[0]['pocket'])==(row['target'],row['pocket'])
        assert (probability(s,shots,np.zeros(1))==1).all()
        truth=probability(s,shots,grid)
        # Independent errors per candidate, same first 20 samples in both budgets
        draws=rng.normal(0,.1,(len(shots),100))
        r=dict(count=len(shots),teacher=float(truth[0]),best=float(truth.max()))
        for n in (20,100):
            estimate=probability(s,shots,draws[:,:n])
            j=int(np.argmax(estimate))
            r['mc'+str(n)]=dict(choice=j,estimated=float(estimate[j]),checked=float(truth[j]))
        records.append(r)
    out=dict(n=len(records),seed=3603,metric='angle-only geometric tolerance, not pot probability',
             pairs=sum(r['count'] for r in records))
    for key in ['teacher','best']:
        out[key]=statistics.mean(r[key] for r in records)
    for key in ['mc20','mc100']:
        out[key]={s:statistics.mean(r[key][s] for r in records) for s in ('estimated','checked')}
    print(json.dumps(out,indent=2))
    (folder/'sampling.json').write_text(json.dumps(dict(summary=out,cases=records),indent=2))
if __name__=='__main__': main()
