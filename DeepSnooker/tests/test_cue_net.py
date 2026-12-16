"""Regression checks for the trained direct-pot policy and its live integration."""
import json
import random
import unittest
from unittest.mock import patch

import numpy as np

import sp_cue_net as net
import sp_player
from room_server import Session
from snooker_room import Room
from tools.arena import summarize, turns
from tools.train_player import generate_one, metrics, sample


class CueNetTests(unittest.TestCase):
    def test_predict_many_including_noncentral_aim(self):
        s = Room('cut',mode='match')._state
        rng = random.Random(100)
        x = [sample(rng,s)[0] for _ in range(12)]
        batch = net.predict(x,net.network())
        self.assertEqual(batch.shape,(12,len(net.GRID)))
        self.assertTrue(((batch>=0.)&(batch<=1.)).all())
        self.assertTrue(any(i!=net.GRID.index(0.) for i in batch.argmax(axis=1)))
        np.testing.assert_allclose(net.predict(x[0],net.network()),batch[0],atol=1e-9)

    def test_generator_repeats_and_excludes_unsolved_labels(self):
        a = generate_one((3591,4))
        np.testing.assert_array_equal(a,generate_one((3591,4)))
        x,y = a[:,:-len(net.GRID)],a[:,-len(net.GRID):]
        self.assertEqual(x.shape,(4,19))
        y[0,net.GRID.index(0.)] = -1.
        report = metrics(net.network(),x,y)
        self.assertEqual(report['paired'],3)
        self.assertEqual(report['failed'],1)
        self.assertLessEqual(report['brier'],1.)

    def test_master_only_uses_network_and_does_not_see_execution_rng(self):
        self.assertEqual(sp_player.LEVELS['master'],sp_player.LEVELS['expert'])
        env = Room('cut',mode='match',level='master',seed=46)
        s = env.observe()
        with patch.object(net,'predict',wraps=net.predict) as forward:
            self.assertNotIn('model',env.tactics(level='expert'))
            forward.assert_not_called()
            p = env.tactics()
            self.assertGreater(forward.call_count,0)
        self.assertEqual(p['model'],'pot_v1')
        self.assertEqual(env.observe(),s)
        self.assertEqual(p,Room('cut',mode='match',level='master',seed=15).tactics())
        actual = env.player_step()
        fresh = Room('cut',mode='match',level='master',seed=46).player_step()
        self.assertEqual(actual['action'],fresh['action'])
        self.assertEqual(actual['plan'],p)
        json.dumps(actual,allow_nan=False)

    def test_session_level_and_free_ball(self):
        app = Session()
        def issue(name,**kw):
            return app.command(name,dict(version=app.room.version,**kw))
        issue('reset',preset='freeball',mode='match',cpu=1)
        s = issue('step',action=dict(drive=.1,azimuth_deg=0.))['state']
        changed = issue('level',level='master')['state']
        self.assertEqual(s['balls'],changed['balls'])
        self.assertEqual(s['scores'],changed['scores'])
        result = issue('cpu')
        self.assertEqual(result['plan']['model'],'pot_v1')
        self.assertEqual(result['plan']['free_ball'],'blue')
        self.assertEqual(result['points'],1)
        self.assertEqual(result['state']['scores'],[0,5])

    def test_failed_execution_preserves_the_actual_stroke(self):
        env = Room('cut',mode='match')
        from sp_spread import Stroke
        from snooker_room import UnsupportedStroke
        error = UnsupportedStroke('failed',Stroke(1.,10.),Stroke(.95,10.05))
        failed = {}
        with patch.object(env,'player_step',side_effect=error):
            self.assertEqual(list(turns(env,1,['master','expert'],8,failed)),[])
        self.assertEqual(failed['actual']['drive'],.95)
        self.assertEqual(failed['state'],env.observe())

    def test_arena_does_not_count_truncated_frames(self):
        players = ['master','expert']
        data = summarize([dict(done=False,winner=None)],players)
        self.assertEqual(data['truncated'],1)
        self.assertEqual(data['completed'],0)
        self.assertEqual(data['master']['wins'],0)
        self.assertEqual(data['expert']['wins'],0)
