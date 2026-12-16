"""Reproducible side-pocket benchmark. Only the five inputs and initial XY reach trace()."""
import argparse
import json
import math
from pathlib import Path

import numpy as np

from sp_engine import trace
from sp_inputs import collect
from sp_lab import RADIUS
from sp_lab_eval import export_tracks, write_csv
from sp_middle import NOSE, rim
from sp_motion import G
from sp_pocket_eval import score, summary
from sp_rail_eval import FIELDS, read_csv

GROUPS = {71:'jaw',72:'slow',73:'lining',74:'jaw',75:'jaw',76:'slow',
          77:'lining',78:'jaw',79:'jaw'}
HOLDOUT = {75,76,79}
BASE = Path('runs/lab_v4')


def partition(g, balls):
    if int(balls)!=1:
        return 'excluded'
    if g in (77,78):
        return 'diagnostic'
    return 'holdout' if g in HOLDOUT else 'development'


def export(source, out):
    paths = [source/f'{g}.rpy' for g in GROUPS]
    manifest = collect(paths)
    inputs = manifest.pop('shots')
    for r in inputs:
        file = paths[r['file']-1]
        g = int(file.stem)
        r.update(name=file.name, family=GROUPS[g], split=partition(g,r['active_balls']))
    check(inputs)
    export_tracks(paths,inputs,out/'tracks')
    write_csv(out/'inputs.csv',inputs)
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')


def check(rows):
    expected = {(f'{g}.rpy',str(i)) for g in GROUPS for i in range(1,6)}
    if ({(r['name'],str(r['position'])) for r in rows}!=expected or
            len(rows)!=len(expected) or len({r['motion_id'] for r in rows})!=len(rows)):
        raise ValueError('组号、杆号或独立轨迹数不符。')
    layouts = {}
    for r in rows:
        g = int(Path(r['name']).stem)
        split = partition(g,r['active_balls'])
        if (r['split']!=split or r['family']!=GROUPS[g] or
                abs(float(r['radius_m'])-RADIUS)>1e-8):
            raise ValueError('样本分组或球径不符。')
        if split!='excluded':
            layouts.setdefault(g,set()).add(r['layout_id'])
    if set(layouts)!=set(GROUPS) or any(len(v)!=1 for v in layouts.values()):
        raise ValueError('单球组内球位发生变化或缺失。')
    for g in HOLDOUT:
        if any(layouts[g]&layouts[k] for k in layouts if k!=g):
            raise ValueError('验证球位与其他组重叠。')


def predict(row, version):
    if version not in ('v3','v4_uniform','v4'):
        raise ValueError('未知模拟版本。')
    xy = [float(row[k]) for k in ('cue_x_m','cue_y_m')]
    return trace(xy,*(float(row[k]) for k in FIELDS),duration_ms=20000,
                 pockets='v3' if version=='v3' else True,weave=version=='v4')


def impulses(pairs, result):
    for i,r in enumerate(pairs):
        if i>=len(result.banks):
            continue
        b = result.banks[i]
        if 'normal_3d' not in b:
            continue
        nx,ny,nz = b['normal_3d']
        r.update(nx_3d=nx,ny_3d=ny,nz_3d=nz,predicted_z=b['z_m'],
                 spin_j_m_s=b['spin_impulse_m_s'],delta_t_m_s=b['tangent_delta_m_s'])
        if 'tick' in r:
            h = (NOSE-r['z'])/RADIUS
            if abs(h)<1:
                obs = (r['out_side']-r['side'])/(2.5*math.sqrt(1-h*h))
                r.update(observed_spin_j_m_s=obs,spin_j_error_m_s=abs(obs-r['spin_j_m_s']))


