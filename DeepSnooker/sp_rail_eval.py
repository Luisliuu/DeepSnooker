"""Rebuild the one-ball measurements, local rail fits and blind trajectory scores."""
import argparse
from collections import Counter
import csv
import json
import math
from pathlib import Path

import numpy as np

from sp_engine import trace
from sp_inputs import collect
from sp_lab import launch, RADIUS
from sp_lab_eval import angle, curve, export_tracks, write_csv
from sp_motion import surface_speed
from sp_rails import LIMITS, reflect, near_pocket

FIELDS = ('field_minus_328','left_mm','up_mm','azimuth_deg','elevation_deg')
TEST = {'54.rpy','55.rpy'}


def export(replays, out):
    paths = [replays/f'{i}.rpy' for i in range(51,56)]
    inventory = collect(paths)
    rows = inventory.pop('shots')
    if len(rows) != 25 or inventory['distinct_motions'] != 25:
        raise ValueError('本批应有 25 条不同的轨迹。')
    for row in rows:
        row['name'] = paths[row['file']-1].name
        row['split'] = 'holdout' if row['name'] in TEST else 'development'
        if row['active_balls'] != 1 or abs(row['radius_m']-RADIUS)>1e-8:
            raise ValueError('台上球数或球径不符。')
    export_tracks(paths,rows,out/'tracks')
    write_csv(out/'inputs.csv',rows)
    (out/'manifest.json').write_text(json.dumps(inventory,indent=2),encoding='utf-8')


def read_csv(path):
    with path.open(encoding='utf-8-sig',newline='') as f:
        return list(csv.DictReader(f))


def impacts(p, events, meta):
    for i,code in events:
        if code != 1 or i<8 or i+8>=len(p):
            continue
        for j in range(p.shape[1]):
            u = p[i-7:i+8,j]
            if not np.isfinite(u).all():
                continue
            ax = int(np.argmin(np.array(LIMITS)-abs(u[7,:2])))
            n = np.eye(2)[ax]*np.sign(u[7,ax])
            rot = np.eye(3)
            rot[:2,:2] = np.array([n,[-n[1],n[0]]]).T
            v = np.diff(u[:,:3],axis=0)@rot*1000
            if (v[5,0] < .04 or v[7,0] >= 0 or abs(abs(u[7,ax])-LIMITS[ax])>.006
                    or abs(u[6,2])>.000005):
                continue
            b = surface_speed(u[:,3:],RADIUS)@rot
            # Reconstruct pre-contact velocity without using the mixed interval.
            pre = np.polyfit(np.arange(-6,0),np.c_[v[:6],b[:6]],1)[1]
            post = np.r_[v[7],b[7]]
            h = (v[6,0]-post[0])/(pre[0]-post[0])
            edge = abs(u[6,ax])+h*pre[0]*.001
            miss = (LIMITS[ax]-edge)*1000
            if abs(miss)>=.04 or not -.002 <= h <= 1.002:
                continue
            post[2] += .0098*(1-h)
            forecast,regime = reflect(*pre[[0,1,3,4,5]],legacy=True)
            yield dict(meta,tick=int(i),column=j,rail='xy'[ax]+('+' if n[ax]>0 else '-'),
                       pocket_zone=near_pocket(ax,u[7,1-ax]),fraction=h,edge_gap_mm=miss,
                       **dict(zip(('vn','vt','vz','bn','bt','side'),pre)),
                       **dict(zip(('out_n','out_t','lift','out_bn','out_bt','out_side'),post)),
                       regime=regime,local_dv_mm_s=1000*math.dist(post[:2],forecast[:2]))


def fit(rows):
    # Only historical observations and 51-53 may contribute to the regressions.
    data = np.array([[r[k] for k in ('vn','vt','bn','bt','side','out_t','out_n','lift',
                                     'out_bn','out_bt','out_side')]
                     for r in rows if r['split']!='holdout'])
    vn,vt,bn,bt,side = data.T[:5]
    a,s = vt/vn,side/vn
    Y = data[:,5:]/vn[:,None]
    roll = np.hypot(vn-bn,vt-bt)<.0005
    near = roll & (abs(a)<.16) & (abs(s)<.55)
    stuck = abs(Y[:,0]+.1071*Y[:,4]+.99425*Y[:,5])<.00032
    oblique = roll & (abs(a)>.16) & (abs(a)<1.25) & (abs(s)<1) & stuck
    grazing = roll & (abs(a)>1.13) & (abs(a)<5) & (abs(s)<.1) & (abs(Y[:,3]+.10508)<.05)
    def regress(X,y,mask):
        return np.linalg.lstsq(X[mask],y[mask],rcond=None)[0].tolist()
    D = np.c_[a,s,a**3,a*a*s,a*s*s,s**3]
    D2 = np.c_[np.ones(len(a)),a*a,a*s,s*s]
    sign = np.sign(a)
    x,y = abs(a),s*sign
    G = np.c_[np.ones(len(x)),x,x*x,x**3,y,x*y,y*y]
    Z = Y.copy()
    Z[:,[0,4,5]] *= sign[:,None]
    H = Z.copy()
    H[:,[0,4]] -= x[:,None]
    d = np.divide(1,x,where=x>0,out=np.zeros_like(x))
    K = np.c_[np.ones(len(x)),d,d*d]
    return dict(counts=[int(k.sum()) for k in (near,oblique,grazing)],
                normal_T=regress(D,Y[:,0],near),normal_N_lift=regress(D2,Y[:,1:3],near),
                oblique=regress(G,Z,oblique),grazing=regress(K,H,grazing))


