"""Whole-shot rack trials. Optionally reproduce the archived 50 ms step-size sweep."""
import argparse
import csv
from collections import Counter
from datetime import datetime
import json
import math
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))


def layouts():
    from deepsnooker.environment.room import CX, D, L
    for label,gap in [('rack_reds',None),('gap_0.1mm',.0001),('touching',0.)]:
        b = {'cue':[CX-.18,.58]}
        width,height = (.056,.049) if gap is None else (D+gap,(D+gap)*math.sqrt(.75))
        for r in range(5):
            for j in range(r+1):
                b[f'red{len(b)}'] = [CX+width*(j-r/2),.75*L+.061+height*r]
        yield label,b


def full():
    from deepsnooker.environment.room import Room,bearing
    room = Room()
    for label,b in layouts():
        room.reset(balls=b)
        a = bearing(b['cue'],b['red1'])
        for q in (1.2,1.8,2.4,3.):
            for k in range(-10,11):
                row = dict(layout=label,drive=q,offset_deg=k/10,azimuth_deg=a+k*.1,
                           stop='',first='',strikes='',pots='',cue_x_m='',cue_y_m='')
                try:
                    shot = room.preview(dict(drive=q,azimuth_deg=row['azimuth_deg']))
                except ValueError as exc:
                    row['stop'] = str(exc)
                else:
                    events = shot['events']
                    cue = shot['state']['balls']['cue'] if not shot['scratch'] else ('','')
                    row.update(stop=shot['stop'],first=shot['first'],
                               strikes=sum(c['kind']=='contact' and not c['support'] for c in events),
                               pots=len(shot['pots']),cue_x_m=cue[0],cue_y_m=cue[1])
                yield row


def window(baseline,step):
    # Only a disposable worker uses a nonstandard clock. Compare tick counts,
    # not the production API's millisecond labels, at these artificial rates.
    import sp_training
    sp_training.DT = step*.001
    from deepsnooker.physics import engine
    from deepsnooker.environment.room import CX,CY
    original = engine._step_group

    def observe(balls,moving,tails,tick,banks,contacts,*args):
        if contacts and tick > contacts[0]['tick']+round(.050/engine.DT):
            return 'through_50ms'
        return original(balls,moving,tails,tick,banks,contacts,*args)
    engine._step_group = observe
    assert engine.DT==sp_training.DT
    racks = {key:[(x-CX,y-CY) for x,y in b.values()] for key,b in layouts()}
    with baseline.open(encoding='utf-8-sig',newline='') as stream:
        for r in csv.DictReader(stream):
            if float(r['step_ms'])!=step:
                continue
            xy = racks[r['layout']]
            args = {k:float(r[k]) for k in ('drive','azimuth_deg','up_mm','left_mm','elevation_deg')}
            t = engine.trace(cue=xy[0],targets=xy[1:],duration_ms=30000,cloth=engine.Cloth(),
                             endpoint=True,extended_tip=True,**args)
            yield dict(layout=r['layout'],step_ms=step,offset_deg=r['offset_deg'],
                       drive=r['drive'],old=r['classification'],new=t.stop)


def save(path,rows):
    rows = list(rows)
    with path.open('x',encoding='utf-8-sig',newline='') as stream:
        writer = csv.DictWriter(stream,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(path.name,Counter((r['layout'],r.get('stop',r.get('new'))) for r in rows),flush=True)
    return rows


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--baseline',type=Path,help='Archived multiball.csv, optional')
    parser.add_argument('--worker',type=float,help=argparse.SUPPRESS)
    opt = parser.parse_args()
    if opt.worker:
        print(json.dumps(list(window(opt.baseline,opt.worker))))
    else:
        folder = ROOT/'runs'/datetime.now().strftime('%Y%m%d_%H%M%S_%f_multiball')
        folder.mkdir(parents=True)
        print(folder,flush=True)
        whole = save(folder/'whole_shots.csv',full())
        ok = len(whole)==252 and all(r['stop']=='rest' and r['first']=='red1' for r in whole)
        if opt.baseline:
            results = []
            for step in ('1','.5','.25','.1'):
                cmd = [sys.executable,'-B','-X','utf8',__file__,'--worker',step,'--baseline',str(opt.baseline)]
                results.extend(json.loads(subprocess.check_output(cmd)))
            save(folder/'windows.csv',results)
            ok &= len(results)==672 and all(r['new']=='through_50ms' for r in results)
        sys.exit(0 if ok else 1)
