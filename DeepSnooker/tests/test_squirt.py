"""Squirt is a signed pre-cloth direction, distinct from later displacement."""
import json
import math
import unittest

import numpy as np

from room_server import Session
from snooker_room import CX, CY, Room
from sp_engine import Cloth, cue_response, trace
from sp_lab import RADIUS, cue_impact, launch
from sp_spread import Player, Stroke, spread

MOVE = dict(drive=1.5,azimuth_deg=90.,left_mm=6.,up_mm=0.,elevation_deg=10.)


class SquirtTests(unittest.TestCase):
    def test_benchmark_uses_actual_pose_and_preserves_request(self):
        from tools.squirt_benchmark import trials
        row = next(trials())
        self.assertLess(row['elevation_deg'],row['effective_deg'])
        hit = cue_response(row['drive'],row['left_mm'],row['up_mm'],90.,row['effective_deg'],
                           cue_profile=row['profile'],cloth=Cloth(),extended_tip=True)
        self.assertEqual(row['first_ms_deg'],hit['first_ms_deg'])
        self.assertEqual(row['side_rad_s'],hit['strike']['side_rad_s'])

    def test_level_shot_impulse_and_spin_arm(self):
        for fraction in (.025,.04,.06):
            vectors,info = cue_impact(**dict(MOVE,elevation_deg=0.),endmass_fraction=fraction)
            beta = math.asin(6/(1000*RADIUS))
            alpha = math.atan(math.sin(beta)*math.cos(beta)/
                              (math.cos(beta)**2+.4*(1+1/fraction)))
            self.assertAlmostEqual(info['deflection_deg'],-math.degrees(alpha))
            self.assertAlmostEqual(info['effective_left_mm'],1000*RADIUS*math.sin(beta-alpha))
            vx,vy,_ = vectors['velocity']
            self.assertAlmostEqual(math.atan2(vx,vy),alpha)
            base = launch(**dict(MOVE,elevation_deg=0.))
            self.assertAlmostEqual(np.linalg.norm(vectors['velocity']),np.linalg.norm(base['velocity']))
            self.assertLess(abs(vectors['angular'][2]),abs(base['angular'][2]))

    def test_mirror_aim_and_strength(self):
        for tilt in (0.,10.,30.):
            for up in (-4.,4.):
                args = dict(MOVE,elevation_deg=tilt,up_mm=up,cloth=Cloth(),duration_ms=480)
                a,b = [trace(**dict(args,left_mm=x)) for x in (6.,-6.)]
                self.assertLess(a.strike['deflection_deg'],0.)
                self.assertAlmostEqual(a.strike['deflection_deg'],-b.strike['deflection_deg'])
                np.testing.assert_allclose(a.path[:,:,0],-b.path[:,:,0],atol=1.e-12)
                np.testing.assert_allclose(a.path[:,:,1:3],b.path[:,:,1:3],atol=1.e-12)
        d = [abs(cue_response(**MOVE,cloth=Cloth(),cue_profile=p)['cue_deflection_deg'])
             for p in ('off','low','standard','high')]
        self.assertEqual(d[0],0.)
        self.assertTrue(all(a<b for a,b in zip(d,d[1:])))

    def test_zero_side_unchanged_even_with_deep_draw(self):
        for up in (-13.,0.,13.):
            params = dict(MOVE,left_mm=0.,up_mm=up,extended_tip=True,cloth=Cloth(),duration_ms=100)
            a,b = trace(**params),trace(**params,cue_profile='off')
            np.testing.assert_array_equal(a.path,b.path)

    def test_manual_override_replay_and_first_frame(self):
        for cloth in (None,Cloth()):
            for override in (None,0.,-.75):
                args = dict(MOVE,cloth=cloth,deflection_deg=override,elevation_deg=1.5)
                a = cue_response(**args)
                t = trace(**args,duration_ms=1)
                if override is not None or cloth is None:
                    self.assertAlmostEqual(a['cue_deflection_deg'],override or 0.)
                    self.assertEqual(t.strike['effective_left_mm'],6.)
                else:
                    self.assertLess(a['cue_deflection_deg'],-1.)
                dx,dy = t.path[1,0,:2]
                self.assertAlmostEqual(a['first_ms_deg'],math.degrees(math.atan2(-dx,dy)))
                self.assertEqual(a['strike'],t.strike)

    def test_speed_changes_swerve_not_initial_ratio(self):
        trials = [trace(**dict(MOVE,drive=q),cloth=Cloth(),duration_ms=1200) for q in (1.,1.5,2.5)]
        self.assertEqual(len({t.strike['deflection_deg'] for t in trials}),1)
        offsets = [t.station(550,90.)['left_mm'] for t in trials]
        self.assertTrue(offsets[0]>offsets[1]>offsets[2])
        self.assertAlmostEqual(offsets[1],-3.063,places=2)
        self.assertGreater(trace(**MOVE,cloth=Cloth(),cue_profile='off').station(550,90.)['left_mm'],8.)

    def test_unreachable_distance_and_rotated_shot(self):
        room = Room('spin')
        short = room.preview(dict(MOVE,drive=.1),frames=True)
        self.assertIsNone(short['left_at_550_mm'])
        for aim in (0.,65.,179.9,359.9):
            t = trace(**dict(MOVE,azimuth_deg=aim),cloth=Cloth(),duration_ms=500)
            self.assertAlmostEqual(t.station(550,aim)['left_mm'],-3.063,places=2)
            self.assertTrue(0<=t.strike['heading_deg']<360)

    def test_profiles_validation_and_undo(self):
        room = Room('spin')
        before = room.observe()
        for p in ('bad',{},False):
            with self.assertRaises(ValueError):
                room.set_cloth('fast',cue_profile=p)
        self.assertEqual(before,room.observe())
        for value in (True,math.inf,11.,'invalid'):
            with self.assertRaises(ValueError):
                room.preview(dict(MOVE,deflection_deg=value))
        for v in (-.01,math.nan,2.):
            with self.assertRaises(ValueError):
                launch(**MOVE,endmass_fraction=v)
        room.set_cloth('fast',cue_profile='high')
        self.assertEqual(room.reset('spin')['cue_profile'],'high')
        room.undo()
        self.assertEqual(room.undo()['cue_profile'],'auto')

    def test_live_preview_matches_recorded_shot(self):
        app = Session()
        s = app.command('reset',dict(version=1,preset='spin'))['state']
        p = app.command('preview',dict(version=s['version'],action=MOVE))
        self.assertLess(p['left_at_550_mm'],0.)
        r = app.command('step',dict(version=s['version'],action=p['action']))
        self.assertEqual(p['strike'],r['strike'])
        self.assertEqual(p['paths'],r['paths'])
        s = app.command('cloth',dict(version=r['state']['version'],cloth='standard',cue_profile='off'))['state']
        self.assertEqual(s['cue_profile'],'off')
        self.assertEqual(app.command('preview',dict(version=s['version'],action=MOVE))['strike']['mode'],'off')
        json.dumps(r,allow_nan=False)

    def test_training_uses_actual_tip_after_noise(self):
        room = Room('spin',seed=42)
        shot = room.step(MOVE,noise=.7)
        repeat = Room('spin').preview(shot['action'])
        self.assertNotEqual(shot['action']['left_mm'],MOVE['left_mm'])
        self.assertEqual(shot['strike'],repeat['strike'])
        scene = dict(on='red',balls={'cue':[CX,CY-.55]})
        report = spread(scene,Stroke(**MOVE),player=Player(0,0,0,0,0),n=1,cloth=Cloth())
        self.assertEqual(report['trials'][0]['strike'],Room('spin').preview(MOVE)['strike'])
        self.assertEqual(report['trials'][0]['strike'],report['nominal']['strike'])
