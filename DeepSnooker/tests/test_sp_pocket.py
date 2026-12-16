import math
from pathlib import Path
import unittest

import numpy as np

from sp_engine import trace, propagate, _boundary
from sp_lab import RADIUS
from sp_pocket import corner, middle
from sp_pocket_eval import GROUPS, check, crossing
from sp_rail_eval import FIELDS, read_csv


class PocketTests(unittest.TestCase):
    def test_direct_pots(self):
        for sx in (-1.,1.):
            for sy in (-1.,0.,1.):
                with self.subTest(sx=sx,sy=sy):
                    cue = (.5*sx,1.395*sy)
                    t = trace(cue,azimuth_deg=math.degrees(math.atan2(sy,sx)))
                    self.assertEqual(t.stop,'potted')
                    self.assertFalse(t.banks)
                    self.assertEqual(len(t.pots),1)
                    pot = t.pots[0]
                    self.assertEqual(pot['pocket'],('X+' if sx>0 else 'X-')+
                                     ('M' if sy==0 else 'Y+' if sy>0 else 'Y-'))
                    self.assertEqual(crossing(t.path[:,0,2],-RADIUS),pot['tick'])
                    self.assertGreater(t.path[-2,0,2],-RADIUS)
                    self.assertFalse(np.any(t.path[-1,0,3:]))
                    self.assertIsNone(t.station(1000,0))

    def test_red_removal(self):
        t = trace((0.,0.),red=(.56,0.),azimuth_deg=0,duration_ms=5000)
        self.assertEqual([h['ball'] for h in t.pots],['red','cue'])
        i = t.pots[0]['tick']
        self.assertEqual(t.stop,'rest')
        self.assertEqual(len(t.contacts),1)
        self.assertGreater(t.path[i,0,3],.01)
        self.assertTrue(np.all(t.path[i:,1]==t.path[i,1]))
        self.assertFalse(np.any(t.path[i:,1,3:]))

    def test_shallow_return(self):
        s = (.890,0.,-.001,-.3,0.,-.01,-.3,0.,0.)
        state,_,event = _boundary(s,1,'cue',None,True)
        self.assertIsNone(event)
        self.assertEqual(state[2],0.)
        self.assertEqual(state[5],0.)

    def test_middle_jaw_symmetry(self):
        a,b = [propagate((.55,sign*.07),[1,0,0],[0,1/RADIUS,0],duration_ms=600)
               for sign in (-1,1)]
        self.assertFalse(a.pots)
        self.assertEqual(a.banks[0]['surface'],'middle')
        self.assertEqual(a.banks[0]['tick'],b.banks[0]['tick'])
        # The cloth has different +Y and -Y rolling deceleration after rebound.
        end = a.banks[0]['tick']+1
        np.testing.assert_allclose(a.path[:end],b.path[:end]*[1,-1,1,1,-1,1,1,-1,-1])
        self.assertAlmostEqual(math.hypot(*a.banks[0]['normal']),1.)

    def test_gaps(self):
        for profile in (middle,corner):
            points = np.arange(.025,.14,.00005)
            depth = np.array([profile(x)[0] for x in points])
            self.assertGreaterEqual(np.diff(depth).min(),-1.e-12)
            self.assertLess(np.diff(depth).max(),.0004)
            self.assertEqual(depth[-1],0.)

    def test_development_rattle_and_slide(self):
        rows = read_csv(Path(__file__).parents[1]/'docs'/'pocket_samples.csv')
        check(rows)
        self.assertEqual(len(rows),5*len(GROUPS))
        for r in rows:
            if r['split']!='development':
                continue
            with self.subTest(source=(r['name'],r['position'])):
                cue = [float(r[k]) for k in ('cue_x_m','cue_y_m')]
                t = trace(cue,*(float(r[k]) for k in FIELDS),duration_ms=20000)
                self.assertIn(t.stop,('rest','potted'))
                self.assertEqual(bool(t.pots),bool(int(r['pot'])))
                if r['tick']:
                    self.assertLessEqual(abs(t.banks[0]['tick']-int(r['tick'])),1)
                if r['name']=='63.rpy' and r['position']=='2':
                    self.assertEqual(len(t.banks),3)
                    self.assertLessEqual(abs(t.banks[2]['tick']-555),4)
                if r['name']=='64.rpy' and r['position']=='4':
                    self.assertLessEqual(abs(t.banks[1]['tick']-1931),10)
