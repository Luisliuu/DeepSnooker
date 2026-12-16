"""Controller tests are simulated only. They never create a Windows input device."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
import json

from sp_controls import (BINDINGS, CALIBRATED, GAINS, KEYS, Halt, Windows, execute,
                         hold, main, manual, plan_targets, relative_steps, training_config, zoom)
from sp_control_review import compare


class Sim:
    def __init__(self):
        self.pressed = None
        self.events = []
        self.moves = 0
        self.fail_after = None

    def ready(self):
        self.check()
        if self.pressed:
            raise Halt('busy')

    def check(self):
        if self.moves == self.fail_after:
            raise Halt('stop')

    def key(self, name, pressed):
        self.pressed = name if pressed else None
        self.events.append((name, pressed))

    def down(self, vk):
        return self.pressed and KEYS[self.pressed][0] == vk

    def move(self, dx, dy):
        self.check()
        self.events.append((self.pressed, dx, dy))
        self.moves += 1


class ControllerTests(TestCase):
    @patch('sp_controls.pause', lambda d, _: d.check())
    def test_manual_stroke_counts(self):
        d = Sim()
        d.drill = True
        manual(d, 3100, 121)
        dy = [e[2] for e in d.events if len(e) == 3]
        self.assertEqual(sum(y for y in dy if y > 0), 121)
        self.assertEqual(sum(y for y in dy if y < 0), -201)
        self.assertEqual(d.events[0], ('s', True))
        self.assertEqual(d.events[-1], ('s', False))

    def test_drill_guard(self):
        with TemporaryDirectory() as tmp:
            home = Path(tmp)
            (home/'profiles').mkdir()
            (home/'settings').mkdir()
            match = home/'settings/lastMatch.json'
            player = home/'profiles/test.ply'
            match.write_text(json.dumps({'game':{'rules':{'name':'Snooker Drills 1'}}}))
            valid = dict(BINDINGS, **CALIBRATED, CT_SHOOT='53', CT_HELP='48', CT_ZOOM='1')
            player.write_text(json.dumps(valid))
            self.assertEqual(training_config(home, drill=True), CALIBRATED)
            with self.assertRaises(Halt):
                training_config(home)
            for key in ('CT_SHOOT','CT_HELP','CT_ZOOM'):
                player.write_text(json.dumps({**valid, key:'changed'}))
                with self.assertRaises(Halt):
                    training_config(home, drill=True)

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_release_on_drill_interruption(self):
        for kind in ('s', 'zoom'):
            d = Sim()
            d.drill = True
            d.zoom_button = lambda pressed:d.key('zoom',pressed)
            d.down = lambda vk:bool(d.pressed)
            d.fail_after = 3
            with self.assertRaises(Halt):
                if kind == 's':
                    manual(d, 2400)
                else:
                    zoom(d, -80)
            self.assertEqual(d.events[-1], (kind, False))
            self.assertIsNone(d.pressed)

    @patch('sp_controls.Windows')
    @patch('sys.stderr')
    def test_drill_conflicts_rejected_before_device(self, _, device):
        for args in ('--drill --reset', '--drill --step 0 0 0 --step 0 0 0 --shoot',
                     '--stroke-rate 1000', '--drill --stroke-rate 2100 --shoot',
                     '--drill --zoom -140 --stroke-rate 2200', '--drill --pitch 1700',
                     '--drill --stroke-rate 4300', '--drill --gauge --tutorial'):
            with patch('sys.argv', ['sp_controls.py', '--live', *args.split()]), self.assertRaises(SystemExit):
                main()
        device.assert_not_called()

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_aim_steps_guard_and_sign(self):
        d = Sim()
        sent = []
        execute(d,[(0,0,0)],aim=[-4],record=sent.append)
        self.assertEqual(d.events,[(None,-1,0)]*4)
        self.assertEqual(sent,[dict(step=1,key='aim',dx=-4,dy=0)])
        coarse = Sim()
        execute(coarse,[(0,0,0)],aim=[605],record=sent.append)
        self.assertEqual(sum(e[1] for e in coarse.events),605)
        self.assertEqual(max(e[1] for e in coarse.events),8)
        for a in ([],[3601],[1,1]):
            with self.assertRaises(ValueError):
                execute(d,[(0,0,0)],aim=a)
        d.fail_after = 6
        with self.assertRaises(Halt):
            execute(d,[(0,0,0)],aim=[5],shoot=True,record=sent.append)
        self.assertFalse(d.pressed)

    def test_compare_only_new_shots_with_same_layout(self):
        plan = dict(targets=[[1., -1., .5]], steps=[[0,10,3]], base_id='prior', shoot=True)
        log = [plan, dict(key='space',step=1), dict(status='sent')]
        a = dict(record_id='prior', layout_id='layout')
        b = dict(a, record_id='after', field_minus_328=1.01, left_mm=-.97, up_mm=.54,
                 position=2, azimuth_deg=31., elevation_deg=2., speed_xy_m_s=1.3)
        entry, = compare(log,[a],[a,b])
        self.assertAlmostEqual(entry['tip_error_mm'], .05)
        self.assertAlmostEqual(entry['error_q'], .01)
        for bad in [[], [a], [dict(b, layout_id='changed')]]:
            with self.assertRaises(ValueError):
                compare(log,[a],bad)
        with self.assertRaises(ValueError):
            compare(log[:-1],[a],[b])

    def test_targets_are_relative_to_previous_and_use_correct_axes(self):
        base = dict(field_minus_328=1., left_mm=0., up_mm=0., radius_m=.026)
        q,x,y = GAINS
        a = (1.+q*10, -x*5, y*3)
        self.assertEqual(plan_targets(base, [a,a,(1.,0.,0.)]),
                         [(-10,5,-3), (0,0,0), (10,-5,3)])
        for bad in [(1.,20.,0.), (float('nan'),0.,0.), (0.,0.,0.)]:
            with self.assertRaises(ValueError):
                plan_targets(base, [bad])

    def test_steps(self):
        for x, y in [(0, 0), (-17, 3), (0, -14), (36, -40)]:
            path = list(relative_steps(x, y))
            self.assertEqual(len(path), max(abs(x), abs(y)))
            self.assertEqual((sum(dx for dx,_ in path), sum(dy for _,dy in path)), (x, y))
            self.assertTrue(all(max(abs(dx), abs(dy)) == 1 for dx,dy in path))

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_tilt_after_tip_and_fail_closed(self):
        d = Sim()
        sent = []
        execute(d, [(0,1,1),(0,0,0)], tilt=[-3,0], shoot=True, record=sent.append)
        self.assertEqual([r['key'] for r in sent], ['e','b','space','f1','space'])
        self.assertEqual(d.events.count(('b',0,-1)),3)
        for invalid in ([],[401],[0,1]):
            with self.assertRaises(ValueError):
                execute(d,[(0,0,0)],tilt=invalid)
        with self.assertRaises(ValueError):
            hold(d,'b',1,0)
        interrupted = Sim()
        interrupted.fail_after = 1
        with self.assertRaises(Halt):
            execute(interrupted,[(0,0,0)],tilt=[10],shoot=True)
        self.assertEqual(interrupted.events[-1],('b',False))

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_batch(self):
        d = Sim()
        sent = []
        execute(d, [(-2, 0, 0), (0, 1, -1)], shoot=True, record=sent.append)
        self.assertEqual([x['key'] for x in sent], ['ctrl','space','f1','e','space'])
        self.assertEqual(d.events, [('ctrl',True), ('ctrl',0,-1), ('ctrl',0,-1), ('ctrl',False),
                                     ('space',True), ('space',False), ('f1',True), ('f1',False),
                                     ('e',True), ('e',1,-1), ('e',False), ('space',True), ('space',False)])

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_interruption_releases_before_next_shot(self):
        for key, step in [('ctrl', (4,0,0)), ('e', (0,4,0))]:
            d = Sim()
            d.fail_after = 2
            with self.assertRaises(Halt):
                execute(d, [step,step], shoot=True)
            self.assertEqual(d.events[-1], (key, False))
            self.assertEqual(d.moves, 2)
            self.assertIsNone(d.pressed)

    @patch('sp_controls.pause', lambda d, _:d.check())
    def test_missing_keydown_aborts(self):
        d = Sim()
        d.down = lambda vk:False
        with self.assertRaises(Halt):
            hold(d,'e',4,0)
        self.assertEqual(d.events,[('e',True),('e',False)])

    def test_preflight(self):
        device = Sim()
        for steps in [[(2,0,0),(401,0,0)],[(0,-181,0)],[(0,0,0)]*6]:
            with self.assertRaises(ValueError):
                execute(device, steps, shoot=True)
        self.assertFalse(device.events)

    def test_window_guard(self):
        d = object.__new__(Windows)
        d.hwnd, d.pid = 26, 5
        d.front = lambda:26
        d.owner = lambda:5
        d.async_state = lambda vk:0
        d.check()
        for key, bad in [('front',lambda:25), ('owner',lambda:6), ('async_state',lambda vk:0x8000)]:
            with patch.object(d, key, bad), self.assertRaises(Halt):
                d.check()

    def test_reject_changed_mode_or_bindings(self):
        with TemporaryDirectory() as tmp:
            home = Path(tmp)
            (home/'profiles').mkdir()
            (home/'settings').mkdir()
            match = home/'settings/lastMatch.json'
            player = home/'profiles/test.ply'
            match.write_text(json.dumps({'game':{'rules':{'name':'Snooker'}}}))
            with self.assertRaises(Halt):
                training_config(home)
            match.write_text(json.dumps({'game':{'rules':{'name':'Snooker training'}}}))
            player.write_text(json.dumps(dict(BINDINGS,CT_MODIF_SPIN='01')))
            with self.assertRaises(Halt):
                training_config(home)
            player.write_text(json.dumps(dict(BINDINGS,Xsens='0.6',Ysens='0.4',invert_x='0',invert_y='1')))
            self.assertEqual(training_config(home)['Xsens'],'0.6')
