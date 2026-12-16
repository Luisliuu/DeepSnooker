import json
import tempfile
import unittest
from pathlib import Path

from ds_runs import digest, experiment, skill_config
from ds_versions import CORE


class ExperimentTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def load(self, record, name='metadata'):
        return json.loads((record.folder/(name+'.json')).read_text(encoding='utf8'))

    def test_independent_runs_with_source_and_weight_digests(self):
        fixture = self.root/'case.json'
        fixture.write_bytes(b'{}')
        cfg = dict(seed=101, levels=skill_config(['precise']))
        with experiment('example', cfg, root=self.root, dataset='fixture-v1', inputs={'case':fixture}) as run:
            self.assertEqual(self.load(run)['status'], 'running')
            run.metrics.update(potted=1)
        meta = self.load(run)
        self.assertEqual(meta['engine_version'], CORE)
        self.assertEqual(meta['input_sha256']['case'], digest(fixture))
        self.assertEqual(meta['seed'], 101)
        self.assertEqual(meta['status'], 'completed')
        self.assertEqual(set(meta['model_sha256']), {'position','pot'})
        self.assertEqual(meta['search_budget']['precise'], 48)
        self.assertEqual(meta['noise_scale']['precise'], .25)
        self.assertGreaterEqual(meta['duration_seconds'], 0)
        self.assertEqual(self.load(run, 'metrics')['potted'], 1)
        with experiment('example', cfg, root=self.root) as other:
            self.assertNotEqual(run.folder, other.folder)
        with self.assertRaises(FileExistsError), experiment('example', cfg, folder=run.folder):
            self.fail('existing records must never be overwritten')

    def test_failure_interrupt_and_partial_records(self):
        for error, status in [(ValueError,'failed'),(KeyboardInterrupt,'interrupted')]:
            with self.assertRaises(error):
                with experiment('abort',{},root=self.root) as run:
                    run.metrics['partial'] = 3
                    raise error('fixture')
            self.assertEqual(self.load(run)['status'],status)
            self.assertIn('fixture',(run.folder/'logs/error.log').read_text(encoding='utf8'))
            self.assertEqual(self.load(run,'metrics')['partial'],3)
