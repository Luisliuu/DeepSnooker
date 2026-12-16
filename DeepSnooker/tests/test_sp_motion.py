"""No game installation or private files are required."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import numpy as np

from sp_dynamics import ensure_pair
from sp_evidence import ball_friction_candidate, inventory
from sp_motion import DT, Trial, decel_factor, phase, roll_start, spin_decay, surface_speed, tail_series
from sp_predict import predict, score
from sp_training import Shot


def fixed_stroke():
    return dict(radius_m=.0262, slide_m_s2=2., forward_m_s2=.09, backward_m_s2=.091,
                launch_m_s=[.05, 2.6], launch_surface_m_s=[0, .03],
                launch_delay_s=.007, launch_blend=.285, rail_velocity_gain=[.61, -.72],
                rail_surface_gain=[-.065, -.105], rail_blend=.284, rail_delay_s2_m=.019)


class MotionTests(TestCase):
    def test_world_rotation_sign_and_units(self):
        # Initial orientation is a 90-degree yaw. Increment about world -x.
        half = np.arange(8)*.01
        c, s = np.cos(half), np.sin(half)
        q = np.column_stack((c, -s, s, c))/np.sqrt(2)
        q[2:5] *= -1
        expected = np.tile([0, .5, 0], (7, 1))
        np.testing.assert_allclose(surface_speed(q, .025), expected, atol=1e-12)
        np.testing.assert_array_equal(surface_speed(np.ones((3, 4)), .025), np.zeros((2, 3)))

    def test_reject_isolated_slip_dip(self):
        slip = np.ones(60)
        slip[5:16] = 0
        slip[23:40] = .0001
        self.assertEqual(roll_start(slip, 0, 50), 23)
        with self.assertRaises(ValueError):
            roll_start(slip, 0, 33)

    def test_slide_from_independent_synthetic_signals(self):
        t = np.arange(260)*DT
        z = np.maximum(0., .032*t-4.9*t*t)
        pose = np.column_stack((t, t, z))
        v = np.column_stack((0*t, 1-2*t))
        w = np.column_stack((0*t, .3+5*t, 0*t))
        w[100:, :2] = v[100:]
        p = phase(Shot(pose, [], .026), v, w, np.linalg.norm(v-w[:, :2], axis=1), 0, 259)
        self.assertEqual(p['roll_tick'], 100)
        self.assertAlmostEqual(p['gravity_m_s2'], 9.8)
        self.assertAlmostEqual(p['slide_m_s2'], 2.)
        self.assertAlmostEqual(p['angular_to_linear'], 2.5)
        self.assertAlmostEqual(p['slip_rate_m_s2'], 7.)

    def test_low_speed_continuity(self):
        np.testing.assert_allclose(decel_factor(np.array([.01, .03, .05, .6])), [.4, .7, 1., 1.])

    def test_spin_decay_ignores_zero_clamp(self):
        for side in (-1, 1):
            w = side*np.maximum(.01-.18*np.arange(120)*DT, 0)
            self.assertAlmostEqual(spin_decay(w), .18)
        self.assertIsNone(spin_decay(np.zeros(100)))

    def test_tail_from_equivalent_damped_oscillator(self):
        x = np.zeros(2)
        v = np.array([.004, .005])
        values = []
        for _ in range(567):
            values.append(v)
            v = v-(10*v+200*x)*DT
            x = x+v*DT
        pred = tail_series(*values[:2], len(values))
        np.testing.assert_allclose(pred, values, atol=2e-15)
        with self.assertRaises(ValueError):
            tail_series(*values[:2], 1)

    def test_blind_prediction_and_score(self):
        origin = np.array([.1, -.8])
        path, info = predict(origin, fixed_stroke())
        np.testing.assert_array_equal(path[0], origin)
        self.assertEqual(len(info['rail_ms']), 2)
        self.assertTrue(info['rail_ms'][0] < info['rail_ms'][1] < info['settle_ms'])
        self.assertTrue(np.isfinite(path).all())
        self.assertLess(np.max(abs(path[:, 1])), 1.7845-.0262)
        observed = Shot(path+[.003, -.004], [123, 456], .0262)
        result, grid = score(path, info, observed)
        self.assertAlmostEqual(result['rms_mm'], 5.)
        self.assertEqual(len(grid), len(path))
        self.assertEqual(result['actual_rail_ticks'], [123, 456])
        self.assertNotEqual(info['rail_ms'], result['actual_rail_ticks'])

    def test_reject_wrong_conditions(self):
        for pos in ([0, 3], [.9, 0], [np.nan, 0], [0, 1.6]):
            with self.assertRaises(ValueError):
                predict(pos, fixed_stroke())
        def make(y, drive):
            return Trial(Shot(np.array([[0, y]]), [], .026), np.array([drive]), None, None, [], [])
        ensure_pair(make(0, 2), make(1, 2))
        with self.assertRaises(ValueError):
            ensure_pair(make(0, 2), make(0, 2))
        with self.assertRaises(ValueError):
            ensure_pair(make(0, 2), make(1, 1.9))

    def test_candidate_is_distinct_from_cloth(self):
        self.assertAlmostEqual(ball_friction_candidate(0), .117951)
        self.assertAlmostEqual(ball_friction_candidate(0, frozen=True), .128)
        self.assertAlmostEqual(ball_friction_candidate(1, mean_dirty_percent=100),
                               1.85*ball_friction_candidate(1))
        self.assertLess(ball_friction_candidate(2), ball_friction_candidate(1))
        for bad in (-1, np.nan, np.inf):
            with self.assertRaises(ValueError):
                ball_friction_candidate(bad)

    def test_inventory_does_not_expose_other_strings(self):
        with TemporaryDirectory() as folder:
            path = Path(folder)/'synthetic.bin'
            path.write_bytes(b'MZdummy-SavedShotData-private')
            result = inventory(path)
            self.assertEqual(result['marker_counts']['simulation']['SavedShotData'], 1)
            self.assertFalse(result['matches_examined_build'])
            self.assertNotIn('private', str(result))
