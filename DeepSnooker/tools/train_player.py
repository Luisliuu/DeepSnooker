"""Generate labelled routes and train an angle policy. Offline, from synthetic lies only."""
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

for env in ('OMP_NUM_THREADS','OPENBLAS_NUM_THREADS','MKL_NUM_THREADS'):
    os.environ[env]='1'
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))

import numpy as np

from geometry import W,L
from snooker_room import Room,calculate
from sp_rules import SPOTS
from sp_player import aim_at,routes,execution,POCKET_AIM
from sp_cue_net import GRID,PACES,VERSION,features,stroke,sigmoid,predict


def sample(rng,s):
    def point():
        return [rng.uniform(.032,W-.032),rng.uniform(.032,L-.032)]
    while True:
        obj = list(rng.choice(list(SPOTS.values()))) if rng.random()<.22 else point()
        cue = point()
        if rng.random()<.22:
            a,d = rng.random()*math.tau,rng.uniform(.11,.85)
            cue = [obj[0]+d*math.cos(a),obj[1]+d*math.sin(a)]
            if not (.036<cue[0]<W-.036 and .036<cue[1]<L-.036):
                continue
        if math.dist(cue,obj)<.09:
            continue
        b = s['balls'] = dict(cue=cue,red1=obj)
        options = [r for r in routes(s) if r['cut_deg']<73]
        if options:
            break
    r = options[0] if rng.random()<.62 else rng.choice(options)
    q,a = aim_at(b,r)
    pace,up = rng.choice((PACES[0],)*4+PACES)
    q *= pace
    x,scale = features(b,r,POCKET_AIM,q,a,up)
    return x,scale,q,a,up,r


def generate_one(args):
    seed,n = args
    rng = random.Random(seed)
    state = Room('cut',mode='match')._state
    records = []
    for _ in range(n):
        x,scale,q,a,up,r = sample(rng,state)
        y = []
        for index in range(len(GRID)):
            intent = stroke(q,a,up,scale,index)
            actual = execution(intent,[rng.gauss(0,.55) for _ in range(5)])
            try:
                result = calculate(state,actual)
                success = result['points']==1 and result['pots'].get('red1')==r['pocket']
                y.append(float(success))
            except ValueError:
                y.append(-1.)
        records.append(x+y)
    return np.array(records,dtype=np.float32)


