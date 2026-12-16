"""Factorial experiment with independently chosen settings and five starting layouts."""
import argparse
import csv
from itertools import product
import math
from pathlib import Path

from sp_lab import stroke
from sp_lab_eval import curve, write_csv


def layouts():
    seen = set()
    with (Path(__file__).parent/'docs'/'lab_samples.csv').open(encoding='utf-8-sig', newline='') as f:
        for row in csv.DictReader(f):
            cue = tuple(float(row[f'cue_{k}_m']) for k in 'xy')
            red = tuple(float(row[f'red1_{k}_m']) for k in 'xy')
            if (cue,red) not in seen:
                seen.add((cue,red))
                yield row['name'].split('.')[0],cue,red


def sweep(drives, left, up, aim=252.27, elevation=1.5, deflection=0.):
    for name, cue, red in layouts():
        for q,x,y in product(drives,left,up):
            r = dict(source='simulation',layout=name,drive=q,left_mm=x,up_mm=y,
                     aim_deg=aim,elevation_deg=elevation,deflection_deg=deflection,
                     cue_x=cue[0],cue_y=cue[1],red_x=red[0],red_y=red[1])
            trial = stroke(cue,red,q,x,y,aim,elevation,deflection_deg=deflection,
                           duration_ms=2200)
            event = trial.event
            r.update(stop=trial.stop,hit=bool(event))
            if event:
                i = event['tick']
                r.update(tick=i,contact_ms=event['time_ms'],cut_deg=event['cut_deg'],
                         throw_deg=event['throw_deg'],red_speed_m_s=math.hypot(*event['red_m_s']),
                         cue_speed_m_s=math.hypot(*event['cue_m_s']),
                         **curve(trial.path[:i,0,:2],trial.path[0,0,3:5]))
                if i+500 < len(trial.path):
                    for j,ball in enumerate(('cue','red')):
                        for axis,k in enumerate('xy'):
                            r[f'{ball}_500ms_{k}_m'] = trial.path[i+500,j,axis]
            yield r


def main():
    p = argparse.ArgumentParser(description='在实测球位上试算多种输入组合。全部输出均为仿真。')
    p.add_argument('--drive',type=float,nargs='+',default=[.66,.85,1.2,1.6,2.])
    p.add_argument('--left',type=float,nargs='+',default=[-6.,-3.,0.,3.,6.])
    p.add_argument('--up',type=float,nargs='+',default=[-3.,0.,3.])
    p.add_argument('--aim',type=float,default=252.27)
    p.add_argument('--elevation',type=float,default=1.5)
    p.add_argument('--deflection',type=float,default=0.)
    p.add_argument('--out',type=Path,required=True)
    args = p.parse_args()
    try:
        rows = list(sweep(args.drive,args.left,args.up,args.aim,args.elevation,args.deflection))
        args.out.parent.mkdir(parents=True,exist_ok=True)
        write_csv(args.out,rows)
    except (OSError,ValueError) as exc:
        p.error(str(exc))
    print(f'仿真 {len(rows)} 杆，预测首次接触 {sum(r["hit"] for r in rows)} 杆。')


if __name__ == '__main__':
    main()
