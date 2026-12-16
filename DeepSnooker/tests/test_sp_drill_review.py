"""Synthetic Line replay windows. No game installation or real replays required."""
from pathlib import Path
import struct
from tempfile import TemporaryDirectory
from unittest import TestCase

from sp_drill_review import PREFIX, combine, read_drill, review
from sp_training import POSE, SLOTS


def stroke(hit, potted, missing=(), cue_x=.3):
    header = bytes(16)+struct.pack('<15d', 1., 0., 0., cue_x, 0., .02619375, 180.,
                                   1.5, 0., -1.305, 0., -.01, 0., 0., 0.)
    body = bytearray(header+bytes(896+16*hit)+SLOTS+struct.pack('<I', 2))
    for i, codes in enumerate(([26], [0, 37, 2] if potted else [0, 37])):
        body.extend(struct.pack('<I28xI', i, len(codes)))
        for code in codes:
            a, b = (hit, 1) if code == 2 else (0, hit)
            body.extend(struct.pack('<8xI4x2i88x', code, a, b))
        for ball in range(22):
            if i and ball != hit:
                body.append(1)
                continue
            x, y = (cue_x, 0.) if ball == 0 else (0., (ball-1)*.1-.9)
            out = ball in missing or bool(i and ball == hit and potted)
            body.extend(bytes([0, out])+POSE.pack(x, y, 0., 1., 0., 0., 0.))
    return bytes(body)


class DrillReviewTests(TestCase):
    def test_consecutive_windows_and_last_miss(self):
        a = stroke(1, True)
        b = stroke(21, True, (1,))
        c = stroke(3, False, (1,))
        with TemporaryDirectory() as tmp:
            p, q = Path(tmp)/'one.rpy', Path(tmp)/'two.rpy'
            p.write_bytes(PREFIX+a+b)
            q.write_bytes(PREFIX+b+c)
            rows = list(review(combine([p, q])))
            self.assertEqual([r['score'] for r in rows], [1, 8, 8])
            self.assertEqual([r['target'] for r in rows], ['红1', '黑', '红3'])
            self.assertFalse(rows[-1]['potted'])

    def test_reject_truncation_and_wrong_mode(self):
        raw = PREFIX+stroke(1, True)
        for data in (raw[:-1], raw+b'junk', b'practice'+raw):
            with self.assertRaises(ValueError):
                list(read_drill(data))

    def test_reject_wrong_color_reset_and_discontinuous_cue(self):
        first = stroke(1, True)
        for other in (stroke(2, True, (1,)), stroke(21, True), stroke(21, True, (1,), .5)):
            with self.assertRaises(ValueError):
                list(review(read_drill(PREFIX+first+other)))
