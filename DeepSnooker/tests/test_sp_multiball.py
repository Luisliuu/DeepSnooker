"""Multibody physics regression cases, independent of private recordings."""
from functools import partial
import math
import unittest

import numpy as np

from snooker_room import Room, CX, CY, D, preset, check_balls, bearing
import sp_engine as engine
from sp_impact import resolve, E
from sp_lab import RADIUS
from sp_motion import G
import sp_multiball as multi


def single_tick(balls, moving):
    events,banks = [],[]
    reason = engine._step_group(balls,moving,[None]*len(balls),1,banks,events,E,5.,
                                True,[],False,partial(engine._advance,cloth=engine.Cloth()))
    if reason:
        raise AssertionError(reason)
    return events,banks


def ball(x,y=0.,z=0.,vx=0.,vy=0.,vz=0.,bx=0.,by=0.,side=0.):
    return x,y,z,vx,vy,vz,bx,by,side


def energy(path):
    # Twice mechanical energy divided by one sphere's mass.
    return (np.sum(path[:,:,3:6]**2+.4*path[:,:,6:]**2,axis=2)+2*G*path[:,:,2]).sum(axis=1)


class ContactTests(unittest.TestCase):
    def test_falling_cue_hits_pink_at_middle_lip(self):
        # Reproduced in paired match 77334. Forecast and integration must
        # agree even after the cue ball centre drops below bed height.
        balls = {'cue':[.49231183846279786,1.0298123957129428],
                 'pink':[1.7847709851780698,1.743242358414795],'black':[.889,3.245]}
        shot = dict(drive=2.304462634585617,azimuth_deg=30.912775460718418,
                    left_mm=-.6250558923443962,up_mm=3.765128642657748,
                    elevation_deg=1.5535534578020318)
        times = []
        for frames in (False,True):
            r = Room(mode='match')
            r.reset(balls=balls)
            out = r.step(shot,frames=frames)
            self.assertEqual(out['first'],'pink')
            self.assertEqual(out['pots'],{'cue':'RM'})
            self.assertTrue(out['scratch'])
            times.append(next(e['time_ms'] for e in out['events'] if e['kind']=='contact'))
        self.assertAlmostEqual(*times,places=6)

    def test_projected_impulse_agrees_with_planar_calibration(self):
        for speed,side,roll in [(2.,.4,.3),(.5,-.33,-.01),(1.,-.2,0.)]:
            balls = [ball(0,vx=speed,vy=.2,bx=roll,side=side),ball(D)]
            old = resolve(speed,.2,roll,side,signed=True)
            record, = multi.impact(balls,[(0,1)],E,5.,1,0.,0)
            np.testing.assert_allclose(balls[1][3:6],[old.normal,old.tangent,-old.vertical],atol=1e-12)
            np.testing.assert_allclose(np.sum(np.array(balls)[:,3:6],axis=0),[speed,.2,0],atol=1e-12)
            self.assertAlmostEqual(record['mu'],old.mu)

    def test_two_disjoint_pairs_one_tick(self):
        balls = [ball(0,vx=1.),ball(D+.0002),ball(0,.2,vx=1.),ball(D+.0002,.2)]
        c,_ = single_tick(balls,{0,2})
        self.assertEqual({tuple(q['balls']) for q in c},{(0,1),(2,3)})
        self.assertEqual(c[0]['time_ms'],c[1]['time_ms'])
        self.assertEqual(c[0]['island_size'],2)
        self.assertAlmostEqual(balls[1][3],balls[3][3])

    def test_submillisecond_chain_and_exact_tangency(self):
        for gap in [0.,.00015]:
            t = engine.propagate((0.,0.),(1.,0.,0.),(0.,0.,0.),
                targets=[(D+.0002,0.),(2*D+.0002+gap,0.)],cloth=engine.Cloth(),duration_ms=1)
            a,b = t.contacts[:2]
            self.assertEqual([a['balls'],b['balls']],[[0,1],[1,2]])
            self.assertEqual([a['tick'],b['tick']],[1,1])
            if gap:
                self.assertGreater(b['time_ms'],a['time_ms']+.14)
            else:
                self.assertEqual(b['time_ms'],a['time_ms'])
                self.assertGreater(b['wave'],a['wave'])
            self.assertGreater(t.path[-1,2,3],.93)

    def test_symmetric_fork_permutation_and_energy(self):
        targets = [(-.03,0.),(.03,0.)]
        def trial(points):
            return engine.propagate((0.,-.3),(0.,1.2,0.),(0.,0.,0.),
                                    targets=points,cloth=engine.Cloth(),duration_ms=700)
        t = trial(targets)
        self.assertEqual(len(t.contacts),2)
        self.assertEqual(t.contacts[0]['time_ms'],t.contacts[1]['time_ms'])
        self.assertEqual(t.contacts[0]['island_size'],3)
        self.assertLess(np.max(abs(t.path[:,0,0])),1.e-10)
        np.testing.assert_allclose(t.path[:,1,0],-t.path[:,2,0],atol=1.e-10)
        np.testing.assert_allclose(t.path,trial(targets[::-1]).path[:,[0,2,1]],atol=1.e-10)
        self.assertLess(np.diff(energy(t.path)).max(),1.e-10)

    def test_ball_kisses_rail_and_hits_again(self):
        x = engine.LIMITS[0]-.0002
        balls = [ball(x-D-.0001,.35,vx=2.),ball(x,.35)]
        hits,rails = single_tick(balls,{0})
        self.assertEqual(len(rails),1)
        self.assertLess(hits[0]['time_ms'],rails[0]['time_ms'])
        self.assertLess(rails[0]['time_ms'],hits[1]['time_ms'])
        self.assertLess(balls[0][3],0.)

    def test_22_touching_balls_under_gentle_compression(self):
        targets = [(0.,-.8+i*D) for i in range(1,22)]
        t = engine.propagate((0.,-.8),(0.,.001,0.),(0.,0.,.04),
                             targets=targets,cloth=engine.Cloth(),duration_ms=200)
        self.assertEqual(t.stop,'rest')
        self.assertEqual(t.contacts[0]['island_size'],22)
        self.assertGreaterEqual(np.diff(t.path[:,:,1],axis=1).min(),D-1.e-9)
        self.assertLess(np.diff(energy(t.path)).max(),1.e-11)

    def test_tangent_separation_and_overlap_validation(self):
        t = engine.propagate((0.,0.),(-1.,0.,0.),(0.,0.,0.),red=(D,0.),duration_ms=5,cloth=engine.Cloth())
        self.assertFalse(t.contacts)
        check_balls({'cue':[CX,CY],'red1':[CX+D,CY]})
        with self.assertRaises(ValueError):
            check_balls({'cue':[CX,CY],'red1':[CX+D-1.e-6,CY]})
        with self.assertRaises(ValueError):
            engine.trace(red=(D-1.e-6,0.))


