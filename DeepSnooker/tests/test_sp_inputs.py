"""Synthetic files only. Local training data are not fixtures."""
import csv
import json
import math
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from unittest import TestCase

from sp_impact import centre_from_field, direct_slide
from sp_inputs import (export, launch_state, load_inputs, read_inputs, spin_residual_deg,
                       scale_launch, stroke_series, transfer_launch)
from sp_pair import read_pairs
from tests.test_sp_collision import sample
from tests.test_sp_training import sample as solo


def strike(tag=1):
    raw = bytearray(sample(tag))
    struct.pack_into('<3d', raw, 480-328, 2., .004, -.003)
    struct.pack_into('<6d', raw, 480-256, 2., 0., .01, 0., -30., -40.)
    return bytes(raw)


def no_contact():
    raw = bytearray(solo())
    struct.pack_into('<I', raw, 480+14+36+8, 26)
    struct.pack_into('<3d', raw, 480-256, 0., 1., 0.)
    return bytes(raw)


class InputTests(TestCase):
    def test_scale_changes_only_drive(self):
        ref, = read_inputs(strike())
        with self.assertRaises(ValueError):
            scale_launch(ref, 1.)
        ref.update(offset_R=.08)
        result = scale_launch(ref, 1.)
        self.assertEqual(result['velocity'], (1., 0., .005))
        self.assertEqual(result['angular'], (0., -15., -20.))
        self.assertEqual(ref['field_minus_328'], 2.)
        for bad in [0., -1., math.nan, math.inf]:
            with self.assertRaises(ValueError):
                scale_launch(ref, bad)

    def test_axes_speeds_and_link(self):
        raw = strike()
        row, = read_inputs(raw)
        c, = read_pairs(raw)
        self.assertEqual(row['record_id'], c.record_id)
        self.assertEqual((row['left_mm'], row['up_mm']), (4., -3.))
        self.assertAlmostEqual(row['offset_R'], .005/c.radius)
        self.assertAlmostEqual(row['spin_residual_deg'], 0.)
        self.assertEqual(row['speed_xy_m_s'], 2.)
        self.assertAlmostEqual(row['speed_xyz_m_s'], math.hypot(2., .01))
        self.assertAlmostEqual(row['first_interval_xy_m_s'], 2., places=5)
        self.assertEqual(row['red1_x_m'], 0.)
        self.assertEqual(row['active_balls'], 2)
        self.assertIsNone(row['centre_xy_m_s'])
        self.assertIsNone(row['centre_first_error_mm_s'])

    def test_centre_prediction_uses_settings_only(self):
        raw = bytearray(strike())
        struct.pack_into('<3d', raw, 480-328, 3., 0., 0.)
        struct.pack_into('<d', raw, 480-272, 2.)
        row, = read_inputs(raw)
        theta = math.radians(2.)
        speed = 3.915*math.cos(theta)
        down = .6*3.915*math.sin(theta)
        expected = speed-2.137752/9.8*down
        self.assertAlmostEqual(row['centre_xy_m_s'], speed)
        self.assertAlmostEqual(row['centre_vz_m_s'], -down)
        self.assertAlmostEqual(row['centre_first_xy_m_s'], expected)
        self.assertAlmostEqual(row['centre_xy_error_mm_s'], 1000*(2.-speed))
        self.assertAlmostEqual(row['centre_first_error_mm_s'],
                               1000*(row['first_interval_xy_m_s']-expected))
        self.assertEqual(centre_from_field(.01, 4., (0., 0.)).first[1:], (0., 0.))
        for drive, el, tip in [(0., 2., (0., 0.)), (math.inf, 2., (0., 0.)),
                               (2., 10., (0., 0.)), (2., 2., (0., .0001))]:
            self.assertIsNone(centre_from_field(drive, el, tip))

    def test_extra_balls_and_event_types_affect_matching(self):
        raw = bytearray(strike())
        # Bring a third ball onto the table, then move it without changing cue or red.
        third = 480+14+36+112+2*46
        raw[third+1] = 0
        struct.pack_into('<3f4d', raw, third+2, .3, .2, 0., 1., 0., 0., 0.)
        a, = read_inputs(raw)
        struct.pack_into('<f', raw, third+2, .4)
        b, = read_inputs(raw)
        self.assertTrue(stroke_series([dict(a, row=1), dict(a, row=2)])['same_initial_xy_layout'])
        self.assertFalse(stroke_series([dict(a, row=1), dict(b, row=2)])['same_initial_xy_layout'])
        self.assertNotEqual(a['motion_id'], b['motion_id'])
        c, = read_inputs(strike())
        d, = read_inputs(sample(rail=5))
        self.assertEqual(c['layout_id'], d['layout_id'])
        self.assertNotEqual(c['motion_id'], d['motion_id'])

    def test_rolled_axes_and_signs(self):
        self.assertAlmostEqual(spin_residual_deg(.01, 0, 90, 30, (0, -1, -math.sqrt(3))), 0.)
        self.assertAlmostEqual(spin_residual_deg(.01, 0, 90, 30, (0, 1, math.sqrt(3))), 180.)
        self.assertIsNone(spin_residual_deg(0, 0, 90, 30, (1, 1, 1)))
        self.assertIsNone(spin_residual_deg(.001, 0, 90, 30, (0, 0, 0)))

    def test_launch_state_uses_only_initial_values(self):
        row, = read_inputs(strike())
        row.update(vz_m_s=.001)
        state = launch_state(row)
        tick, _ = direct_slide(**state)
        self.assertEqual(tick, 16)
        row.update(frames=300, first_interval_xy_m_s=8., speed_xy_m_s=12.)
        self.assertEqual(state, launch_state(row))
        with self.assertRaises(ValueError):
            launch_state(read_inputs(no_contact())[0])

    def test_uninterrupted_scan_including_no_contact(self):
        first, last = read_inputs(no_contact()+strike()[480-344:])
        self.assertEqual(first['active_balls'], 1)
        self.assertIsNone(first['red1_x_m'])
        self.assertIsNone(first['spin_residual_deg'])
        self.assertEqual(last['position'], 2)
        self.assertEqual(last['record_id'], read_inputs(strike())[0]['record_id'])

    def test_transfer_never_uses_target_velocities(self):
        ref, = read_inputs(strike())
        target = dict(azimuth_deg=90., elevation_deg=0.)
        for key in ('cue_x_m', 'cue_y_m', 'red1_x_m', 'red1_y_m', 'active_balls',
                    'radius_m', 'field_minus_328', 'left_mm', 'up_mm'):
            target[key] = ref[key]
        target['red1_y_m'] = .7
        prediction = transfer_launch(ref, target)
        self.assertEqual(prediction['red'], (0., .7))
        for x, y in zip(prediction['velocity']+prediction['angular'], (0., 2., .01, 30., 0., -40.)):
            self.assertAlmostEqual(x, y)
        ref.update(vz_m_s=0.)
        tilted = transfer_launch(ref, dict(target, elevation_deg=2.))
        self.assertAlmostEqual(tilted['velocity'][2], -1.2*math.sin(math.radians(2.)))
        for key in ('field_minus_328', 'up_mm', 'radius_m', 'active_balls', 'elevation_deg'):
            with self.assertRaises(ValueError):
                transfer_launch(ref, dict(target, **{key:11.}))

    def test_selected_pair_requires_full_window_and_strict_target(self):
        mixed = no_contact()+strike()[480-344:]+no_contact()[480-344:]
        contact, = read_pairs(mixed, position=2)
        self.assertEqual(contact.record_id, read_inputs(mixed)[1]['record_id'])
        for data, position in [(mixed, None), (mixed, 1), (mixed, 0), (mixed, 4), (mixed[:-1], 2)]:
            with self.assertRaises(ValueError):
                list(read_pairs(data, position=position))

    def test_invalid_record_rejected(self):
        good = strike()
        for bad in [b'', good[:485], good[:-1], good+b'?', good+good[480-344:-10],
                    good.replace(b'version:6', b'version:7'), solo()]:
            with self.assertRaises(ValueError):
                read_inputs(bad)
        for offset, value in [(-320, .04), (-304, .2), (-312, math.nan),
                              (-256, math.inf), (-232, math.nan), (-200, math.nan)]:
            bad = bytearray(good)
            struct.pack_into('<d', bad, 480+offset, value)
            with self.assertRaises(ValueError):
                read_inputs(bad)

    def test_overlaps_and_export(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            with self.assertRaises(ValueError):
                export([root], root/'out')
            a = root/'a.rpy'
            a.write_bytes(strike())
            (root/'b.rpy').write_bytes(strike()+strike(2)[480-344:])
            out = root/'out'
            export([root], out)
            data = json.loads((out/'inputs.json').read_text(encoding='utf8'))
            self.assertEqual(data['records'], 3)
            self.assertEqual(data['distinct_records'], 2)
            self.assertEqual(data['shots'][1]['same_record_as'], 1)
            self.assertIsNone(data['shots'][2]['same_record_as'])
            self.assertEqual(data['shots'][2]['same_motion_as'], 1)
            self.assertEqual(data['distinct_motions'], 1)
            self.assertEqual(load_inputs(a)[0]['record_id'], data['shots'][0]['record_id'])
            with (out/'inputs.csv').open(encoding='utf-8-sig', newline='') as f:
                self.assertEqual(len(list(csv.DictReader(f))), 3)
            self.assertEqual(a.read_bytes(), strike())

    def test_last_manual_shots_do_not_label_previous_ones(self):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            path = root/'window.rpy'
            path.write_bytes(strike()+strike()[480-344:]+strike(2)[480-344:])
            export([path], root, stroke='mouse', last=2)
            data = json.loads((root/'inputs.json').read_text(encoding='utf8'))
            self.assertEqual([r['reported_stroke'] for r in data['shots']], [None, 'mouse', 'mouse'])
            self.assertEqual(data['series']['rows'], [2, 3])
            self.assertFalse(data['series']['speed_increasing'])
            self.assertEqual(data['series']['raw_328_span'], 0.)
            self.assertTrue(data['series']['same_initial_xy_layout'])
            for paths, last in [([path], 0), ([path], 4), ([root], 2), ([path, path], 2)]:
                with self.assertRaises(ValueError):
                    export(paths, root, stroke='mouse', last=last)

    def test_drift_and_speed_order_are_separate(self):
        row, = read_inputs(strike())
        a = dict(row, row=1, azimuth_deg=359.99)
        b = dict(row, row=2, azimuth_deg=.01, left_mm=4.003, up_mm=-3.004,
                 vx_m_s=3., speed_xy_m_s=3., red1_y_m=.2)
        result = stroke_series([a, b])
        self.assertAlmostEqual(result['max_azimuth_drift_deg'], .02)
        self.assertAlmostEqual(result['max_tip_drift_mm'], .005)
        self.assertTrue(result['speed_increasing'])
        self.assertFalse(result['raw_328_increasing'])
        self.assertFalse(result['same_initial_xy_layout'])
        self.assertAlmostEqual(result['deflection_deg'][0], .01)
        self.assertIsNone(stroke_series([a])['speed_increasing'])
