"""Check the public allowlist and load each staged payload without starting a listener."""
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from urllib.parse import urljoin

from pack_web import HERE, REPO, pack, stage_web
from web_assets import public_files, routes
from web_server import read_assets

sys.path.insert(0, str(REPO / 'DeepSnookerOffline/tools'))
from payload import tune


class Assets(unittest.TestCase):
    def test_public_routes(self):
        assets = read_assets()
        names = [url for url, _, _ in routes()]
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len(public_files()), len(set(public_files())))
        for url, path, mime in routes():
            self.assertEqual(assets[url][0], mime)
            if mime != 'text/html':
                self.assertEqual(assets[url][1], (HERE / path).read_bytes())
        for path in ('/web_server.py', '/web_assets.py', '/play/index.html', '/home/index.html'):
            self.assertNotIn(path, assets)
        for url, (mime, raw, _, _) in assets.items():
            if url.startswith('/play/') and mime == 'text/javascript':
                for name in re.findall(r"""(?:\bfrom\s*|\bimport\s*\(\s*)['"](\.[^'"]+)""", raw.decode()):
                    self.assertIn(urljoin(url, name), assets, url)

    def test_custom_portal_is_scoped(self):
        with tempfile.TemporaryDirectory() as tmp:
            portal = Path(tmp)
            for path in public_files():
                if path.startswith('home/'):
                    (portal / Path(path).name).write_bytes(b'preview')
            (portal / 'extra.js').write_bytes(b'not public')
            assets = read_assets(portal=portal)
        self.assertEqual(assets['/home/site.js'][1], b'preview')
        self.assertNotIn('/home/extra.js', assets)
        self.assertEqual(assets['/play/game.js'][1], (HERE / 'play/game.js').read_bytes())

    def test_staged_clients(self):
        for target in ('web', 'mobile', 'desktop'):
            with self.subTest(target=target), tempfile.TemporaryDirectory() as tmp:
                dst = Path(tmp)
                app = dst / 'app'
                pack.stage_application(dst)
                private = target != 'web'
                stage_web(dst, private=private)
                self.assertEqual((app / 'table_watch.py').is_file(), not private)
                for path in public_files():
                    self.assertEqual((app / path).read_bytes(), (HERE / path).read_bytes())
                if private:
                    tune(app, desktop=target == 'desktop')
                # Isolate the import so a missing staged dependency cannot fall back to source.
                subprocess.run([sys.executable, '-IB', '-X', 'utf8', '-c',
                                "import sys;sys.path.insert(0,'.');import web_server as w;"
                                "a=w.read_assets();assert a['/game'] and a['/play/play.js']"],
                               cwd=app, check=True, timeout=30)


if __name__ == '__main__':
    unittest.main()
