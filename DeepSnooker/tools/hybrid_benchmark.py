"""Compare the two endpoint schedulers on identical strokes, including rail and rack stress."""
import argparse
import csv
from datetime import datetime
import json
import math
from pathlib import Path
import random
import statistics
import sys
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from deepsnooker.environment.room import Room, bearing, calculate, action
from multiball_benchmark import layouts


def cases(full):
    rng = random.Random(803)
    for name,q,a in [('solo',1.9,78),('cut',.971,0),('draw',2.7,0),('line',.967,158.58779),
                     ('practice',1.178,68.88197),('jump',4,90),('masse',5,90),('rack',.86,86.99212)]:
        state = Room(name).observe()
        base = state['practice_shot'] or dict(drive=q,azimuth_deg=a,up_mm=-12 if name=='draw' else 0)
        for i in range(36 if full else 4):
            shot = dict(base)
            if i:
                shot.update(drive=q*rng.uniform(.8,1.18),azimuth_deg=a+rng.uniform(-.6,.6))
                if name not in ('masse','draw'):
                    shot.update(left_mm=rng.uniform(-3,3),up_mm=rng.uniform(-3,3))
            yield name,state,action(shot)
    for i in range(120 if full else 10):
        r = Room('jump' if i%2 else 'solo',cloth='fast' if i%3 else 'standard')
        yield 'wide',r.observe(),action(dict(drive=rng.uniform(.1,8),azimuth_deg=rng.uniform(0,360),
                                       elevation_deg=rng.uniform(0,85),left_mm=rng.uniform(-9,9),
                                       up_mm=rng.uniform(-9,9)))
    for key,balls in layouts():
        state = Room().reset(balls=balls)
        a = bearing(balls['cue'],balls['red1'])
        for q in (1.2,1.8,2.4,3.):
            for k in (range(-10,11) if full else (-1,0,1)):
                yield key,state,action(dict(drive=q,azimuth_deg=a+k*.1))


def signature(result):
    return (result['first_contacts'],result['pots'],result['off_table'],result['foul'],
            result['points'],result['penalty'],result['state']['on'],result['state']['done'],
            result['state']['balls'].keys(),[e['ball'] for e in (result['flight'] or {}).get('over',[])],
            [(e['kind'],e.get('ball'),e.get('balls')) for e in result['events'] if not e.get('support')])


def compare(full=False,repeats=1):
    for index,(name,state,move) in enumerate(cases(full)):
        times = {'legacy':[],'hybrid':[]}
        results = {}
        errors = {}
        for iteration in range(repeats):
            for solver in (list(times)[::1 if (index+iteration)%2 else -1]):
                case = dict(state,solver=solver)
                start = perf_counter()
                try:
                    results[solver] = calculate(case,move)
                except ValueError as exc:
                    errors[solver] = str(exc)
                times[solver].append((perf_counter()-start)*1000)
        row = dict(case=index,layout=name,drive=move.drive,azimuth=move.azimuth_deg,
                   legacy_ms=statistics.median(times['legacy']),hybrid_ms=statistics.median(times['hybrid']),
                   events_equal=False,max_gap_mm=None,error=json.dumps(errors,ensure_ascii=False) if errors else '')
        if not errors:
            a,b = results['legacy'],results['hybrid']
            row['events_equal'] = signature(a)==signature(b)
            x,y = a['state']['balls'],b['state']['balls']
            if x.keys()==y.keys():
                row['max_gap_mm'] = max(math.dist(x[k],y[k]) for k in x)*1000
        yield row


def summary(rows):
    good = [r for r in rows if not r['error']]
    stats = dict(cases=len(rows),completed=len(good),events_equal=sum(r['events_equal'] for r in good),
                 max_gap_mm=max((r['max_gap_mm'] for r in good if r['max_gap_mm'] is not None),default=None))
    for k in ('legacy','hybrid'):
        stats[k+'_ms'] = round(sum(r[k+'_ms'] for r in rows),4)
    stats['speedup'] = round(stats['legacy_ms']/stats['hybrid_ms'],2)
    return stats


if __name__=='__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--full',action='store_true')
    p.add_argument('--repeats',type=int,default=1)
    args = p.parse_args()
    if args.repeats<1:
        p.error('repeats must be positive')
    folder = ROOT/'runs'/datetime.now().strftime('%Y%m%d_%H%M%S_%f_hybrid')
    folder.mkdir(parents=True)
    print(folder,flush=True)
    rows = list(compare(args.full,args.repeats))
    with (folder/'cases.csv').open('w',encoding='utf-8-sig',newline='') as f:
        writer = csv.DictWriter(f,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    report = dict(settings=vars(args),overall=summary(rows),
                  groups={k:summary([r for r in rows if r['layout']==k]) for k in sorted({r['layout'] for r in rows})})
    (folder/'summary.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(report['overall'])
    if any(r['error'] or not r['events_equal'] or r['max_gap_mm']>.01 for r in rows):
        raise SystemExit('Review cases.csv: interruption, outcome mismatch or position change > 0.01 mm')
