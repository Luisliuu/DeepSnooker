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
    def test_crown_uses_spherical_contact_once_for_spin_and_deflection(self):
        k = RADIUS/(RADIUS+.0096)
        for side in (-6.,0.,6.):
            for up in (-5.,0.,5.):
                shaft = dict(MOVE,left_mm=side,up_mm=up,tip_crown_mm=9.6)
                equivalent = dict(MOVE,left_mm=side*k,up_mm=up*k)
                for tilt in (0.,10.,67.):
                    a = cue_response(**dict(shaft,elevation_deg=tilt),cue_profile='standard',extended_tip=True)
                    b = cue_response(**dict(equivalent,elevation_deg=tilt),cue_profile='standard',extended_tip=True)
                    self.assertEqual(a['strike']['endmass_fraction'],.04)
                    self.assertAlmostEqual(a['strike']['contact_left_mm'],side*k)
                    self.assertAlmostEqual(a['strike']['contact_up_mm'],up*k)
                    for key in ('deflection_deg','effective_left_mm','side_rad_s'):
                        self.assertAlmostEqual(a['strike'][key],b['strike'][key])
                    np.testing.assert_allclose(a['velocity_m_s'],b['velocity_m_s'],atol=1e-12)

    def test_crown_pose_noise_and_roundtrip(self):
        room = Room('spin',seed=42)
        params = dict(MOVE,tip_crown_mm=9.6)
        plain = room.preview(MOVE)
        self.assertNotIn('tip_crown_mm',plain['action'])
        self.assertNotIn('contact_left_mm',plain['strike'])
        for bad in (True,-1.,4.75,math.nan):
            with self.assertRaises(ValueError):
                room.clearance(dict(MOVE,tip_crown_mm=bad))
        with self.assertRaises(ValueError):
            room.preview(dict(params,left_mm=14))
        preview = room.preview(params,frames=True)
        self.assertEqual(preview['clearance'],room.clearance(params))
        self.assertEqual(preview['action']['left_mm'],6)
        self.assertLess(abs(preview['strike']['side_rad_s']),abs(plain['strike']['side_rad_s']))
        actual = room.step(preview['action'],frames=True)
        self.assertEqual(actual['paths'],preview['paths'])
        room.undo()
        noisy = room.step(params,noise=.7)
        self.assertNotEqual(noisy['action']['left_mm'],6)
        self.assertEqual(noisy['action']['tip_crown_mm'],9.6)
        self.assertEqual(noisy['strike'],Room('spin').preview(noisy['action'])['strike'])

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

    def test_auto_halves_only_projected_squirt(self):
        for side in (-9.,0.,9.):
            for up in (-6.,0.,6.):
                for tilt in (0.,10.,55.,85.):
                    for crown in (0.,9.6):
                        args = dict(MOVE,left_mm=side,up_mm=up,elevation_deg=tilt,
                                    cloth=Cloth(),extended_tip=True,tip_crown_mm=crown)
                        auto = cue_response(**args)
                        full = cue_response(**args,cue_profile='standard')
                        self.assertAlmostEqual(auto['cue_deflection_deg']*2,full['cue_deflection_deg'])
                        self.assertEqual(auto['angular_rad_s'],full['angular_rad_s'])
                        self.assertEqual(auto['velocity_m_s'][2],full['velocity_m_s'][2])
                        vx,vy,_ = auto['velocity_m_s']
                        self.assertAlmostEqual(math.degrees(math.atan2(-vx,vy)),full['cue_deflection_deg']/2)
                        self.assertAlmostEqual(math.hypot(vx,vy),math.hypot(*full['velocity_m_s'][:2]))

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
                    full = cue_response(**args,cue_profile='standard')
                    self.assertAlmostEqual(2*a['cue_deflection_deg'],full['cue_deflection_deg'])
                dx,dy = t.path[1,0,:2]
                self.assertAlmostEqual(a['first_ms_deg'],math.degrees(math.atan2(-dx,dy)))
                self.assertEqual(a['strike'],t.strike)

    def test_speed_changes_swerve_not_initial_ratio(self):
        trials = [trace(**dict(MOVE,drive=q),cloth=Cloth(),duration_ms=1200) for q in (1.,1.5,2.5)]
        self.assertEqual(len({t.strike['deflection_deg'] for t in trials}),1)
        offsets = [t.station(550,90.)['left_mm'] for t in trials]
        self.assertTrue(offsets[0]>offsets[1]>offsets[2])
        self.assertAlmostEqual(offsets[1],2.373,places=2)
        standard = trace(**MOVE,cloth=Cloth(),cue_profile='standard')
        self.assertAlmostEqual(standard.station(550,90.)['left_mm'],-3.063,places=2)
        self.assertGreater(trace(**MOVE,cloth=Cloth(),cue_profile='off').station(550,90.)['left_mm'],8.)

    def test_unreachable_distance_and_rotated_shot(self):
        room = Room('spin')
        short = room.preview(dict(MOVE,drive=.1),frames=True)
        self.assertIsNone(short['left_at_550_mm'])
        for aim in (0.,65.,179.9,359.9):
            t = trace(**dict(MOVE,azimuth_deg=aim),cloth=Cloth(),duration_ms=500)
            self.assertAlmostEqual(t.station(550,aim)['left_mm'],2.373,places=2)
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
        self.assertAlmostEqual(p['left_at_550_mm'],2.373,places=2)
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
