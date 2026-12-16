"""Run a bounded rollout in an isolated Room or on the shared local table."""
import argparse
from datetime import datetime
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from deepsnooker.physics.cue import CUE_PROFILES
from deepsnooker.physics.schedule import SOLVERS
from deepsnooker.ai.execution import LEVELS
from deepsnooker.environment.room import Room, PRESETS, CLOTHS, UnsupportedStroke


class LiveRoom:
    """Client for a running room_server. A stale action fails instead of being retried."""
    def __init__(self,port=8765):
        self.url = f'http://127.0.0.1:{int(port)}/api/'

    def observe(self):
        with urlopen(self.url+'state', timeout=15) as response:
            return json.load(response)['state']

    def command(self, operation, version, **params):
        body = json.dumps(dict(version=version, **params),allow_nan=False).encode('utf-8')
        req = Request(self.url+operation, body, {'Content-Type':'application/json'})
        try:
            with urlopen(req, timeout=20) as response:
                return json.load(response)
        except HTTPError as exc:
            with exc:
                raise ValueError(json.load(exc)['error']) from exc


def rollout(env, steps, noise=0., *, samples=8, planning_seed=8021):
    """Emit full transitions. A physics failure is an interruption, never an invented reward."""
    for _ in range(steps):
        state = env.observe()
        if state['done'] or len(state['balls'])==1:
            break
        plan = env.suggest(noise=noise,samples=samples,seed=planning_seed)
        response = env.step(plan['action'],noise=noise)
        yield dict(before=state,plan=plan,**response)


def self_play(env,steps,players=('standard','standard'),*,planning_seed=8021):
    """One row per choice, including pass, replacement and frame claims."""
    if env.observe()['mode']!='match' or len(players)!=2 or not all(k in LEVELS for k in players):
        raise ValueError('自我对弈需要计分模式和两位有效的球手。')
    for _ in range(steps):
        state = env.observe()
        if state['done']:
            break
        response = env.player_step(level=players[state['turn']],seed=planning_seed)
        yield dict(before=state,**response)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--preset',choices=PRESETS,default='line')
    p.add_argument('--mode',choices=['match','practice'],default='match')
    p.add_argument('--cloth',choices=CLOTHS,default='standard')
    p.add_argument('--cue-profile',choices=CUE_PROFILES,default='auto')
    p.add_argument('--players',nargs=2,choices=LEVELS,metavar=('A','B'),
                   help='Enable tactical self-play. Each skill level controls its own noise and sample count.')
    p.add_argument('--episodes',type=int,default=1)
    p.add_argument('--steps',type=int,default=16)
    p.add_argument('--noise',type=float,default=0.)
    p.add_argument('--solver',choices=SOLVERS,default='hybrid')
    p.add_argument('--samples',type=int,default=8,help='Paired planning samples per action. Zero uses exact planning.')
    p.add_argument('--planning-seed',type=int,default=8021)
    p.add_argument('--seed',type=int,default=42)
    p.add_argument('--output-dir',help='Parent folder for a new, timestamped run')
    args = p.parse_args()
    if args.episodes<1 or args.steps<1 or not 0<=args.noise<=5:
        p.error('局数和杆数须为正，波动倍数范围 0 至 5。')
    if args.players and (args.mode!='match' or args.noise!=0. or args.samples!=8):
        p.error('自我对弈使用 match 模式，试打次数和波动由两位球手的等级确定。')
    if args.samples<0:
        p.error('试杆次数须为非负整数。')
    if args.preset in ('solo','spin'):
        p.error('AI 选杆需要目标球。单球试算请直接使用 Room.step。')
    base = Path(args.output_dir).resolve() if args.output_dir else Path(__file__).resolve().parent/'runs'
    folder = base/datetime.now().strftime('%Y%m%d_%H%M%S_%f_room')
    folder.mkdir(parents=True)
    from ds_runs import experiment, skill_config
    settings = dict(vars(args),levels=skill_config(args.players or []))
    with experiment('room',settings,dataset='room-presets-v1',folder=folder) as record:
        _evaluate(args,folder,record)


def _evaluate(args,folder,record):
    episodes = []
    with (folder/'transitions.jsonl').open('w',encoding='utf8') as stream:
        for episode in range(args.episodes):
            env = Room(args.preset,mode=args.mode,cloth=args.cloth,seed=args.seed+episode,
                       cue_profile=args.cue_profile,solver=args.solver)
            reason, interruption = 'step_limit', None
            try:
                planning_seed = args.planning_seed+episode*args.steps
                rows = (self_play(env,args.steps,args.players,planning_seed=planning_seed)
                        if args.players else rollout(env,args.steps,args.noise,samples=args.samples,
                                                    planning_seed=planning_seed))
                for row in rows:
                    stream.write(json.dumps(dict(episode=episode,**row),ensure_ascii=False,allow_nan=False)+'\n')
                    if row['done'] or len(row['state']['balls'])==1:
                        reason = 'frame_end' if args.players else 'cleared'
            except UnsupportedStroke as error:
                reason = 'simulation_interrupted'
                interruption = dict(message=str(error),before=env.observe(),
                                    intended=error.intended,action=error.actual)
            except ValueError as error:
                reason = 'no_plan'
                interruption = dict(message=str(error),before=env.observe())
            s = env.observe()
            summary = dict(episode=episode,steps=s['shots'],scores=s['scores'],best=s['best'],stop=reason,
                           winner=s['winner'],ending=s['ending'])
            episodes.append(summary)
            print(summary,flush=True)
            if interruption:
                summary['interruption'] = interruption
                print(interruption['message'],flush=True)
    (folder/'summary.json').write_text(json.dumps(dict(settings=vars(args),episodes=episodes),
                                                   indent=2,ensure_ascii=False),encoding='utf8')
    record.evaluation(episodes)
    interruptions=sum('interruption' in row for row in episodes)
    record.metrics.update(episodes=len(episodes),interrupted=interruptions,
                          shots=sum(row['steps'] for row in episodes))
    if interruptions:
        record.status='interrupted'
    print(folder)


if __name__=='__main__':
    main()
