"""Cross-check a pair of exports, separating local diagnostics and fixed-stroke prediction."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from sp_evidence import inventory
from sp_motion import DT, G, diagnose, norm, trial
from sp_predict import calibrate, predict, score
from sp_training import LIMIT


def ensure_pair(a, b):
    if (not np.allclose(a.header, b.header, rtol=0, atol=1e-6)
            or abs(a.shot.radius-b.shot.radius) > 1e-8
            or norm(a.shot.xy[0]-b.shot.xy[0]) < .01):
        raise ValueError('需要相同出杆、相同球径、不同起点的两份当前单杆回放。')


def plot(grid, hits, limit):
    """Compact SVG with a common vertical scale for both predictions."""
    end = grid[-1, 0]
    def x(t): return 56+806*t/end
    def y(mm): return 174-150*mm/limit
    lines = ['<svg viewBox="0 0 900 208" role="img" aria-label="随时间变化的平面位置误差，虚线标出实测碰库时刻">']
    for value in (0, limit/2, limit):
        lines.append(f'<path d="M56 {y(value)}H862" stroke="#ccdad5"/>'
                     f'<text x="4" y="{y(value)+5}">{value:g}</text>')
    for t in np.arange(0, end+1, 2000):
        lines.append(f'<text x="{x(t)}" y="198" text-anchor="middle">{t/1000:g}s</text>')
    for i, t in enumerate(hits, 1):
        lines.append(f'<path d="M{x(t)} 24V174" stroke="#975114" stroke-dasharray="4 4"/>'
                     f'<text x="{x(t)}" y="18" text-anchor="middle">第{i}库</text>')
    ids = np.unique(np.r_[np.arange(0, len(grid), 8), len(grid)-1, grid[:, -1].argmax()])
    points = ' '.join(f'{x(grid[i,0]):.2f},{y(grid[i,-1]):.2f}' for i in ids)
    lines.append(f'<polyline fill="none" stroke="#096756" stroke-width="2.5" points="{points}"/></svg>')
    return ''.join(lines)


def write_html(folder, report, grids):
    dirs = report['transfers']
    limit = 2*max(1, int(np.ceil(max(x['error']['max_mm'] for x in dirs)/2)))
    sections, phases, tails = [], [], []
    for item, grid in zip(dirs, grids):
        err, f = item['error'], item['prediction']
        hits = err['actual_rail_ticks']
        times = '、'.join(f'{t:.2f}' for t in f['rail_ms'])
        sections.append(f"""<article><h3>第 {item['source']} 杆标定 → 第 {item['target']} 杆起点</h3>
        <p>位置均方根误差 <b>{err['rms_mm']:.2f} mm</b>　最大误差 <b>{err['max_mm']:.2f} mm</b>&emsp;
        停点误差 <b>{err['end_mm']:.2f} mm</b></p>
        {plot(grid, hits, limit)}
        <p>两次碰库预测为 {times} ms，记录为 {hits[0]}、{hits[1]} ms。
        预测结束于 {f['end_ms']:.1f} ms，记录结束于 {err['actual_end_tick']} ms。</p>
        <a href="{item['csv']}">逐毫秒对照表 ↓</a></article>""")
    for number, data in enumerate(report['local_checks'], 1):
        for name, phase in zip(('出杆','第一库后','第二库后'), data['phases']):
            phases.append(f"""<tr><td>{number} · {name}</td><td>{phase['peak_first_arc_mm']:.3f}</td>
            <td>{phase['slide_m_s2']:.5f}</td><td>{phase['angular_to_linear']:.5f}</td>
            <td>{phase['continuous_roll_tick']:.2f}</td><td>{phase['roll_tick']}</td></tr>""")
        s = data['slow']
        tails.append(f"""<tr><td>{number}</td><td>{s['slow_tick']}</td><td>{s['settle_tick']}</td>
            <td>{s['constant_rms_mm_s']:.3f}</td><td>{s['slow_rms_mm_s']:.4f}</td>
            <td>{s['tail_predictions']}</td><td>{s['max_position_error_mm']:.6f}</td></tr>""")
    template = Path(__file__).parent/'templates/dynamics.html'
    text = template.read_text(encoding='utf8')
    inventory_result = report.get('static_inventory')
    status = '本次未读取离线程序。'
    if inventory_result:
        status = ('程序摘要与分析过的本机版本一致。' if inventory_result['matches_examined_build']
                  else '程序摘要与分析版本不同，静态运算结论需要重新核对。')
    text = text.replace('<!--BUILD-->', status)
    for key, value in [('PREDICTIONS', sections), ('PHASES', phases), ('TAILS', tails)]:
        text = text.replace('<!--'+key+'-->', ''.join(value))
    (folder/'dynamics.html').write_text(text, encoding='utf8')


def export(paths, folder, exe=None):
    report = dict(protocol='v6 / cue only / same stroke / opposite short rails',
                  sample_dt_s=DT, gravity_m_s2=G, sha256=[], local_checks=[], transfers=[])
    if exe is not None:
        report['static_inventory'] = inventory(exe)
    records, grids = [], []
    for path in paths:
        if path.stat().st_size > LIMIT:
            raise ValueError('回放文件过大。')
        raw = path.read_bytes()
        records.append(trial(raw))
        report['sha256'].append(hashlib.sha256(raw).hexdigest())
    ensure_pair(*records)
    for source, target in [(0, 1), (1, 0)]:
        model = calibrate(records[source])
        other = records[target].shot
        predicted, forecast = predict(other.xy[0], model)
        err, grid = score(predicted, forecast, other)
        csv = f'from-{source+1}-to-{target+1}.csv'
        report['transfers'].append(dict(source=source+1, target=target+1, model=model,
            origin_xy_m=other.xy[0].tolist(), prediction=forecast, error=err, csv=csv))
        grids.append(grid)
        print(f"{source+1} -> {target+1}，位置 RMS {err['rms_mm']:.3f} mm，停点 {err['end_mm']:.3f} mm")
    first = report['transfers'][0]['model']
    report['local_checks'] = [diagnose(r, first['slide_m_s2'], first['forward_m_s2']) for r in records]
    for grid, item in zip(grids, report['transfers']):
        np.savetxt(folder/item['csv'], grid, delimiter=',', comments='',
                   header='tick,predicted_x_m,predicted_y_m,observed_x_m,observed_y_m,error_mm',
                   fmt=['%d']+['%.12g']*5)
    (folder/'dynamics.json').write_text(json.dumps(report, indent=2, allow_nan=False), encoding='utf8')
    write_html(folder, report, grids)
    print(folder/'dynamics.html')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs=2)
    parser.add_argument('--offline-exe', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    try:
        args.out.mkdir(exist_ok=True, parents=True)
        export(args.sources, args.out, args.offline_exe)
    except (OSError, ValueError) as error:
        parser.error(str(error))
