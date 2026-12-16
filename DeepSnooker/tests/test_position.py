"""Position targets, legal multi-stroke rollouts and independent execution."""
import json
import unittest
from unittest.mock import patch

import numpy as np
from snooker_room import Room, calculate
from sp_rules import decide
from sp_spread import Stroke
import sp_player as player
import sp_position as pos
from tools.train_position import labels
from tools.break_test import report


class PositionTests(unittest.TestCase):
    def test_targets_stop_at_miss_and_mask_unknown_tail(self):
        rows=labels([1,7,1,0],True)
        np.testing.assert_allclose(rows[0],[1,1/7,1,1/7,0,0,0])
        self.assertEqual(rows[-1],[0]*7)
        self.assertEqual(labels([1,7],False)[-1],[1,1,-1,-1,-1,-1,-1])
        self.assertEqual(len(labels([1,7]*6,True)[0]),7)

    def test_value_of_identical_layout_independent_of_score_and_seat(self):
        s=Room('line',mode='match').observe()
        other=dict(s,turn=1,scores=[12,70],break_score=22)
        self.assertEqual(pos.features(s),pos.features(other))
        probability,value=pos.evaluate(s)
        self.assertTrue(0<probability<1)
        self.assertTrue(0<value<42)
        self.assertEqual(pos.evaluate(dict(s,done=True)),(0.,0.))
        self.assertEqual(pos.evaluate(s,[]),(0.,0.))

    def test_planned_three_shots_are_replayable_with_legal_nominations(self):
        env=Room('line',mode='match',level='century',seed=45)
        start=env.observe()
        with patch.object(pos,'evaluate',wraps=pos.evaluate) as evaluated:
            p=env.tactics()
            self.assertTrue(evaluated.called)
        self.assertEqual(start,env.observe())
        self.assertEqual(p['position_model'],'position_v1')
        self.assertEqual(p['noise'],player.LEVELS['master'][0])
        self.assertEqual(len(p['sequence']),3)
        self.assertEqual(p['action'],p['sequence'][0]['action'])
        self.assertEqual(p['decisions'],p['sequence'][0]['decisions'])
        json.dumps(p,allow_nan=False)
        s=start
        for index,item in enumerate(p['sequence']):
            self.assertEqual(s['on'],('red','color','red')[index])
            for d in item['decisions']:
                s=decide(s,**d)
            out=calculate(s,Stroke(**item['action']))
            self.assertFalse(out['foul'])
            self.assertEqual(out['pots'][item['target']],item['pocket'])
            self.assertEqual(out['points'],item['points'])
            s=out['state']
            self.assertEqual(s['balls']['cue'],item['cue'])
        actual=env.player_step()
        fresh=Room('line',mode='match',level='century',seed=45).player_step()
        self.assertEqual(actual['action'],fresh['action'])
        self.assertEqual(actual['plan'],p)
        self.assertNotEqual(actual['action'],p['action'])
        self.assertEqual(actual['state']['shots'],1)

    def test_only_new_level_uses_position_model(self):
        with patch.object(pos,'evaluate',side_effect=AssertionError('unexpected model use')):
            env=Room('cut',mode='match',level='master')
            self.assertNotIn('position_model',env.tactics())
            env.set_level('century')
            out=env.player_step()
        self.assertTrue(out['points'])

    def test_precise_uses_same_model_with_separate_spread(self):
        env=Room('line',mode='match',level='precise')
        plan=env.tactics()
        self.assertEqual(plan['noise'],.25)
        self.assertEqual(plan['position_model'],'position_v1')
        self.assertEqual(player.LEVELS['century'][1:],player.LEVELS['precise'][1:])
        self.assertEqual(len(plan['sequence']),3)
        before=env.observe()
        env.set_level('century')
        self.assertEqual(env.observe()['balls'],before['balls'])
        self.assertEqual(env.observe()['scores'],before['scores'])

    def test_one_visit_counts_only_completed_breaks(self):
        results=report([dict(score=100,failed=None),dict(score=94,failed=None),
                        dict(score=119,failed='interrupted')])
        self.assertEqual(results['attempts'],3)
        self.assertEqual(results['centuries'],1)
        self.assertEqual(results['high'],100)
        self.assertEqual(results['mean'],97.)
