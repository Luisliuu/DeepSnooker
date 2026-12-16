import math
from pathlib import Path
import unittest
from unittest.mock import Mock

import numpy as np

from sp_engine import trace, _free
from sp_lab_ui import Lab, presets, predict
from sp_middle import ARC, CENTER, OPENING, R, VERTICES, profile, response, support
from sp_middle_eval import check
from sp_rail_eval import read_csv


class MiddleTests(unittest.TestCase):
    def test_vertex_tangency_and_lower_section(self):
        previous = 0.
        for a,b,m,k,s in VERTICES:
            left,right = a-R*m/k,a-R*s
            self.assertLess(previous,left)
            previous = right
            for x in (left,right):
                v,w = profile(x-1.e-10),profile(x+1.e-10)
                self.assertAlmostEqual(v[0],w[0],places=8)
                self.assertAlmostEqual(v[1],w[1],places=5)
            self.assertLess(profile(left,-.002)[0],profile(left)[0])
        self.assertEqual(profile(.129),(0.,0.))
        self.assertEqual(profile(.01),(-1.,0.))
        self.assertAlmostEqual(math.degrees(math.atan(profile(.060218)[1])),37.71,places=2)

    def test_no_attraction_and_oriented_torque(self):
        x = CENTER-OPENING+.003
        airborne,j = support((x,0.,0.,.5,0.,0.,.5,0.,0.))
        self.assertEqual(j,0.)
        self.assertAlmostEqual(airborne[5],-.0098)
        s = (x,0.,-.0003,.1,.1,-.06,.1,0.,.15)
        u,j = support(s)
        self.assertGreater(j,0.)
        self.assertLess(u[2],0.)
        self.assertAlmostEqual(math.hypot(u[0]-CENTER+OPENING,ARC+u[2]),ARC)
        self.assertLess(u[4],s[4])
        mirror,_ = support((-x,0.,s[2],-.1,.1,-.06,-.1,0.,-.15))
        np.testing.assert_allclose(mirror,np.array(u)*[-1,1,1,-1,1,1,-1,1,-1])

    def test_local_slip_symmetry_and_energy(self):
        for inner in (True,False):
            for a,s in ((1.49,-1.48),(.3,-.1),(.85,.3),(2.,-1.03)):
                vz = -.21 if inner else 0.
                u,regime = response(1.,a,vz,1.,a,s,-.001,inner)
                v,_ = response(1.,-a,vz,1.,-a,-s,-.001,inner)
                np.testing.assert_allclose(v,np.array(u)*[1,-1,1,1,-1,-1])
                self.assertLessEqual(sum(i*i for i in u[:3])+.4*sum(i*i for i in u[3:]),
                                     1+a*a+vz*vz+.4*(1+a*a+s*s)+1e-12)
                if a==1.49 and not inner:
                    self.assertEqual(regime,'sticking_roll')
                    self.assertAlmostEqual(u[1]+.1071*u[4]+.99425*u[5],0.)

    def test_cloth_rotates_without_adding_speed(self):
        s = (.02,.03,0.,.15,.25,0.,.15,.25,0.)
        a,b = _free(s),_free(s,True)
        self.assertNotEqual(a[3],b[3])
        self.assertAlmostEqual(math.hypot(*a[3:5]),math.hypot(*b[3:5]))
        self.assertEqual(b[6:8],b[3:5])
        with self.assertRaises(ValueError):
            trace(pockets='unknown')

    def test_live_presets(self):
        samples,refs = presets()
        n = 0
        for key,r in refs.items():
            if r.get('series')!='lab_v4':
                continue
            n += 1
            with self.subTest(key=key):
                t = predict(samples[key])
                self.assertEqual(bool(t.pots),bool(int(r['pot'])))
                if r['name']=='72.rpy':
                    self.assertLessEqual(abs(t.pots[0]['tick']-int(r['depth'])),5)
                if r['name']=='75.rpy' or (r['name']=='74.rpy' and r['position']=='4'):
                    self.assertEqual(len(t.banks),int(r['banks']))
                    self.assertAlmostEqual(math.hypot(*t.banks[0]['normal_3d']),1.)
        self.assertEqual(n,43)

    def test_depth_chart_uses_common_clock(self):
        lab = Lab.__new__(Lab)
        lab.plot = Mock()
        lab.result = Mock(pots=[dict(tick=520)])
        lab.actual_z = np.linspace(0.,-R,541)
        lab.depth_plot(418,850,np.linspace(0.,-R,521))
        # Same start time, separate endpoints, no artificial phase alignment.
        lines = [call.args for call in lab.plot.create_line.call_args_list if len(call.args)>10]
        self.assertEqual(len(lines),2)
        self.assertEqual(lines[0][0],lines[1][0])
        self.assertGreater(lines[0][-2],lines[1][-2])

    def test_split_rejects_leakage(self):
        root = Path(__file__).parents[1]/'runs/lab_v4'
        if not (root/'inputs.csv').is_file():
            self.skipTest('未加载本机实测数据集。')
        rows = read_csv(root/'inputs.csv')
        check(rows)
        for r in rows:
            if r['name']=='75.rpy':
                r['layout_id'] = rows[0]['layout_id']
        with self.assertRaises(ValueError):
            check(rows)
