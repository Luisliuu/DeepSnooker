"""Adjudication examples for the match room, including real and synthetic strokes."""
import json
import math
import unittest
from copy import deepcopy

from deepsnooker.rules.referee import prepare_stroke
from room_server import Session, Conflict
from snooker_room import Room, rules, CX, CY, D, SPOTS
from sp_rules import ARC, BAULK, decide, in_d, place, sightlines, snookered


MISS = dict(drive=.1,azimuth_deg=90)
BLOCKED = {'cue':[.48,CY],'red1':[1.2,CY],'blue':[.87,CY],'black':SPOTS['black']}


def layout(**balls):
    return Room().reset(mode='match',balls=balls or BLOCKED)


def play(s,first=None,pots=(),*,hits=None,out=(),moves=None):
    final = {k:p for k,p in s['balls'].items() if k not in pots and k not in out}
    final.update(moves or {})
    return rules(s,final,first,dict.fromkeys(pots,'LB'),hits=hits,off_table=out)


def free_position(**balls):
    s,_ = play(layout(**balls))
    assert s['free_ball']
    return decide(s,'accept')


class HandAndSight(unittest.TestCase):
    def test_optional_clock_last_black_does_not_invent_a_hit(self):
        room = Room()
        room.reset(mode='match', balls={'cue':[.5,.6], 'black':SPOTS['black']})
        end = room.expire_clock()
        self.assertEqual((end['done'], end['winner'], end['scores'], end['shots']), (True,1,[0,7],0))
        with self.assertRaises(ValueError):
            room.expire_clock()
        with self.assertRaises(ValueError):
            Room().expire_clock()

    def test_in_hand_and_validated_boundary(self):
        room = Room('rack',mode='match')
        s = room.observe()
        self.assertTrue(s['in_hand'])
        for bad in ([CX,BAULK+.01],[CX,BAULK-ARC-.0001],SPOTS['brown'],
                    [CX,BAULK-D],['x',0],[0,math.nan],None):
            with self.assertRaises(ValueError):
                room.decide('place',position=bad)
            self.assertEqual(room.observe(),s)
        for p in ([CX,BAULK-ARC],[CX-.1,BAULK]):
            self.assertEqual(room.decide('place',position=p)['balls']['cue'],p)
        self.assertEqual(room.observe()['shots'],0)
        self.assertFalse(room.step(MISS)['state']['in_hand'])

    def test_hand_and_free_ball_are_distinct(self):
        balls = dict(cue=[CX,BAULK-.12],red1=[CX,2.5],blue=[CX,1.0])
        self.assertTrue(snookered(balls,'red'))
        self.assertFalse(snookered(balls,'red',hand=True))
        for out,pots in [(['cue'],[]),([],['cue'])]:
            after,r = play(layout(**balls),'red1',pots,out=out)
            self.assertTrue(r['scratch'])
            self.assertTrue(after['in_hand'])
            self.assertFalse(after['pending']['miss'])
            self.assertFalse(after['free_ball'])
            with self.assertRaises(ValueError):
                decide(after,'replace')
            again = decide(after,'play_again')
            self.assertEqual(again['turn'],0)
            self.assertTrue(again['in_hand'])
            self.assertTrue(in_d(again['balls']['cue']))
            self.assertEqual(decide(again,'place',position=[CX+.1,.55])['scores'],[0,4])

    def test_in_hand_and_free_ball_can_coexist(self):
        s = layout(cue=[CX,.54],red1=[CX,2.8],blue=[CX,2.73])
        s,_ = play(s,'red1',['cue'])
        self.assertTrue(s['in_hand'] and s['free_ball'])
        s = decide(s,'accept')
        s = decide(s,'nominate',ball='blue')
        s = decide(s,'place',position=[CX+.12,.53])
        self.assertEqual(s['nomination'],'blue')
        self.assertEqual(s['scores'],[0,4])

    def test_partial_obstruction_and_legal_balls(self):
        balls = dict(cue=[.5,.8],red1=[.5,1.8],red2=[.5,1.2])
        self.assertFalse(snookered(balls,'red'))
        balls.pop('red2')
        balls['blue'] = [.565,1.3]
        self.assertTrue(snookered(balls,'red'))
        self.assertEqual(sightlines(balls,'red'),(True,True))
        balls['blue'] = [.54,1.3]
        self.assertEqual(sightlines(balls,'red'),(True,False))
        balls['blue'] = [.5,1.3]
        self.assertEqual(sightlines(balls,'red'),(False,False))
        balls['red2'] = [1.,1.5]
        self.assertFalse(snookered(balls,'red'))
        self.assertTrue(snookered(dict(balls,black=[.75,1.15]),'red'))
        self.assertFalse(snookered(dict(balls,black=[.75,1.15]),'red',by='black'))

    def test_spots_highest_available_or_nearest_gap(self):
        balls = dict(cue=SPOTS['yellow'])
        place(balls,'yellow')
        self.assertEqual(balls['yellow'],SPOTS['black'])
        balls = {f'red{i}':p for i,p in enumerate(SPOTS.values(),1)}
        place(balls,'yellow')
        self.assertGreater(balls['yellow'][1],BAULK+D)
        self.assertLess(balls['yellow'][1],BAULK+D+.00001)


