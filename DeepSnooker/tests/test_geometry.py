import math, unittest, random
from geometry import (D, W, L, POCKETS, candidates, impact, first_roll, segment_dist,
                      sub, unit, validate)
from experiment import CASES, error

class Geometry(unittest.TestCase):
    def scene(self,**extra):
        return dict(on='red',balls={'cue':(.2,L/2),'red1':(1,L/2),**extra})
    def right(self,s,margin=0):
        return [a for a in candidates(s,margin) if a['pocket']=='RM']
    def test_straight(self):
        a=self.right(self.scene())[0]
        self.assertAlmostEqual(a['azimuth_deg'],0)
        self.assertAlmostEqual(a['ghost_m'][0],1-D)
    def test_cut(self):
        a=self.right(CASES['cut'][0])[0]
        self.assertAlmostEqual(a['cut_deg'],30)
    def test_cue_blocked(self): self.assertFalse(self.right(self.scene(blue=(.55,L/2))))
    def test_object_blocked(self): self.assertFalse(self.right(self.scene(blue=(1.4,L/2))))
    def test_tangent(self): self.assertFalse(self.right(self.scene(blue=(.5,L/2+D))))
    def test_margin(self):
        s=self.scene(blue=(.5,L/2+D+.001))
        self.assertTrue(self.right(s))
        self.assertFalse(self.right(s,.002))
    def test_overlap(self):
        with self.assertRaises(ValueError): validate(self.scene(blue=(1.01,L/2)))
    def test_boundary(self):
        with self.assertRaises(ValueError): validate(self.scene(blue=(W,1)))
    def test_on(self):
        s=self.scene(blue=(1.3,.5))
        s['on']='color'
        self.assertEqual({a['target'] for a in candidates(s)},{'blue'})
        s['on']='pink'
        self.assertFalse(candidates(s))
    def test_reversed(self):
        s=self.scene()
        s['balls']['cue']=(1.4,L/2)
        self.assertFalse(self.right(s))
    def test_distance(self): self.assertAlmostEqual(segment_dist((2,0),(0,0),(1,0)),1)
    def test_miss(self): self.assertIsNone(impact((0,0),(1,1),(1,0)))
    def test_slow(self): self.assertIsNone(first_roll((0,0),(1,0),(1,0),.1))
    def test_elastic(self):
        r=first_roll((.1,1),(.5,1),(1,0),.8)
        self.assertEqual(r['cue']['event'],'rest')
        self.assertAlmostEqual(r['cue']['xy'][0],.5-D)
        self.assertEqual(r['target']['event'],'boundary')
    def test_noise_free(self):
        for s,p in CASES.values():
            self.assertLess(error(s,p,0,random.Random(149)),1e-8)
    def test_relabel(self):
        s=self.scene(red2=(.8,.9))
        a=candidates(s)
        s['balls']['red1'],s['balls']['red2']=s['balls']['red2'],s['balls']['red1']
        self.assertEqual([x['ghost_m'] for x in a],[x['ghost_m'] for x in candidates(s)])
if __name__=='__main__': unittest.main()
