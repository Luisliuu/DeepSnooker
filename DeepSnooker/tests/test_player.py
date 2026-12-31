"""Tactical player tests. Use the same physics and rules as a live game."""
import json
import unittest
from unittest.mock import patch

import sp_player
from room_server import Conflict, Session
from room_train import self_play
from snooker_room import CY, Room, UnsupportedStroke, calculate
from sp_rules import decide, in_d, rules, SPOTS
from sp_spread import Stroke
from sp_lab import launch
from dataclasses import asdict


LIGHT = dict(drive=.1,azimuth_deg=0.)


class TacticsTests(unittest.TestCase):
    def test_score_changes_attack_to_safety_on_the_same_lie(self):
        s = Room().reset(mode='match',balls={'cue':[.36,CY],'pink':[1.03,CY],'black':[.7,1.33]})
        attack = sp_player.plan(s,calculate)
        defense = sp_player.plan(dict(s,scores=[0,16]),calculate)
        self.assertEqual(attack['strategy'],'attack')
        self.assertEqual(attack['target'],'pink')
        self.assertEqual(defense['strategy'],'safety')
        self.assertEqual(defense['context']['remaining'],13)
        self.assertTrue(defense['context']['needs_snookers'])
        self.assertGreater(defense['evaluation']['snookers'],0)
        self.assertNotEqual(attack['action'],defense['action'])
        self.assertFalse(attack['context']['needs_snookers'])

    def test_break_from_hand_uses_a_valid_lie_and_rotates(self):
        r = Room('rack',mode='match',cpu=0)
        original = r.observe()
        result = r.player_step(frames=True)
        self.assertTrue(in_d(result['start']['cue']))
        self.assertEqual(result['plan']['strategy'],'safety')
        self.assertTrue(result['first'].startswith('red'))
        self.assertEqual(result['state']['turn'],1)
        self.assertEqual(result['state']['version'],original['version']+1)
        self.assertEqual(result['state']['shots'],1)
        self.assertEqual(r.undo()['balls'],original['balls'])

    def test_bank_escape_and_levels(self):
        r = Room(mode='match')
        r.reset(balls={'cue':[.46,1.1],'blue':[.46,1.47],'red1':[.46,1.85]})
        p = r.tactics()
        self.assertEqual(p['strategy'],'escape')
        self.assertIn(p['via'],('rail','two_rails'))
        preview = r.preview(p['action'])
        self.assertEqual(preview['first'],'red1')
        self.assertFalse(preview['foul'])
        club,expert = (r.tactics(level=k) for k in ('club','expert'))
        self.assertGreater(club['noise'],expert['noise'])
        self.assertLess(club['evaluation']['samples'],expert['evaluation']['samples'])

    def test_foul_election_and_free_ball_strike_are_one_commit(self):
        r = Room('freeball',mode='match')
        before = r.step(LIGHT)['state']
        self.assertTrue(before['free_ball'])
        plan = r.tactics()
        self.assertEqual(plan['decisions'],[{'decision':'accept'},{'decision':'nominate','ball':'blue'}])
        self.assertEqual(plan['free_ball'],'blue')
        self.assertEqual(r.observe(),before)
        result = r.player_step(frames=True)
        self.assertEqual(result['plan'],plan)
        self.assertEqual(result['state']['version'],before['version']+1)
        self.assertEqual(result['state']['scores'],[0,5])
        self.assertEqual(result['points'],1)
        self.assertEqual(result['state']['balls']['blue'],SPOTS['blue'])
        self.assertEqual(result['state']['turn'],1)
        self.assertEqual(result['state']['on'],'color')
        choice = r.tactics()
        self.assertEqual(choice['decisions'],[dict(decision='nominate',ball=choice['target'])])
        self.assertEqual(r.undo()['pending'],before['pending'])
        json.dumps(result,allow_nan=False)

    def test_return_a_snooker_without_taking_a_stroke(self):
        r = Room('freeball',mode='match')
        # 35 points on the table, 36 behind after the foul. The incoming
        # leader's free ball cannot reopen the option to replace the balls.
        r._state['scores'] = [0,32]
        # This lie offers a free ball but returning the shot ranks higher.
        r.step(dict(LIGHT,drive=.3))
        self.assertTrue(r.observe()['free_ball'])
        before = r.observe()
        self.assertTrue(before['pending']['needs_snookers'])
        result = r.player_step()
        self.assertEqual(result['plan']['strategy'],'play_again')
        self.assertNotIn('replace',result['plan']['elections'])
        self.assertIsNone(result['action'])
        after = result['state']
        self.assertEqual(after['turn'],0)
        self.assertFalse(after['free_ball'])
        self.assertFalse(after['pending'])
        for key in ('balls','scores','shots','best'):
            self.assertEqual(after[key],before[key])

    def test_original_snooker_can_merit_replacement_or_acceptance(self):
        before = Room('freeball',mode='match',cue_profile='standard').observe()
        for point,expected in (([.07,.35],'replace'),([.12,.35],'attack'),([.27,2.5],'attack')):
            lie,_ = rules(before,{**before['balls'],'cue':point},None,{})
            self.assertTrue(lie['pending']['miss'])
            p = sp_player.plan(lie,calculate)
            self.assertEqual(p['strategy'],expected)
            self.assertIn('replace',p['elections'])
            if expected=='attack':
                self.assertGreater(p['action']['elevation_deg'],1.5)
                self.assertGreater(p['elections']['play'],p['elections']['replace'])
            if expected=='replace':
                self.assertIsNone(p['action'])
                self.assertEqual(decide(lie,**p['decisions'][0])['balls'],before['balls'])

    def test_auto_squirt_is_used_to_evaluate_an_offered_shot(self):
        before = Room('freeball',mode='match',cue_profile='auto').observe()
        for point,expected in (([.12,.35],'replace'),([.27,2.5],'attack')):
            lie,_ = rules(before,{**before['balls'],'cue':point},None,{})
            p = sp_player.plan(lie,calculate)
            self.assertEqual(p['strategy'],expected)
            self.assertEqual(p['elections']['play']>p['elections']['replace'],expected=='attack')

    def test_claim_and_deciding_black(self):
        s = Room().reset(mode='match',balls={'cue':[.36,CY],'black':[1.03,CY]})
        claim = sp_player.plan(dict(s,scores=[14,0],can_claim=True),calculate)
        self.assertEqual(claim['decisions'],[dict(decision='claim')])
        self.assertFalse(claim['action'])
        tied,_ = rules(dict(s,scores=[0,7]),{'cue':s['balls']['cue']},'black',{'black':'RM'})
        self.assertTrue(tied['tie_choice'])
        choice = sp_player.plan(tied,calculate)
        self.assertEqual(choice['decisions'][0]['decision'],'choose_break')
        self.assertEqual(choice['action'] is None,choice['decisions'][0]['value']!=tied['turn'])

    def test_preview_does_not_sample_real_stroke_or_change_the_lie(self):
        a,b = (Room('cut',mode='match',seed=7) for _ in range(2))
        original = a.observe()
        p = a.tactics(seed=123)
        self.assertEqual(p,a.tactics(seed=123))
        self.assertEqual(a.observe(),original)
        self.assertEqual(a.player_step(),b.player_step())
        self.assertTrue(a.observe()['done'])
        with self.assertRaises(ValueError):
            a.player_step()

    def test_unsupported_real_shot_does_not_commit_an_election(self):
        r = Room('freeball',mode='match')
        before = r.step(LIGHT)['state']
        p = r.tactics()
        with patch.object(r,'tactics',return_value=p), patch('snooker_room.calculate',side_effect=ValueError('stop')):
            with self.assertRaises(UnsupportedStroke):
                r.player_step()
        self.assertEqual(before,r.observe())

    def test_player_control_limits_are_enforced_before_physics(self):
        shot = sp_player.execution(Stroke(1.,10.),[0,-40,35,46,-7])
        self.assertEqual(shot.elevation_deg,0.)
        self.assertEqual(shot.drive,.05)
        launch(**asdict(shot),extended_tip=True)

    def test_self_play_records_elections_and_stops_at_frame_end(self):
        r = Room('cut',mode='match')
        seq = list(self_play(r,12,['expert','club']))
        self.assertTrue(seq[-1]['done'])
        self.assertEqual(seq[-1]['state']['winner'],0)
        self.assertEqual(seq[0]['plan']['level'],'expert')
        self.assertNotIn('paths',seq[0])
        json.dumps(seq,allow_nan=False)
        with self.assertRaises(ValueError):
            list(self_play(Room(),2))


