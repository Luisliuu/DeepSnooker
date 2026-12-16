"""Paired, seat-reversed frame benchmark with separate execution and search RNGs."""
import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import hashlib
import json
import os
from pathlib import Path
import sys
from time import perf_counter

for name in ('OPENBLAS_NUM_THREADS','MKL_NUM_THREADS','OMP_NUM_THREADS'):
    os.environ[name]='1'
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))

from room_train import self_play
from deepsnooker.environment.room import Room, UnsupportedStroke
from deepsnooker.ai.models.pot_net import WEIGHTS
from deepsnooker.ai.execution import LEVELS, POSITION_LEVELS


def turns(room,limit,players,planning_seed,failed):
    try:
        yield from self_play(room,limit,players,planning_seed=planning_seed)
    except UnsupportedStroke as exc:
        # A solver interruption is neither a legal outcome nor a player's loss.
        failed.update(message=str(exc),intended=exc.intended,actual=exc.actual,state=room.observe())


def play(job):
    folder,preset,seed,players,limit = job
    start = perf_counter()
    room = Room(preset,mode='match',seed=seed)
    path = folder/f'{seed}_{players[0]}.jsonl'
    stats = {k:dict(shots=0,points=0,fouls=0,high_break=0) for k in players}
    planning_seed = seed+5000000
    failed = {}
    with path.open('x',encoding='utf8') as f:
        for row in turns(room,limit,players,planning_seed,failed):
            p = players[row['player']]
            state = row['state']
            action = row['action']
            if action is not None:
                stats[p]['shots'] += 1
                stats[p]['points'] += row['points']
                stats[p]['fouls'] += int(bool(row['foul']))
                stats[p]['high_break'] = max(stats[p]['high_break'],state['break_score'])
            record = dict(player=p,scores=state['scores'],strategy=row['plan']['strategy'],
                          decisions=row['plan']['decisions'],action=action,points=row.get('points'),
                          foul=row.get('foul'),shot=state['shots'])
            print(json.dumps(record,ensure_ascii=False),file=f)
    if failed:
        path.with_suffix('.error.json').write_text(json.dumps(failed,ensure_ascii=False,indent=2),encoding='utf8')
    s = room.observe()
    winner = players[s['winner']] if s['done'] and s['winner'] is not None else None
    return dict(seed=seed,planning_seed=planning_seed,first=players[0],done=s['done'],
                score=dict(zip(players,s['scores'])),winner=winner,stats=stats,error=failed.get('message'),
                seconds=round(perf_counter()-start,2))


def summarize(games,players):
    complete = [g for g in games if g['done']]
    summary = dict(completed=len(complete),truncated=len(games)-len(complete))
    for p in players:
        summary[p] = dict(wins=sum(g['winner']==p for g in complete),
                          opened_wins=sum(g['winner']==p==g['first'] for g in complete),
                          score=sum(g['score'][p] for g in complete),
                          high_break=max((g['stats'][p]['high_break'] for g in complete),default=0),
                          **{k:sum(g['stats'][p][k] for g in complete) for k in ('shots','points','fouls')})
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('--preset',choices=['rack','line','cut'],default='rack')
    parser.add_argument('--players',nargs=2,choices=LEVELS,default=['master','expert'])
    parser.add_argument('--seed',type=int,default=64013)
    parser.add_argument('--pairs',type=int,default=10)
    parser.add_argument('--workers',type=int,default=8)
    parser.add_argument('--limit',type=int,default=240)
    opt = parser.parse_args()
    a,b = opt.players
    if a==b or min(opt.limit,opt.pairs,opt.workers)<1:
        parser.error('Specify distinct players and positive counts')
    opt.out.mkdir(parents=True)
    from ds_runs import experiment, skill_config
    settings = dict(vars(opt), levels=skill_config(opt.players))
    with experiment('arena',settings,dataset='room-presets-v1') as record:
        print('Experiment',record.folder,flush=True)
        _evaluate(opt,record)


def _evaluate(opt,record):
    a,b = opt.players
    games=[]
    meta=dict(preset=opt.preset,players=opt.players,limit=opt.limit,
              levels={p:LEVELS[p] for p in opt.players},pairs=opt.pairs,seed=opt.seed)
    if set(POSITION_LEVELS).intersection(opt.players):
        from deepsnooker.ai.models.position_net import WEIGHTS as position_weights
        meta['position_sha256']=hashlib.sha256(position_weights.read_bytes()).hexdigest()
    if 'master' in opt.players or 'position_sha256' in meta:
        meta['weights_sha256'] = hashlib.sha256(WEIGHTS.read_bytes()).hexdigest()
    with ProcessPoolExecutor(max_workers=opt.workers) as pool:
        jobs = [pool.submit(play,(opt.out,opt.preset,opt.seed+i,order,opt.limit))
                for i in range(opt.pairs) for order in ((a,b),(b,a))]
        for f in as_completed(jobs):
            g = f.result()
            games.append(g)
            games.sort(key=lambda x:(x['seed'],x['first']))
            totals = summarize(games,opt.players)
            report = dict(config=meta,totals=totals,games=games)
            (opt.out/'summary.json').write_text(json.dumps(report,indent=2),encoding='utf8')
            print(len(games),g['seed'],g['first'],g['score'],g['winner'],g['seconds'],g['error'] or '',flush=True)
    record.metrics.update(totals)
    record.evaluation(report)
    print(totals)
    if totals['truncated']:
        raise SystemExit('Incomplete games excluded. Inspect *.error.json or increase --limit for timeouts.')


if __name__=='__main__':
    main()
