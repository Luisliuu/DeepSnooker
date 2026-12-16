import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from geometry import candidates
from sp_engine import Cloth, RADIUS, propagate, trace
from sp_impact import SLIDE
from sp_spread import Player, Stroke, spread, write_report, zone


def example(name):
    scene = json.loads((Path(__file__).parents[1]/'examples'/f'{name}.json').read_text())
    return scene,candidates(scene)[0]


class ClothTests(unittest.TestCase):
    def test_uniform_roll_and_spin(self):
        v = .5
        for sign in (1,-1):
            w = sign*v/RADIUS
            t = propagate((0.,0.),[0.,sign*v,0.],[-w,0.,sign*33.],duration_ms=5000,
                          cloth=Cloth())
            self.assertEqual(t.stop,'rest')
            self.assertAlmostEqual(t.path[500,0,8],sign*22.*RADIUS)
            self.assertAlmostEqual(t.path[-1,0,1],sign*v*v/(2*.125))
            self.assertTrue(np.all(sign*t.path[:,0,4]>=0))
            self.assertAlmostEqual(t.path[1000,0,4],sign*.375)
        with self.assertRaises(ValueError):
            trace(cloth=Cloth(),weave=True)
        for v in (0,-1,np.nan,np.inf):
            with self.assertRaises(ValueError):
                Cloth(v)

    def test_sliding_to_rolling_stopping_distance(self):
        v = .4
        t = propagate((0.,0.),[v,0.,0.],[0.,0.,0.],cloth=Cloth(),endpoint=True,duration_ms=5000)
        rolling = 5*v/7
        expected = (v**2-rolling**2)/(2*SLIDE)+rolling**2/(2*.125)
        self.assertAlmostEqual(t.final[0,0],expected,places=10)

    def test_skip_only_clear_rolls(self):
        for params in (dict(cue=(.1,.9),drive=1.7,azimuth_deg=84.,left_mm=2.),
                       dict(cue=(.5,0.),azimuth_deg=0.,drive=.8),
                       dict(cue=(-.613,-.375),red=(.089,0.),azimuth_deg=30.,drive=.95),
                       dict(targets=[(0.,.2),(0.,.5)],drive=.9),
                       dict(cue=(.2,.4),drive=1.1,up_mm=-1.,left_mm=3.,elevation_deg=15.)):
            with self.subTest(params=params):
                full = trace(**params,cloth=Cloth(),duration_ms=20000)
                fast = trace(**params,cloth=Cloth(),duration_ms=20000,endpoint=True)
                self.assertEqual(full.stop,fast.stop)
                self.assertIn(fast.stop,('rest','potted'))
                for name in ('banks','pots','contacts'):
                    self.assertEqual([e['tick'] for e in getattr(full,name)],
                                     [e['tick'] for e in getattr(fast,name)])
                np.testing.assert_allclose(full.path[-1],fast.final,atol=1e-9)

    def test_incomplete_has_no_endpoint(self):
        for cloth in (None,Cloth()):
            t = trace(cloth=cloth,endpoint=True,duration_ms=10)
            self.assertIsNone(t.final)
            self.assertEqual(t.stop,'timeout')


class SpreadTests(unittest.TestCase):
    def setUp(self):
        self.scene,self.route = example('cut')
        self.shot = Stroke(.95,30.)
        self.still = Player(0,0,0,0,0)

    def test_zero_noise_equals_nominal(self):
        r = spread(self.scene,self.shot,self.route,player=self.still,n=5)
        s = r['summary']
        self.assertEqual(s['successes'],5)
        self.assertEqual(s['cue_on_success']['r80_mm'],0.)
        self.assertEqual(s['balls']['red1']['n'],0)
        self.assertEqual(s['balls']['red1']['pots'],{'RM':5})
        self.assertEqual(zone(r,r['nominal']['xy_m']['cue'],.001)['p_success_and_zone'],1.)
        self.assertEqual(zone(r,[0.,0.],.1)['hits'],0)

    def test_common_noise_and_velocities(self):
        a = spread(self.scene,self.shot,self.route,n=10,seed=100)
        b = spread(self.scene,self.shot,self.route,n=10,seed=100,cloth=Cloth(.1))
        self.assertEqual([v['stroke'] for v in a['trials']],[v['stroke'] for v in b['trials']])
        self.assertNotEqual(a['summary']['balls']['cue'],b['summary']['balls']['cue'])
        self.assertGreater(a['summary']['balls']['cue']['r80_mm'],0.)
        self.assertEqual(a,spread(self.scene,self.shot,self.route,n=10,seed=100))
        q = zone(a,[1.,2.],.3)
        self.assertEqual(q['p_success_and_zone'],q['hits']/10)
        self.assertEqual(q['p_zone_given_success'],q['hits']/a['summary']['successes'])

    def test_censoring_and_empty_groups(self):
        r = spread(self.scene,self.shot,self.route,n=5,duration_ms=1)
        self.assertEqual(r['summary']['incomplete'],{'timeout':5})
        self.assertIsNone(r['summary']['p_success'])
        self.assertIsNone(zone(r,[0.,0.],1.)['p_zone_given_success'])
        r = spread(self.scene,Stroke(.95,30.,elevation_deg=0.),self.route,n=10)
        self.assertTrue(0<r['summary']['completed']<10)
        self.assertEqual(10,r['summary']['completed']+r['summary']['incomplete']['out_of_range'])

    def test_scratch_is_not_a_position(self):
        s,route = example('straight')
        r = spread(s,Stroke(1.4,0.),route,player=self.still,n=2)
        self.assertEqual(r['summary']['intended_pots'],2)
        self.assertEqual(r['summary']['successes'],0)
        self.assertEqual(r['summary']['scratches'],2)
        self.assertIsNone(r['summary']['balls']['cue']['median_m'])
        self.assertNotIn('cue',r['trials'][0]['xy_m'])

    def test_single_and_multiple_balls(self):
        r = spread(dict(on='red',balls=dict(cue=[.889,1.7845])),Stroke(.4,90.),n=1)
        self.assertEqual(r['summary']['balls']['cue']['n'],1)
        s,route = example('grid')
        r = spread(s,Stroke(1.15,route['azimuth_deg']),route,n=1,player=self.still)
        self.assertEqual(r['trials'][0]['first'],'red7')
        self.assertEqual(r['trials'][0]['pots'],{'red7':'LM'})
        self.assertEqual(len(r['trials'][0]['xy_m']),21)

    def test_validation_and_static_export(self):
        with self.assertRaises(ValueError):
            Player(aim_deg=-1.)
        with self.assertRaises(ValueError):
            spread(self.scene,self.shot,self.route,n=0)
        with tempfile.TemporaryDirectory() as folder:
            write_report(Path(folder),[dict(name='</script>',profiles=[])])
            html = (Path(folder)/'spread.html').read_text(encoding='utf8')
            self.assertNotIn('/*DATA*/',html)
            self.assertNotIn('"</script>"',html)
            self.assertEqual(json.loads((Path(folder)/'spread.json').read_text())['cases'][0]['name'],
                             '</script>')
