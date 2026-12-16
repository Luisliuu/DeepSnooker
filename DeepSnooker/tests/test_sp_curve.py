import math
import struct
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import numpy as np

from sp_curve import decompose, game_rows, replay
from sp_pair import read_pairs
from tests.test_sp_collision import sample


class CurveTests(TestCase):
    def setUp(self):
        x = np.linspace(0, .7, 71)
        self.p = np.column_stack([x, -.02*x + .01*x*x])
        self.launch = np.array([2., -.04])
        self.incoming = np.array([1., -.006])
        self.axis = np.array([1., 0.])
        self.red = np.array([1., -.01])

    def check_path(self, matrix, azimuth):
        return decompose(self.p @ matrix.T, azimuth, matrix @ self.launch,
                         matrix @ self.incoming, matrix @ self.axis, matrix @ self.red)

    def test_three_distinct_components(self):
        r = self.check_path(np.eye(2), 0.)
        self.assertAlmostEqual(r['initial_deg'], math.degrees(math.atan(-.02)))
        self.assertAlmostEqual(r['throw_deg'], math.degrees(math.atan(-.01)))
        self.assertAlmostEqual(r['turn_deg'], math.degrees(math.atan(-.006))-r['initial_deg'])
        self.assertAlmostEqual(r['bend_600_mm'], 3.6)
        self.assertAlmostEqual(r['net_600_mm'], -8.4)
        self.assertAlmostEqual(r['max_chord_mm'], 1.225)
        self.assertAlmostEqual(r['net_mm'], r['bend_mm']+r['straight_mm'])

    def test_rotation_and_mirror(self):
        r = self.check_path(np.eye(2), 0.)
        s = self.check_path(np.array([[0., -1.], [1., 0.]]), 90.)
        m = self.check_path(np.diag([1., -1.]), 0.)
        for k in ('initial_deg', 'turn_deg', 'throw_deg', 'bend_mm', 'net_mm'):
            self.assertAlmostEqual(r[k], s[k])
            self.assertAlmostEqual(r[k], -m[k])

    def test_no_interpolation_outside_track(self):
        self.p = self.p[:30]
        self.assertIsNone(self.check_path(np.eye(2), 0.)['bend_600_mm'])
        self.p[-1] = self.p[-2]
        with self.assertRaises(ValueError):
            self.check_path(np.eye(2), 0.)

    def test_replay_uses_header_and_stops_before_contact(self):
        raw = bytearray(sample(tick=35))
        struct.pack_into('<d', raw, 480-280, 1.)
        struct.pack_into('<3d', raw, 480-256, 2., 0., 0.)
        c, = read_pairs(raw)
        first = replay(c)
        self.assertAlmostEqual(first['initial_deg'], -1.)
        self.assertAlmostEqual(first['bend_mm'], 0.)
        c.pose[c.tick:, 0, :2] += .01
        self.assertEqual(first, replay(c))
        with TemporaryDirectory() as directory:
            path = Path(directory)/'a.rpy'
            path.write_bytes(raw)
            rows, hashes = game_rows([path, path])
            self.assertEqual(len(rows), 1)
            self.assertEqual(hashes[0], hashes[1])

    def test_banks_excluded(self):
        c, = read_pairs(sample(tick=35, rail=2), allow_banks=True)
        with self.assertRaises(ValueError):
            replay(c)