def generate(folder,n,seed,workers):
    folder.mkdir(parents=True,exist_ok=True)
    start=perf_counter()
    for split,size,offset in [('train',n,0),('validation',max(128,n//10),1),('test',max(128,n//10),2)]:
        path=folder/(split+'.npz')
        if path.exists():
            with np.load(path,allow_pickle=False) as data:
                if int(data['seed'])!=seed or len(data['x'])!=size:
                    raise ValueError(f'Inconsistent seed or size in {path}')
            continue
        jobs=[(seed+offset*1000000+j,min(32,size-j)) for j in range(0,size,32)]
        parts=[]
        with ProcessPoolExecutor(max_workers=workers) as pool:
            for i,part in enumerate(pool.map(generate_one,jobs),1):
                parts.append(part)
                if i%40==0 or i==len(jobs):
                    print(split,min(i*32,size),'/',size,'elapsed',round(perf_counter()-start,1),flush=True)
        rows=np.concatenate(parts)
        np.savez_compressed(path,x=rows[:,:-len(GRID)],y=rows[:,-len(GRID):],seed=seed)


def metrics(params,x,y):
    pred = predict(x,params)
    valid = y>=0
    best = pred.argmax(axis=1)
    rows = np.arange(len(y))
    middle = GRID.index(0.)
    keep = valid[rows,best]&valid[:,middle]
    original = y[keep,middle]
    chosen = y[rows,best][keep]
    delta = chosen-original
    return dict(rows=len(x),paired=len(delta),failed=int((~valid).sum()),
                brier=float(((pred-y)[valid]**2).mean()),
                default_rate=float(original.mean()),policy_rate=float(chosen.mean()),
                improvement=float(delta.mean()),improvement_se=float(delta.std()/math.sqrt(len(delta))),
                gains=int((delta>0).sum()),losses=int((delta<0).sum()))


def optimize(data,seed,metrics,metric):
    x,y=data['train']
    rng=np.random.default_rng(seed)
    params=dict(mean=x.mean(axis=0),std=np.maximum(x.std(axis=0),.001))
    x=(x-params['mean'])/params['std']
    widths=[x.shape[1],96,64,y.shape[1]]
    for j,(inp,out) in enumerate(zip(widths,widths[1:])):
        params['w'+str(j)] = rng.normal(size=(inp,out))*math.sqrt(2/inp)
        params['b'+str(j)] = np.zeros(out)
    m,v={},{}
    best_loss,best_epoch,step=math.inf,0,0
    log=[]
    for epoch in range(1,151):
        lr=.00025+.002*(1+math.cos(math.pi*epoch/150))*.5
        order=rng.permutation(len(x))
        for start in range(0,len(x),128):
            ix=order[start:start+128]
            z=[x[ix]]
            for j in (0,1):
                z.append(np.maximum(0.,z[-1]@params['w'+str(j)]+params['b'+str(j)]))
            output=sigmoid(z[-1]@params['w2']+params['b2'])
            err=(output-y[ix])*(y[ix]>=0)/len(ix)
            grad={}
            for j in (2,1,0):
                w,b='w'+str(j),'b'+str(j)
                grad[w]=z[j].T@err+.00004*params[w]
                grad[b]=err.sum(axis=0)
                if j:
                    err=(err@params[w].T)*(z[j]>0)
            step+=1
            rate=lr*math.sqrt(1-.999**step)/(1-.9**step)
            for name,g in grad.items():
                m[name]=.9*m.get(name,0.)+.1*g
                v[name]=.999*v.get(name,0.)+.001*g*g
                params[name]-=rate*m[name]/(np.sqrt(v[name])+1.e-8)
        report=metrics(params,*data['validation'])
        log.append(dict(epoch=epoch,**report))
        if report[metric]<best_loss:
            best_loss=report[metric]
            best_epoch=epoch
            best={k:a.copy() for k,a in params.items()}
        if epoch%20==0:
            print('epoch',epoch,'validation',round(report[metric],5),flush=True)
        if epoch-best_epoch>=24:
            break
    return best,best_epoch,widths,log


def fit(folder,seed):
    data={}
    for split in ('train','validation','test'):
        with np.load(folder/(split+'.npz'),allow_pickle=False) as a:
            if int(a['seed'])!=seed:
                raise ValueError('Dataset seed mismatch')
            data[split]=(a['x'].astype(float),a['y'].astype(float))
    best,best_epoch,widths,log=optimize(data,seed,metrics,'brier')
    output=folder/'pot_v1.npz'
    np.savez_compressed(output,version=VERSION,grid=GRID,**best)
    summary=dict(seed=seed,epoch=best_epoch,widths=widths,
                 **{k:metrics(best,*d) for k,d in data.items()})
    (folder/'training.json').write_text(json.dumps(dict(summary=summary,epochs=log),indent=2),encoding='utf8')
    print(json.dumps(summary,indent=2))


def check_one(job):
    """Keep the exact same execution delta for both intents on each new lie."""
    seed,n,model = job
    with np.load(model,allow_pickle=False) as z:
        params = {k:z[k] for k in z.files}
    rng = random.Random(seed)
    state = Room('cut',mode='match')._state
    counts = [0]*5
    for _ in range(n):
        x,scale,q,a,up,route = sample(rng,state)
        delta = [rng.gauss(0,.55) for _ in range(5)]
        answers = []
        for i in (GRID.index(0.),int(predict(x,params).argmax())):
            shot = execution(stroke(q,a,up,scale,i),delta)
            try:
                result = calculate(state,shot)
            except ValueError:
                break
            answers.append(int(result['points']==1 and result['pots'].get('red1')==route['pocket']))
        counts[2*answers[0]+answers[1] if len(answers)==2 else 4] += 1
    return counts


def check(folder,n,seed,workers):
    model = folder/'pot_v1.npz'
    with np.load(model,allow_pickle=False) as z:
        if int(z['version'])!=VERSION or not np.array_equal(z['grid'],GRID):
            raise ValueError('Incompatible model or aim grid')
    # Separate namespace from the train, validation and test RNG seeds.
    jobs = [(f'paired/{seed}/{j}',min(64,n-j),model) for j in range(0,n,64)]
    with ProcessPoolExecutor(max_workers=workers) as pool:
        counts = np.sum(list(pool.map(check_one,jobs)),axis=0).tolist()
    neither,gains,losses,both,failed = counts
    valid = n-failed
    if not valid:
        raise ValueError('No valid pairs')
    report = dict(seed=seed,rows=n,failed=failed,paired=valid,
                  default_rate=(losses+both)/valid,policy_rate=(gains+both)/valid,
                  improvement=(gains-losses)/valid,gains=gains,losses=losses,
                  both=both,neither=neither,weights_sha256=hashlib.sha256(model.read_bytes()).hexdigest())
    (folder/f'paired_{seed}.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(report,indent=2))


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode',choices=['generate','fit','check'])
    p.add_argument('folder',type=Path)
    p.add_argument('--rows',type=int,default=12800)
    p.add_argument('--seed',type=int,default=87301)
    p.add_argument('--workers',type=int,default=10)
    args=p.parse_args()
    if args.workers<1 or args.rows<1:
        p.error('Use positive row and worker counts')
    if args.mode=='check':
        check(args.folder,args.rows,args.seed,args.workers)
    elif args.mode=='generate':
        generate(args.folder,args.rows,args.seed,args.workers)
    else:
        fit(args.folder,args.seed)


if __name__=='__main__':
    main()
