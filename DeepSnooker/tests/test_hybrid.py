"""Check acceleration against the dense 1 ms trace and paired planning against actual shots."""
import json
import math
import unittest
from unittest.mock import patch

import numpy as np

import sp_policy
from room_server import Session
from room_train import rollout
from snooker_room import Room
from sp_engine import Cloth, propagate, trace
from sp_lab import RADIUS
from sp_schedule import _bound, hybrid


class HybridTests(unittest.TestCase):
    def test_safe_bounds(self):
        self.assertAlmostEqual(_bound(.5,-1.,2.,3.),(1+math.sqrt(3))/2)
        self.assertEqual(_bound(1.,1.,-2.,3.),3.)
        self.assertAlmostEqual(_bound(.2,1.,0.,1.),.2)
        self.assertEqual(_bound(0.,1.,0.,1.),0.)
        # A target lying between endpoints cannot be skipped.
        cue = (0.,0.,0.,0.,4.,0.,0.,0.,0.)
        target = (0.,.2,0.,0.,0.,0.,0.,0.,0.)
        n = hybrid([cue,target],{0},1000,Cloth())
        self.assertTrue(30<n<40)
        self.assertGreater(hybrid([cue],{0},1000,Cloth()),200)
        self.assertEqual(hybrid([(.88,)+cue[1:]],{0},1000,Cloth()),0)
        self.assertEqual(hybrid([cue,(0.,2*RADIUS)+target[2:]],{0},1000,Cloth()),0)

    def test_hybrid_and_legacy_match_dense(self):
        for kw in (dict(drive=2.5,left_mm=6,elevation_deg=12,targets=[(0.,.45)]),
                   dict(drive=5,elevation_deg=80,left_mm=6,up_mm=-11),
                   dict(drive=4,elevation_deg=50,targets=[(0.,.4),(0.,.86)]),
                   dict(drive=7,azimuth_deg=14,elevation_deg=45),
                   dict(drive=3,targets=[(0.,.4),(0.,.4+2*RADIUS)])):
            args = dict(kw,cloth=Cloth(.1),duration_ms=30000,extended_tip=True)
            full = trace(**args)
            self.assertIn(full.stop,('rest','potted'))
            for solver in ('legacy','hybrid'):
                t = trace(**args,solver=solver,endpoint=True)
                self.assertEqual(t.stop,full.stop)
                for group in ('banks','contacts','pots','outs'):
                    self.assertEqual([e['tick'] for e in getattr(t,group)],
                                     [e['tick'] for e in getattr(full,group)])
                np.testing.assert_allclose(t.final,full.path[-1],rtol=0,atol=1.e-8)

    def test_replay_bypasses_scheduler_and_invalid_mode_fails(self):
        with patch('sp_schedule.hybrid',side_effect=AssertionError):
            trial = trace(drive=1.,endpoint=True,duration_ms=100)
            self.assertEqual(trial.stop,'timeout')
            self.assertIsNone(trial.final)
        with self.assertRaises(ValueError):
            Room(solver='invalid')
        with self.assertRaises(ValueError):
            trace(solver='bad')
        room = Room('draw',solver='legacy')
        self.assertEqual(room.reset('line')['solver'],'legacy')

    def test_no_crossing_missed_during_flight_and_timeout(self):
        args = dict(cue=(0.,0.),velocity=(0.,4.,.2),angular=(0.,0.,0.),
                    targets=[(0.,.12)],cloth=Cloth(),endpoint=True)
        before = propagate(**args,duration_ms=12)
        after = propagate(**args,duration_ms=25)
        self.assertFalse(before.contacts)
        self.assertIsNone(after.final)
        self.assertEqual(len(after.contacts),1)
        self.assertGreater(after.contacts[0]['heights_m'][0],0)

    def test_corner_hop_reuses_air_response(self):
        move = dict(drive=4.710950805145852,azimuth_deg=215.45387903192605,
                    left_mm=-4.225987921211684,up_mm=-.854755019896702,elevation_deg=42.3814963301407)
        room = Room('jump',cloth='fast')
        preview = room.preview(move,frames=True)
        self.assertEqual(preview['events'][0]['kind'],'rail')
        self.assertEqual(preview['stop'],'rest')
        np.testing.assert_allclose(preview['state']['balls']['cue'],
                                   room.preview(move)['state']['balls']['cue'],atol=1.e-8)


