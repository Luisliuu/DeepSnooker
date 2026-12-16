"""Repeated strokes from a fixed intent. Standard scene coordinates in metres."""
import argparse
from collections import Counter
from dataclasses import asdict, dataclass
import json
import math
from pathlib import Path

import numpy as np

from ds_defaults import SPREAD_SEED as SEED
from geometry import L, W, POCKETS, candidates, validate
from physics import screen
from sp_clearance import resolve
from sp_engine import Cloth, propagate, first_contacts, named_flight
from sp_lab import cue_impact, endmass_for, CUE_PROFILES, RADIUS

ROOT = Path(__file__).resolve().parent
POCKET = {'X-M':'LM','X+M':'RM','X-Y-':'LB','X+Y-':'RB','X-Y+':'LT','X+Y+':'RT'}


@dataclass(frozen=True)
class Stroke:
    drive: float
    azimuth_deg: float
    left_mm: float = 0.
    up_mm: float = 0.
    elevation_deg: float = 1.5
    deflection_deg: float | None = None


@dataclass(frozen=True)
class Player:
    """Illustrative execution standard deviations, not fitted skill levels."""
    aim_deg: float = .10
    relative_drive: float = .03
    left_mm: float = .5
    up_mm: float = .5
    elevation_deg: float = .25

    def __post_init__(self):
        if not all(math.isfinite(v) and v >= 0 for v in asdict(self).values()):
            raise ValueError('出杆标准差须为有限非负数。')

    def draw(self,shot,z):
        return Stroke(shot.drive*(1+self.relative_drive*z[1]),
                      (shot.azimuth_deg+self.aim_deg*z[0])%360,
                      shot.left_mm+self.left_mm*z[2],shot.up_mm+self.up_mm*z[3],
                      shot.elevation_deg+self.elevation_deg*z[4],shot.deflection_deg)


def _position(xy):
    return [float(xy[0]+W/2),float(xy[1]+L/2)]


def _sites(rows,ball):
    points = [t['xy_m'][ball] for t in rows if ball in t['xy_m']]
    if not points:
        return dict(n=0,median_m=None,r50_mm=None,r80_mm=None)
    center = np.median(points,axis=0)
    distances = np.linalg.norm(np.asarray(points)-center,axis=1)*1000
    r50,r80 = np.quantile(distances,[.5,.8],method='higher')
    return dict(n=len(points),median_m=center.tolist(),r50_mm=float(r50),r80_mm=float(r80))


def _rate(count,total):
    return count/total if total else None


def summarize(trials,ids,route):
    valid = [r for r in trials if 'xy_m' in r]
    n = len(valid)
    by_ball = {key:dict(**_sites(valid,key),
                        pots=dict(Counter(r['pots'][key] for r in valid if key in r['pots'])))
               for key in ids}
    scratch = sum(t['scratch'] for t in valid)
    result = dict(total=len(trials),completed=n,
                  incomplete=dict(Counter(t['stop'] for t in trials if 'xy_m' not in t)),
                  off_table=sum(bool(r.get('off_table')) for r in valid),
                  scratches=scratch,p_scratch=_rate(scratch,n),balls=by_ball)
    if route:
        successes = [r for r in valid if r['success']]
        pots = sum(t['pots'].get(route['target'])==route['pocket'] for t in valid)
        result.update(intended_pots=pots,p_intended_pot=_rate(pots,n),
                      successes=len(successes),p_success=_rate(len(successes),n),
                      cue_on_success=_sites(successes,'cue'))
    return result


def zone(report,center_m,radius_m):
    """Joint and conditional rates for reaching a fixed next-shot region."""
    if not report['route']:
        raise ValueError('请指定进攻目标和袋口。')
    if (not math.isfinite(radius_m) or radius_m<=0 or len(center_m)!=2
            or not all(map(math.isfinite,center_m))):
        raise ValueError('请检查目标区的中心和半径。')
    hits = sum(t.get('success',False) and math.dist(t['xy_m']['cue'],center_m)<=radius_m
               for t in report['trials'])
    s = report['summary']
    return dict(hits=hits,p_success_and_zone=_rate(hits,s['completed']),
                p_zone_given_success=_rate(hits,s['successes']))


