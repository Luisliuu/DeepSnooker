"""Matched position-network ablation. Synthetic fixtures only, no imported matches."""
import argparse
from contextlib import nullcontext
import json
import os
from pathlib import Path
from statistics import mean
import sys
from unittest.mock import patch

for name in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','MKL_NUM_THREADS'):
    os.environ[name] = '1'
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))

from ds_runs import experiment, skill_config
from deepsnooker.environment.room import Room, UnsupportedStroke, calculate
from deepsnooker.ai.planning import player as sp_player
from deepsnooker.ai.models import position_net as sp_position
from tools import arena

SUITE = ROOT/'benchmarks/suite.json'


def run_case(name, cfg, profile, seed, directory):
    case = cfg['cases'][name]
    level, opponent = cfg['level'], cfg['opponent']
    planning = seed + cfg['planning_seed_offset']
    if name == 'Match':
        games = []
        for seats in ((level,opponent), (opponent,level)):
            result = arena.play((directory, profile['match_preset'], seed, seats, profile['match_limit']))
            if result['planning_seed'] != seed+cfg['match_planning_seed_offset']:
                raise ValueError('Arena planning seed drift')
            games.append(result)
        if not all(game['done'] and not game['error'] for game in games):
            return dict(value=None, games=games, error='Incomplete seat pair')
        return dict(value=mean(game['winner']==level for game in games), games=games)

    room = Room(case.get('preset','practice'), mode='match', seed=seed,
                cloth=cfg['cloth'], solver=cfg['solver'])
    if 'balls' in case:
        room.reset(balls=case['balls'], mode='match')
    if name=='Endgame':
        choices=[]
        for situation in case['situations']:
            state = dict(room.observe(), scores=situation['scores'])
            decision=sp_player.plan(state, calculate, level=level, seed=planning)
            choices.append(decision['strategy'])
        return dict(value=mean(v==s['expected'] for v,s in zip(choices,case['situations'])), choices=choices)

    trials = []
    def shoot(player):
        turn = room.player_step(level=player, seed=planning)
        trials.append(dict(player=player, strategy=turn['plan']['strategy'], first=turn.get('first'),
                           points=turn.get('points',0), foul=turn.get('foul'),
                           action=turn['action'], decisions=turn['plan']['decisions']))
        return turn

    first = shoot(level)
    legal = not first.get('foul') and first['action'] is not None
    scored = legal and first.get('points',0)>0
    if name=='Potting':
        value = scored
    elif name=='Position':
        value = scored and not first['done'] and first['state']['turn']==0 and shoot(level).get('points',0)>0
    elif name=='Break':
        turn = first
        while (len(trials)<profile['break_limit'] and turn.get('points')
               and not turn['done'] and turn['state']['turn']==0):
            turn = shoot(level)
        value = room.observe()['best']
    elif name=='Safety':
        value = (legal and first['plan']['strategy']=='safety' and first['state']['turn']==1
                 and not first['done'] and not shoot(opponent).get('points'))
    elif name=='Escape':
        value = legal and first.get('first')=='red1'
    else:
        raise ValueError(name)
    return dict(value=int(value),shots=trials)


def summarize(rows):
    paired = [r for r in rows if all(r[v]['value'] is not None for v in ('on','off'))]
    def avg(key):
        return mean(r[key]['value'] for r in paired) if paired else None
    gaps = [r['on']['value']-r['off']['value'] for r in paired]
    return dict(attempts=len(rows), paired=len(paired), excluded=len(rows)-len(paired),
                better=sum(d>0 for d in gaps), equal=gaps.count(0), worse=sum(d<0 for d in gaps),
                on=avg('on'), off=avg('off'),
                delta=mean(gaps) if gaps else None)


def run(profile_name, count=None, categories=None, *, root=None):
    cfg=json.loads(SUITE.read_text(encoding='utf8'))
    profile=cfg['profiles'][profile_name]
    categories=list(cfg['cases'] if categories is None else categories)
    count = profile['count'] if count is None else count
    if count<1 or not categories or len(set(categories))!=len(categories) or not set(categories)<=cfg['cases'].keys():
        raise ValueError('Expected positive count and distinct known categories')
    if cfg['level'] not in sp_player.POSITION_LEVELS or cfg['opponent'] in sp_player.POSITION_LEVELS:
        raise ValueError('Only the candidate may depend on the position network')
    if (cfg['cloth'],cfg['solver'])!=('standard','hybrid'):
        raise ValueError('Arena uses the standard cloth and hybrid solver')
    settings = dict(cfg, profile=profile_name, selected=categories, count=count,
                    levels=skill_config([cfg['level'],cfg['opponent']]))
    with experiment('benchmark',settings,dataset=cfg['version'],inputs={'suite':SUITE},root=root) as rec:
        print(rec.folder,flush=True)
        for variant in ('on','off'):
            (rec.folder/variant).mkdir()
        rows={k:[] for k in categories}
        for name in categories:
            for seed in range(cfg['seed'],cfg['seed']+count):
                trial={'seed':seed}
                for variant in ('on','off'):
                    # Keep the same beam search, shot noise, opponents and seed stream.
                    ctx=(nullcontext() if variant=='on' else
                         patch.object(sp_position,'evaluate',return_value=(0.,0.)))
                    with ctx:
                        try:
                            trial[variant]=run_case(name,cfg,profile,seed,rec.folder/variant)
                        except UnsupportedStroke as exc:
                            trial[variant]=dict(value=None,error=str(exc),actual=exc.actual)
                rows[name].append(trial)
                rec.metrics[name]=summarize(rows[name])
                rec.evaluation(rows)
            print(name,rec.metrics[name],flush=True)
        if any(m['excluded'] for m in rec.metrics.values()):
            raise RuntimeError('Incomplete pairs excluded. Inspect evaluation.json.')
    return rec.folder


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile',choices=['smoke','full'],default='smoke')
    parser.add_argument('--count',type=int)
    parser.add_argument('--categories',nargs='+')
    args=parser.parse_args()
    run(args.profile,args.count,args.categories)
