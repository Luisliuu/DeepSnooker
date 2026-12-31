"""Check the public tables and replay the two decision examples without a browser."""
import hashlib
import json
import math
from pathlib import Path
import sys
import unittest

HERE = Path(__file__).resolve().parent
CORE = Path(sys.argv.pop(1)).resolve() if len(sys.argv) > 1 else HERE.parent / 'DeepSnooker'
sys.path.insert(0, str(CORE))
if (CORE / 'deepsnooker').is_dir():
    from deepsnooker.environment.room import Room, calculate
    from deepsnooker.ai.planning import player as sp_player
else:  # Historical reference revision before the package migration.
    from snooker_room import Room, calculate
    import sp_player

DATA = json.loads((HERE / 'evaluation.json').read_text(encoding='utf8'))


# These examples were recorded with the full end-mass response. Use that
# named shaft explicitly now that the web game's auto setting halves squirt.
SHOWCASE_CUE = 'standard'


class ShowcaseTests(unittest.TestCase):
    def test_counts(self):
        digest = hashlib.sha256((CORE / 'weights/pot_v1.npz').read_bytes()).hexdigest()
        for p in DATA['potting']:
            self.assertEqual(p['weights_sha256'], digest)
            self.assertEqual(p['paired'] + p['failed'], p['rows'])
            self.assertEqual(sum(p[k] for k in ('gains', 'losses', 'both', 'neither')), p['paired'])
            self.assertEqual((p['both'] + p['losses']) / p['paired'], p['default_rate'])
            self.assertEqual((p['both'] + p['gains']) / p['paired'], p['policy_rate'])
        match = DATA['match']
        config, games, totals = match['config'], match['games'], match['totals']
        self.assertEqual(config['weights_sha256'], digest)
        self.assertEqual(totals['completed'], len(games))
        self.assertEqual(totals['truncated'], 0)
        self.assertTrue(all(g['done'] and not g['error'] for g in games))
        for who in config['players']:
            opened = sorted(g['seed'] for g in games if g['first'] == who)
            self.assertEqual(opened, list(range(config['seed'], config['seed'] + config['pairs'])))
            self.assertEqual(totals[who]['wins'], sum(g['winner'] == who for g in games))
            self.assertEqual(totals[who]['score'], sum(g['score'][who] for g in games))
            self.assertEqual(totals[who]['high_break'], max(g['stats'][who]['high_break'] for g in games))

    def test_endgame(self):
        case = DATA['endgame']
        state = Room(cue_profile=SHOWCASE_CUE).reset(mode='match', balls=case['balls'])
        for deficit, expected in case['by_deficit'].items():
            plan = sp_player.plan(dict(state, scores=[0, int(deficit)]), calculate,
                                  level=case['level'], seed=case['planning_seed'])
            for field in ('target', 'strategy', 'context', 'evaluation', 'action'):
                self.assertEqual(plan[field], expected[field], (deficit, field))

    def test_replanning(self):
        case = DATA['line']
        room = Room('line', cue_profile=SHOWCASE_CUE, mode='match', cpu=0, level=case['level'], seed=case['seed'])
        for i, actual in enumerate(case['actual']):
            result = room.player_step(frames=case['frames'], seed=case['planning_seed'])
            if not i:
                self.assertEqual([p['target'] for p in result['plan']['sequence']],
                                 [p['target'] for p in case['plan']])
            for field in ('target', 'pocket'):
                self.assertEqual(result['plan'][field], actual[field])
            self.assertEqual(result['points'], actual['points'])
            self.assertLess(math.dist(result['state']['balls']['cue'], actual['cue']), 1e-5)


if __name__ == '__main__':
    unittest.main()
