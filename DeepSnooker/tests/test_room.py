"""Offline room checks. No browser, OS controls or installed game required."""
import json
import math
import unittest
from unittest.mock import patch

import numpy as np

from room_server import Session, Conflict
from room_train import rollout
from snooker_room import Room, PRESETS, SPOTS, rules, supported_center, CY, D, UnsupportedStroke
from sp_lab import launch


class RoomTests(unittest.TestCase):
    def test_entry_before_pocket_back(self):
        env = Room()
        for dy, drive, speed in [(0., 3.2, 3.34), (.030, 3.2, 3.34), (0., 1.2, .60)]:
            env.reset(balls=dict(cue=[.45, CY+dy], red1=[.94, CY+dy]))
            move = dict(azimuth_deg=0, drive=drive, elevation_deg=0)
            original = env.preview(move, frames=True)
            self.assertFalse(any('entry_m_s' in e for e in original['events']))
            for mode in ('room', 'studio'):
                shot = env.preview(move, frames=mode)
                self.assertEqual(shot['paths'], original['paths'])
                pot, = [e for e in shot['events'] if e['kind']=='pot']
                self.assertEqual(pot['pocket'], 'RM')
                self.assertAlmostEqual(pot['entry_m_s'], speed, delta=.02)
                self.assertAlmostEqual(pot['mouth_offset_mm'], dy*1000, delta=.1)
                jaws = [e for e in shot['events'] if e.get('surface')=='middle' and e['ball']=='red1']
                self.assertEqual(len(jaws), 2 if dy else 0)
                if drive < 2:
                    self.assertNotIn('back_ms', pot)
                elif not dy:
                    self.assertGreater(pot['ms']-pot['back_ms'], 45)
                    i = shot['ticks'].index(pot['ms'])
                    self.assertEqual(shot['paths']['red1'][i][:2], shot['paths']['red1'][i-2][:2])

    def test_browser_contact_speed_components(self):
        from deepsnooker.environment.room import _impact_motion
        self.assertEqual(_impact_motion(dict(incoming_m_s=[1., 2.], normal=[.6, .8])),
                         dict(normal_m_s=2.2, tangent_m_s=.4))
        env = Room()
        env.reset(balls=dict(cue=[.6, 1.2], red1=[1.1, 1.2]))
        move = dict(drive=2, azimuth_deg=0, elevation_deg=0)
        original = env.preview(move, frames=True)
        self.assertTrue(all('normal_m_s' not in e for e in original['events']))
        for mode in ('room','studio'):
            shot = env.preview(move, frames=mode)
            self.assertEqual(shot['paths'], original['paths'])
            hit, rail = shot['events'][:2]
            self.assertEqual((hit['kind'], rail['surface']), ('contact','straight'))
            self.assertGreater(hit['normal_m_s'], rail['normal_m_s'])
            self.assertGreater(rail['normal_m_s'], 0)
            self.assertLess(rail['tangent_m_s'], .01)

    def test_standalone_audio_assets(self):
        from room_server import STATIC, WEB
        for name, mime in [('sound.js', 'text/javascript'), ('table.wav', 'audio/wav')]:
            filename, kind = STATIC['/play/'+name]
            self.assertEqual(kind, mime)
            self.assertTrue((WEB / filename).is_file())

    def test_classic_training_openings(self):
        for name, count in [('longpot',1), ('lineup',15), ('pink_t',15),
                            ('around_black',5), ('cushions',6)]:
            with self.subTest(preset=name):
                env = Room(name)
                balls = env.observe()['balls']
                self.assertEqual(sum(k.startswith('red') for k in balls), count)
                if name != 'longpot':
                    self.assertEqual({k:balls[k] for k in SPOTS}, SPOTS)
                x,y = np.subtract(balls['red1'],balls['cue'])
                hit = env.step(dict(azimuth_deg=math.degrees(math.atan2(y,x)),
                                    elevation_deg=1.5, drive=1.6))
                self.assertEqual(hit['first'], 'red1')
                if name == 'longpot':
                    self.assertEqual(hit['pots'], {'red1':'RT'})
                    self.assertNotIn('red1', hit['state']['balls'])
                self.assertEqual(env.undo()['balls'], balls)

    def test_practice_colours_respot_in_value_order_when_blocked(self):
        env = Room()
        rest = dict(cue=[.5,1.2],red2=SPOTS['black'],red3=SPOTS['blue'])
        env.reset(balls=dict(rest,black=[1.3,.8],blue=[1.3,.5],red1=[.4,.8]))
        state,score = rules(env.observe(),dict(rest),'black',
                            {'blue':'LM','red1':'RT','black':'RT'})
        self.assertEqual(score['points'],13)
        self.assertEqual(state['balls'],dict(rest,black=SPOTS['pink'],blue=SPOTS['brown']))

    def test_only_removed_colours_are_replaced_in_fixed_drills(self):
        for key in ('lineup','pink_t','around_black','cushions'):
            with self.subTest(preset=key):
                original = Room(key).observe()
                end = dict(original['balls'], brown=[.33,1.2])
                for k in ('black','blue','red1'):
                    del end[k]
                after,_ = rules(original,end,'black',{'black':'LT','red1':'RT'},off_table=('blue',))
                self.assertEqual(after['balls'],dict(end,black=SPOTS['black'],blue=SPOTS['blue']))

    def test_practice_respots_on_scratch_and_keeps_preview_read_only(self):
        env = Room()
        env.reset(balls=dict(cue=[.49,CY],black=[1.22,CY]))
        before = env.observe()
        action = dict(azimuth_deg=0,drive=1.5)
        env.preview(action)
        self.assertEqual(env.observe(),before)
        shot = env.step(action)
        self.assertEqual(set(shot['pots']),{'cue','black'})
        self.assertEqual(shot['points'],0)
        self.assertEqual(shot['state']['balls']['black'],SPOTS['black'])
        self.assertIn('cue',shot['state']['balls'])
        self.assertEqual(env.undo()['balls'],before['balls'])
        self.assertEqual(env.undo(redo=True)['balls'],shot['state']['balls'])

    def test_presets_and_immutable_observations(self):
        for k in PRESETS:
            env = Room(k)
            balls = env.observe()['balls']
            self.assertIn('cue', balls)
            if k in ('line','rack'):
                self.assertEqual(len(balls),22)
            balls['cue'][0] = 0
            self.assertGreater(env.observe()['balls']['cue'][0],0)

    def test_failed_operations_leave_state_untouched(self):
        env = Room()
        original = env.observe()
        for bad in ({'cue':[.1,.2],'red1':[.12,.22]}, {'cue':[.01,.2]},
                    {'cue':[0,float('nan')]}, {'cue':[.1,.2],'red16':[.5,1.]}, {}):
            with self.assertRaises(ValueError):
                env.reset(balls=bad)
        for bad in ({'drive':1}, {'drive':0,'azimuth_deg':0}, {'drive':2,'azimuth_deg':90,'up_mm':13.01},
                    {'drive':2,'azimuth_deg':90,'up_mm':-12,'left_mm':6},
                    {'drive':1,'azimuth_deg':None}, {'drive':1,'azimuth_deg':0,'hack':True}):
            with self.assertRaises(ValueError):
                env.step(bad)
        self.assertEqual(env.observe(),original)

    def test_deep_draw_and_follow(self):
        env = Room('draw')
        radius = env.observe()['tip_radius_mm']
        self.assertEqual(radius,13.)
        contact = 1.03-D
        move = dict(drive=2.7,azimuth_deg=0,elevation_deg=1.5)
        distances = []
        for height in (-6.2,-9,-11,-radius):
            test = env.preview(dict(move,up_mm=height))
            self.assertEqual(test['pots'],{'red1':'RM'})
            distances.append(contact-test['state']['balls']['cue'][0])
        self.assertTrue(all(a<b for a,b in zip(distances,distances[1:])))
        # The rear of the cue passes over the middle pocket leather. Its former
        # 1.5 degree pose intersected the pocket, overstating the draw distance.
        self.assertTrue(test['clearance']['raised'])
        self.assertAlmostEqual(distances[-1],.512327,places=5)
        self.assertEqual(test['action']['elevation_deg'],test['clearance']['min_deg'])
        shot = env.step(dict(move,up_mm=-radius),frames=True)
        self.assertAlmostEqual(contact-shot['paths']['cue'][-1][0],distances[-1],places=5)
        self.assertLess(shot['state']['balls']['cue'][0],shot['start']['cue'][0])
        env.undo()
        follow = env.step(dict(drive=1.8,azimuth_deg=0,up_mm=radius))
        self.assertEqual(follow['pots'],{'red1':'RM','cue':'RM'})

    def test_tip_circle_and_lab_compatibility(self):
        env = Room('solo')
        for side in (-5,5):
            for height in (-12,12):
                env.preview(dict(drive=1.,azimuth_deg=50,left_mm=side,up_mm=height))
        for height in (-13.001,13.001):
            with self.assertRaises(ValueError):
                env.preview(dict(drive=1.,azimuth_deg=50,up_mm=height))
        with self.assertRaises(ValueError):
            launch(2.7,0,-13,0,1.5)
        a=launch(2.7,0,-6.2,0,1.5)
        b=launch(2.7,0,-6.2,0,1.5,extended_tip=True)
        for k in a:
            np.testing.assert_array_equal(a[k],b[k])

    def test_preview_equals_shot_and_undo(self):
        env = Room('cut',mode='match')
        before = env.observe()
        move = env.suggest()['action']
        p = env.preview(move,frames=True)
        self.assertEqual(before,env.observe())
        self.assertEqual(p['pots'],{'red1':'RM'})
        self.assertEqual(p['reward'],1)
        self.assertTrue(p['done'])
        self.assertEqual(p['ticks'][0],0)
        self.assertEqual(p['ticks'][-1],p['duration'])
        self.assertTrue(all(e['ms'] in p['ticks'] for e in p['events']))
        self.assertTrue(all(len(v)==len(p['ticks']) for v in p['paths'].values()))
        json.dumps(p,allow_nan=False)
        out = env.step(move)
        self.assertEqual(out['pots'],p['pots'])
        np.testing.assert_allclose(out['state']['balls']['cue'],p['state']['balls']['cue'],atol=1e-8)
        self.assertEqual(env.undo()['balls'],before['balls'])
        self.assertTrue(env.undo(redo=True)['done'])
        with self.assertRaises(ValueError):
            env.step(move)

    def test_foul_switch_and_respot(self):
        env = Room('line',mode='match')
        s = env.observe()
        on_table = {k:v for k,v in s['balls'].items() if k not in ('cue','black')}
        after, score = rules(s,on_table,'black',{'black':'RT','cue':'LM'})
        self.assertEqual(after['turn'],1)
        self.assertEqual(after['scores'],[0,7])
        self.assertEqual(after['balls']['black'],SPOTS['black'])
        self.assertIn('cue',after['balls'])
        self.assertEqual(score['reward'],-7)

    def test_last_red_then_color_and_clearance(self):
        env = Room('line',mode='match')
        s = env.reset(balls={'cue':[.4,1.],'red1':[.3,.4],'yellow':SPOTS['yellow'],'black':SPOTS['black']})
        for k,expected in [('red1','color'),('black','yellow'),('yellow','black'),('black','red')]:
            if s['on']=='color':
                s = dict(s,nomination=k)
            s,_ = rules(s,{name:p for name,p in s['balls'].items() if name!=k},k,{k:'LM'})
            self.assertEqual(s['on'],expected)
        self.assertTrue(s['done'])
        self.assertEqual(s['scores'],[17,0])

    def test_scratch_with_no_targets(self):
        env = Room('solo')
        env.reset(balls={'cue':[.8,CY]})
        result = env.step(dict(drive=1,azimuth_deg=0),frames=True)
        self.assertTrue(result['scratch'])
        self.assertIn('cue',env.observe()['balls'])
        self.assertEqual(env.observe()['shots'],1)

    def test_jaw_rest_is_playable_but_opening_is_not(self):
        self.assertTrue(supported_center(.8280857,1.7597353))
        self.assertTrue(supported_center(.8773507,.0483575))
        self.assertFalse(supported_center(.91,1.81))
        self.assertFalse(supported_center(.93,0))
        self.assertFalse(supported_center(.872,.4))
        env = Room()
        env.reset(balls={'cue':[.35,.74],'black':[.889+.8280857,CY+1.7597353]})
        shot = env.step(dict(drive=.25,azimuth_deg=90))
        self.assertEqual(shot['state']['shots'],1)

    def test_headless_seed_and_isolation(self):
        a,b = Room('line',mode='match'),Room('line',mode='match')
        ra = list(rollout(a,2,noise=.5))
        self.assertEqual(b.observe()['shots'],0)
        rb = list(rollout(b,2,noise=.5))
        self.assertEqual(ra,rb)
        self.assertNotIn('paths',ra[0])
        self.assertEqual(ra[0]['state'],ra[1]['before'])

    def test_escape_from_behind_blue(self):
        env = Room(mode='match')
        env.reset(balls={'cue':[.46,1.1],'blue':[.46,1.47],'red1':[.46,1.85]})
        result = env.ai_step(frames=True)
        self.assertEqual(result['plan']['via'],'rail')
        self.assertEqual(result['events'][0]['kind'],'rail')
        self.assertEqual(result['first'],'red1')
        self.assertFalse(result['foul'])

    def test_truncated_trial_not_committed(self):
        env = Room()
        before = env.observe()
        with patch('snooker_room.trace') as engine:
            engine.return_value.stop = 'compound_contact'
            with self.assertRaisesRegex(UnsupportedStroke,'复合') as failed:
                env.step(dict(drive=1,azimuth_deg=45),noise=.5)
        self.assertEqual(failed.exception.intended['drive'],1)
        self.assertNotEqual(failed.exception.actual,failed.exception.intended)
        self.assertEqual(before,env.observe())

    def test_session_stale_actions_and_pacing(self):
        app = Session()
        s = app.read(None)['state']
        self.assertIsNone(app.read(str(s['version'])))
        result = app.command('ai',{'version':s['version']})
        self.assertEqual(result['state']['shots'],1)
        with self.assertRaises(Conflict):
            app.command('undo',{'version':s['version']})
        self.assertEqual(result,app.read(None)['last'])
        app.command('undo',{'version':result['state']['version']})
        self.assertIsNone(app.read(None)['last'])
        self.assertEqual(app.read(None)['state']['balls'],s['balls'])
