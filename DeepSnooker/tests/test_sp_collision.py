"""Synthetic contacts only. No dependency on a local game or exported records."""
import math
import struct
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase

import numpy as np

from sp_collision import collect, export, measure
from sp_evidence import ball_friction_candidate
from sp_impact import (ADVANCE, SLIDE, SPIN_DECAY, Approach, Impact, direct_slide,
                       incoming, resolve, rotation_fraction)
from sp_pair import read_pairs
from sp_training import DT, POSE, PREFIX, SLOTS


def sample(tag=1, speed=2., red_move=False, bad_pair=False, rail=None, tick=16):
    r = .02619375
    start = -2*r-speed*(tick-.5)*DT
    header = bytearray(480)
    header[:len(PREFIX)] = PREFIX
    struct.pack_into('<3d', header, 480-304, start, 0., r)
    body = bytearray(SLOTS+struct.pack('<I', tick+4))
    for i in range(tick+4):
        codes = {0:[26], tick:[0, 37], rail:[1]}.get(i, [])
        body.extend(struct.pack('<I28xI', i, len(codes)))
        for code in codes:
            event = bytearray(112)
            struct.pack_into('<I4xI4x2i', event, 0, tag, code, 0, 2 if bad_pair else 1)
            body.extend(event)
        u = (i-tick+.5)*DT*speed
        xy = [-2*r+min(0., u)+.025*max(0., u), .975*max(0., u)]
        if i == 7 and red_move:
            xy[1] += .0001
        for x in xy:
            body.extend(b'\0\0'+POSE.pack(x, 0., 0., 1., 0., 0., 0.))
        body.extend((b'\0\1'+bytes(44))*20 if not i else b'\1'*20)
    return bytes(header+body)