def lip(ref, report, p, events, result):
    """5 ms mean upward reaction per mass using the same position stencil on both tracks."""
    path = result.path[:,0,:3]
    end = min(len(path),ref['depth']+1 if ref['depth'] else len(p))
    if not ref['drop'] or end<=ref['drop']:
        return []
    start = max(0,ref['drop']-5)
    dz = 1000*(path[start:end,2]-p[start:end,2])
    report['lip_z_rms_mm'] = float(np.sqrt(np.mean(dz*dz)))
    report['lip_shared_ticks'] = len(dz)
    banks = [int(i) for i,c in events if c==1]+[b['tick'] for b in result.banks]
    def mean_force(a,i):
        return G+(a[i+3,2]-a[i+2,2]-a[i-2,2]+a[i-3,2])*200000
    rows = []
    for i in range(max(start,3),end-4,5):
        r = dict(name=ref['name'],position=ref['position'],split=ref['split'],tick=i,
                 z_mm=1000*p[i,2],predicted_z_mm=1000*path[i,2],
                 penetration_mm=1000*rim(*p[i,:2])[0])
        if not any(abs(k-i)<=4 for k in banks):
            r.update(upward_m_s2=mean_force(p,i),predicted_upward_m_s2=mean_force(path,i))
        rows.append(r)
    return rows


def stats(rows):
    info = summary(rows)
    for k in ('lip_z_rms_mm','after_second_rms_mm','second_position_mm'):
        vals = [r[k] for r in rows if k in r]
        if vals:
            info[k] = dict(n=len(vals),mean=float(np.mean(vals)),max=float(max(vals)))
    return info


def evaluate(out):
    inputs = read_csv(out/'inputs.csv')
    check(inputs)
    refs,pairs,support,excluded = [],[],[],[]
    versions = {'v3':[], 'v4_uniform':[], 'v4':[]}
    for row in inputs:
        with np.load(out/'tracks'/(row['motion_id']+'.npz')) as f:
            poses,ev = f['pose'],f['events']
            if (len(poses)!=int(row['frames']) or poses.shape[1]!=int(row['active_balls'])
                    or float(f['dt'])!=.001 or len(ev)!=int(row['events'])):
                raise ValueError('轨迹或事件记录不完整。')
        if row['split']=='excluded':
            excluded.append(dict(name=row['name'],position=row['position'],
                                 balls=int(row['active_balls']),reason='multiple_balls'))
            continue
        p = poses[:,0]
        for version,records in versions.items():
            result = predict(row,version)
            ref,report,hits = score(row,p,ev,prediction=result)
            if len(hits)>1 and 'tick' in hits[1]:
                if 'position_error_mm' in hits[1]:
                    report['second_position_mm'] = hits[1]['position_error_mm']
                start,end = hits[1]['tick'],report['shared_ms']+1
                if start<end:
                    delta = result.path[start:end,0,:2]-p[start:end,:2]
                    report['after_second_rms_mm'] = float(1000*np.sqrt(np.mean((delta**2).sum(1))))
            samples = lip(ref,report,p,ev,result)
            if version=='v4':
                refs.append(ref)
                impulses(hits,result)
                pairs.extend(hits)
                support.extend(samples)
            records.append(dict(version=version,**report))
    write_csv(out/'samples.csv',refs)
    write_csv(out/'events.csv',pairs)
    write_csv(out/'support.csv',support)
    write_csv(out/'scores.csv',[r for rows in versions.values() for r in rows])
    report = dict(excluded=excluded,frames=sum(r['frames'] for r in refs))
    for version,rows in versions.items():
        report[version] = dict(overall=stats(rows))
        for split in ('development','holdout','diagnostic'):
            sub = [r for r in rows if r['split']==split]
            report[version][split] = stats(sub)
            report[version][split]['multiple'] = stats([r for r in sub if r['actual_banks']>=2])
        report[version]['fresh_layout'] = stats([r for r in rows if r['name']=='79.rpy'])
    for split in ('development','holdout','diagnostic'):
        values = [r['spin_j_error_m_s'] for r in pairs
                  if r['split']==split and 'spin_j_error_m_s' in r]
        if values:
            report['v4'][split]['spin_j_error_m_s'] = dict(
                n=len(values),mean=float(np.mean(values)),max=float(max(values)))
    (out/'summary.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='中袋触库、慢滚与袋沿支撑复算')
    parser.add_argument('--replays',type=Path)
    parser.add_argument('--out',type=Path,default=BASE)
    args = parser.parse_args()
    if args.replays:
        export(args.replays,args.out)
    result = evaluate(args.out)
    print(json.dumps(result['v4']['holdout'],indent=2))
