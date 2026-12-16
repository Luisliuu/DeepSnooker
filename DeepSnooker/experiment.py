"""Run from this directory. Outputs JSON, CSV and a vector diagram."""
import csv, json, random, statistics, time
from pathlib import Path
from geometry import (D, R, W, L, POCKETS, candidates, dot, sub, shift,
                      unit, impact, first_roll, m)

def setup(pocket,dist_in,dist_out,cut):
    p=POCKETS[pocket]
    n=(1,0) if pocket=='RM' else unit((1,1))
    angle=m.atan2(n[1],n[0])+m.radians(cut)
    t=shift(p,n,-dist_out)
    c=shift(t,n,-D)
    return {'on':'red','balls':{'cue':shift(c,(m.cos(angle),m.sin(angle)),-dist_in),'red1':t}}

CASES={'straight':(setup('RM',.55,.4,0),'RM'),
       'long':(setup('RT',1.25,.95,0),'RT'),
       'cut':(setup('RM',.75,.8,30),'RM')}

def error(scene,pocket,noise,rng):
    # Add measurement noise to BOTH balls. Play on the unchanged true layout.
    c,t=scene['balls'].values()
    p=POCKETS[pocket]
    mc,mt=([v+rng.gauss(0,noise/1000) for v in q] for q in (c,t))
    g=shift(mt,unit(sub(p,mt)),-D)
    x=impact(c,t,unit(sub(g,mc)))
    if x is None: return m.inf
    n=unit(sub(t,x))
    line=unit(sub(p,t))
    cos=dot(n,line)
    if cos<=0: return m.inf
    # Lateral displacement where the outgoing ray crosses the pocket plane.
    return 1000*m.dist(t,p)*abs(n[0]*line[1]-n[1]*line[0])/cos

def draw(s,pocket):
    c,t=s['balls'].values()
    g=shift(t,unit(sub(POCKETS[pocket],t)),-D)
    def xy(q): return 20+q[1]*240,20+q[0]*240
    def circle(q,r,color):
        x,y=xy(q)
        return f'<circle cx="{x:.2f}" cy="{y:.2f}" r="{r}" fill="{color}"/>'
    def line(a,b):
        x,y=xy(a)
        u,v=xy(b)
        return f'<path d="M{x:.2f} {y:.2f} L{u:.2f} {v:.2f}" stroke="#ffdf97" stroke-width="1.8" stroke-dasharray="5 4"/>'
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 897 467">'
        '<rect width="897" height="467" rx="18" fill="#172e31"/>'
        '<rect x="20" y="20" width="856.56" height="426.72" fill="#11705a"/>'
        +''.join(circle(q,12,'#0c1920') for q in POCKETS.values())
        +line(c,g)+line(t,POCKETS[pocket])+circle(g,R*240,'#a4bdb4')
        +circle(c,R*240,'white')+circle(t,R*240,'#fb3b3b')+'</svg>')

if __name__=='__main__':
    rng=random.Random(149)
    rows=[]
    results={}
    root=Path('results')
    root.mkdir(exist_ok=True)
    Path('examples').mkdir(exist_ok=True)
    for name,(s,pocket) in CASES.items():
        Path('examples',name+'.json').write_text(json.dumps(s,indent=2))
        c,t=s['balls'].values()
        shots=candidates(s)
        chosen=next(a for a in shots if a['pocket']==pocket)
        d=unit(sub(chosen['ghost_m'],c))
        results[name]={'all_candidates':shots,'tested_pocket':pocket,
              'initial_cue_ball_mps':.8,'ideal_two_ball_only':first_roll(c,t,d,.8)}
        (root/(name+'.svg')).write_text(draw(s,pocket))
        for sigma in (0,.25,.5,1,2,4):
            n=5000
            values=sorted(error(s,pocket,sigma,rng) for _ in range(n))
            rows.append([name,sigma,n,round(statistics.median(values),3),
                         round(values[m.ceil(n*.95)-1],3),
                         round(100*sum(x<=10 for x in values)/n,2)])
    with (root/'sensitivity.csv').open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(['scene','sigma_per_axis_mm','n','median_mm','p95_mm','within_10mm_pct'])
        w.writerows(rows)
    (root/'baseline.json').write_text(json.dumps(results,indent=2))
    # 22 separated balls, fixed layout, exercise all 90 red/pocket pairs.
    b={'cue':(.85,.3)}
    for i,k in enumerate([f'red{i}' for i in range(1,16)]+
                         ['blue','green','brown','yellow','black','pink']):
        b[k]=(.24+.31*(i%5),.8+.48*(i//5))
    scene={'on':'red','balls':b}
    Path('examples/grid.json').write_text(json.dumps(scene,indent=2))
    count=len(candidates(scene))
    times=[]
    for _ in range(300):
        start=time.perf_counter()
        assert len(candidates(scene))==count
        times.append(1000*(time.perf_counter()-start))
    print(f'22 balls, 90 pairs, {count} retained, n=300, median={statistics.median(times):.3f} ms, p95={sorted(times)[284]:.3f} ms')
    print((root/'sensitivity.csv').read_text())
