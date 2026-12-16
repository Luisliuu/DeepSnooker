"""Numerical pocket and rail checks. Prediction receives settings only."""
import argparse
from collections import Counter
import json
import math
from pathlib import Path

import numpy as np

from sp_engine import trace
from sp_inputs import collect
from sp_lab import RADIUS
from sp_lab_eval import angle, export_tracks, write_csv
from sp_motion import surface_speed
from sp_pocket import pocket_id
from sp_rail_eval import FIELDS, read_csv

GROUPS = {61:'straight', 62:'corner', 63:'corner', 64:'oblique', 65:'middle',
          67:'corner', 68:'oblique', 69:'middle'}


def export(replays, out):
    paths = [replays/f'{i}.rpy' for i in GROUPS]
    inventory = collect(paths)
    rows = inventory.pop('shots')
    for row in rows:
        group = int(paths[row['file']-1].stem)
        row.update(name=f'{group}.rpy', family=GROUPS[group],
                   split='holdout' if group>=66 else 'development')
        if row['active_balls'] != 1 or abs(row['radius_m']-RADIUS)>1e-8:
            raise ValueError('台上球数或球径不符。')
    check(rows)
    export_tracks(paths,rows,out/'tracks')
    write_csv(out/'inputs.csv',rows)
    (out/'manifest.json').write_text(json.dumps(inventory,indent=2),encoding='utf-8')
    # This file changed from a one-ball layout to seven balls mid-batch.
    # Preserve every measured record outside the main validation cohort.
    rejected = replays/'66.rpy'
    if rejected.exists():
        other = collect([rejected])['shots']
        base = out/'excluded'
        export_tracks([rejected],other,base/'tracks')
        write_csv(base/'inputs.csv',[dict(r,name=rejected.name) for r in other])


def check(rows):
    expected = {(f'{g}.rpy',str(i)) for g in GROUPS for i in range(1,6)}
    if (len(rows)!=len(expected) or len({r['motion_id'] for r in rows})!=len(expected)
            or {(r['name'],str(r['position'])) for r in rows}!=expected):
        raise ValueError('回放缺失或有重复轨迹。')
    for row in rows:
        g = int(Path(row['name']).stem)
        if row['split']!=('holdout' if g>=66 else 'development') or row['family']!=GROUPS[g]:
            raise ValueError('分组不符。')
    for g in GROUPS:
        if len({r['layout_id'] for r in rows if r['name']==f'{g}.rpy'})!=1:
            raise ValueError('组内球位发生改变。')
    seen = {r['layout_id'] for r in rows if r['split']=='development'}
    if any(r['layout_id'] in seen for r in rows if r['split']=='holdout'):
        raise ValueError('留出球位与开发球位重叠。')


def crossing(z, threshold):
    idx = np.flatnonzero(z<=threshold)
    return int(idx[0]) if len(idx) else None


def impact(p, i):
    # Mixed interval displacement = h*v_in + (1-h)*v_out in mm.
    a,b,c,d = p[i-2:i+2,:3]
    u,v = 1000*(b-a),1000*(d-c)
    dv = u-v
    h = np.clip((1000*(c-b)-v)@dv/max(dv@dv,1e-15),0.,1.)
    xyz = b+.001*h*u
    pre,_,post = surface_speed(p[i-2:i+2,3:],RADIUS)
    return dict(tick=i,time_ms=i-1+h,x=xyz[0],y=xyz[1],z=xyz[2],
                vx=u[0],vy=u[1],vz=u[2],out_vx=v[0],out_vy=v[1],out_vz=v[2],
                bx=pre[0],by=pre[1],side=pre[2],out_bx=post[0],out_by=post[1],out_side=post[2])


