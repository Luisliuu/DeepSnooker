"""High-elevation shots, real obstacle clearance and empty-space flight."""
import unittest

import numpy as np

from snooker_room import D, Room
from sp_engine import Cloth, propagate, trace
from sp_lab import cue_impact
from sp_motion import G
from sp_spread import spread, Player, Stroke


class ElevatedTests(unittest.TestCase):
    def test_range(self):
        room = Room('solo')
        self.assertEqual((room.observe()['max_drive'],room.observe()['max_elevation_deg']),(8,85))
        for angle in [0,30,50,85]:
            self.assertEqual(room.preview(dict(drive=8,azimuth_deg=90,elevation_deg=angle))['stop'],'rest')
        for drive,angle in [(0,80),(8.001,0),(1,85.1),(4,-.1)]:
            with self.assertRaises(ValueError):
                room.preview(dict(drive=drive,azimuth_deg=90,elevation_deg=angle))

    def test_transfer_is_continuous_and_center_unchanged(self):
        v,info = cue_impact(4,6,-11,90,30,extended_tip=True)
        self.assertEqual(info['vertical_transfer'],1.)
        w,_ = cue_impact(4,6,-11,90,30.000001,extended_tip=True)
        np.testing.assert_allclose(v['velocity'],w['velocity'],atol=1.e-7)
        self.assertEqual(cue_impact(4,0,0,90,85)[1]['vertical_transfer'],1.)

    def test_jump_over_blue_then_land_before_red(self):
        room = Room('jump')
        action = room.observe()['practice_shot']
        preview = room.preview(action,frames=True)
        self.assertEqual(preview['first'],'red1')
        self.assertFalse(preview['foul'])
        f = preview['flight']
        self.assertEqual([item['ball'] for item in f['over']],['blue'])
        self.assertGreater(f['over'][0]['height_mm'],D*1000)
        self.assertLess(f['landing_ms'],preview['events'][0]['time_ms'])
        self.assertAlmostEqual(f['peak_mm'],1000*G*(f['landing_ms']/2000)**2/2)
        self.assertAlmostEqual(max(p[2] for p in preview['paths']['cue'])*1000,f['peak_mm'],delta=.01)
        self.assertEqual(room.suggest()['action'],action)
        self.assertEqual(room.step(action)['flight'],f)

    def test_low_jump_hits_obstruction_and_match_penalizes_clearance(self):
        room = Room('jump',mode='match')
        action = room.observe()['practice_shot']
        for drive in [2.5,3.4]:
            blocked = room.preview(dict(action,drive=drive))
            self.assertEqual(blocked['first'],'blue')
            self.assertFalse(blocked['flight']['over'])
        outcome = room.step(action)
        self.assertEqual(outcome['first'],'red1')
        self.assertEqual(outcome['penalty'],4)
        self.assertEqual(outcome['state']['turn'],1)
        self.assertEqual(outcome['state']['scores'],[0,4])

    def test_masse_returns_around_blocker(self):
        room = Room('masse')
        s = room.observe()
        shot = room.preview(s['practice_shot'],frames=True)
        self.assertEqual(shot['first'],'red1')
        self.assertFalse(shot['flight']['over'])
        balls = s['balls']
        np.testing.assert_allclose(np.mean([balls['cue'],balls['red1']],axis=0),balls['blue'])
        first = shot['events'][0]['ms']
        path = np.array(shot['paths']['cue'])[:shot['ticks'].index(first)+1]
        self.assertGreater(np.linalg.norm(path[:,:2]-balls['blue'],axis=1).min(),D)
        self.assertGreater(path[:,1].max()-path[-1,1],.1)
        self.assertLess(max(path[:,2]),.001)
        self.assertEqual(room.ai_step()['first'],'red1')

    def test_mirror_and_power(self):
        def roll(left,drive):
            return trace(drive=drive,azimuth_deg=90,elevation_deg=80,left_mm=left,
                         up_mm=-11,extended_tip=True,cloth=Cloth(),duration_ms=1000).path[:,0,:3]
        a,b = roll(6,5),roll(-6,5)
        np.testing.assert_allclose(a,b*[-1,1,1],atol=1.e-10)
        self.assertGreater(a[:,1].max(),roll(6,4)[:,1].max()+.05)

    def test_spread_counts_flying_off_separately(self):
        room = Room('jump')
        s = room.observe()
        report = spread(dict(balls=s['balls'],on='red'),Stroke(**dict(s['practice_shot'],drive=8)),
                        n=2,player=Player(0,0,0,0,0))
        self.assertEqual(report['summary']['off_table'],2)
        self.assertEqual(report['summary']['scratches'],2)
        self.assertEqual(report['summary']['balls']['cue']['n'],0)
        self.assertFalse(report['summary']['balls']['cue']['pots'])
        self.assertEqual(report['trials'][0]['flight']['over'][0]['ball'],'blue')

    def test_air_bank_and_exit_are_distinct(self):
        for endpoint in (True,False):
            t = propagate((.82,.4),(1,0,.4),(0,0,0),cloth=Cloth(),endpoint=endpoint)
            self.assertEqual(t.banks[0]['regime'],'air')
            self.assertFalse(t.outs)
            self.assertIsNone(t.flight['landing_ms'])
            self.assertLess(t.banks[0]['outgoing_m_s'][0],0)
            room = Room('jump')
            shot = room.step(dict(room.observe()['practice_shot'],drive=8),frames=not endpoint)
            self.assertEqual(shot['off_table'],['cue'])
            self.assertEqual(shot['events'][-1]['kind'],'out')
            self.assertFalse(shot['pots'])
            if not endpoint:
                self.assertGreater(shot['paths']['cue'][-1][2],.029)
            self.assertTrue(shot['scratch'])
            self.assertIn('cue',shot['state']['balls'])
            self.assertIsNone(shot['flight']['landing_ms'])
