import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import sp_position
from tools import benchmark


class BenchmarkTests(unittest.TestCase):
    def test_pairs_require_both_results_including_zeros(self):
        def row(a, b):
            return dict(on=dict(value=a), off=dict(value=b))
        rows = [row(0, 1), row(None, 1), row(1, None), row(0, 0)]
        self.assertEqual(benchmark.summarize(rows),
                         dict(attempts=4, paired=2, excluded=2, better=0, worse=1, equal=1,
                              on=0, off=.5, delta=-.5))
        self.assertIsNone(benchmark.summarize([row(None, 0)])['delta'])

    def test_real_potting_pair_and_fixed_suite(self):
        with tempfile.TemporaryDirectory() as tmp:
            run = benchmark.run('smoke', categories=['Potting'], root=Path(tmp))
            cfg = json.loads((run/'config.json').read_text(encoding='utf8'))
            self.assertEqual(list(cfg['cases']),
                             ['Potting','Position','Break','Safety','Escape','Endgame','Match'])
            data = json.loads((run/'evaluation.json').read_text(encoding='utf8'))
            self.assertEqual(len(data['Potting']), 1)
            row = data['Potting'][0]
            self.assertEqual(row['seed'], 31901)
            self.assertTrue(all(row[v]['shots'][0]['player']=='precise' for v in ('on','off')))

    def test_incomplete_match_excluded_and_ablation_restored(self):
        original = sp_position.evaluate
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with patch.object(benchmark.arena, 'play', return_value=dict(
                    planning_seed=5031901, done=False, error=None)) as play:
                with self.assertRaisesRegex(RuntimeError, 'Incomplete pairs'):
                    benchmark.run('smoke', categories=['Match'], root=root)
            self.assertIs(original, sp_position.evaluate)
            seats = [call.args[0][3] for call in play.call_args_list]
            self.assertEqual(seats, [('precise','master'),('master','precise')]*2)
            folder = next(root.iterdir())
            m = json.loads((folder/'metrics.json').read_text(encoding='utf8'))['Match']
            self.assertEqual((m['paired'], m['excluded'], m['delta']), (0, 1, None))
            self.assertEqual(json.loads((folder/'metadata.json').read_text(encoding='utf8'))['status'], 'failed')

    def test_restore_after_error_on_second_variant(self):
        original = sp_position.evaluate
        def run_case(*args):
            if sp_position.evaluate is original:
                return dict(value=1)
            self.assertEqual(sp_position.evaluate(None), (0.,0.))
            raise ValueError('second variant')
        with tempfile.TemporaryDirectory() as tmp, patch.object(benchmark, 'run_case', run_case):
            with self.assertRaisesRegex(ValueError, 'second variant'):
                benchmark.run('smoke', categories=['Position'], root=Path(tmp))
        self.assertIs(sp_position.evaluate, original)

    def test_bad_selection(self):
        for count, names in ((0, None), (1, []), (1, ['Unknown']), (1, ['Break']*2)):
            with self.assertRaises(ValueError):
                benchmark.run('smoke', count, names)
