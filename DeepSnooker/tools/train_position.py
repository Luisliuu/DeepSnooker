"""Generate simulator visits on fresh layouts and fit a six-stroke position network."""
import argparse
from concurrent.futures import ProcessPoolExecutor
import hashlib
import json
import math
import os
from pathlib import Path
import random
import sys
from time import perf_counter

for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[key]='1'
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

import numpy as np
from deepsnooker.environment.room import Room, calculate
from deepsnooker.rules.referee import SPOTS,CX
from deepsnooker.ai.routes import POCKET_AIM
from deepsnooker.ai.execution import execution
from deepsnooker.ai.models import position_net as pos
from deepsnooker.ai.models import pot_net as pot


def new_lie(rng):
    env=Room('line',mode='match')
    b={k:list(v) for k,v in SPOTS.items()}
    # Jittered line, open reds and a loose pack. Never use the exact benchmark.
    style=rng.randrange(3)
    n=rng.randint(1,15)
    for i in range(n):
        for _ in range(500):
            if style==0:
                p=[CX+rng.uniform(-.06,.06),rng.uniform(1.24,3.14)]
            elif style==1:
                p=[rng.uniform(.14,1.64),rng.uniform(.43,3.35)]
            else:
                p=[rng.uniform(.65,1.13),rng.uniform(2.61,3.15)]
            if min(math.dist(p,t) for t in b.values())>.06:
                b[f'red{i+1}']=p
                break
    while True:
        p=[rng.uniform(.14,1.64),rng.uniform(.42,3.39)]
        if rng.random()<.72:
            base=rng.choice(list(b.values()))
            p=[base[0]+rng.uniform(-.54,.54),base[1]+rng.uniform(-.5,.5)]
        if .06<p[0]<1.71 and .06<p[1]<3.50 and min(math.dist(p,t) for t in b.values())>.085:
            break
    b['cue']=p
    s=env.reset(mode='match',balls=b)
    if rng.random()<.38:
        s['on']='color'
    return s


def policy(s,options):
    # Small teacher search. Evaluate clean pots and the best remaining direct route.
    best=None
    for j,(index,mult,up) in enumerate(((0,1,0),(1,1,0),(0,1.18,-4),(0,.92,3),(2,1,0),(1,1.18,-4),(0,1.08,-7),(0,1.28,0))):
        if index>=len(options):
            continue
        _,prob,val,r,q,a,scale,i,x=options[index]
        q*=mult
        if up or mult!=1:
            x,_=pot.features(s['balls'],r,POCKET_AIM,q,a,up)
            i=int(pot.predict(x,pot.network()).argmax())
        shot=pot.stroke(q,a,up,scale,i)
        state=dict(s,nomination=r['target']) if s['on']=='color' else s
        try:
            out=calculate(state,shot)
        except ValueError:
            continue
        if out['points']:
            nxt=pos.direct(out['state'],4) if not out['done'] else []
            score=val*.65+prob*4+5*(nxt[0][0] if nxt else 0.)
            if best is None or score>best[0]:
                best=score,state,shot
        if best and j>=3:
            break
    return best


def labels(points,finished):
    rows=[]
    for j in range(len(points)):
        future=points[j:j+pos.HORIZON]
        rows.append([int(future[0]>0)]+[min(7,x)/7 for x in future]+
                    [0. if finished else -1.]*(pos.HORIZON-len(future)))
    return rows


def visit(seed):
    rng=random.Random(seed)
    s=new_lie(rng)
    x,points=[],[]
    finished=True
    for _ in range(20):
        options=pos.direct(s)
        pick=policy(s,options)
        if pick is None:
            x.append(pos.features(s,options))
            points.append(0)
            break
        _,prepared,shot=pick
        actual=execution(shot,[rng.gauss(0,.55) for _ in range(5)])
        try:
            out=calculate(prepared,actual)
        except ValueError:
            finished=False
            break
        x.append(pos.features(s,options))
        points.append(out['points'])
        s=out['state']
        if not out['points'] or s['done'] or s['can_claim']:
            break
    else:
        finished=False
    return x,labels(points,finished)


def generate(folder,n,seed,workers):
    folder.mkdir(parents=True,exist_ok=False)
    start=perf_counter()
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for split,size in [('train',n),('validation',n//8),('test',n//8)]:
            x,y,ids=[],[],[]
            keys=[f'position-v1/{seed}/{split}/{i}' for i in range(size)]
            for i,(xs,ys) in enumerate(pool.map(visit,keys,chunksize=3),1):
                x.extend(xs)
                y.extend(ys)
                ids.extend([i]*len(xs))
                if i%400==0 or i==size:
                    print(split,i,'visits',len(x),'positions',round(perf_counter()-start,1),'s',flush=True)
            np.savez_compressed(folder/(split+'.npz'),x=x,y=y,visit=ids,seed=seed,visits=size)


def fit(folder,seed):
    from tools.train_player import optimize
    data={}
    sizes={}
    for split in ('train','validation','test'):
        with np.load(folder/(split+'.npz'),allow_pickle=False) as z:
            if int(z['seed'])!=seed:
                raise ValueError('Dataset seed mismatch')
            data[split]=(z['x'],z['y'])
            sizes[split]=int(z['visits'])
    train_y=data['train'][1]
    valid=train_y[:, -1]>=0
    mean=7*train_y[valid,1:].sum(axis=1).mean()
    def metrics(params,x,y):
        predicted=pot.predict(x,params)
        mask=y[:,-1]>=0
        actual=y[mask,1:].sum(axis=1)*7
        expected=predicted[mask,1:].sum(axis=1)*7
        return dict(rows=len(x),complete=int(mask.sum()),brier=float(np.mean((predicted[:,0]-y[:,0])**2)),
                    rmse=float(np.sqrt(np.mean((expected-actual)**2))),
                    constant_rmse=float(np.sqrt(np.mean((mean-actual)**2))),
                    mean_points=float(actual.mean()),predicted_points=float(expected.mean()))
    best,epoch,widths,log=optimize(data,seed,metrics,'rmse')
    path=folder/'position_v1.npz'
    np.savez_compressed(path,version=pos.VERSION,horizon=pos.HORIZON,**best)
    report=dict(seed=seed,widths=widths,epoch=epoch,visits=sizes,
                pot_sha256=hashlib.sha256(pot.WEIGHTS.read_bytes()).hexdigest(),
                weights_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                **{key:metrics(best,*ds) for key,ds in data.items()})
    (folder/'training.json').write_text(json.dumps(dict(summary=report,epochs=log),indent=2),encoding='utf8')
    print(json.dumps(report,indent=2))


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('mode',choices=['generate','fit'])
    ap.add_argument('folder',type=Path)
    ap.add_argument('--visits',type=int,default=4800)
    ap.add_argument('--workers',type=int,default=12)
    ap.add_argument('--seed',type=int,default=50217)
    a=ap.parse_args()
    if a.visits<8 or a.workers<1:
        ap.error('Need at least eight visits and one worker')
    from ds_runs import train
    train('position', a, generate, fit)


if __name__=='__main__':
    main()
