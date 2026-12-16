"""Kinematic checks, independent of game files and Pooltool installation."""
import math
from unittest import TestCase

import numpy as np

from sp_impact import Approach, centre_launch, pair_interval, resolve
from sp_motion import launch_hint
from sp_spin import projected_roll


class SpinTests(TestCase):
    def test_draw_is_explicit_and_reverses_vertical_impulse(self):
        hit = resolve(2., -.2, -.2, .4, signed=True)
        follow = resolve(2., -.2, .2, .4)
        self.assertTrue(hit.limited_by_seventh)
        self.assertAlmostEqual(hit.vertical, -.2/7)
        self.assertAlmostEqual(hit.tangent, .2/7)
        self.assertAlmostEqual(hit.vertical, -follow.vertical)
        self.assertAlmostEqual(hit.tangent, follow.tangent)

    def test_draw_cloth_acts_on_red(self):
        a = Approach(np.array([2., 0.]), np.array([-1., 0., 0.]), np.array([1., 0.]),
                     np.array([0., 1.]), .0005, 0., 0.)
        hit = a.hit(signed=True)
        (cue, bc, _), (red, br, _) = pair_interval(a, hit)
        self.assertAlmostEqual(cue[0], .05)
        self.assertLess(red[0], 1.95)
        self.assertLess(projected_roll(cue, bc[:2])[0], 0.)
        self.assertAlmostEqual(br[0]+2.5*(red[0]-1.95), -2.5*hit.vertical)
        self.assertAlmostEqual(bc[0], -1.-1.255*2.5*hit.vertical)
        self.assertEqual(red[1], 0.)

    def test_swap_labels_moving_pair(self):
        n, t = np.eye(2)
        v1, v2 = .6*n+.1*t, -.9*n
        b1, b2 = np.r_[v1, .4], np.r_[v2, -.2]
        a = Approach(v1-v2, b1+b2, n, t, .0005, 0., 0.)
        flip = Approach(-a.v, a.b, -n, -t, .0005, 0., 0.)
        direct = pair_interval(a, a.hit(signed=True), red_velocity=v2, red_spin=b2)
        reverse = pair_interval(flip, flip.hit(signed=True), red_velocity=v1, red_spin=b1)
        for x, y in zip(direct, reversed(reverse)):
            np.testing.assert_allclose(x[0], y[0])
            np.testing.assert_allclose(x[1], y[1])
            self.assertEqual(x[2], y[2])

    def test_header_geometry(self):
        for degrees in (1.5, 2., 5.):
            a = math.radians(degrees)
            hint = launch_hint(degrees, (0., 2.61*math.cos(a), -1.566*math.sin(a)))
            self.assertAlmostEqual(hint['drive_scale'], 2.61)
            self.assertAlmostEqual(hint['vertical_ratio'], .6)
        self.assertIsNone(launch_hint(1.5, (0., .6, .11))['drive_scale'])

    def test_centre_launch_threshold(self):
        slow = centre_launch(2.61, 1.65793)
        self.assertEqual(slow[1:], (0., 0.))
        speed, vz, b = centre_launch(2.61, 1.838951)
        self.assertAlmostEqual(vz, .0276393, places=6)
        self.assertAlmostEqual(b, .0274054, places=6)
        self.assertAlmostEqual(speed+b/2.5, 2.61*math.cos(math.radians(1.838951)))
        for bad in [(-1., 1.), (1., 45.), (math.nan, 0.)]:
            with self.assertRaises(ValueError):
                centre_launch(*bad)
