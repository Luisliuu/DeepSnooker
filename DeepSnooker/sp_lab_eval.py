"""Audit all practice files and score two independent forward passes per usable shot."""
import argparse
from collections import Counter
import csv
import json
import math
from pathlib import Path

import numpy as np

from sp_inputs import collect, launch_state
from sp_impact import incoming
from sp_lab import launch, simulate
from sp_motion import norm
from sp_pair import frame_count, frames, read_pairs, read_records
from sp_training import DT, LIMIT, POSE


def settings(row):
    return launch(*(row[k] for k in ('field_minus_328','left_mm','up_mm',
                                     'azimuth_deg','elevation_deg')))


def angle(v, w):
    return math.degrees(math.atan2(v[0]*w[1]-v[1]*w[0], v @ w))


def curve(points, velocity):
    """Interpolate across common forward stations, with positive lateral to the left."""
    unit = np.asarray(velocity[:2])/math.hypot(*velocity[:2])
    xy = 1000*(points-points[0])
    x, y = xy @ unit, xy @ np.array([-unit[1],unit[0]])
    if np.any(np.diff(x) < 0):
        return {}
    return {f'swerve_{s}_mm':float(np.interp(s,x,y)) for s in (50,100,200,400,550) if x[-1]>=s}


def score(result, c):
    """Only the scorer sees the recorded impact tick and outgoing trajectories."""
    event = result.event
    report = dict(stop=result.stop, predicted_hit=bool(event), actual_tick=c.tick)
    if not event:
        return report
    i = c.tick
    observed = (c.pose[i+1,:,:2]-c.pose[i,:,:2])/DT
    forecast = np.array([event['cue_m_s'],event['red_m_s']])
    report.update(tick=event['tick'], tick_error_ms=abs(event['tick']-i),
                  cut_deg=event['cut_deg'], throw_deg=event['throw_deg'],
                  red_angle_error_deg=abs(angle(observed[1],forecast[1])))
    for j, name in enumerate(('cue','red')):
        report[name+'_velocity_error_mm_s'] = 1000*norm(observed[j]-forecast[j])
        for dt in (-1, 100, 500):
            k = i+dt
            if k < min(len(result.path),c.free_end):
                label = 'before' if dt < 0 else str(dt)+'ms'
                report[f'{name}_{label}_mm'] = 1000*math.dist(c.pose[k,j,:2], result.path[k,j,:2])
    return report


def summarize(rows):
    out = dict(n=len(rows), hits=sum(r.get('predicted_hit',False) for r in rows))
    for k in ('launch_mm_s','spin_rad_s','tick_error_ms','red_angle_error_deg',
              'cue_velocity_error_mm_s','red_velocity_error_mm_s','cue_before_mm',
              'cue_100ms_mm','red_100ms_mm','cue_500ms_mm','red_500ms_mm'):
        a = [r[k] for r in rows if k in r]
        if a:
            out[k] = dict(n=len(a), mean=float(np.mean(a)), max=float(max(a)))
    return out


