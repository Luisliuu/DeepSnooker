"""Matched left/right shots, sampled before the first rail. No game data required."""
from collections import Counter
import csv
from datetime import datetime
from itertools import product
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from deepsnooker.physics.engine import Cloth, trace, cue_response
from deepsnooker.physics.cue import ENDMASS


def trials():
    cloth = Cloth()
    for profile,q,el,y,x in product(ENDMASS,(1.,1.5,2.5),(0.,1.5,5.,10.,20.),
                                   (-4.,0.,4.),(-12.,-6.,-3.,0.,3.,6.,12.)):
        settings = dict(drive=q,left_mm=x,up_mm=y,azimuth_deg=90.,elevation_deg=el,
                        cue_profile=profile,extended_tip=True,cloth=cloth)
        t = trace(cue=(0.,-.55),duration_ms=30000,**settings)
        actual = t.clearance['effective_deg']
        hit = cue_response(**dict(settings,elevation_deg=actual))
        assert t.strike==hit['strike']
        delta = t.strike['deflection_deg']
        row = dict(profile=profile,drive=q,elevation_deg=el,effective_deg=actual,up_mm=y,left_mm=x,
                   stop=t.stop,**t.strike,first_ms_deg=hit['first_ms_deg'])
        for mm in (100,300,550):
            s = t.station(mm,90.)
            row[f'left_{mm}_mm'] = s['left_mm'] if s else None
        net = row['left_550_mm']
        row['linear_550_mm'] = 550*math.tan(math.radians(delta))
        row['curve_550_mm'] = None if net is None else net-row['linear_550_mm']
        yield row


def main():
    folder = ROOT/'runs'/datetime.now().strftime('%Y%m%d_%H%M%S_%f_squirt')
    folder.mkdir(parents=True)
    print(folder,flush=True)
    rows = list(trials())
    with (folder/'shots.csv').open('x',encoding='utf-8-sig',newline='') as stream:
        writer = csv.DictWriter(stream,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    print(len(rows),Counter(r['stop'] for r in rows))
    print('Raised for clearance:',sum(r['effective_deg']>r['elevation_deg'] for r in rows))
    print('Reached 550 mm before first rail:',sum(r['left_550_mm'] is not None for r in rows))
    lookup = {(r['profile'],r['drive'],r['elevation_deg'],r['up_mm'],r['left_mm']):r for r in rows}
    errors = []
    for (profile,q,el,y,x),r in lookup.items():
        opposite = lookup[(profile,q,el,y,-x)]
        assert r['effective_deg']==opposite['effective_deg']
        assert r['stop']==opposite['stop']
        if x and profile!='off':
            assert r['deflection_deg']*x<0 and abs(r['effective_left_mm'])<abs(x)
        else:
            assert r['deflection_deg']==0.
        for key in ('deflection_deg','first_ms_deg','left_100_mm','left_300_mm','left_550_mm'):
            a,b = r[key],opposite[key]
            assert (a is None)==(b is None)
            if a is not None:
                assert abs(a+b)<1.e-7
                if key=='left_550_mm':
                    errors.append(abs(a+b))
    print('Maximum mirror error at 550 mm:',max(errors),'mm')
    if any(r['stop'] not in ('rest','potted') for r in rows):
        raise SystemExit('Interrupted shots recorded in shots.csv')


if __name__=='__main__':
    main()