class ContactTests(TestCase):
    def test_position_keeps_original_number(self):
        with TemporaryDirectory() as folder:
            p = Path(folder)/'window.rpy'
            p.write_bytes(sample(1)+sample(2)[480-344:])
            result = collect([p], position=2)
            self.assertEqual([r['position'] for r in result['shots']], [2])
            with self.assertRaises(ValueError):
                collect([p], [p], position=2)
            with self.assertRaises(ValueError):
                collect([p, p], position=2)

    def test_centre_diagnostic_scales_with_drive_and_skips_spin(self):
        raw = bytearray(sample())
        struct.pack_into('<3d', raw, 480-328, 1., 0., 0.)
        c, = read_pairs(raw)
        self.assertAlmostEqual(measure(c)['centre_speed'], 1.305)
        struct.pack_into('<3d', raw, 480-328, 1., .001, 0.)
        c, = read_pairs(raw)
        self.assertIsNone(measure(c)['centre_speed'])

    def test_slide_from_launch_only(self):
        r = .026
        pos = np.array([0., 0.])
        velocity = (2., 0., .001)
        angular = (0., -.5/r, -.8/r)
        i, a = direct_slide(pos, [.15, 0.], r, velocity, angular)
        self.assertEqual(i, 51)
        np.testing.assert_array_equal(pos, [0., 0.])
        t = (i-2-.98/8.8)*DT
        self.assertAlmostEqual(a.height, .02e-6)
        self.assertAlmostEqual(a.v[0], 2.-SLIDE*t)
        self.assertAlmostEqual(a.b[0], -.5+2.5*SLIDE*t)
        self.assertAlmostEqual(a.b[2], -.8+SPIN_DECAY*t)
        self.assertLess(a.b[0], 0.)
        _, far = direct_slide(pos, [.4, 0.], r, velocity, angular)
        self.assertGreater(far.b[0], 0.)
        self.assertLess(far.b[2], 0.)

    def test_slide_rejects_unsupported_branches(self):
        for target, z in [([.2, 0.], -.001), ([.2, 0.], .02), ([.4, .2], .001),
                          ([1., 0.], .001), ([-.2, 0.], .001), ([.052, 0.], .001)]:
            self.assertIsNone(direct_slide([0., 0.], target, .026, [2., 0., z], [0.]*3))
        with self.assertRaises(ValueError):
            direct_slide([0., 0.], [.2, 0.], .026, [2., 0., .001], [0., math.nan, 0.])

    def test_short_hop_rotation_is_a_recording_effect(self):
        def observe(lift, height):
            a = Approach(np.array([2., 0.]), np.zeros(3), np.array([1., 0.]),
                         np.array([0., 1.]), .0005, height, 0.)
            hit = Impact(1.95, .1, lift, .7, .7, .05, True)
            return rotation_fraction(a, hit)
        self.assertEqual(observe(.04, 0.), 1.)
        self.assertEqual(observe(0., 0.), 1.)
        self.assertAlmostEqual(observe(-.001, .02e-6), 1-ADVANCE*.52/3.9)
        self.assertAlmostEqual(observe(.001, .02e-6), 1-ADVANCE*.5/(3.9-9.8*.02*ADVANCE))

    def test_header_forecast_ignores_later_poses_and_tick(self):
        raw = bytearray(sample())
        struct.pack_into('<6d', raw, 480-256, 2., 0., .001, 0., -20., -30.)
        c, = read_pairs(raw)
        self.assertEqual(c.angular_field, (0., -20., -30.))
        row = measure(c)
        self.assertEqual(row['direct_tick'], 16)
        c.pose[17, 1, 1] += .0001
        changed = measure(c)
        self.assertEqual(changed['direct_tick'], row['direct_tick'])
        self.assertEqual(changed['direct_forward'], row['direct_forward'])
        self.assertGreater(changed['direct_red_error'], row['direct_red_error'])
        with TemporaryDirectory() as folder:
            root = Path(folder)
            path = root/'slide.rpy'
            path.write_bytes(raw)
            export([path], root)
            self.assertIn('从出杆预测', (root/'collision.html').read_text(encoding='utf8'))

    def test_normal_zero_slip(self):
        hit = resolve(2., 0., 0.)
        self.assertAlmostEqual(hit.normal, 1.95)
        self.assertEqual((hit.tangent, hit.vertical, hit.throw_deg), (0., 0., 0.))

    def test_slip_direction_and_speed_are_different(self):
        hit = resolve(1.8, 1.2, 1.6)
        self.assertFalse(hit.limited_by_seventh)
        mu = ball_friction_candidate(math.hypot(1.2*.95, 1.6), mean_dirty_percent=5.)
        self.assertAlmostEqual(hit.tangent, 1.8*mu*.6)
        self.assertAlmostEqual(hit.vertical, 1.8*mu*.8)
        self.assertAlmostEqual(resolve(1.8, -1.2, 1.6).throw_deg, -hit.throw_deg)

    def test_both_seventh_components(self):
        hit = resolve(2.4, -.42, .28)
        self.assertTrue(hit.limited_by_seventh)
        self.assertAlmostEqual(hit.tangent, -.06)
        self.assertAlmostEqual(hit.vertical, .04)
        self.assertLess(hit.slip/7, hit.mu*2.4)

    def test_insufficient_friction_and_clean_hypothesis(self):
        hit = resolve(1., 1., 1.)
        clean = resolve(1., 1., 1., dirty=0.)
        self.assertFalse(hit.limited_by_seventh)
        self.assertAlmostEqual(hit.tangent/clean.tangent, 1.0425)
        self.assertAlmostEqual(math.hypot(hit.tangent, hit.vertical), hit.mu)

    def test_reject_receding_and_invalid(self):
        for values in [(0., 1., 1.), (-1., 0., 1.), (2., 0., -.5), (1., math.nan, 0.)]:
            with self.assertRaises(ValueError):
                resolve(*values)

    def test_pair_and_multiple_records(self):
        raw = sample()+sample(tag=2)[480-344:]
        first, second = read_pairs(raw)
        self.assertNotEqual(first.record_id, second.record_id)
        self.assertEqual((first.tick, first.hits), (16, 1))
        np.testing.assert_array_equal(first.pose, second.pose)
        rec = measure(first)
        self.assertAlmostEqual(rec['e_transfer'], .95, places=5)
        self.assertLess(rec['red_error_mm_s'], .01)
        self.assertAlmostEqual(rec['within_frame_ms'], .49, places=5)

    def test_prediction_does_not_follow_recorded_output(self):
        c, = read_pairs(sample())
        a = measure(c)
        c.pose[17, 1, 1] += .00015
        c.angle = .027
        b = measure(c)
        self.assertEqual(a['predicted_deg'], b['predicted_deg'])
        self.assertEqual(a['red_predicted_x'], b['red_predicted_x'])
        self.assertGreater(b['red_error_mm_s'], 149)
        self.assertAlmostEqual(b['throw_deg'], math.degrees(math.atan2(.15, 1.95)), places=5)

    def test_timing_rejected(self):
        c, = read_pairs(sample())
        c.pose[:16, 1, 0] += .1
        with self.assertRaises(ValueError):
            incoming(c.pose[:16], c.radius)

    def test_preceding_bank_only_outside_window(self):
        raw = sample(rail=3, tick=20)
        with self.assertRaises(ValueError):
            list(read_pairs(raw))
        c, = read_pairs(raw, allow_banks=True)
        self.assertEqual(c.rail_ticks, (3,))
        self.assertEqual(measure(c)['last_rail'], 3)
        for rail in (4, 12, 19, 21):
            with self.assertRaises(ValueError):
                list(read_pairs(sample(rail=rail, tick=20), allow_banks=True))

    def test_side_offset_reverses_throw(self):
        c, = read_pairs(sample())
        angles = np.arange(c.tick)*DT*.6/c.radius
        c.pose[:c.tick, 0, 3] = np.cos(angles/2)
        c.pose[:c.tick, 0, 6] = np.sin(angles/2)
        self.assertAlmostEqual(measure(c)['b_side'], .6)
        hit = resolve(1.44, -.37, 1.44, .99)
        self.assertGreater(hit.throw_deg, 0.)
        self.assertLess(resolve(1.44, -.37, 1.44).throw_deg, 0.)
        self.assertAlmostEqual(hit.friction_speed, math.hypot(-.37*.95+.99, 1.44))
        self.assertAlmostEqual(hit.slip, math.hypot(.62, 1.44))
        self.assertAlmostEqual(resolve(1.44, .37, 1.44, -.99).throw_deg, -hit.throw_deg)
        self.assertEqual(resolve(1.44, -.37, 1.44, .37).tangent, 0.)

    def test_draw_measurement_is_marked_experimental(self):
        c, = read_pairs(sample())
        angles = -np.arange(c.tick)*DT/c.radius
        c.pose[:c.tick, 0, 3] = np.cos(angles/2)
        c.pose[:c.tick, 0, 5] = np.sin(angles/2)
        row = measure(c)
        self.assertTrue(row['red_down'])
        self.assertIsNone(row['jump'])
        self.assertIsNone(row['factor_from_spin'])
        self.assertLess(row['jh'], 0.)
        self.assertLess(row['red_predicted_x'], row['jn'])

    def test_malformed_or_moving(self):
        for raw in [b'', sample()[:-1], sample()+b'\0', sample(bad_pair=True),
                    sample(red_move=True), sample().replace(b'version:6', b'version:7'),
                    sample().replace(SLOTS+struct.pack('<I', 20), SLOTS+b'\xff'*4)]:
            with self.subTest(length=len(raw)), self.assertRaises(ValueError):
                list(read_pairs(raw))

    def test_overlap_repeat_and_validation(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            files = [root/str(i) for i in range(3)]
            for path, raw in zip(files, (sample(), sample(tag=2), sample(tag=3, speed=1.8))):
                path.write_bytes(raw)
            data = collect(files[:2], [files[0], files[2]])
            self.assertEqual(len(data['overlaps']), 1)
            self.assertEqual(data['shots'][1]['same_track_as'], 1)
            self.assertEqual(data['groups']['unique']['shots'], 2)
            self.assertEqual(data['groups']['validation']['shots'], 1)
            with self.assertRaises(ValueError):
                collect(files[:1], files[:2])
            export(files[:2], root, [files[2]])
            page = (root/'collision.html').read_text(encoding='utf8')
            self.assertEqual(page.count('<details'), 3)
            self.assertNotIn('{{', page)
            self.assertTrue((root/'collision.csv').exists())