class MatchOptions(unittest.TestCase):
    def test_foul_choices_keep_points_and_original_on(self):
        s = layout()
        s.update(on='color',break_score=5,shots=3)
        s = decide(s,'nominate',ball='blue')
        after,r = play(s,'black',['black','red1'],moves={'cue':[.7,.7]})
        self.assertEqual(r['penalty'],7)
        self.assertEqual(after['on'],'blue')
        self.assertNotIn('red1',after['balls'])
        self.assertEqual(decide(after,'accept')['turn'],1)
        again = decide(after,'play_again')
        self.assertEqual(again['turn'],0)
        self.assertEqual(again['balls']['cue'],[.7,.7])
        self.assertEqual(again['on'],'blue')
        back = decide(after,'replace')
        self.assertEqual(back['balls'],s['balls'])
        self.assertEqual(back['scores'],[0,7])
        self.assertEqual(back['on'],'color')
        self.assertIsNone(back['nomination'])
        self.assertEqual(back['shots'],4)
        self.assertEqual(back['break_score'],0)
        self.assertEqual(decide(back,'nominate',ball='black')['turn'],0)
        with self.assertRaises(ValueError):
            decide(again,'replace')

    def test_three_misses_full_ball_warning_and_loss(self):
        room = Room('rack',mode='match')
        orig = room.observe()
        for n in (1,2):
            before = room.observe()
            self.assertTrue(room.preview(MISS)['state']['pending']['miss'])
            self.assertEqual(room.observe(),before)
            shot = room.step(MISS,frames=True)
            self.assertTrue(shot['state']['pending']['full_ball'])
            after = room.decide('replace')
            self.assertEqual(after['scores'],[0,4*n])
            self.assertEqual(after['miss_count'],n)
            self.assertEqual(after['shots'],n)
            self.assertEqual(after['balls'],orig['balls'])
        end = room.step(MISS)['state']
        self.assertEqual(end['winner'],1)
        self.assertTrue(end['done'])
        self.assertIsNone(end['pending'])
        self.assertEqual(room.undo()['miss_count'],2)
        self.assertTrue(room.undo(redo=True)['done'])

    def test_warning_requires_same_lie_and_first_hit_failure(self):
        room = Room('rack',mode='match')
        room.step(MISS)
        room.decide('replace')
        p = room.step(MISS)['state']
        with self.assertRaises(ValueError):
            decide(p,'miss',value=False)
        self.assertFalse(decide(p,'play_again')['miss_count'])
        warned = room.decide('replace')
        after,_ = play(warned,'red1',['cue'])
        self.assertFalse(after['done'])
        self.assertFalse(after['pending']['failed'])
        self.assertFalse(room.decide('place',position=[CX,.52])['miss_count'])

    def test_thin_direct_hit_is_a_miss_without_three_strike_rule(self):
        s = layout(cue=[.5,.8],red1=[.5,1.8],blue=[.54,1.3],black=SPOTS['black'])
        for _ in range(3):
            p,_ = play(s)
            self.assertTrue(p['pending']['miss'])
            self.assertFalse(p['pending']['full_ball'])
            s = decide(p,'replace')
            self.assertEqual(s['miss_count'],0)
        self.assertFalse(s['done'])

    def test_warning_overrides_the_score_and_only_after_replacement(self):
        s = Room('rack',mode='match').observe()
        s['scores'] = [28,0]
        for _ in range(2):
            p,_ = play(s)
            s = decide(p,'replace')
        end,_ = play(s)
        self.assertEqual(end['scores'],[28,12])
        self.assertEqual(end['winner'],1)
        self.assertTrue(end['done'])

    def test_snookered_misses_stop_at_score_limit_without_three_strike(self):
        s = layout()
        for _ in range(5):
            p,_ = play(s)
            self.assertTrue(p['pending']['miss'])
            self.assertFalse(p['pending']['visible'])
            self.assertFalse(p['done'])
            s = decide(p,'replace')
            self.assertEqual(s['miss_count'],0)
        self.assertEqual(s['scores'],[0,20])
        p,_ = play(s,moves={'cue':[.49,CY]})
        self.assertEqual(p['scores'],[0,24])
        self.assertTrue(p['free_ball'])
        self.assertFalse(p['pending']['miss'])
        self.assertIn('罚分后超分',p['pending']['miss_reason'])
        self.assertEqual(p['pending']['score_check'],dict(gap=24,available=20))
        for value in (True,False):
            with self.assertRaises(ValueError):
                decide(p,'miss',value=value)
        with self.assertRaises(ValueError):
            decide(p,'free',value=False)
        with self.assertRaises(ValueError):
            decide(p,'replace')
        for action,turn in (('accept',1),('play_again',0)):
            result = decide(p,action)
            self.assertEqual(result['turn'],turn)
            self.assertEqual(result['balls'],p['balls'])
            self.assertEqual(result['scores'],[0,24])
            self.assertFalse(result['miss_count'])

    def test_thin_contact_and_new_free_ball_do_not_give_trailer_extra_points(self):
        s = layout(cue=[.5,.8],red1=[.5,1.8],blue=[.54,1.3],black=SPOTS['black'])
        for side in (0,1):
            s['turn'] = side
            s['scores'] = [17*side,17*(1-side)]
            p,_ = play(s)
            self.assertTrue(p['free_ball'] and p['pending']['visible'])
            self.assertFalse(p['pending']['miss'])
            with self.assertRaises(ValueError):
                decide(p,'replace')
            # Previously saved manual approvals must not unlock replacement.
            p['pending']['miss'] = True
            with self.assertRaises(ValueError):
                decide(p,'replace')
            for key in ('miss_reason','impossible_attempt','needed_before'):
                del p['pending'][key]
            p['pending']['needs_snookers'] = False
            with self.assertRaises(ValueError):
                decide(p,'replace')
            self.assertEqual(decide(p,'accept')['turn'],1-side)

    def test_extra_shots_are_only_available_to_the_striker(self):
        s = layout()
        s.update(free_ball=True,scores=[0,22])
        p,_ = play(s)
        self.assertFalse(p['pending']['needed_before'])
        self.assertTrue(p['pending']['needs_snookers'])
        s['scores'] = [22,0]
        p,_ = play(s)
        self.assertTrue(p['pending']['needed_before'])
        self.assertFalse(p['pending']['miss'])
        self.assertIn('出杆前已超分',p['pending']['miss_reason'])
        self.assertEqual(p['pending']['score_check'],dict(gap=22,available=20))

    def test_removing_a_red_on_the_foul_changes_the_score_limit(self):
        s = layout(cue=[.5,.8],red1=[.5,1.8],pink=[.8,1.1],black=SPOTS['black'])
        s['scores'] = [0,10]
        p,_ = play(s,'pink',['red1'])
        self.assertEqual((p['on'],p['scores']),('pink',[0,16]))
        self.assertFalse(p['pending']['miss'])
        self.assertTrue(p['pending']['needs_snookers'])

    def test_impossible_escape_replays_direction_and_strength_only_for_sealed_lie(self):
        from deepsnooker.rules.visibility import enclosed
        for centre in ('cue','red1'):
            balls = {'cue':[.48,CY],'red1':[1.2,CY]}
            x,y = balls[centre]
            for j,k in enumerate(('green','blue','black','pink')):
                a = math.pi*j/2
                balls[k] = [x+math.cos(a)*D*1.1,y+math.sin(a)*D*1.1]
            self.assertTrue(enclosed(balls,'red'))
            room = Room()
            before = room.reset(mode='match',balls=balls)
            for drive,angle,miss in ((.1,0,True),(1,0,False),(1,90,True)):
                for frames in (False,True):
                    pending = room.preview(dict(drive=drive,azimuth_deg=angle),frames=frames)['state']['pending']
                    self.assertEqual(pending['miss'],miss)
                    self.assertEqual(pending['impossible_attempt'],not miss)
            self.assertEqual(room.observe(),before)
            del balls['green']
            self.assertFalse(enclosed(balls,'red'))

    def test_snookers_required_before_or_after(self):
        s = layout(cue=[.5,.8],red1=[.5,1.8],black=[1.,3.])
        for scores in ([16,0],[0,12]):
            s['scores'] = scores
            p,_ = play(s)
            self.assertTrue(p['pending']['needs_snookers'])
            self.assertFalse(p['pending']['miss'])
        s['scores'] = [0,11]
        p,_ = play(s)
        self.assertTrue(p['pending']['miss'])
        self.assertFalse(p['pending']['needs_snookers'])
        back = decide(p,'replace')
        repeat,_ = play(back)
        self.assertTrue(repeat['pending']['needs_snookers'])
        self.assertTrue(repeat['pending']['miss'])
        self.assertIn('不受分差限制',repeat['pending']['miss_reason'])
        self.assertEqual(decide(repeat,'replace')['miss_count'],2)
        current = decide(repeat,'play_again')
        self.assertFalse(play(current)[0]['pending']['miss'])

    def test_pending_state_is_transactional_and_shared(self):
        session = Session()
        def issue(cmd,**options):
            return session.command(cmd,dict(version=session.room.version,**options))['state']
        s = issue('reset',mode='match',balls=BLOCKED)
        shot = issue('step',action=MISS)
        self.assertTrue(shot['free_ball'])
        self.assertIsNone(session.read(str(shot['version'])))
        with self.assertRaises(Conflict):
            session.command('decision',dict(version=s['version'],decision='play_again'))
        with self.assertRaises(ValueError):
            issue('decision',decision='nominate',ball='blue')
        for value in (False,True):
            with self.assertRaises(ValueError):
                issue('decision',decision='miss',value=value)
        self.assertEqual(shot,session.room.observe())
        for value in (False,True):
            with self.assertRaises(ValueError):
                issue('decision',decision='free',value=value)
        self.assertEqual(shot,session.room.observe())
        issue('decision',decision='accept')
        s = issue('decision',decision='nominate',ball='blue')
        self.assertEqual(session.room.suggest()['target'],'blue')
        json.dumps(s,allow_nan=False)
        self.assertEqual(session.room.observe(),s)
        self.assertIsNone(session.read(None)['last'])

    def test_practice_unchanged(self):
        room = Room()
        with self.assertRaises(ValueError):
            room.decide('place',position=[CX,.5])
        s = room.step(MISS)['state']
        self.assertFalse(s['pending'] or s['in_hand'])
        self.assertEqual(s['turn'],0)


