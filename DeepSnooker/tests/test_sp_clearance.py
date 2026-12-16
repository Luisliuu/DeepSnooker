"""Cue reach tests, including an independent sampled check of the physical shaft."""
import math
import unittest
import numpy as np

from room_server import Session, Conflict
from snooker_room import Room, CX, CY
from sp_engine import trace, recorded_trace, Cloth
from sp_clearance import clearance, BACKSWING, LENGTH
from sp_lab import RADIUS as R


class CueRailTests(unittest.TestCase):
    def test_behind_ball_only_and_finite_reach(self):
        self.assertEqual(clearance((0,0),90)['min_deg'],0)
        self.assertIsNone(clearance((0,0),90)['rail'])
        self.assertGreater(clearance((0,-.25),90)['min_deg'],0)  # butt on backswing
        self.assertEqual(clearance((0,-.25),270)['min_deg'],0)
        self.assertEqual(clearance((-.849,-.42),180)['min_deg'],0)

    def test_four_sides(self):
        for x,y,a,name in [(.04-CX,-.4,0,'x-'),(CX-.04,.4,180,'x+'),
                           (-.15,.04-CY,90,'y-'),(.15,CY-.04,270,'y+')]:
            with self.subTest(edge=name):
                poses=[clearance((x,y),a,up_mm=h) for h in (-5,0,7)]
                self.assertEqual([p['min_deg'] for p in poses],[29.9,23.4,16.7])
                self.assertEqual(poses[0]['rail'],name)
                self.assertEqual(poses[0]['part'],'cushion')
                self.assertEqual(poses[-1]['part'],'wood')

    def test_rendered_shaft_clears_straight_section(self):
        # Sample the lower surface, independently of the plane clipping in sp_clearance.
        for d in (.0263,.04,.102,.36,.75,1.18,1.5):
            for up in (-.012,0.,.012):
                for left in (-.004,.004):
                    for az in (0.,-12.,12.):
                        a=math.radians(az)
                        e=math.radians(clearance((d-CX,.62),az,left*1000,up*1000,0)['effective_deg'])
                        for gap in (0,.014,BACKSWING):
                            s=np.linspace(0,LENGTH,3201)
                            radius=np.interp(s,[0,.0165,1.038,1.06,1.384,LENGTH],[.0052,.00536,.01299,.0133,.015,.015])
                            axial=s+math.sqrt(R**2-up**2-left**2)+gap
                            height=R+up*math.cos(e)+axial*math.sin(e)-radius*math.cos(e)
                            back=axial*math.cos(e)-(up-radius)*math.sin(e)
                            x=back*math.cos(a)+left*math.sin(a)-d
                            rail=np.interp(x,[0,.003,.038,.046,.155],[.032,.038,.049,.0524,.0524],left=-1,right=-1)
                            self.assertGreaterEqual(float(np.min(height-rail)),-1e-6,(d,up,az,gap))

    def test_jaws_leather_symmetry_and_nonzero_side(self):
        self.assertEqual(clearance((.04-CX,0),0)['part'],'leather')
        self.assertEqual(clearance((.04-CX,.04),0)['part'],'jaw')
        low=clearance((.04-CX,-.04),0,9,-4)
        self.assertEqual(low,clearance((.04-CX,.04),0,-9,-4))
        self.assertNotEqual(low['min_deg'],clearance((.04-CX,-.04),0,-9,-4)['min_deg'])
        for a in range(0,360,4):
            p=clearance((.047-CX,.065-CY),a,6,-8,0)
            mirror=clearance((CX-.047,CY-.065),a+180,6,-8,0)
            self.assertEqual(p['min_deg'],mirror['min_deg'])

    def test_effective_impulse_and_recorded_reference(self):
        cue=(.04-CX,-.3)
        shot=dict(drive=1.22,azimuth_deg=0.,up_mm=-5.,left_mm=0.,elevation_deg=1.5)
        r=trace(cue,**shot,duration_ms=100)
        self.assertEqual(r.clearance['effective_deg'],29.9)
        raised=trace(cue,**dict(shot,elevation_deg=29.9),strict_clearance=True,duration_ms=100)
        measured=recorded_trace(cue,**shot,duration_ms=100)
        self.assertFalse(raised.clearance['raised'])
        np.testing.assert_array_equal(raised.path,r.path)
        self.assertFalse(np.allclose(measured.path,r.path))
        with self.assertRaises(ValueError):
            trace(cue,**shot,strict_clearance=True)
        raw=recorded_trace((.58-CX,0),2.7,0,-13,0,1.5,red=(1.03-CX,0),
                           cloth=Cloth(),extended_tip=True,duration_ms=12000)
        self.assertGreater(1.03-2*R-CX-raw.path[-1,0,0],.55)

    def test_read_only_query_strict_mode_and_actual_action(self):
        app=Session()
        state=app.command('reset',dict(version=1,preset='rail'))['state']
        request=dict(version=state['version'],action=state['practice_shot'])
        limit=app.command('clearance',request)
        self.assertTrue(limit['raised'])
        with self.assertRaises(Conflict):
            app.command('clearance',dict(request,version=1))
        for op in ('step','preview'):
            with self.assertRaises(ValueError):
                app.command(op,dict(request,strict_clearance=True))
        self.assertEqual(app.read(None),dict(state=state,last=None))
        preview=app.command('preview',request)
        shot=app.command('step',request)
        self.assertEqual(limit,shot['clearance'])
        self.assertEqual(limit['effective_deg'],shot['action']['elevation_deg'])
        self.assertEqual(preview['paths'],shot['paths'])
        self.assertEqual(shot['state']['version'],state['version']+1)

    def test_ai_and_noisy_shot(self):
        env=Room('rail')
        plan=env.suggest()
        self.assertFalse(env.clearance(plan['action'])['raised'])
        r=env.step(plan['action'],noise=.4)
        self.assertGreaterEqual(r['action']['elevation_deg'],r['clearance']['min_deg'])
        self.assertEqual(r['first'],'red1')


