"""Small AI3603 eight-ball reproduction, isolated from the snooker simulator."""
import argparse
from importlib.metadata import version
import json
from pathlib import Path
import signal
import sys
import time
from unittest.mock import patch

from manage import AGENT, FORK, ROOT, revision, write_json

AGENT_COMMIT = 'b04878e6e41c916e64255aed4b9d5f6a2511ab7d'
FORK_COMMIT = '8b8d6689626946b3a207ba8a18766a3ff454c4de'


def play(folder, games):
    if revision(AGENT) != AGENT_COMMIT or revision(FORK) != FORK_COMMIT:
        raise RuntimeError('课程源码版本有变化，请核对后再复现。')
    with patch.object(Path, 'home', return_value=ROOT/'.cache/course'):
        import pooltool as pt
    engine = version('pooltool-billiards')
    if not Path(pt.__file__).is_relative_to(sys.prefix) or FORK_COMMIT[:7] not in engine:
        raise RuntimeError('请检查 .venv-sjtu 引擎版本。')
    sys.path.insert(0, str(AGENT))
    from agents import BasicAgent, GreedyAgentv5, basic_agent
    from poolenv import PoolEnv
    from utils import set_random_seed
    from threadpoolctl import threadpool_limits

    # The original reward wrapper swallows AttributeError on Windows (no SIGALRM).
    # Discard slow samples after they finish. manage.py bounds the whole process.
    stats = dict(calls=0, completed=0, slow=0)
    def windows_simulation(shot, timeout=3):
        stats['calls'] += 1
        start = time.perf_counter()
        pt.simulate(shot, inplace=True)
        if time.perf_counter() - start > timeout:
            stats['slow'] += 1
            return False
        stats['completed'] += 1
        return True

    windows = not hasattr(signal, 'SIGALRM')
    if windows:
        basic_agent.simulate_with_timeout = windows_simulation
    summary = dict(agent_commit=AGENT_COMMIT, fork_commit=FORK_COMMIT, engine=engine,
                   origin=pt.__file__, windows_timeout_adapter=windows, workers=1, seed=42,
                   games=[], requested=games, wins=0, losses=0, draws=0)
    set_random_seed(enable=True, seed=42)
    env = PoolEnv()
    players = [BasicAgent(), GreedyAgentv5(num_workers=1)]
    with threadpool_limits(limits=1):
        for i in range(games):
            group = ('solid','solid','stripe','stripe')[i % 4]
            env.reset(target_ball=group)
            seats = dict(A=players[i % 2], B=players[(i+1) % 2])
            game = dict(first=type(seats['A']).__name__, group=group, strokes=[])
            while True:
                seat = env.get_curr_player()
                agent = seats[seat]
                before = stats.copy()
                start = time.perf_counter()
                balls, targets, table = env.get_observation(seat)
                # PoolEnv returns deep copies. The fork resets both histories at
                # the start of every simulation, so omit them from candidate copies.
                for ball in balls.values():
                    ball.history = type(ball.history)()
                    ball.history_cts = type(ball.history_cts)()
                action = agent.decision(balls, targets, table)
                delta = {k: stats[k] - v for k, v in before.items()}
                if windows and agent is players[0]:
                    if not delta['completed'] or delta['calls'] != delta['completed'] + delta['slow']:
                        raise RuntimeError(f'BasicAgent simulation failed: {delta}')
                stroke = dict(seat=seat, agent=type(agent).__name__, action=dict(action),
                              decision_s=time.perf_counter()-start, basic_simulations=delta)
                game['strokes'].append(stroke)
                env.take_shot(action)
                print(i+1, len(game['strokes']), stroke, flush=True)
                done, info = env.get_done()
                if done:
                    break
            winner = info['winner']
            if winner == 'SAME':
                summary['draws'] += 1
                game['winner'] = 'draw'
            else:
                summary['wins' if seats[winner] is players[1] else 'losses'] += 1
                game['winner'] = type(seats[winner]).__name__
            summary['games'].append(game)
            summary['greedy_points'] = summary['wins'] + .5 * summary['draws']
            write_json(folder/'matches.json', summary)
            print('Game', i+1, game['winner'], flush=True)
    print(json.dumps({k:v for k,v in summary.items() if k != 'games'}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--games', type=int, choices=(1, 4), default=4)
    args = parser.parse_args()
    play(args.folder, args.games)
