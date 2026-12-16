"""Pooltool 1.0.1 adapter for both single strokes and direct-pot searches."""
from importlib.metadata import PackageNotFoundError, version
import math
from pathlib import Path
from unittest.mock import patch

from geometry import L, R, W, validate

POCKET_IDS = {'lb': 'LB', 'lc': 'LM', 'lt': 'LT', 'rb': 'RB', 'rc': 'RM', 'rt': 'RT'}


class Simulator:
    def __init__(self, scene):
        validate(scene)
        try:
            self.version = version('pooltool-billiards')
        except PackageNotFoundError:
            raise RuntimeError('请先运行 start.cmd install-pool 安装物理环境。') from None
        if self.version != '1.0.1':
            raise RuntimeError(f'Expected pooltool-billiards 1.0.1, got {self.version}')

        import attrs
        # Both engine releases write incompatible resolver.yaml files on import.
        # Scope the configuration directory to this virtual environment's experiments.
        with patch.object(Path, 'home', return_value=Path(__file__).parent / '.cache/pool'):
            import pooltool as pt
        from pooltool.evolution.engine import SimulationEngine
        from pooltool.objects.ball.params import BallParams
        from pooltool.physics.resolve.resolver import default_resolver

        self.pt = pt
        self.scene = scene
        self.game = pt.GameType.SNOOKER
        # Use the release defaults even if the user has edited their Pooltool YAML.
        self.engine = SimulationEngine(resolver=default_resolver())
        preset = BallParams.default(game_type=self.game)
        self.preset_radius = preset.R
        self.params = attrs.asdict(preset, recurse=False)
        self.params['R'] = R

    def simulate(self, azimuth, speed, *, left=0, top=0, elevation=0, trace=False):
        if not (math.isfinite(azimuth) and 0 < speed <= 10 and 0 <= elevation <= 80
                and left**2 + top**2 <= .75**2):
            raise ValueError('Invalid stroke parameters')
        pt = self.pt
        # Each trial owns its balls and pocket contents.
        table = pt.Table.from_game_type(self.game)
        if abs(table.w - W) > 1e-6 or abs(table.l - L) > 1e-6:
            raise ValueError(f'Check table dimensions {table.w}, {table.l}')
        balls = {key: pt.Ball.create(key, xy=xy, **self.params)
                 for key, xy in self.scene['balls'].items()}
        shot = pt.System(table=table, balls=balls, cue=pt.Cue(cue_ball_id='cue'))
        shot.cue.set_state(V0=speed, phi=azimuth % 360, theta=elevation, a=left, b=top)
        pt.simulate(shot, engine=self.engine, inplace=True, continuous=trace, dt=.02,
                    max_events=1000)
        if len(shot.events) > 1000:
            raise RuntimeError('Pooltool event limit reached')
        return shot


def final_state(shot):
    return {key: dict(xyz_m=ball.state.rvw[0].tolist(), status=int(ball.state.s))
            for key, ball in shot.balls.items()}


def events(shot):
    return [dict(t=float(e.time), kind=str(e.event_type), ids=list(e.ids)) for e in shot.events]


def trace_data(shot):
    paths = {}
    for key, ball in shot.balls.items():
        rvw, states, times = ball.history_cts.vectorize()
        paths[key] = [[float(t), *position[0].tolist(), int(state)]
                      for t, position, state in zip(times, rvw, states)]
    return dict(events=events(shot), final=final_state(shot), trace_t_xyz_status=paths)


def outcome(log, final, route=None):
    """Screen one intended direct pot. This is deliberately narrower than refereeing."""
    first = None
    pots = {}
    for event in log:
        ids = event['ids']
        if event['kind'] == 'ball_ball' and 'cue' in ids and first is None:
            first = next(key for key in ids if key != 'cue')
        if event['kind'] == 'ball_pocket':
            pots[ids[0]] = POCKET_IDS[ids[1]]
    off_table = [key for key, ball in final.items() if ball['status'] == 6]
    pocketed = {key for key, ball in final.items() if ball['status'] == 4}
    if pocketed != set(pots) or any(ball['status'] not in (0, 4, 6) for ball in final.values()):
        raise RuntimeError('Pooltool events and final states disagree')
    return screen(first,pots,off_table,route)


def screen(first, pots, off_table, route=None):
    """Shared shot criteria for both numerical solvers, with named balls and pockets."""
    result = dict(first=first, pots=pots, off_table=off_table, scratch='cue' in pots)
    if route is not None:
        target = route['target']
        result['success'] = (first == target and pots.get(target) == route['pocket']
                             and not off_table and not result['scratch']
                             and all(k == target or (target.startswith('red') and k.startswith('red'))
                                     for k in pots))
    return result