class PolicyTests(unittest.TestCase):
    def test_common_draws_isolated_from_play_and_candidate_order(self):
        a = Room('cut',seed=8021)
        b = Room('cut',seed=8021)
        before = a.observe()
        one = dict(drive=.971,azimuth_deg=0.)
        two = dict(drive=1.2,azimuth_deg=.25)
        rows = a.evaluate([one,two,one],samples=5)
        self.assertEqual(rows[0],rows[2])
        self.assertEqual(rows[:2],a.evaluate([two,one],samples=5)[::-1])
        self.assertEqual(before,a.observe())
        self.assertEqual(a.step(one,noise=1.),b.step(one,noise=1.))
        self.assertEqual(a.undo()['balls'],before['balls'])

    def test_zone_no_noise_and_flying_off(self):
        r = Room('cut')
        action = dict(drive=.971,azimuth_deg=0.)
        cue = r.preview(action)['state']['balls']['cue']
        out, = r.evaluate([action],zone=[*cue,.01],noise=0.)
        self.assertEqual(out['samples'],1)
        self.assertEqual(out['cue_r80_mm'],0.)
        self.assertEqual(out['p_score_and_zone'],1.)
        r.reset('jump')
        out, = r.evaluate([dict(r.observe()['practice_shot'],drive=8)],noise=0.)
        self.assertEqual(out['p_scratch'],1.)
        self.assertEqual(out['cue_stops'],0)
        self.assertIsNone(out['cue_median_m'])
        self.assertIsNone(out['cue_r80_mm'])

    def test_interrupted_draws_are_not_wins_or_losses(self):
        r = Room('cut')
        with patch('snooker_room.calculate',side_effect=ValueError('interrupted')):
            report, = r.evaluate([dict(drive=1,azimuth_deg=0)],samples=3)
        self.assertEqual(report['completed'],0)
        self.assertEqual(report['failures'],{'interrupted':3})
        self.assertIsNone(report['mean_reward'])
        self.assertIsNone(report['p_score'])
        complete = dict(completed=3,samples=3,value=-1,p_score=0,p_foul=.5)
        self.assertEqual(sp_policy.select([report,complete]),1)
        self.assertEqual(sp_policy.select([report,report]),0)

    def test_noise_aware_plan_is_reproducible_and_optional(self):
        r = Room('practice',mode='match')
        before = r.observe()
        self.assertEqual(r.suggest(),r.suggest(noise=1.,samples=0))
        plan = r.suggest(noise=1.,samples=4)
        self.assertEqual(plan,r.suggest(noise=1.,samples=4))
        self.assertEqual(before,r.observe())
        self.assertGreater(plan['candidates'],1)
        self.assertGreaterEqual(plan['evaluation']['value'],plan['baseline']['value'])
        self.assertEqual(plan['action'],plan['evaluation']['action'])
        row = next(rollout(r,1,noise=1.,samples=4))
        self.assertEqual(row['plan'],plan)
        self.assertEqual(row['state']['shots'],1)
        self.assertNotEqual(row['action'],plan['action'])
        json.dumps(row,allow_nan=False)

    def test_session_and_validation(self):
        app = Session()
        s = app.room.reset('cut')
        query = dict(version=s['version'],noise=1.,samples=2)
        p = app.command('suggest',query)
        self.assertEqual(p['evaluation']['samples'],2)
        self.assertEqual(app.read(None)['state'],s)
        with self.assertRaises(ValueError):
            app.command('ai',dict(query,samples=17))
        for args in (dict(noise=-1),dict(samples=-1),dict(seed=.1),dict(noise=True)):
            with self.assertRaises(ValueError):
                app.room.suggest(**args)
        with self.assertRaises(ValueError):
            app.room.evaluate([p['action']],zone=(0,0,-1))
        self.assertEqual(app.command('ai',query)['plan'],p)