class LiveOpponentTests(unittest.TestCase):
    def test_human_foul_hands_control_to_cpu_and_stale_cpu_is_rejected(self):
        app = Session()
        def issue(cmd,**options):
            return app.command(cmd,dict(version=app.room.version,**options))
        s = issue('reset',preset='freeball',mode='match',cpu=1)['state']
        with self.assertRaises(ValueError):
            issue('cpu')
        self.assertEqual(issue('tactics')['player'],0)
        self.assertEqual(app.room.observe(),s)
        p = issue('step',action=LIGHT)['state']
        for cmd in ('ai','step','decision','preview','suggest'):
            with self.assertRaises(ValueError):
                issue(cmd,decision='play_again',action=LIGHT)
        self.assertEqual(app.room.observe(),p)
        shot = issue('cpu')
        self.assertEqual(shot['plan']['free_ball'],'blue')
        self.assertEqual(shot['state']['turn'],1)
        self.assertEqual(shot,app.read(None)['last'])
        with self.assertRaises(Conflict):
            app.command('cpu',dict(version=p['version']))
        new = issue('level',level='expert')['state']
        self.assertEqual(new['scores'],[0,5])
        self.assertEqual(new['level'],'expert')
        self.assertEqual(new['cpu'],1)

    def test_seat_and_level_validation(self):
        r = Room()
        s = r.observe()
        for cpu in (False,2,.1,'A'):
            with self.assertRaises(ValueError):
                r.reset(mode='match',cpu=cpu)
        for level in ('unlisted',5,[]):
            with self.assertRaises(ValueError):
                r.set_level(level)
        with self.assertRaises(ValueError):
            r.reset(cpu=1)
        with self.assertRaises(ValueError):
            r.tactics()
        self.assertEqual(r.observe(),s)
