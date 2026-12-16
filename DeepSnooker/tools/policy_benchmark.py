"""Evaluate two selectors on the same layouts and independent execution errors."""
import argparse
from datetime import datetime
import json
from pathlib import Path
import random
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from deepsnooker.environment.room import Room


def positions(n):
    rng = random.Random(82355)
    for name in ('line','practice'):
        env = Room(name,mode='match')
        initial = env.observe()['balls']
        for i in range(n):
            balls = initial.copy()
            if i:
                for _ in range(100):
                    balls['cue'] = [rng.uniform(.12,1.65),rng.uniform(.23,3.2)]
                    try:
                        env.reset(balls=balls)
                    except ValueError:
                        continue
                    break
                else:
                    raise ValueError('Could not place the cue ball')
            yield name,i,env


def compare(args):
    for j,(name,i,env) in enumerate(positions(args.layouts)):
        item = dict(layout=name,index=i,cue=env.observe()['balls']['cue'],validation_seed=623000+j)
        try:
            exact = env.suggest()
            proposed = env.suggest(noise=args.noise,samples=args.samples,seed=8021+j)
        except ValueError as exc:
            yield dict(item,skip=str(exc))
            continue
        actions = [p['action'] for p in (exact,proposed)]
        a,b = env.evaluate(actions,noise=args.noise,samples=args.trials,seed=item['validation_seed'])
        yield dict(item,changed=actions[0]!=actions[1],candidates=proposed.get('candidates',1),
                   exact=a,planned=b)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--layouts',type=int,default=8,help='Starting positions per layout')
    parser.add_argument('--trials',type=int,default=48)
    parser.add_argument('--noise',type=float,default=1.)
    parser.add_argument('--samples',type=int,default=8)
    args = parser.parse_args()
    if min(args.layouts,args.trials,args.samples)<1 or not 0<args.noise<=5:
        parser.error('positive counts and a non-zero noise level up to 5 are required')
    folder = ROOT/'runs'/datetime.now().strftime('%Y%m%d_%H%M%S_%f_policy')
    folder.mkdir(parents=True)
    print(folder,flush=True)
    cases = list(compare(args))
    complete = [r for r in cases if 'skip' not in r and
                r['exact']['completed']==r['planned']['completed']==args.trials]
    summary = dict(layouts=len(cases),complete=len(complete),changed=sum(r['changed'] for r in complete))
    for key in ('exact','planned'):
        summary[key] = {m:sum(r[key][m] for r in complete)/len(complete) if complete else None
                        for m in ('p_score','p_foul','mean_reward','p_score_and_next')}
    report = dict(settings=vars(args),summary=summary,cases=cases)
    (folder/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf8')
    print(summary)