class Scoring(unittest.TestCase):
    def test_free_ball_auto_first_contact_real_shot(self):
        for nomination in (None,'blue','black'):
            room = Room('freeball',mode='match')
            room.step(dict(drive=.1,azimuth_deg=0))
            room.decide('accept')
            if nomination:
                room.decide('nominate',ball=nomination)
            shot = room.step(dict(drive=.956,azimuth_deg=0),frames=True)
            self.assertEqual(shot['first'],'blue')
            self.assertEqual(shot['pots'],{'blue':'RM'})
            self.assertEqual(shot['free_ball_used'],nomination or 'blue')
            if nomination=='black':
                self.assertEqual(shot['foul'],'首碰错误')
                self.assertEqual(shot['points'],0)
            else:
                self.assertEqual((shot['points'],shot['penalty']),(1,0))
                self.assertEqual(shot['state']['scores'],[0,5])
                self.assertEqual(shot['state']['on'],'color')
                self.assertEqual(shot['state']['balls']['blue'],SPOTS['blue'])

    def test_auto_free_ball_all_six_colours_and_cleared_nomination(self):
        for colour in ('yellow','green','brown','blue','pink','black'):
            with self.subTest(colour=colour):
                s = free_position(cue=[.48,CY],red1=[1.2,CY],**{colour:[.87,CY]})
                self.assertIsNone(s['nomination'])
                manual = decide(s,'nominate',ball=colour)
                cleared = decide(manual,'nominate',ball=None)
                for start in (s,manual,cleared):
                    after,shot = play(prepare_stroke(start,0),colour,[colour])
                    self.assertEqual((shot['free_ball_used'],shot['free_ball_on']),(colour,'red'))
                    self.assertEqual((shot['points'],shot['penalty']),(1,0))
                    self.assertEqual(after['balls'][colour],SPOTS[colour])
                    self.assertEqual(after['on'],'color')
                    self.assertIsNone(after['nomination'])
                    self.assertFalse(after['free_ball'])

    def test_auto_free_ball_is_one_stroke_only(self):
        s = prepare_stroke(free_position(),0)
        self.assertEqual(play(s,'blue',['blue','red1'],hits=['blue','red1'])[1]['points'],2)
        self.assertTrue(play(s,'blue',hits=['blue','black'])[1]['foul'])
        self.assertTrue(play(s,'red1',['blue'])[1]['foul'])
        self.assertTrue(play(s,None,['blue'])[1]['foul'])
        self.assertTrue(play(s,'blue')[1]['foul'])  # snooker with the nominated ball
        self.assertFalse(play(decide(s,'nominate',ball='original'),'red1',['red1'])[1]['foul'])
        self.assertTrue(play(dict(s,free_ball=False,nomination=None),'blue',['blue'])[1]['foul'])
        s = free_position(cue=[.45,CY],yellow=[1.25,CY],black=[.85,CY],blue=[.8,1.])
        original = decide(s,'nominate',ball='original')
        s = prepare_stroke(s,0)
        for pots in (['black'],['yellow'],['black','yellow']):
            after,result = play(s,'black',pots)
            self.assertEqual((result['points'],result['penalty']),(2,0))
            self.assertIn('black',after['balls'])
            self.assertFalse(after['free_ball'])
        self.assertEqual(play(s,'black',['cue'])[1]['penalty'],4)
        self.assertEqual(play(original,'yellow',['yellow'])[1]['points'],2)

    def test_tutorial_foul_nomination_and_real_pot(self):
        room = Room('freeball',mode='match')
        result = room.step(dict(drive=.1,azimuth_deg=0),frames=True)
        s = result['state']
        self.assertTrue(s['free_ball'])
        self.assertFalse(s['pending']['visible'])
        self.assertEqual(s['remaining'],43)
        self.assertFalse(decide(s,'play_again')['free_ball'])
        self.assertFalse(decide(s,'replace')['free_ball'])
        room.decide('accept')
        room.decide('nominate',ball='blue')
        shot = room.ai_step(frames=True)
        self.assertEqual(shot['pots'],{'blue':'RM'})
        self.assertEqual(shot['points'],1)
        self.assertEqual(shot['state']['on'],'color')
        self.assertEqual(shot['state']['scores'],[0,5])
        self.assertEqual(shot['state']['remaining'],42)
        self.assertEqual(shot['state']['balls']['blue'],SPOTS['blue'])

    def test_free_ball_as_red_and_both_potted(self):
        s = free_position()
        for bad in ('cue','red1','yellow'):
            with self.assertRaises(ValueError):
                decide(s,'nominate',ball=bad)
        s = decide(s,'nominate',ball='blue')
        self.assertIsNone(decide(s,'nominate',ball=None)['nomination'])
        for pots in (['blue'],['blue','red1'],['red1']):
            after,r = play(s,'blue',pots,hits=['blue','red1'])
            self.assertEqual(r['points'],len(pots))
            self.assertEqual(after['turn'],1)
            self.assertEqual(after['on'],'color')
            self.assertIn('blue',after['balls'])
            self.assertEqual('red1' in after['balls'],'red1' not in pots)
            self.assertFalse(after['free_ball'])

    def test_free_ball_as_ordered_color(self):
        s = free_position(cue=[.45,CY],yellow=[1.25,CY],black=[.85,CY],blue=[.8,1.])
        s = decide(s,'nominate',ball='black')
        for pots in (['black'],['black','yellow'],['yellow']):
            after,r = play(s,'black',pots)
            self.assertEqual(r['points'],2)
            self.assertEqual(after['on'],'blue' if 'yellow' in pots else 'yellow')
            self.assertIn('black',after['balls'])
        self.assertEqual(play(s,'black',['cue'])[1]['penalty'],4)
        self.assertEqual(play(s,'yellow')[1]['penalty'],4)

    def test_no_snookering_with_nominated_ball_except_final_two(self):
        s = decide(free_position(),'nominate',ball='blue')
        self.assertEqual(play(s,'blue')[1]['penalty'],4)
        self.assertEqual(play(s,'blue',moves={'blue':[.9,1.]})[1]['penalty'],0)
        s = free_position(cue=[.45,CY],pink=[1.25,CY],black=[.85,CY])
        self.assertFalse(play(decide(s,'nominate',ball='black'),'black')[1]['foul'])

    def test_declaring_a_colour_after_red(self):
        s = layout()
        s['on']='color'
        with self.assertRaisesRegex(ValueError,'指定彩球'):
            play(s)
        self.assertEqual(prepare_stroke(s,0)['nomination'],'blue')
        chosen = decide(s,'nominate',ball='blue')
        self.assertEqual(play(chosen)[1]['penalty'],5)
        self.assertEqual(play(chosen,'black')[1]['penalty'],7)
        self.assertEqual(play(chosen,'blue',['blue'])[1]['points'],5)
        self.assertEqual(play(prepare_stroke(s,0),'blue',['black'])[1]['penalty'],7)

    def test_last_black_scratch_tie_and_re_spot(self):
        for pot in (True,False):
            s = layout(cue=[.55,CY],black=[1.,CY])
            s['scores'] = [0,7] if pot else [7,0]
            tie,r = play(s,'black',['black' if pot else 'cue'])
            self.assertEqual(tie['scores'],[7,7])
            self.assertTrue(tie['tie_choice'] and tie['in_hand'])
            self.assertEqual(tie['balls']['black'],SPOTS['black'])
            chosen = decide(tie,'choose_break',value=1)
            self.assertEqual(chosen['turn'],1)
            self.assertFalse(play(chosen,'black')[0]['done'])
            self.assertEqual(play(chosen)[0]['winner'],0)
            self.assertEqual(play(chosen,'black',['black'])[0]['winner'],1)

    def test_claim_and_touching(self):
        s = layout(cue=[.55,CY],pink=[.55+D,CY],black=[1.,CY])
        self.assertFalse(play(s)[1]['foul'])
        self.assertTrue(rules(s,deepcopy(s['balls']),'pink',{},pushed=True)[1]['penalty'])
        s['scores'] = [5,0]
        left,_ = play(s,'pink',['pink'])
        self.assertTrue(left['can_claim'])
        self.assertEqual(decide(left,'claim')['winner'],0)
        self.assertEqual(play(left,'black')[0]['winner'],0)
