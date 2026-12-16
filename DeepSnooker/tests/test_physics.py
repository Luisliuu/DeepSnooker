"""Regression tests for the gap between a geometric hit and a successful pot."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch

from physics import outcome
from planner import search
from replay import write_replay


class DirectPotTests(TestCase):
    def evaluate(self, first='red1', pocket='rc', extra=None, off_table=False):
        pots = {'red1': pocket} if pocket else {}
        if extra:
            pots[extra] = 'lb'
        log = [dict(kind='ball_ball', ids=[first, 'cue'])]
        log += [dict(kind='ball_pocket', ids=[k, v]) for k, v in pots.items()]
        final = {key: dict(status=4 if key in pots else 0)
                 for key in ('cue', 'red1', 'red2', 'blue')}
        if off_table:
            final['red2']['status'] = 6
        return outcome(log, final, dict(target='red1', pocket='RM'))

    def test_intended_pocket(self):
        self.assertTrue(self.evaluate()['success'])
        self.assertFalse(self.evaluate(pocket='rt')['success'])
        self.assertFalse(self.evaluate(pocket=None)['success'])
        self.assertFalse(self.evaluate(first='red2')['success'])

    def test_follow_in(self):
        result = self.evaluate(extra='cue')
        self.assertEqual('RM', result['pots']['red1'])
        self.assertTrue(result['scratch'])
        self.assertFalse(result['success'])

    def test_extra_balls(self):
        self.assertTrue(self.evaluate(extra='red2')['success'])
        self.assertFalse(self.evaluate(extra='blue')['success'])
        self.assertFalse(self.evaluate(off_table=True)['success'])

    def test_event_consistency(self):
        with self.assertRaises(RuntimeError):
            outcome([], {'cue': {'status': 4}})

    def test_search_can_abstain(self):
        self.assertEqual(([], None), search(None, []))
        with patch('planner.trial', side_effect=lambda *_: dict(success=False)):
            attempts, selected = search(None, [dict(cost=1)])
        self.assertTrue(attempts)
        self.assertIsNone(selected)

    def test_stress_beats_cost(self):
        def fake_trial(sim, route, speed, angle=0, factor=1):
            return dict(speed=speed, success=angle == 0 or route['cost'] == 2)
        with patch('planner.trial', side_effect=fake_trial):
            _, selected = search(None, [dict(cost=1), dict(cost=2)])
        self.assertEqual(1, selected['route_index'])

    def test_empty_replay_escapes_input(self):
        report = dict(name='</script>', version='1.0.1', check=None, trials=[], routes=[],
                      selected=None, baseline=None, scene={'on': 'red', 'balls': {'cue': [1, 1]}})
        with TemporaryDirectory() as tmp:
            write_replay(Path(tmp), [report])
            page = (Path(tmp)/'replay.html').read_text(encoding='utf8')
        self.assertNotIn('/*SCENES*/', page)
        self.assertNotIn('"</script>"', page)
