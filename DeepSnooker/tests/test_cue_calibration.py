"""Synthetic checks of identification, geometry and holdout isolation."""
import math
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from deepsnooker.physics.cue import ENDMASS, endmass_for
from deepsnooker.physics.engine import Cloth, cue_response
from tools import cue_calibration as cal


class CalibrationTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'shots.csv'
        self.data = list(cal.plan(demo=True))

    def read(self):
        cal.write_csv(self.path, self.data, cal.FIELDS)
        return cal.read_csv(self.path)

    def test_standard_matches_live_engine_at_same_initial_speed(self):
        for x, y, el, q in [(6., 0., 0., 1.5), (-5., 4., 10., 2.), (0., -5., 7., 1.)]:
            hit = cue_response(q, x, y, 32., el, cloth=Cloth(), cue_profile='standard')
            speed = math.hypot(*hit['velocity_m_s'][:2])
            angle, spin = cal.response((x, y), el, speed, .04)
            self.assertAlmostEqual(angle, hit['cue_deflection_deg'])
            self.assertAlmostEqual(spin, hit['strike']['side_rad_s'])

    def test_recover_hidden_values_without_changing_defaults(self):
        identity, shots = self.read()
        self.assertEqual(identity, ('合成', 'demo'))
        summary, rows = cal.analyze(shots)
        self.assertEqual(summary['geometry']['check']['n'], 28)
        self.assertAlmostEqual(summary['geometry']['axis_to_contact_scale'], cal.R_MM/(cal.R_MM+10))
        models = summary['models']
        self.assertEqual(len(rows), 5*56)
        self.assertEqual(models['standard']['endmass_fraction'], .04)
        self.assertEqual(models['spin_only']['endmass_fraction'], .04)
        self.assertEqual(models['standard']['check']['angle_mae_deg'],
                         models['spin_only']['check']['angle_mae_deg'])
        for model in ('joint', 'joint_from_axis'):
            joint = models[model]
            self.assertAlmostEqual(joint['endmass_fraction'], .052, delta=.0001)
            self.assertAlmostEqual(joint['side_spin_gain'], 1.2, delta=.001)
            self.assertLess(joint['check']['angle_mae_deg'], .012)
            self.assertLess(joint['check']['spin_mae_rad_s'], .12)
        self.assertEqual(ENDMASS['standard'], .04)
        self.assertEqual(endmass_for('auto', Cloth()), .04)
        self.assertEqual(endmass_for('auto', None), 0.)

    def test_holdout_cannot_move_fitted_parameters(self):
        from dataclasses import replace
        _, shots = self.read()
        first, _ = cal.analyze(shots)
        changed = [replace(s, angle=0., spin=0., axis=(0., 0.)) if s.split=='check'
                   else s for s in shots]
        second, _ = cal.analyze(changed)
        self.assertEqual(first['geometry']['axis_to_contact_scale'],
                         second['geometry']['axis_to_contact_scale'])
        for name in first['models']:
            a, b = first['models'][name], second['models'][name]
            for key in ('endmass_fraction', 'side_spin_gain', 'fit'):
                self.assertEqual(a[key], b[key])
            self.assertNotEqual(a['check'], b['check'])

    def test_projection_is_fallback_and_uses_both_axes(self):
        self.data[0].update(杆轴左mm=6, 杆轴高mm=-3, 接触左mm='', 接触高mm='')
        self.data[1].update(杆轴左mm=6, 杆轴高mm=-3, 接触左mm=4, 接触高mm=-2)
        _, shots = self.read()
        self.assertEqual(shots[1].contact, (4., -2.))
        self.assertEqual(shots[0].projected, shots[1].projected)
        k = cal.R_MM/(cal.R_MM + 10)
        self.assertAlmostEqual(shots[0].contact[0], 6*k)
        self.assertAlmostEqual(shots[0].contact[1], -3*k)

    def test_missing_axes_no_invented_geometry(self):
        for r in self.data:
            r.update(杆轴左mm='', 杆轴高mm='')
        summary, _ = cal.analyze(self.read()[1])
        self.assertIsNone(summary['geometry'])
        self.assertEqual(set(summary['models']), {'standard', 'spin_only', 'joint'})

    def test_reject_bad_and_mixed_measurements(self):
        bad = [dict(来源='实台'), dict(球杆编号='B'), dict(分组='check'), dict(杆号=1),
               dict(接触左mm=''), dict(接触高mm='', 接触左mm='', 皮头曲率半径mm=''),
               dict(初始左偏角deg='nan'), dict(初始侧旋rad_s=''), dict(初始水平球速m_s=0)]
        for index, update in enumerate(bad):
            with self.subTest(update=update), self.assertRaisesRegex(ValueError, '第 3 行'):
                self.data = list(cal.plan(demo=True))
                self.data[1].update(update)
                self.path = self.path.with_name(f'bad-{index}.csv')
                self.read()

    def test_single_side_and_invalid_weights(self):
        self.data = [r for r in self.data if r['接触左mm'] >= 0]
        with self.assertRaisesRegex(ValueError, '左右'):
            self.read()
        for w in (0., -1., math.nan):
            with self.assertRaises(ValueError):
                cal.analyze([], spin_scale=w)

    def test_template_never_overwrites_or_invents_measurements(self):
        cal.write_csv(self.path, cal.plan(), cal.FIELDS)
        with self.assertRaises(FileExistsError):
            cal.write_csv(self.path, self.data, cal.FIELDS)
        with self.assertRaisesRegex(ValueError, '来源'):
            cal.read_csv(self.path)
