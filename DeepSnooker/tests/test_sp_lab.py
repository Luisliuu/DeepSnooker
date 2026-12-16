import csv
import math
from pathlib import Path
import tempfile
import unittest

import numpy as np

from sp_lab import launch, simulate, stroke
from sp_lab_eval import angle, curve, settings
from sp_motion import norm


class LabTests(unittest.TestCase):
    def test_settings_and_mirror(self):
        left = launch(1.2, 2., -1., 0., 1.5)
        right = launch(1.2, -2., -1., 0., 1.5)
        np.testing.assert_allclose(left['velocity'], right['velocity'])
        np.testing.assert_allclose(left['angular'], right['angular']*[-1,1,-1])
        faster = launch(2.4, 2., -1., 0., 1.5)
        for k in left:
            np.testing.assert_allclose(faster[k], 2*left[k])
        shifted = launch(1.2, 2., -1., 0., 1.5, deflection_deg=-.9)
        self.assertAlmostEqual(angle(left['velocity'][:2],shifted['velocity'][:2]),-.9)

    def test_head_on(self):
        v = np.array([1.,0.,0.])
        s = simulate([0,0],[.1,0],v,[0,0,0],duration_ms=75)
        self.assertAlmostEqual(s.event['throw_deg'],0)
        self.assertAlmostEqual(s.event['cut_deg'],0)
        self.assertEqual(s.path.shape,(76,2,9))
        self.assertTrue((s.path[:s.event['tick'],1,0] == .1).all())
        np.testing.assert_equal(v,[1.,0.,0.])
        self.assertGreater(s.event['red_m_s'][0],.85)
        self.assertTrue((s.path[:,:,2]>=-1e-12).all())
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'test.csv'
            s.save(path)
            with path.open() as f:
                rows = list(csv.reader(f))
            self.assertEqual((len(rows),len(rows[-1])),(77,19))

    def test_miss_and_boundary(self):
        short = stroke([0,0],[.1,.1],duration_ms=40)
        self.assertIsNone(short.event)
        self.assertEqual(short.stop,'timeout')
        rail = stroke([0,1.72],[0,1.],duration_ms=500)
        self.assertIsNone(rail.event)
        self.assertEqual(rail.stop,'boundary')
        self.assertLess(len(rail.path),50)
        air = simulate([0,0],[.06,0],[1,0,.1],[0,0,0])
        self.assertEqual(air.stop,'airborne_contact')
        self.assertIsNone(air.event)

    def test_invalid_input(self):
        for kwargs in (dict(drive=0),dict(left_mm=12),dict(up_mm=math.nan),
                       dict(duration_ms=-1),dict(dirty=101),dict(e=2)):
            with self.assertRaises(ValueError):
                stroke([0,0],[0,.3],**kwargs)
        for red in ([0,.01],[.9,.2],[0,math.nan]):
            with self.assertRaises(ValueError):
                stroke([0,0],red)

    def test_equal_distance(self):
        points = np.array([[0,0],[.01,.1],[.04,.2]])
        self.assertAlmostEqual(curve(points,[0,1,0])['swerve_50_mm'],-5.)
        self.assertNotIn('swerve_400_mm',curve(points,[0,1,0]))


    def test_real_settings_validation(self):
        path = Path(__file__).parents[1]/'docs'/'lab_samples.csv'
        with path.open(encoding='utf-8-sig') as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len({r['motion_id'] for r in rows}),30)
        test = [r for r in rows if r['split']=='holdout']
        self.assertEqual(len(test),10)
        for r in test:
            with self.subTest(sample=(r['name'],r['position'])):
                def pair(pattern):
                    return np.array([float(r[pattern.format(k)]) for k in 'xy'])
                inputs = settings({k:float(r[k]) for k in ('field_minus_328','left_mm','up_mm',
                                                           'azimuth_deg','elevation_deg')})
                result = simulate(pair('cue_{}_m'),pair('red1_{}_m'),**inputs,duration_ms=1400)
                self.assertIsNotNone(result.event)
                tick = int(r['tick'])
                self.assertEqual(result.event['tick'],tick)
                direction = angle(pair('red_out_v{}'),np.array(result.event['red_m_s']))
                self.assertLess(abs(direction),.13)
                for i,ball in enumerate(('cue','red')):
                    error = norm(result.path[tick+500,i,:2]-pair(ball+'_500ms_{}'))
                    self.assertLess(error,.0012)


    def test_sweep_is_separate(self):
        from sp_lab_sweep import sweep
        trials = list(sweep([1.],[-2.,2.],[0.]))
        self.assertEqual(len(trials),10)
        self.assertTrue(all(r['source']=='simulation' and r['hit'] for r in trials))
        self.assertEqual(len({r['layout'] for r in trials}),5)
