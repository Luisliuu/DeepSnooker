"""One visit per player on the standard line, with paired execution seeds."""
import argparse
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
from time import perf_counter

for key in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[key]='1'
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

from deepsnooker.environment.room import Room, UnsupportedStroke
from deepsnooker.ai.execution import LEVELS


def visit(job):
    level,seed,noise,without_value,frames = job
    from contextlib import ExitStack
    from unittest.mock import patch
    from deepsnooker.ai.models import position_net as sp_position
    with ExitStack() as stack:
        if without_value:
            stack.enter_context(patch.object(sp_position,'evaluate',return_value=(0.,0.)))
        if noise is not None:
            stack.enter_context(patch.dict(LEVELS,{level:(noise,*LEVELS[level][1:])}))
        return play(level,seed,frames)


def play(level,seed,frames):
    env=Room('line',mode='match',seed=seed)
    t=perf_counter()
    shots=[]
    failed=None
    for _ in range(40):
        try:
            r=env.player_step(level=level,seed=seed+1000000,frames=frames)
        except UnsupportedStroke as err:
            failed=str(err)
            break
        p,s=r['plan'],r['state']
        shots.append(dict(target=p.get('target'),pocket=p.get('pocket'),cue=s['balls']['cue'],
                          shot=r['action'],points=r.get('points'),on=s['on'],strategy=p['strategy'],
                          decisions=p['decisions'],score=s['scores'][0],foul=r.get('foul'),
                          route=p.get('sequence',[])))
        if not r.get('points') or s['done'] or s['turn']!=0:
            break
    return dict(seed=seed,level=level,noise=LEVELS[level][0],score=env.observe()['best'],
                failed=failed,seconds=round(perf_counter()-t,2),shots=shots)


def report(rows):
    good=[r['score'] for r in rows if not r['failed']]
    return dict(attempts=len(rows),failed=len(rows)-len(good),high=max(good,default=0),
                mean=round(sum(good)/len(good),2) if good else None,
                fifties=sum(v>=50 for v in good),centuries=sum(v>=100 for v in good))


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('folder',type=Path)
    ap.add_argument('--level',choices=LEVELS,required=True)
    ap.add_argument('--frames',action='store_true',help='Use the live trajectory solver for executed shots.')
    ap.add_argument('--noise',type=float)
    ap.add_argument('--without-value',action='store_true',
                    help='Disable both position network outputs, keeping the search and pot network unchanged.')
    ap.add_argument('--seed',type=int,default=31901)
    ap.add_argument('--count',type=int,default=24)
    ap.add_argument('--workers',type=int,default=8)
    a=ap.parse_args()
    if a.count<=0 or a.workers<=0 or (a.noise is not None and not 0<=a.noise<=5):
        ap.error('Invalid count, workers or noise')
    a.folder.mkdir(parents=True)
    from ds_runs import experiment, skill_config
    settings = dict(vars(a),levels=skill_config([a.level]))
    with experiment('break',settings,dataset='line-v1') as record:
        print('Experiment',record.folder,flush=True)
        _evaluate(a,record)


def _evaluate(a,record):
    rows=[]
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        jobs=[pool.submit(visit,(a.level,a.seed+i,a.noise,a.without_value,a.frames)) for i in range(a.count)]
        for job in as_completed(jobs):
            r=job.result()
            (a.folder/f"{r['seed']}.json").write_text(json.dumps(r,indent=2,ensure_ascii=False),encoding='utf8')
            rows.append({k:v for k,v in r.items() if k!='shots'})
            rows.sort(key=lambda x:x['seed'])
            print(r['seed'],r['score'],r['seconds'],r['failed'] or '',flush=True)
            (a.folder/'summary.json').write_text(json.dumps(dict(summary=report(rows),without_value=a.without_value,frames=a.frames,visits=rows),indent=2),encoding='utf8')
    record.metrics.update(report(rows))
    record.evaluation(rows)
    print(report(rows))
    if report(rows)['failed']:
        raise SystemExit('Some visits were interrupted')


if __name__=='__main__':
    main()