def score(row, p, events, *, pockets='v3', prediction=None):
    cue = [float(row[k]) for k in ('cue_x_m','cue_y_m')]
    settings = [float(row[k]) for k in FIELDS]
    result = prediction if prediction is not None else trace(
        cue,*settings,duration_ms=20000,pockets=pockets,weave=pockets is True)
    keys = ('name','position','family','split','motion_id')
    meta = {k:row[k] for k in keys}
    predicted = result.path[:,0,:3]
    actual = [impact(p,int(i)) for i,c in events if c==1]
    pot = any(c==2 for i,c in events)
    if pot != bool(np.isnan(p[-1,0])):
        raise ValueError('收球事件与末帧不符。')
    ref = {k:row[k] for k in (*keys,'layout_id','cue_x_m','cue_y_m',*FIELDS)}
    ref.update(frames=len(p),pot=int(pot),banks=len(actual),
               tick=actual[0]['tick'] if actual else None,
               drop=crossing(p[:,2],-1.e-6),depth=crossing(p[:,2],-RADIUS))
    if pot and ref['depth'] is None:
        raise ValueError('回放缺少入袋深度记录。')
    ref['pocket'] = pocket_id(*p[ref['depth'],:2]) if pot else ''
    valid = result.stop in ('rest','potted')
    report = dict(meta,stop=result.stop,actual_pot=int(pot),
                  predicted_pot=int(bool(result.pots)) if valid else None,
                  pot_correct=int(valid and pot==bool(result.pots)),
                  actual_banks=len(actual),predicted_banks=len(result.banks),
                  count_correct=int(valid and len(actual)==len(result.banks)))
    for key,z in (('drop',-1.e-6),('depth',-RADIUS)):
        j = crossing(predicted[:,2],z)
        report['predicted_'+key] = j
        if ref[key] is not None and j is not None:
            report[key+'_error_ms'] = abs(j-ref[key])
    if result.pots:
        report['criterion'] = result.pots[0]['criterion']
    report['pocket'] = ref['pocket']
    report['predicted_pocket'] = result.pots[0]['pocket'] if result.pots else ''
    report['pocket_correct'] = int(valid and report['predicted_pocket']==ref['pocket'])
    end = min(len(predicted),ref['depth']+1 if pot else len(p))
    planar = np.linalg.norm(predicted[:end,:2]-p[:end,:2],axis=1)*1000
    report.update(shared_ms=end-1,track_rms_mm=float(np.sqrt(np.mean(planar**2))),
                  track_max_mm=float(np.max(planar)))
    if row['family']=='oblique':
        previous = trace(cue,*settings,duration_ms=20000,pockets=False)
        report.update(v2_stop=previous.stop,v2_banks=len(previous.banks))
        if len(previous.banks)>=2 and len(actual)>=2:
            report['v2_second_error_ms'] = abs(previous.banks[1]['time_ms']-actual[1]['time_ms'])
        if previous.stop=='rest' and not pot:
            report['v2_rest_error_mm'] = 1000*math.dist(p[-1,:2],previous.path[-1,0,:2])
    pairs = []
    for k in range(max(len(actual),len(result.banks))):
        r = dict(meta,order=k+1)
        if k < len(actual):
            r.update(actual[k])
        if k < len(result.banks):
            hit = result.banks[k]
            r.update(predicted_tick=hit['tick'],surface=hit['surface'],regime=hit['regime'],
                     normal_x=hit['normal'][0],normal_y=hit['normal'][1],
                     predicted_x=hit['point_m'][0],predicted_y=hit['point_m'][1])
            if k < len(actual):
                r.update(time_error_ms=abs(r['time_ms']-hit['time_ms']),
                         position_error_mm=1000*math.dist((r['x'],r['y']),hit['point_m']),
                         out_error_deg=abs(angle(np.array([r['out_vx'],r['out_vy']]),
                                                 np.array(hit['outgoing_m_s']))))
                if k==0:
                    for field in ('time_error_ms','position_error_mm','out_error_deg'):
                        report[field] = r[field]
                    j = r['tick']+100
                    if j<min(len(predicted),len(p)) and np.isfinite(p[j,:3]).all():
                        report['after_100ms_mm'] = 1000*math.dist(predicted[j],p[j,:3])
                if k==1:
                    report['second_error_ms'] = r['time_error_ms']
        pairs.append(r)
    if not pot and result.stop=='rest':
        report['rest_error_mm'] = 1000*math.dist(p[-1,:2],predicted[-1,:2])
    return ref,report,pairs


def summary(rows):
    out = dict(n=len(rows),stops=dict(Counter(r['stop'] for r in rows)),
               false_positive=sum(r['predicted_pot']==1 and r['actual_pot']==0 for r in rows),
               false_negative=sum(r['predicted_pot']==0 and r['actual_pot']==1 for r in rows))
    for key in ('actual_pot','pot_correct','pocket_correct','count_correct','actual_banks','predicted_banks'):
        out[key] = sum(r[key] for r in rows)
    for k in ('time_error_ms','position_error_mm','out_error_deg','after_100ms_mm',
              'second_error_ms','drop_error_ms','depth_error_ms','rest_error_mm',
              'track_rms_mm','track_max_mm','v2_second_error_ms','v2_rest_error_mm'):
        values = [r[k] for r in rows if k in r]
        if values:
            out[k] = dict(n=len(values),mean=float(np.mean(values)),
                          median=float(np.median(values)),max=float(max(values)))
    return out


def evaluate(out):
    inputs = read_csv(out/'inputs.csv')
    check(inputs)
    refs,scores,events = [],[],[]
    for row in inputs:
        with np.load(out/'tracks'/(row['motion_id']+'.npz')) as archive:
            ref,score_row,pairs = score(row,archive['pose'][:,0],archive['events'])
        refs.append(ref)
        scores.append(score_row)
        events.extend(pairs)
    write_csv(out/'samples.csv',refs)
    write_csv(out/'scores.csv',scores)
    write_csv(out/'events.csv',events)
    report = dict(frames=sum(r['frames'] for r in refs),overall=summary(scores))
    for split in ('development','holdout'):
        group = [r for r in scores if r['split']==split]
        report[split] = summary(group)
        report[split]['pocket_trials'] = summary([r for r in group if r['family'] in ('middle','corner')])
        report[split]['oblique_trials'] = summary([r for r in group if r['family']=='oblique'])
    other = out/'excluded'
    if (other/'inputs.csv').exists():
        excluded = read_csv(other/'inputs.csv')
        report['excluded_ball_counts'] = [int(r['active_balls']) for r in excluded]
        checks = []
        for r in excluded:
            if int(r['active_balls'])==1:
                with np.load(other/'tracks'/(r['motion_id']+'.npz')) as ar:
                    _,audit,_ = score(dict(r,split='excluded',family='middle'),ar['pose'][:,0],ar['events'])
                    checks.append(audit)
        if checks:
            write_csv(other/'audit.csv',checks)
            report['all_unseen_single'] = summary([r for r in scores if r['split']=='holdout']+checks)
    (out/'summary.json').write_text(json.dumps(report,indent=2,allow_nan=False),encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='按初始球位和球杆设置复算袋口及碰库实验')
    parser.add_argument('--replays',type=Path,help='指定原始回放目录时重新提取轨迹')
    parser.add_argument('--out',type=Path,default=Path('runs/lab_v3'))
    args = parser.parse_args()
    if args.replays:
        export(args.replays,args.out)
    print(json.dumps(evaluate(args.out),ensure_ascii=False))
