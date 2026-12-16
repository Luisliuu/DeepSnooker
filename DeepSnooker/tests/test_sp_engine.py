import csv
import math
from pathlib import Path
import tempfile
import unittest

import numpy as np

from sp_engine import batch, cue_response, propagate, trace, recorded_trace
from sp_lab import RADIUS, stroke
from sp_lab_eval import curve
from sp_lab import launch
from sp_rails import reflect
from sp_rail_eval import FIELDS, read_csv


class EngineTests(unittest.TestCase):
    def test_impulse_and_crossing(self):
        r = cue_response(1.18,8.195,.145,93.8,27.59)
        self.assertEqual(r['cue_deflection_deg'],0.)
        self.assertTrue(1.09 < r['first_ms_deg'] < 1.12)
        t = trace((0.,.7),1.18,8.195,.145,93.8,27.59)
        self.assertTrue(46 < t.station(550,93.8)['left_mm'] < 49)
        self.assertIsNone(t.station(2000,93.8))
        self.assertEqual(t.station(0,93.8)['time_ms'],0.)
        with self.assertRaises(ValueError):
            t.station(-1,93.8)

    def test_curve_opposite_sign_and_hop(self):
        params = dict(cue=(0.,.7), drive=1.25, elevation_deg=24., duration_ms=500)
        l,r = batch(dict(params,left_mm=x) for x in (5.,-5.))
        np.testing.assert_allclose(l.path[:,0,0],-r.path[:,0,0],atol=1e-12)
        self.assertGreater(l.path[:,0,2].max(),.001)
        self.assertLess(l.path[-1,0,0],-.01)
        self.assertGreater(l.path[:,0,2].min(),-1e-12)

    def test_contact_regression(self):
        for r in read_csv(Path(__file__).parents[1]/'docs'/'lab_samples.csv'):
            values = [float(r[k]) for k in FIELDS]
            cue,red = [[float(r[b+'_'+k+'_m']) for k in 'xy'] for b in ('cue','red1')]
            old = stroke(cue,red,*values,duration_ms=1400)
            new = recorded_trace(cue,*values,red=red,duration_ms=1400)
            self.assertEqual(old.event['tick'],new.event['tick'])
            n = min(len(old.path),len(new.path),old.event['tick']+50)
            np.testing.assert_allclose(old.path[:n],new.path[:n],atol=1e-10)

    def test_multiple_balls_and_time_sampling(self):
        t = trace(targets=[(0.,.2),(0.,.5)],duration_ms=1000)
        self.assertEqual([c['balls'] for c in t.contacts],[[0,1],[1,2]])
        self.assertGreater(t.path[500,2,4],.25)
        self.assertEqual(t.at([0,12,20.5]).shape,(3,3,9))
        np.testing.assert_allclose(t.at(20.5),(t.path[20]+t.path[21])/2)
        for ms in (-.5,1000.1,math.nan):
            with self.assertRaises(ValueError):
                t.at(ms)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/'out.csv'
            t.save(path)
            with path.open() as f:
                rows = list(csv.reader(f))
            self.assertEqual((len(rows[0]),len(rows[-1])),(28,28))

    def test_rail_symmetry_and_energy(self):
        for a,s,bn in [(.08,-.24,1.),(.67,-.15,1.),(2.,0.,1.),(.07,.2,.4),(8.,-2.,1.)]:
            v,k = reflect(1.,a,bn,a,s)
            w,h = reflect(1.,-a,bn,-a,-s)
            self.assertEqual(k,h)
            np.testing.assert_allclose(v,np.array(w)*[1,-1,1,1,-1,-1])
            self.assertLess(v[0],0.)
            self.assertLessEqual(sum(x*x for x in v[:3])+.4*sum(x*x for x in v[3:]),
                                 1.+a*a+.4*(bn*bn+a*a+s*s)+1e-12)

    def test_repeat_and_pocket_stop(self):
        t = trace((.21,1.),drive=2.,duration_ms=14000)
        self.assertGreaterEqual(len(t.banks),2)
        self.assertEqual([b['rail'] for b in t.banks[:2]],['y+','y-'])
        pocket = trace((.7,0.),azimuth_deg=0.,pockets=False)
        self.assertEqual(pocket.stop,'pocket_zone')
        self.assertFalse(pocket.banks)
        air = propagate((.82,.4),[1,0,.4],[0,0,0])
        self.assertEqual(air.banks[0]['regime'],'air')
        self.assertLess(air.banks[0]['outgoing_m_s'][0],0.)

    def test_settle_tail(self):
        t = propagate((0.,0.),[.01,0.,0.],[0.,.01/RADIUS,0.],duration_ms=1000)
        self.assertEqual(t.stop,'rest')
        self.assertTrue(600<len(t.path)<700)
        self.assertLess(t.path[:,0,3].min(),-.002)
        self.assertTrue((t.path[-1,0,3:]==0.).all())

    def test_invalid(self):
        for kw in (dict(targets=[(0,0)]),dict(targets=[(0,.3),(0,.3)]),dict(azimuth_deg=math.inf),
                   dict(red=(0,.3),targets=[]),dict(duration_ms=0),dict(elevation_deg=85.01),
                   dict(cue=(.99,0)),dict(cue=(math.nan,.02))):
            with self.assertRaises(ValueError):
                trace(**kw)

    def test_held_out_cue_settings_no_replay_dependency(self):
        rows = read_csv(Path(__file__).parents[1]/'docs'/'rail_samples.csv')
        tests = [r for r in rows if r['split']=='holdout']
        self.assertEqual(len(tests),10)
        self.assertEqual(len({r['motion_id'] for r in rows}),25)
        for r in tests:
            with self.subTest(source=(r['name'],r['position'])):
                args = [float(r[k]) for k in FIELDS]
                t = recorded_trace([float(r['cue_'+k+'_m']) for k in 'xy'],*args,duration_ms=2500)
                tick = int(r['tick'])
                self.assertEqual(t.banks[0]['tick'],tick)
                drift = curve(t.path[:tick,0,:2],launch(*args)['velocity'])['swerve_550_mm']
                self.assertLess(abs(drift-float(r['swerve_550_mm'])),.27)
                for delay,limit in [(500,1.6),(1000,3.9)]:
                    observed = [float(r[f'after_{delay}ms_{k}']) for k in 'xyz']
                    self.assertLess(1000*math.dist(t.at(tick+delay)[0,:3],observed),limit)
