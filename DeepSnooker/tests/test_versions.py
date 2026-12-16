import hashlib
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np

import ds_versions as versions
import sp_cue_net
import sp_position


class ReleaseTests(unittest.TestCase):
    def test_static_labels_and_compatibility(self):
        versions.sync()
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'versions.toml'
            source = versions.MANIFEST.read_text(encoding='utf8')
            path.write_text(source.replace('compatible_core = "', 'compatible_core = "9'), encoding='utf8')
            with self.assertRaises(ValueError):
                versions.load(path)

    def test_published_models(self):
        def report(name):
            return json.loads((versions.ROOT/'results'/name).read_text(encoding='utf8'))

        for name, module, expected in (
                ('pot', sp_cue_net, report('master_v1.json')['weights_sha256']),
                ('position', sp_position, report('position_v1.json')['training']['weights_sha256'])):
            with self.subTest(model=name):
                self.assertEqual(hashlib.sha256(module.WEIGHTS.read_bytes()).hexdigest(), expected)
                self.assertEqual(int(versions.MODELS[name].split('.')[0]), module.VERSION)
                self.assertTrue(all(np.isfinite(a).all() for a in module.network().values()))
