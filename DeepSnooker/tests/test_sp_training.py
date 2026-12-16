"""Small artificial records exercise the reader without shipping any replay."""
import math
import struct
from unittest import TestCase

import numpy as np

from sp_training import PREFIX, SLOTS, POSE, Shot, first_contact_check, read_single, segment


def sample():
    raw = bytearray(480)
    raw[:len(PREFIX)] = PREFIX
    struct.pack_into('<3d', raw, 480-304, .10, -.40, .02619)
    raw.extend(SLOTS + struct.pack('<I', 3))
    for tick in range(3):
        extended = int(tick in (0, 2))
        raw.extend(struct.pack('<I28xI', tick, extended) + bytes(112*extended))
        raw.extend(b'\0\0' + POSE.pack(.10, -.40+.001*tick, 0., 1., 0., 0., 0.))
        raw.extend((b'\0\1'+bytes(44))*21 if tick == 0 else b'\1'*21)
    return bytes(raw)


class PracticeTests(TestCase):
    def test_initial_and_extended(self):
        shot = read_single(sample())
        self.assertEqual(shot.impacts, [2])
        self.assertEqual(shot.pose.shape, (3, 7))
        np.testing.assert_allclose(shot.xy[-1], [.10, -.398], atol=1e-6)

    def test_fail_closed(self):
        raw = sample()
        for bad in [b'', raw[:-1], raw[:540], raw+b'other', raw.replace(b'version:6', b'version:5'),
                    raw[:-1]+b'\0', raw.replace(SLOTS+struct.pack('<I', 3), SLOTS+b'\xff'*4)]:
            with self.subTest(size=len(bad)), self.assertRaises(ValueError):
                read_single(bad)

    def test_reject_pose_errors(self):
        for value in [math.inf, math.nan, .6]:
            data = bytearray(sample())
            struct.pack_into('<f', data, len(data)-65, value)
            with self.assertRaises(ValueError):
                read_single(data)

    def test_wrong_tick(self):
        data = bytearray(sample())
        struct.pack_into('<I', data, len(data)-215, 3)
        with self.assertRaises(ValueError):
            read_single(data)

    def test_deceleration_in_either_direction(self):
        t = np.arange(800)/1000
        for direction in (-1, 1):
            path = np.column_stack((t*0, direction*(1.1*t-.12*t*t)))
            result = segment(Shot(path, [], .026), 40, 650)
            self.assertAlmostEqual(result['decel_m_s2'], .24)
            self.assertLess(result['rms_mm'], 1e-7)

    def test_only_use_shorter_matched_approach(self):
        path = np.column_stack((np.zeros(1801), np.arange(1801)*.001))
        ref = Shot(path, [1759], .026)
        other = Shot(path+[0, .1], [1659], .026)
        self.assertAlmostEqual(first_contact_check(ref, other)['predicted_ms'], 1658.5)
        self.assertIsNone(first_contact_check(other, ref))
        self.assertIsNone(first_contact_check(ref, Shot(1.2*path, [1500], .026)))
