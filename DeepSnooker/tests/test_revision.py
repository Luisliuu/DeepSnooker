import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from ds_revision import revision, snapshot
import manage


@unittest.skipUnless(shutil.which('git'), 'Git required for repository fixtures')
class RevisionTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.core = self.root / 'DeepSnooker'
        self.core.mkdir()
        self.git('init', '-q')

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.root), '-c', 'user.name=fixture',
                                        '-c', 'user.email=fixture@example.org', *args]).decode().strip()

    def test_nested_clean_and_dirty(self):
        self.assertIsNone(revision(self.core))
        path = self.core / 'sample'
        path.write_bytes(b'clean')
        self.git('add', '.')
        self.git('commit', '-qm', 'test')
        head = self.git('rev-parse', 'HEAD')
        self.assertEqual(manage.revision(self.core), head)
        self.assertFalse(snapshot(self.core)['git_dirty'])
        path.write_bytes(b'modified')
        self.assertTrue(snapshot(self.core)['git_dirty'])
        self.assertTrue(snapshot(self.core)['git_changes']['tracked_diff_sha256'])
        child = self.core/'external'/'course'
        child.mkdir(parents=True)
        self.assertIsNone(revision(child, independent=True))
        with patch('ds_revision.ROOT', self.core):
            self.assertIsNone(manage.revision(child))
        self.git('-C', str(child), 'init', '-q')
        self.assertIsNone(revision(child, independent=True))
        self.git('-C', str(child), 'commit', '-qm', 'dependency', '--allow-empty')
        self.assertEqual(revision(child, independent=True), self.git('-C', str(child), 'rev-parse', 'HEAD'))

    def test_missing_git_and_missing_directory(self):
        self.assertIsNone(revision(self.root/'not-here'))
        with patch('ds_revision.shutil.which', return_value=None):
            self.assertIsNone(snapshot(self.core)['git_dirty'])
            self.assertIsNone(manage.revision(self.core))