def write_csv(path, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        writer.writeheader()
        writer.writerows(rows)


def track(raw, k):
    """Unpack actual motion, including parked states and all event codes."""
    count = frame_count(raw, k)
    events = []
    for i, _, codes, slots, end in frames(raw, k, count):
        if not i:
            ids = [j for j, pos in enumerate(slots) if raw[pos+1] == 0]
            poses = np.full((count,len(ids),7),np.nan)
        events.extend((i,code) for code in codes)
        for column,j in enumerate(ids):
            pos = slots[j]
            if pos is None:
                poses[i,column] = poses[i-1,column]
            elif not raw[pos+1]:
                poses[i,column] = POSE.unpack_from(raw,pos+2)
    return (np.array(ids,dtype=int),poses,np.array(events,dtype=int)),end


def export_tracks(paths, rows, out):
    out.mkdir(parents=True,exist_ok=True)
    for index,path in enumerate(paths,1):
        with path.open('rb') as stream:
            raw = stream.read(LIMIT+1)
        entries = [r for r in rows if r['file']==index]
        tracks = read_records(raw,track,header_bytes=328)
        for r,(ids,pose,events) in zip(entries,tracks,strict=True):
            if r['same_motion_as']:
                continue
            if len(pose)!=r['frames'] or len(events)!=r['events']:
                raise ValueError('轨迹与记录索引不符。')
            np.savez_compressed(out/(r['motion_id']+'.npz'),ids=ids,pose=pose,events=events,dt=DT)


def audit(sources, holdout, out, *, tracks=False):
    paths = [f for s in sources for f in (sorted(s.glob('*.rpy')) if s.is_dir() else [s])]
    if len({p.name for p in paths}) != len(paths):
        raise ValueError('回放文件重名。')
    if set(holdout)-{p.name for p in paths}:
        raise ValueError('留出回放不在输入数据中。')
    inventory = collect(paths)
    rows = inventory.pop('shots')
    for row in rows:
        row['name'] = paths[row['file']-1].name
        row['split'] = 'holdout' if row['name'] in holdout else 'development'
    for key in ('motion_id', 'layout_id'):
        test_ids = {r[key] for r in rows if r['split']=='holdout'}
        if any(r[key] in test_ids and r['split']=='development' for r in rows):
            raise ValueError('留出组与开发组存在相同轨迹或球位。')
    scores, samples = [], []
    for r in rows:
        if r['same_motion_as']:
            r['status'] = 'duplicate'
            continue
        if r['active_balls'] != 2 or r['red1_x_m'] is None:
            r['status'] = 'other_layout'
            continue
        f = paths[r['file']-1]
        try:
            c = next(read_pairs(f.read_bytes(), position=r['position']))
        except ValueError as error:
            r.update(status='no_direct_reference', reason=str(error))
            continue
        if c.record_id != r['record_id']:
            raise ValueError('球位记录与回放不一致。')
        r['status'] = 'direct'
        actual = launch_state(r)
        brief = {k:r[k] for k in ('name','position','split','motion_id','field_minus_328',
                                  'left_mm','up_mm','azimuth_deg','elevation_deg')}
        reference = dict(brief, **{k:r[k] for k in ('cue_x_m','cue_y_m','red1_x_m','red1_y_m',
                         'radius_m','vx_m_s','vy_m_s','vz_m_s','wx_rad_s','wy_rad_s','wz_rad_s')})
        i = c.tick
        reference.update(tick=i, free_end=c.free_end)
        aim = math.radians(r['azimuth_deg'])
        reference.update(squirt_deg=angle(np.array([math.cos(aim),math.sin(aim)]),
                                         np.array(actual['velocity'][:2])),
                         **curve(c.pose[:i,0,:2], actual['velocity']))
        try:
            a = incoming(c.pose[i-16:i], c.radius)
            reference.update(observed_throw_deg=angle(a.n,c.pose[i+1,1,:2]-c.pose[i,1,:2]),
                             observed_cut_deg=angle(a.n,a.v))
        except ValueError:
            pass  # The local 16-frame estimator has stricter limits than the forward pass.
        for j, ball in enumerate(('cue','red')):
            for m, axis in enumerate('xy'):
                reference[f'{ball}_out_v{axis}'] = (c.pose[i+1,j,m]-c.pose[i,j,m])/DT
                for dt in (-1, 100, 500):
                    if i+dt < c.free_end:
                        reference[f'{ball}_{dt}ms_{axis}'] = c.pose[i+dt,j,m]
        samples.append(reference)
        for mode in ('state','settings'):
            record = dict(brief,mode=mode)
            scores.append(record)
            inputs = dict(actual)
            if mode == 'settings':
                try:
                    predicted = settings(r)
                except ValueError as error:
                    record.update(stop='unsupported',reason=str(error))
                    continue
                inputs.update(predicted)
                record.update(launch_mm_s=1000*norm(predicted['velocity']-actual['velocity']),
                              spin_rad_s=norm(predicted['angular']-actual['angular']))
            result = simulate(**inputs,duration_ms=2500)
            record.update(score(result,c))
            if result.event:
                record.update(curve(result.path[:result.event['tick'],0,:2],inputs['velocity']))
    groups = {}
    for split in ('development','holdout'):
        for mode in ('state','settings'):
            group = [r for r in scores if (r['split'],r['mode'])==(split,mode)]
            groups[split+'_'+mode] = summarize(group)
    inventory.update(counts=dict(Counter(r['status'] for r in rows)), groups=groups,
                     holdout=sorted(holdout))
    out.mkdir(exist_ok=True, parents=True)
    if tracks:
        export_tracks(paths,rows,out/'tracks')
    write_csv(out/'inputs.csv',rows)
    write_csv(out/'scores.csv',scores)
    write_csv(out/'samples.csv',samples)
    (out/'summary.json').write_text(json.dumps(inventory,indent=2,ensure_ascii=False,
                                                allow_nan=False),encoding='utf-8')
    return inventory


def main():
    parser = argparse.ArgumentParser(description='逐杆审计与独立预测，留出组按回放文件名指定。')
    parser.add_argument('sources', type=Path, nargs='+')
    parser.add_argument('--holdout', nargs='+', default=[])
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--tracks',action='store_true',help='按轨迹指纹保存完整姿态和事件数组')
    args = parser.parse_args()
    report = audit(args.sources, args.holdout, args.out,tracks=args.tracks)
    print(json.dumps(report['counts'],ensure_ascii=False))
    for name, group in report['groups'].items():
        print(name, group['hits'], '/', group['n'], group.get('red_angle_error_deg'))


if __name__ == '__main__':
    main()
