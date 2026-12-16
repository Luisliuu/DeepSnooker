"""Guard import direction, old import names, and packaged source completeness."""
import ast
from graphlib import CycleError, TopologicalSorter
from importlib import import_module
from importlib.util import resolve_name
from pathlib import Path
import subprocess
import sys
import unittest

from tools import release


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / 'deepsnooker'
SOURCES = {'.'.join(file.relative_to(ROOT).with_suffix('').parts).removesuffix('.__init__'): file
           for file in PACKAGE.rglob('*.py')}
# Allowed outgoing edges, including dependencies inside functions and methods.
LAYERS = {
    'common': {'common'},
    'physics': {'physics', 'common'},
    'rules': {'rules', 'physics', 'common'},
    'ai': {'ai', 'rules', 'physics', 'common'},
    'environment': {'environment', 'ai', 'rules', 'physics', 'common'},
}


def dependencies(module, file):
    package = module if file.name == '__init__.py' else module.rpartition('.')[0]
    for node in ast.walk(ast.parse(file.read_text(encoding='utf8'))):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom):
            base = resolve_name('.' * node.level + (node.module or ''), package)
            yield base
            for alias in node.names:
                # Importing a name from a package can load a submodule.
                child = base + '.' + alias.name
                if child in SOURCES:
                    yield child


class ArchitectureTests(unittest.TestCase):
    def test_dependencies_are_one_way(self):
        graph = {}
        for name, file in SOURCES.items():
            layer = name.split('.')[1:2]
            edges = graph[name] = set()
            for target in dependencies(name, file):
                head = target.split('.')[0]
                if head != 'deepsnooker':
                    self.assertIn(head, sys.stdlib_module_names | {'numpy'}, (name, target))
                    continue
                self.assertIn(target, SOURCES, (name, target))
                if target == 'deepsnooker':
                    continue
                self.assertTrue(layer, 'Package initialization must be independent of the game')
                self.assertIn(target.split('.')[1], LAYERS[layer[0]], (name, target))
                if name.startswith(('deepsnooker.ai.models.', 'deepsnooker.ai.evaluation.')):
                    self.assertFalse(target.startswith('deepsnooker.ai.planning'), (name, target))
                if name.startswith('deepsnooker.ai.models.'):
                    self.assertFalse(target.startswith('deepsnooker.ai.evaluation'), (name, target))
                edges.add(target)
        try:
            list(TopologicalSorter(graph).static_order())
        except CycleError as exc:
            self.fail(' -> '.join(exc.args[1]))

    def test_compatibility_modules_share_state(self):
        for old, current in {
            'geometry': 'common.geometry', 'sp_engine': 'physics.engine',
            'sp_impact': 'physics.impact', 'sp_clearance': 'physics.clearance',
            'sp_lab': 'physics.cue', 'sp_rails': 'physics.rails',
            'sp_middle': 'physics.middle', 'sp_pocket': 'physics.pocket',
            'sp_schedule': 'physics.schedule', 'sp_multiball': 'physics.multiball',
            'sp_rules': 'rules.referee', 'sp_player': 'ai.planning.player',
            'sp_breaks': 'ai.planning.breaks', 'sp_position': 'ai.models.position_net',
            'sp_cue_net': 'ai.models.pot_net', 'sp_policy': 'ai.planning.policy',
            'snooker_room': 'environment.room',
        }.items():
            with self.subTest(old=old):
                self.assertIs(import_module(old), import_module('deepsnooker.' + current))
        from sp_spread import Stroke, Player
        from deepsnooker.common import stroke
        self.assertIs(Stroke, stroke.Stroke)
        self.assertIs(Player, stroke.Player)

    def test_cold_imports_and_lazy_weights(self):
        code = """
import sys
sys.path.insert(0, sys.argv[1])
from deepsnooker.rules import referee
assert not any(k.startswith(('deepsnooker.ai', 'deepsnooker.environment')) for k in sys.modules)
from deepsnooker.ai.models import position_net, pot_net
assert not any(k.startswith('deepsnooker.ai.planning') for k in sys.modules)
from deepsnooker.environment.room import Room
assert not any(k.startswith(('sp_', 'tools.', 'room_server', 'snooker_room')) for k in sys.modules)
assert position_net.network.cache_info().currsize == pot_net.network.cache_info().currsize == 0
from snooker_room import Room as OldRoom
assert OldRoom is Room
"""
        result = subprocess.run([sys.executable, '-I', '-B', '-c', code, str(ROOT)],
                                capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr.decode('utf8', 'replace'))

    def test_portable_manifest_contains_every_runtime_module_once(self):
        files = list(release.core_files())
        self.assertEqual(len(files), len(set(files)))
        self.assertEqual({p.relative_to(ROOT) for p in SOURCES.values()},
                         {p for p in files if p.parts[0] == 'deepsnooker'})
        for path in files:
            self.assertTrue((ROOT / path).is_file(), path)

    def test_archive_model_exception_only_allows_listed_source(self):
        from tools.verify_release import check_archive_entries
        for suffix, prefix in [('source', release.NAME+'-source'), ('win-x64', release.NAME+'/app')]:
            folder = prefix + '/deepsnooker/ai/models/'
            check_archive_entries([folder + 'position_net.py'], suffix)
            for entry in (folder+'trial.npz', folder+'unused.py', prefix+'/models/pot_net.py',
                          prefix+'/runs/record.json', prefix+'/../dataset.csv'):
                with self.subTest(entry=entry), self.assertRaises(RuntimeError):
                    check_archive_entries([entry], suffix)
