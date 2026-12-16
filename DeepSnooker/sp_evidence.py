"""Optional read-only inventory of named physics markers, plus a test hypothesis.

The inventory checks presence only. The arithmetic interpretation in the notes
is a separate manual observation about a single offline build.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import struct

BUILD = 'c01a60a040cb0789457c8910861134a6fa7bbe0b9e8ba5e12d6c0cd61761d884'
GROUPS = {
    'simulation': ['SimuladorFisicoBillar', 'SimuladorFisicoBillarAnalitico', 'EventoFisicas',
                   'ShotController', 'RandomGeneratorPhysics', 'SavedShotData', 'ReplayTiro'],
    'input': ['shaft.mass', 'shaft.endmass', 'shaft.stiffness', 'shaft.power', 'butt.mass',
              'cueSetup', 'direction', 'elevation', 'spinVerticalOffsetForced', 'miscue',
              'velocityLinear', 'velocityAngular', 'randSeed'],
    'cloth': ['friction.slide.dynamic', 'friction.roll.dynamic', 'friction.roll.dynamic2',
              'friction.cushionMultiplier', 'rollingAccuracy', 'Rolling nap', 'Rolling against nap'],
    'balls': ['frictionParams.'+k+'.p'+str(i) for k in ('regular', 'frozen') for i in (1, 2, 3)]
             + ['frictionParams.frictionFullDirtyFactor', 'sphericalQuality'],
    'rails': ['physics_file', 'cfRestitPocketFace', 'cfRestitCushion', 'cfCushionHeightFactor',
              'cfCushionImpulseFrictionFactor', 'cfSpinZCushion', 'cfFrictionCushionMult'],
    'recording': ['simBufferInterval_ms', 'simBufferSize', 'replayFidelity'],
}
NUMBERS = (9.8, 4.9, 7*9.8, 5., .05, .007, .25, .4, 1.25, 25., .009951, .02, .108,
           -1.088, 1.85, math.e)


def ball_friction_candidate(speed, *, frozen=False, mean_dirty_percent=0.):
    """Candidate coefficient. See docs/COLLISION.md for the measured subset."""
    if (not math.isfinite(speed) or speed < 0 or not 0 <= mean_dirty_percent <= 100):
        raise ValueError('相对速率须为非负有限数，平均污损百分数须在 0 到 100 之间。')
    p1 = .02 if frozen else .009951
    return (p1+.108*math.exp(-1.088*speed)) * (1+.85*mean_dirty_percent/100)


def inventory(path):
    if path.stat().st_size > 32*1024*1024:
        raise ValueError('请指定离线主程序文件。')
    raw = path.read_bytes()
    if not raw.startswith(b'MZ'):
        raise ValueError('无法识别离线主程序。')
    digest = hashlib.sha256(raw).hexdigest()
    return dict(sha256=digest, matches_examined_build=digest == BUILD,
                scope='Presence only. Counts do not prove execution or parameter selection.',
                marker_counts={k: {s: raw.count(s.encode('ascii')) for s in names}
                               for k, names in GROUPS.items()},
                float64_counts={str(x): raw.count(struct.pack('<d', x)) for x in NUMBERS})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('offline_exe', type=Path)
    try:
        print(json.dumps(inventory(parser.parse_args().offline_exe), indent=2))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