class CueObstacleTests(unittest.TestCase):
    def test_direction_elevation_side_and_finite_backswing(self):
        def test(x,y,up=0,left=0):
            return clearance((0.,0.),90,left,up,0,obstacles={'blue':(x,y)})
        self.assertFalse(test(0,.116)['blockers'])
        self.assertTrue(test(0,-1.56)['raised'])  # only reachable on the backstroke
        self.assertFalse(test(0,-1.631)['blockers'])
        self.assertEqual([test(0,-.116,h)['min_deg'] for h in (-13,-4,0,7,12)],
                         [23.,18.3,16.2,12.7,10.2])
        self.assertFalse(test(.039,-.146,0,8)['raised'])
        self.assertTrue(test(.039,-.146,0,-8)['raised'])
        self.assertEqual(test(.039,-.146,0,-8)['ranges_deg'],test(-.039,-.146,0,8)['ranges_deg'])

    def test_disconnected_and_overlapping_windows(self):
        balls={'blue':(-.032,-.16)}
        def windows(e):
            return clearance((0,0),90,0,-12,e,obstacles=balls)
        self.assertEqual(windows(1.5)['ranges_deg'],[[0.,1.8],[6.8,85.]])
        for e in (0.,1.5,1.8,6.8,23.62,85.):
            self.assertEqual(windows(e)['effective_deg'],e)
        self.assertEqual(windows(4)['effective_deg'],6.8)
        balls['pink']=(0,-.35)
        self.assertEqual(windows(1)['ball'],'pink')
        self.assertEqual(len(windows(1)['ranges_deg']),1)
        balls['black']=(0,-.06)
        self.assertEqual(windows(1)['ball'],'black')
        self.assertEqual(len(windows(1)['blockers']),3)
        balls.clear()
        self.assertEqual(windows(1)['effective_deg'],1)

    def test_independent_shaft_distance_sweep(self):
        # Brute force distance from a ball centre to disks perpendicular to the
        # cue. At the end of the swept volume choose the least required pull.
        from sp_clearance import SKIN
        s=np.linspace(0,LENGTH+BACKSWING,15741)
        radius=np.interp(s,[0,.0165,1.038,1.06,1.384,LENGTH],[.00525,.00536,.01313,.01335,.015,.015])
        for t,b,u,l in [(.0526,0,-.012,.003),(.081,-.013,.008,-.007),(.116,0,-.004,0),
                        (.16,.032,-.012,0),(.71,.028,-.008,.003),(1.56,.036,0,0),(1.612,0,0,0)]:
            spans=clearance((0,0),90,l*1000,u*1000,0,obstacles={'red2':(-b,-t)})['ranges_deg']
            contact=math.sqrt(R*R-u*u-l*l)
            for deg in sorted(set([j*.5 for j in range(171)]+[a+d for pair in spans for a in pair for d in (-.1,0,.1) if 0<=a+d<=85])):
                e=math.radians(deg)
                p=t*math.cos(e)-contact
                radial=math.hypot(b-l,u+t*math.sin(e))
                gap=math.sqrt(float(np.min((p-s)**2+np.maximum(0.,radial-radius)**2)))-R-SKIN
                if abs(gap)>1e-6:
                    self.assertEqual(gap>0,any(a<=deg<=z for a,z in spans),(t,b,u,l,deg,gap,spans))

    def test_transport_commit_strict_preview_and_ai(self):
        app=Session()
        st=app.command('reset',dict(version=1,preset='bridge'))['state']
        q=dict(version=st['version'],action=st['practice_shot'])
        limit=app.command('clearance',q)
        self.assertEqual(limit['ball'],'blue')
        self.assertEqual(limit['rail_min_deg'],1.7)
        self.assertEqual(limit['ranges_deg'],[[18.3,85.]])
        for op in ('preview','step'):
            with self.assertRaisesRegex(ValueError,'障碍球'):
                app.command(op,dict(q,strict_clearance=True))
        self.assertEqual(app.read(None),dict(state=st,last=None))
        a=app.command('preview',q)
        self.assertEqual(a['clearance'],limit)
        b=app.command('step',dict(q,action=a['action'],strict_clearance=True))
        self.assertEqual(a['paths'],b['paths'])
        env=Room('bridge')
        self.assertEqual(env.suggest()['action']['elevation_deg'],18.3)
        noisy=env.step(q['action'],noise=.4)
        self.assertTrue(any(a<=noisy['action']['elevation_deg']<=b for a,b in noisy['clearance']['ranges_deg']))

    def test_direct_engine_and_geometry_names(self):
        tr=trace(targets=iter([(0.,.32),(0.,-.116)]),target_names=['red1','blue'],duration_ms=20)
        self.assertEqual(tr.clearance['ball'],'blue')
        self.assertEqual(tr.clearance['effective_deg'],16.2)
        with self.assertRaises(ValueError):
            trace(targets=[(0.,.32),(0.,-.116)],target_names=['red1','red1'])
        with self.assertRaises(ValueError):
            clearance((0.,0.),90,obstacles={'blue':(math.nan,.12)})
