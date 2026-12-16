import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import manage
from history_view import render

class ManagementTests(TestCase):
    def test_paths(self):
        self.assertEqual(3,len({p.parents[1] for p in (manage.CORE, manage.POOL, manage.SJTU)}))
        self.assertEqual(manage.ROOT,manage.RUNS.parent)

    def test_history(self):
        with TemporaryDirectory() as tmp:
            d=Path(tmp)
            one=d/'one'
            one.mkdir()
            (one/'run.json').write_text(json.dumps(dict(action='all',status='passed',
                start='2026-12-14T00:01:02Z',commit='abcdef12345')))
            (one/'compare.json').write_text('{}')
            render(d)
            html=(d/'index.html').read_text(encoding='utf8')
            self.assertIn('one/compare.json',html)
            self.assertIn('abcdef123',html)
            self.assertNotIn('one/error.log',html)

    def test_failed_run_preserved(self):
        with TemporaryDirectory() as tmp, patch.object(manage,'RUNS',Path(tmp)), \
             patch.object(manage,'dirs'), patch.object(manage,'revision',return_value=None), \
             patch.object(manage,'probe',side_effect=RuntimeError('synthetic failure')):
            with self.assertRaises(RuntimeError):
                manage.dispatch('pool')
            p=next(Path(tmp).glob('*/run.json'))
            self.assertEqual('failed',json.loads(p.read_text(encoding='utf8'))['status'])
            self.assertTrue((p.parent/'error.log').exists())

    def test_references(self):
        f=manage.ROOT/'docs/review/results'
        self.assertEqual([2000,200,200],json.loads((f/'benchmark.json').read_text())['split'])
        self.assertEqual(200,len(json.loads((f/'test_cases.json').read_text())))
        self.assertEqual(1557,json.loads((f/'sampling.json').read_text())['summary']['pairs'])
