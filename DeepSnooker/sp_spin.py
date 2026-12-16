"""Controlled cue offsets in Pooltool, kept separate from v6 replay scores."""
import argparse
import csv
import json
import math
from pathlib import Path

import numpy as np

from physics import Simulator
from sp_impact import E, SLIDE, SPIN_DECAY, ROLL_FACTOR, resolve
from sp_motion import norm

RADIUS = .02619375
SCENE = {'on': 'red', 'balls': {'cue': [.60, 1.7845], 'red1': [.812, 1.7845]}}
SPEEDS = (1.2, 2., 3.)
HEIGHTS = (('高', .40), ('中', 0.), ('低', -.40))
SIDES = (('左', .32), ('无', 0.), ('右', -.32))


def projected_roll(velocity, rotation):
    """Plane velocity at rolling onset under pure sliding friction, no other event."""
    return (5*velocity+2*rotation)/7


def evaluate(shot, speed, top, left, label):
    for event in shot.events:
        kind = str(event.event_type)
        if kind == 'ball_ball':
            break
        if kind in ('ball_linear_cushion', 'ball_circular_cushion', 'ball_pocket'):
            raise ValueError('仿真在撞红球前遇到库边或袋口。')
    else:
        raise ValueError('仿真无直接碰撞。')
    agents = {a.id: a for a in event.agents}
    cue, red = agents['cue'], agents['red1']
    p, v, w = cue.initial.state.rvw
    n = red.initial.state.rvw[0, :2]-p[:2]
    n = n/norm(n)
    t = np.array([-n[1], n[0]])
    v = v[:2]
    b = RADIUS*np.array([w[1], -w[0]])
    side = RADIUS*w[2]
    vn, vt, forward = v @ n, v @ t, b @ n
    hit = resolve(vn, vt, forward, side, signed=True)
    # Common incoming state. The estimates below ignore the vertical flight
    # and any new collision during sliding. They are not game measurements.
    vc = v-hit.normal*n-hit.tangent*t
    bc = b-2.5*ROLL_FACTOR*hit.vertical*n
    vp = red.final.state.rvw[1, :2]
    return dict(label=label, stick_m_s=speed, top=top, left=left,
                contact_ms=1000*event.time, speed_m_s=norm(v), vn=vn, vt=vt,
                forward=forward, side=side, slip_t=vt+side,
                cut_deg=math.degrees(math.atan2(vt, vn)),
                model_deg=hit.throw_deg, model_jt=hit.tangent, model_jh=hit.vertical,
                cue_roll_n=projected_roll(vc, bc) @ n, cap=bool(hit.limited_by_seventh),
                pooltool_deg=math.degrees(math.atan2(vp @ t, vp @ n)))


def grid():
    engine = Simulator(SCENE)
    # Local copy of the preset. Keep training, selection and user profiles intact.
    engine.params.update(R=RADIUS, g=9.8, u_s=SLIDE/9.8, u_r=.089924/9.8,
                         u_sp_proportionality=SPIN_DECAY/(2.5*9.8*RADIUS), e_b=E)
    rows = []
    for speed in SPEEDS:
        for name, top in HEIGHTS:
            for side, left in SIDES:
                shot = engine.simulate(0., speed, top=top, left=left)
                rows.append(evaluate(shot, speed, top, left, name+'杆 · '+side+'塞'))
    return dict(source='Pooltool simulation only', version=engine.version,
                scene=SCENE, params=engine.params, elevation=0, azimuth=0, shots=rows)


def table(rows):
    result = []
    for row in rows:
        branch = '1/7' if row['cap'] else '摩擦'
        result.append(f"""<tr><th>{row['label']}</th>
          <td>{row['speed_m_s']:.3f}</td><td>{row['cut_deg']:+.2f}°</td>
          <td>{row['forward']:+.3f}</td><td>{row['side']:+.3f}</td>
          <td>{row['model_deg']:+.3f}°</td><td>{row['pooltool_deg']:+.3f}°</td>
          <td>{row['cue_roll_n']:+.3f}</td><td>{branch}</td></tr>""")
    return ''.join(result)


def export(out):
    data = grid()
    out.mkdir(exist_ok=True, parents=True)
    rows = data['shots']
    (out/'spin.json').write_text(json.dumps(data, indent=2, ensure_ascii=False,
                                            allow_nan=False), encoding='utf8')
    with (out/'spin.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    html = (Path(__file__).parent/'templates/spin.html').read_text(encoding='utf8')
    blocks = []
    for speed in SPEEDS:
        group = [r for r in rows if r['stick_m_s'] == speed]
        blocks.append(f'<section id="v{int(speed*10)}"><h2>杆速 {speed:.1f} m/s</h2>'
                      '<div><table><thead><tr><th>击点</th><th>入速</th><th>切角</th>'
                      '<th>法向滚转</th><th>侧旋</th><th>公式偏转</th><th>Pooltool 偏转</th>'
                      '<th>母球转滚估计</th><th>限制项</th></tr></thead><tbody>'
                      +table(group)+'</tbody></table></div></section>')
    (out/'spin.html').write_text(html.replace('{{blocks}}', ''.join(blocks)), encoding='utf8')
    print(f'Pooltool 独立仿真 {len(rows)} 杆。', out/'spin.html')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    export(parser.parse_args().out)
