"""Test indexing, narrow source reads and output limits without importing the app."""
from contextlib import redirect_stdout
import io
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import guide


def output(fn, *args):
    stream = io.StringIO()
    with redirect_stdout(stream):
        fn(*args)
    return stream.getvalue()


class GuideTests(unittest.TestCase):
    def test_catalog(self):
        source = [(guide.ROOT, guide.ROOT / 'tools/modules')]
        self.assertIn('OK', output(guide.run, source, guide.ROOT, ['check']))
        self.assertIn('score', output(guide.run, source, guide.ROOT, ['list', 'web']))
        self.assertNotIn('physics', output(guide.run, source, guide.ROOT, ['list', 'web']))
        self.assertIn('engine.py', output(guide.run, source, guide.ROOT, ['物理引擎', 'files']))
        self.assertIn('play.js:', output(guide.run, source, guide.ROOT, ['play', 'find', 'function adopt(']))
        with self.assertRaises(ValueError):
            guide.run(source + source, guide.ROOT, ['check'])

    def test_scope_and_limits(self):
        with TemporaryDirectory(prefix='球桌 guide ') as d:
            root = Path(d).resolve()
            folder = root/'app'
            folder.mkdir()
            (root/'unrelated.py').write_text('unrelated', encoding='utf8')
            (folder/'data.py').write_text('def play():\n' + ('    # ' + '球'*300 + 'goal\n')*100, 'utf8')
            module = guide.Module('group', root, '示例', ['data.py'], 'note', base='app')
            files = module.files()
            self.assertEqual(list(files), ['data.py'])
            self.assertTrue(module.owns(Path('app/data.py')))
            self.assertFalse(module.owns(Path('other/data.py')))
            module.scope = ['*.py']
            self.assertTrue(module.owns(Path('app/deleted.py')))
            self.assertFalse(module.owns(Path('app/nested/deleted.py')))
            self.assertIn('1 def play', output(guide.inspect, files, ['outline', 'data.py']))
            find = output(guide.inspect, files, ['find', 'GOAL']).splitlines()
            self.assertEqual(len(find), 11)
            self.assertIn('goal', find[0])
            self.assertLess(len(find[0]), 180)
            self.assertEqual(len(output(guide.inspect, files, ['show', 'data.py', '2']).splitlines()), 29)
            for args in (['show', '../unrelated.py'], ['show', 'data.py', '0'], ['find', '']):
                with self.assertRaises(ValueError):
                    guide.inspect(files, args)
            for pattern in ('**/*.py', '../*.py', '*.missing'):
                module.scope = [pattern]
                with self.assertRaises(ValueError):
                    module.files()


if __name__ == '__main__':
    unittest.main()