def score(row,p,events):
    # The predictor sees only the table position and the five cue settings.
    args = [float(row[k]) for k in FIELDS]
    cue = [float(row[k]) for k in ('cue_x_m','cue_y_m')]
    initial = launch(*args)
    result = trace(cue,*args,duration_ms=20000,pockets=False)
    observed = np.array([float(row[f'v{k}_m_s']) for k in 'xyz'])
    axis = np.radians(args[3])
    aim = np.array([np.cos(axis),np.sin(axis)])
    ticks = [int(i) for i,c in events if c==1]
    i = ticks[0]
    xyz = result.path[:,0,:3]
    first = result.banks[0] if result.banks else None
    k = first['tick'] if first else len(xyz)
    reference = {key:row[key] for key in ('name','position','split','motion_id',*FIELDS,
                                          'cue_x_m','cue_y_m')}
    ref_curve = curve(p[:i,:2],observed)
    reference.update(tick=i,squirt_deg=angle(aim,observed[:2]),
                     first_ms_deg=angle(aim,p[1,:2]-p[0,:2]),**ref_curve,
                     peak_z_mm=1000*p[:i,2].max(),banks=len(ticks),frames=len(p))
    data = {key:row[key] for key in ('name','position','split','motion_id')}
    data.update(stop=result.stop,predicted_banks=len(result.banks),
                launch_mm_s=1000*math.dist(observed,initial['velocity']),
                first_ms_error_deg=abs(angle(p[1,:2]-p[0,:2],xyz[1,:2]-xyz[0,:2])),
                peak_error_mm=abs(1000*xyz[:k,2].max()-reference['peak_z_mm']))
    for field,pred in curve(xyz[:k,:2],initial['velocity']).items():
        if field in ref_curve:
            data[field.replace('_mm','_error_mm')] = abs(pred-ref_curve[field])
    if first:
        data.update(regime=first['regime'],tick=k,tick_error_ms=abs(k-i),
                    out_error_deg=abs(angle(p[i+1,:2]-p[i,:2],np.array(first['outgoing_m_s']))))
    for delay in (-1,100,500,1000):
        label = 'before' if delay<0 else f'after_{delay}ms'
        m = i+delay
        if m < len(p):
            for axis,val in zip('xyz',p[m,:3]):
                reference[f'{label}_{axis}'] = val
            if m < len(xyz):
                data[label+'_mm'] = 1000*math.dist(xyz[m],p[m,:3])
    if len(ticks)>1 and len(result.banks)>1:
        data['second_tick_error_ms'] = abs(ticks[1]-result.banks[1]['tick'])
    if result.stop=='rest' and np.isfinite(p[-1,:3]).all():
        data['rest_error_mm'] = 1000*math.dist(xyz[-1],p[-1,:3])
        data['duration_error_ms'] = abs(len(xyz)-len(p))
    return reference,data


def summary(scores):
    out = dict(n=len(scores),stops=dict(Counter(v['stop'] for v in scores)))
    for k in ('launch_mm_s','first_ms_error_deg','peak_error_mm','swerve_550_error_mm',
              'tick_error_ms','out_error_deg','before_mm','after_100ms_mm','after_500ms_mm',
              'after_1000ms_mm','second_tick_error_ms','rest_error_mm','duration_error_ms'):
        values = [row[k] for row in scores if k in row]
        if values:
            out[k] = dict(n=len(values),mean=float(np.mean(values)),max=float(max(values)))
    return out


def evaluate(out, legacy):
    rails,refs,scores = [],[],[]
    rows = read_csv(out/'inputs.csv')
    if any((r['name'] in TEST) != (r['split']=='holdout') for r in rows):
        raise ValueError('留出分组不符。')
    for key in ('layout_id','motion_id'):
        train = {r[key] for r in rows if r['split']=='development'}
        if any(r[key] in train for r in rows if r['split']=='holdout'):
            raise ValueError('球位或轨迹泄漏。')
    for base,items in ((legacy,read_csv(legacy/'inputs.csv')),(out,rows)):
        for r in items:
            if r['same_motion_as']:
                continue
            meta = {key:r[key] for key in ('name','position','motion_id','split')}
            if base==legacy:
                meta['split']='historical'
            with np.load(base/'tracks'/(r['motion_id']+'.npz')) as archive:
                p,ev = archive['pose'],archive['events']
            rails.extend(impacts(p,ev,meta))
            if base==out:
                reference,metrics = score(r,p[:,0],ev)
                refs.append(reference)
                scores.append(metrics)
    write_csv(out/'samples.csv',refs)
    write_csv(out/'scores.csv',scores)
    write_csv(out/'rails.csv',rails)
    report = dict(rail_counts=dict(Counter(r['split'] for r in rails)),
                  frames=sum(r['frames'] for r in refs),
                  rail_events=sum(r['banks'] for r in refs))
    for split in ('development','holdout'):
        report[split] = summary([r for r in scores if r['split']==split])
    for file,data in (('fit',fit(rails)),('summary',report)):
        (out/(file+'.json')).write_text(json.dumps(data,indent=2,allow_nan=False),encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='解码 51 至 55 组，复核直库拟合及单球留出误差。')
    parser.add_argument('--replays',type=Path,help='提供原始回放目录时重建数值数据')
    parser.add_argument('--legacy',type=Path,default=Path('runs/lab_v1'))
    parser.add_argument('--out',type=Path,default=Path('runs/lab_v2'))
    args = parser.parse_args()
    if args.replays:
        export(args.replays,args.out)
    print(json.dumps(evaluate(args.out,args.legacy),ensure_ascii=False))
