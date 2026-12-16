"""Noise-aware candidate evaluation. Does not own a Room or its shot RNG."""
from dataclasses import asdict, replace
from math import ceil, dist, isfinite
import random
from statistics import median

from deepsnooker.common.stroke import Player


def check_budget(noise,samples,seed):
    if type(noise) not in (float,int) or not 0<=noise<=5:
        raise ValueError('出杆波动倍数须在 0 至 5 之间。')
    if type(samples) is not int or samples<0 or type(seed) is not int:
        raise ValueError('试杆次数须为非负整数，种子须为整数。')


def _zone(zone):
    if zone is not None and (not isinstance(zone,(tuple,list)) or len(zone)!=3 or
            not all(type(v) in (int,float) and isfinite(v) for v in zone) or zone[2]<=0):
        raise ValueError('走位区须为 [x, y, 半径]，单位米，半径须为正。')
    return zone


def evaluate(strokes,simulate,opportunity,*,noise,samples,seed,zone=None):
    """Paired draws across alternatives. Unresolved trials have no fake rewards."""
    check_budget(noise,samples,seed)
    if not strokes or not samples:
        raise ValueError('至少提供一个候选动作和一次试杆。')
    zone = _zone(zone)
    # Use a distinct seed domain even if the game and planning seeds coincide.
    rng = random.Random(f'plan:{seed}')
    player = Player()
    draws = [[rng.gauss(0,noise) for _ in range(5)] for _ in range(samples)] if noise else [None]
    reports = []
    for shot in strokes:
        scores = fouls = scratches = next_shots = reward = inside = continued = 0
        stops = []
        failures = {}
        for delta in draws:
            trial = player.draw(shot,delta) if delta is not None else shot
            try:
                r = simulate(trial)
            except ValueError as exc:
                msg = str(exc)
                failures[msg] = failures.get(msg,0)+1
                continue
            reward += r['reward']
            fouls += bool(r['foul'])
            scratches += r['scratch']
            scored = r['points']>0
            scores += scored
            if not r['scratch']:
                xy = r['state']['balls']['cue']
                stops.append(xy)
                if zone and scored and dist(xy,zone[:2])<=zone[2]:
                    inside += 1
            if scored and not r['done']:
                quality = opportunity(r['state'])
                next_shots += quality>0
                continued += quality
        n = len(draws)-sum(failures.values())
        center = r80 = None
        if stops:
            center = [median(axis) for axis in zip(*stops)]
            r80 = 1000*sorted(dist(p,center) for p in stops)[ceil(.8*len(stops))-1]
        # A next shot earns at most one extra point. The geometric estimate
        # is a ranking heuristic, never presented as a calibrated probability.
        reports.append(dict(action=asdict(shot),samples=len(draws),completed=n,
                            failures=failures,scored=scores,p_score=scores/n if n else None,
                            p_foul=fouls/n if n else None,p_scratch=scratches/n if n else None,
                            p_score_and_next=next_shots/n if n else None,
                            p_score_and_zone=inside/n if zone and n else None,
                            mean_reward=reward/n if n else None,
                            cue_stops=len(stops),cue_median_m=center,cue_r80_mm=r80,
                            value=(reward+continued)/n if n else None))
    return reports


def variations(base):
    """Bounded changes of pace, vertical offset and aim near a verified pot."""
    for factor,up,aim in ((.84,0,0),(1.16,0,0),(1.,-4,0),(1.,3,0),(1.,0,-.075),(1.,0,.075)):
        yield replace(base,drive=round(base.drive*factor,4),up_mm=base.up_mm+up,
                      azimuth_deg=(base.azimuth_deg+aim)%360)


def select(reports):
    # Keep the baseline if no plan survived every draw. Never gain an
    # advantage by silently omitting unresolvable trials.
    valid = [i for i,r in enumerate(reports) if r['completed']==r['samples']]
    return max(valid,key=lambda i:(reports[i]['value'],reports[i]['p_score'],
                                   -reports[i]['p_foul'],-i),default=0)