def spread(scene,shot,route=None,*,player=Player(),cloth=Cloth(),n=256,seed=SEED,duration_ms=20000,
           cue_profile='auto'):
    """Draw the stroke once per trial. Never add noise to final positions."""
    validate(scene,diameter=2*RADIUS)
    fraction = endmass_for(cue_profile,cloth)
    if type(n) is not int or n<=0:
        raise ValueError('样本数须为正整数。')
    ids = ['cue',*(k for k in scene['balls'] if k!='cue')]
    if route is not None and (route['target'] not in ids[1:] or route['pocket'] not in POCKETS):
        raise ValueError('请检查目标球和袋口。')
    positions = [(scene['balls'][k][0]-W/2,scene['balls'][k][1]-L/2) for k in ids]
    names = ['cue','red',*(f'ball_{i}' for i in range(2,len(ids)))]
    rename = dict(zip(names,ids))

    def run(stroke,nominal=False):
        args = asdict(stroke)
        try:
            limit=resolve(positions[0],stroke.azimuth_deg,stroke.left_mm,stroke.up_mm,stroke.elevation_deg,
                          obstacles=dict(zip(ids[1:],positions[1:])))
            args['elevation_deg']=limit['effective_deg']
            state,info = cue_impact(**args,endmass_fraction=fraction,extended_tip=True)
        except ValueError:
            if nominal:
                raise
            return dict(stroke=args,stop='out_of_range')
        tr = propagate(positions[0],**state,targets=positions[1:],duration_ms=duration_ms,
                       cloth=cloth,endpoint=not nominal)
        row = dict(stroke=args,strike=info,clearance=limit,stop=tr.stop)
        if tr.stop not in ('rest','potted'):
            return row
        final = tr.path[-1] if nominal else tr.final
        hits = first_contacts(tr.contacts,ids)
        first = hits[0] if hits else None
        row['first_contacts'] = hits
        pots = {rename[p['ball']]:POCKET[p['pocket']] for p in tr.pots}
        target = route['target'] if route else None
        scored = target if target in hits and all(k.startswith('red') for k in hits) else first
        outs = [rename[e['ball']] for e in tr.outs]
        row.update(screen(scored,pots,outs,route))
        row['flight'] = named_flight(tr.flight,ids)
        row['scratch'] = 'cue' in pots or 'cue' in outs
        row['first'] = first
        if route and len(hits)>1 and not all(k.startswith('red') for k in hits):
            row['success'] = False
        row['xy_m'] = {k:_position(final[i]) for i,k in enumerate(ids) if k not in pots and k not in outs}
        row['cue_banks'] = sum(b['ball']=='cue' for b in tr.banks)
        if nominal:
            ends = {rename[p['ball']]:p['tick'] for p in tr.pots+tr.outs}
            row['path_m'] = {}
            for i,key in enumerate(ids):
                if key!='cue' and (not route or key!=route['target']):
                    continue
                last = ends.get(key,len(tr.path)-1)
                ticks = sorted({*range(0,last,40),last,*(b['tick'] for b in tr.banks
                               if rename[b['ball']]==key),*(c['tick'] for c in tr.contacts
                               if i in c['balls'])})
                row['path_m'][key] = [_position(tr.path[t,i]) for t in ticks]
        return row

    nominal = run(shot,True)
    rng = np.random.default_rng(seed)
    trials = [run(player.draw(shot,rng.standard_normal(5).tolist())) for _ in range(n)]
    return dict(scene=scene,route=route,cue_profile=cue_profile,nominal=nominal,player=asdict(player),seed=seed,
                duration_ms=duration_ms,cloth=asdict(cloth) if cloth is not None else None,
                summary=summarize(trials,ids,route),trials=trials)


def write_report(folder,cases):
    folder.mkdir(parents=True,exist_ok=True)
    data = json.dumps(dict(table=[W,L],cases=cases),ensure_ascii=False,
                      allow_nan=False,separators=(',',':'))
    (folder/'spread.json').write_text(data,encoding='utf8')
    html = (ROOT/'templates'/'spread.html').read_text(encoding='utf8')
    (folder/'spread.html').write_text(html.replace('/*DATA*/',data.replace('<',r'\u003c')),
                                      encoding='utf8')


def main():
    p = argparse.ArgumentParser(description='指定攻球路线的出杆误差与走位分布')
    p.add_argument('scene',type=Path,nargs='?')
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--n',type=int,default=256)
    p.add_argument('--seed',type=int,default=SEED)
    p.add_argument('--route',type=int,default=0,help='按几何代价排序，从 0 开始')
    p.add_argument('--drive',type=float)
    p.add_argument('--aim',type=float)
    p.add_argument('--tip',nargs=2,type=float,default=(0.,0.))
    p.add_argument('--elevation',type=float,default=1.5)
    p.add_argument('--roll',type=float,default=.125)
    p.add_argument('--cue-profile',choices=CUE_PROFILES,default='auto')
    config = p.parse_args()
    jobs = [('cut','切球进中袋',.95),('straight','直球跟进',1.32),
            ('long','长台直球',1.02),('grid','满台切球',1.15)]
    if config.scene:
        jobs = [(config.scene.stem,config.scene.stem,1.)]
    cases = []
    for name,title,drive in jobs:
        path = config.scene or ROOT/'examples'/f'{name}.json'
        scene = json.loads(path.read_text(encoding='utf-8-sig'))
        routes = candidates(scene)
        if not 0<=config.route<len(routes):
            p.error(f'{title} 没有该编号的直攻路线。')
        route = routes[config.route]
        shot = Stroke(drive if config.drive is None else config.drive,
                      route['azimuth_deg'] if config.aim is None else config.aim,
                      *config.tip,config.elevation)
        profiles = []
        for scale in (1.,.5,2.):
            player = Player(**{k:v*scale for k,v in asdict(Player()).items()})
            report = spread(scene,shot,route,player=player,cloth=Cloth(config.roll),
                            n=config.n,seed=config.seed,cue_profile=config.cue_profile)
            profiles.append(dict(scale=scale,**report))
            s = report['summary']
            print(title,scale,s['successes'],'/',s['completed'],'未完成',s['incomplete'],flush=True)
        cases.append(dict(name=title,profiles=profiles))
    write_report(config.out,cases)


if __name__=='__main__':
    main()