class FlightTests(unittest.TestCase):
    def test_lands_before_contact(self):
        # A sub-micrometre landing precedes a different event in this same millisecond.
        balls = [ball(0,z=.000000452,vx=1.,vz=-.016745),ball(D+.000342)]
        contacts,_ = single_tick(balls,{0})
        self.assertAlmostEqual(contacts[0]['time_ms'],.342,places=3)
        self.assertEqual(contacts[0]['heights_m'],[0.,0.])

    def test_hit_while_airborne_keeps_vertical_normal(self):
        balls = [ball(0,z=.00015,vx=1.,vz=-.01),ball(D+.000342)]
        contacts,_ = single_tick(balls,{0})
        hit = contacts[0]
        self.assertGreater(hit['heights_m'][0],.00014)
        self.assertLess(hit['normal_3d'][2],-.002)
        self.assertAlmostEqual(math.hypot(*hit['normal_3d']),1.)
        self.assertGreater(balls[1][3],.96)

    def test_arc_landing_stationary_height_and_no_energy_gain(self):
        for vz in (.003,.049,.051,.2):
            t = engine.propagate((0.,0.),(.15,0.,vz),(0.,0.,0.),cloth=engine.Cloth(),duration_ms=500)
            self.assertLessEqual(np.max(t.path[:,0,2]),vz*vz/(2*G)+1.e-12)
            self.assertGreaterEqual(np.min(t.path[:,0,2]),0.)
            self.assertTrue(np.all(t.path[-1,0,[2,5]]==0.))
            self.assertLess(np.diff(energy(t.path)).max(),1.e-11)

    def test_micro_hop_at_rail(self):
        t = engine.propagate((engine.LIMITS[0]-.0003,.35),(1.,0.,.014),(0.,0.,0.),
                             cloth=engine.Cloth(),duration_ms=4)
        self.assertEqual(len(t.banks),1)
        self.assertLess(t.path[-1,0,3],0.)
        self.assertGreaterEqual(t.path[:,:,2].min(),0.)


class RoomPhysicsTests(unittest.TestCase):
    def test_exact_pack_mirror_and_headless(self):
        env = Room('pack')
        move = dict(azimuth_deg=90.,drive=2.4)
        fast = env.preview(move)
        traced = env.step(move,frames=True)
        self.assertEqual(traced['first_contacts'],['red1'])
        self.assertGreater(len(traced['events']),20)
        self.assertEqual(traced['stop'],'rest')
        for k,p in traced['state']['balls'].items():
            np.testing.assert_allclose(p,fast['state']['balls'][k],atol=1.e-8)
        b = traced['state']['balls']
        for i,j in [(2,3),(4,6),(7,10),(8,9),(11,15),(12,14)]:
            self.assertAlmostEqual(b[f'red{i}'][0]+b[f'red{j}'][0],2*CX)
            self.assertAlmostEqual(b[f'red{i}'][1],b[f'red{j}'][1])

    def test_slow_cluster_survives_save_and_reload(self):
        b = {k:v for k,v in preset('rack').items() if k=='cue' or k.startswith('red')}
        room = Room()
        room.reset(balls=b)
        out = room.step(dict(azimuth_deg=bearing(b['cue'],b['red1']),drive=1.2))
        room.reset(balls=out['state']['balls'])
        self.assertEqual(out['first'],'red1')
        self.assertEqual(out['stop'],'rest')

    def test_simultaneous_first_contacts_and_score(self):
        for k,penalty in [('red2',0),('black',7)]:
            env = Room(mode='match')
            env.reset(balls={'cue':[CX,CY-.3],'red1':[CX-.03,CY],k:[CX+.03,CY]},on='red')
            shot = env.step(dict(drive=1.2,azimuth_deg=90.))
            self.assertEqual(shot['first_contacts'],['red1',k])
            self.assertEqual(shot['penalty'],penalty)
            self.assertEqual(shot['events'][0]['time_ms'],shot['events'][1]['time_ms'])
