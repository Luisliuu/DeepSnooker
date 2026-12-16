"""Measure isolated first impacts and score a fixed model on local v6 replays."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from sp_evidence import ball_friction_candidate
from sp_impact import (ADVANCE, DIRTY, E, JUMP, ROLL_FACTOR, SLIDE, SPIN_DECAY,
                       approach, centre_from_field, direct_slide, incoming, pair_interval,
                       resolve, rotation_fraction)
from sp_motion import launch_hint, norm, roll_start, surface_speed
from sp_pair import read_pairs
from sp_training import DT, LIMIT


def _rolling_cue(c, n):
    """Measure normal velocity at first sustained roll before any new event."""
    track = c.pose[c.tick:min(c.free_end, c.tick+1001), 0]
    if (len(track) < 13 or not np.isfinite(track).all()
            or np.any(abs(norm(track[:, 3:])-1) > 1e-5)):
        return None, None
    v = np.diff(track[:, :2], axis=0)/DT
    b = surface_speed(track[:, 3:], c.radius)[:, :2]
    slip = norm(v-b)
    slip[(track[:-1, 2] > 2e-6) | (norm(v) < .007)] = np.inf
    try:
        j = roll_start(slip, 0, len(slip))
    except ValueError:
        return None, None
    return c.tick+j, b[j] @ n


def _launch_check(c, vc, vr, bc, br):
    """Score a separate forecast. Never supply the event tick to direct_slide."""
    result = dict(direct_tick=None, direct_forward=None, direct_side=None,
                  direct_cue_error=None, direct_red_error=None, direct_angle_error=None,
                  direct_cue_spin_error=None, direct_red_spin_error=None,
                  direct_downweight_cue_error=None, direct_downweight_red_error=None)
    if c.rail_ticks or not np.isfinite(c.launch_field+c.angular_field).all():
        return result
    predicted = direct_slide(*c.pose[0, :, :2], c.radius, c.launch_field, c.angular_field)
    if predicted is None:
        return result
    tick, a = predicted
    hit = a.hit(signed=True)
    (v, b, _), (r, w, _) = pair_interval(a, hit)
    (_, alt_b, _), (_, alt_w, _) = pair_interval(a, hit, weight_downward=True)
    fraction = rotation_fraction(a, hit)
    result.update(direct_tick=tick, direct_forward=a.b[:2] @ a.v/norm(a.v),
                  direct_side=a.b[2], direct_cue_error=1000*norm(v-vc),
                  direct_red_error=1000*norm(r-vr),
                  direct_angle_error=abs(math.degrees(math.atan2(r[0]*vr[1]-r[1]*vr[0], r @ vr))),
                  direct_cue_spin_error=1000*norm(fraction*b-bc),
                  direct_red_spin_error=1000*norm(fraction*w-br),
                  direct_downweight_cue_error=1000*norm(fraction*alt_b-bc),
                  direct_downweight_red_error=1000*norm(fraction*alt_w-br))
    return result


def measure(c):
    i, poses = c.tick, c.pose
    a = incoming(poses[i-16:i], c.radius)
    hit = a.hit(signed=True)
    n, t = a.n, a.t
    vn, vt = a.v @ n, a.v @ t
    (cue, b_cue, jump), (red, b_red, _) = pair_interval(a, hit)
    draw = bool(hit.vertical < a.tilt*hit.normal)
    forward, side = a.b[:2] @ n, a.b[2]
    opts = dict(tilt=a.tilt, signed=True)
    variants = dict(model=hit,
                    old=resolve(vn, vt+side, forward, **opts),
                    no_side=resolve(vn, vt, forward, **opts),
                    reversed_side=resolve(vn, vt, forward, -side, **opts),
                    no_friction=a.hit(normal_factor=0., signed=True),
                    no_cap=a.hit(use_cap=False, signed=True), unscaled=a.hit(speed_scale=1., signed=True),
                    clean=a.hit(dirty=0., signed=True), scaled_normal=a.hit(normal_factor=(1+E)/2, signed=True))
    predictions = {key:pair_interval(a, v)[1][0] for key, v in variants.items()}
    angles = {key:math.degrees(math.atan2(v @ t, v @ n)) for key, v in predictions.items()}
    # Only from here on use the evaluation targets. Avoid differencing across contact.
    vc, vr = (poses[i+1, :, :2]-poses[i, :, :2])/DT
    bc, br = (surface_speed(poses[i:i+2, j, 3:], c.radius)[0] for j in (0, 1))
    rn, rt = vr @ n, vr @ t
    if rn <= 0:
        raise ValueError('没有可测量的红球出射速度。')
    # Preserve raw observations and separately score a substep hypothesis.
    # In a split frame this inversion depends on the tested contact law.
    fraction = rotation_fraction(a, hit)
    change = bc/fraction-a.b if draw else br/fraction
    jt_spin = -change[2]/2.5
    jh_spin = -change[:2] @ n/(2.5*(ROLL_FACTOR if draw else 1.))
    throw = math.degrees(math.atan2(rt, rn))
    cue_free = a.v-hit.normal*n-hit.tangent*t
    jump_observed = bool(poses[i+1, 0, 2] > 2e-6)
    inferred_factor = inferred_scale = None
    u = vt+a.b[2]
    h = a.b[:2] @ n+a.tilt*vn
    mu_from_spin = math.hypot(jt_spin, jh_spin)/vn
    if not hit.limited_by_seventh and not draw:
        inferred_factor = mu_from_spin/ball_friction_candidate(hit.friction_speed)
        # Invert the exponential with the multiplier held fixed. Near-normal
        # impacts are ill-conditioned since almost all the slip is vertical.
        exponential = (mu_from_spin/1.0425-.009951)/.108
        if abs(vt) >= .1 and 0 < exponential <= 1 and abs(side) < .001:
            speed = -math.log(exponential)/1.088
            if speed >= abs(h):
                inferred_scale = math.sqrt(speed**2-h**2)/abs(vt)
    initial = surface_speed(poses[:2, 0, 3:], c.radius)[0]
    launch = (poses[4, 0, :2]-poses[0, 0, :2])/(4*DT)
    first = (poses[1, 0, :3]-poses[0, 0, :3])/DT
    roll_tick, measured_roll = _rolling_cue(c, n)
    centre = centre_from_field(c.drive_field, c.elevation_field, c.tip_fields_m)
    hint = launch_hint(c.elevation_field, c.launch_field) if centre else dict(
        elevation_deg=None, drive_scale=None, vertical_ratio=None)
    expected = centre.first if centre else (None, None, None)
    row = dict(frames=len(poses), tick=i, later_contacts=c.hits-1,
               **hint, first_speed=norm(first[:2]), first_vz=first[2],
               **{f'header_{name}':float(value) if math.isfinite(value) else None
                  for name, value in zip(('vx','vy','vz','wx','wy','wz'), c.launch_field+c.angular_field)},
               centre_speed=expected[0], centre_vz=expected[1], centre_forward=expected[2],
               rail_count=len(c.rail_ticks), last_rail=c.rail_ticks[-1] if c.rail_ticks else None,
               launch_speed=norm(launch), launch_side=initial[2],
               launch_forward=initial[:2] @ launch/norm(launch) if norm(launch) else None,
               side_slip=u, red_down=draw, no_side_deg=angles['no_side'], old_deg=angles['old'],
               radius_m=c.radius, cue_x=poses[0, 0, 0], cue_y=poses[0, 0, 1],
               red_x=poses[0, 1, 0], red_y=poses[0, 1, 1],
               normal_x=n[0], normal_y=n[1], within_frame_ms=a.time*1000,
               cut_deg=math.degrees(math.atan2(vt, vn)), speed=norm(a.v), vn=vn, vt=vt,
               b_normal=a.b[:2] @ n, b_tangent=a.b[:2] @ t, b_side=a.b[2],
               tilt=a.tilt, cloth_slip=norm(a.v-a.b[:2]), slip=hit.slip,
               friction_speed=hit.friction_speed, mu=hit.mu, factor_from_spin=inferred_factor,
               scale_from_spin=inferred_scale, seventh_ratio=7*jt_spin/u if abs(u)>1e-6 else None,
               capped=bool(hit.limited_by_seventh), jn=hit.normal, jt=hit.tangent, jh=hit.vertical,
               observed_rn=rn, observed_rt=rt, jt_spin=jt_spin, jh_spin=jh_spin,
               e_transfer=2*rn/vn-1, e_separation=(rn-vc @ n)/vn,
               throw_deg=throw, predicted_deg=angles['model'], event_abs_deg=math.degrees(c.angle),
               angle_error_deg=abs(throw-angles['model']),
               event_discrepancy_deg=abs(abs(throw)-math.degrees(c.angle)),
               red_error_mm_s=1000*norm(vr-red), cue_error_mm_s=1000*norm(vc-cue),
               cue_uncorrected_mm_s=1000*norm(vc-cue_free),
               rotation_fraction=fraction,
               raw_red_spin_error_mm_s=1000*norm(br-b_red),
               raw_cue_spin_error_mm_s=1000*norm(bc-b_cue),
               red_spin_error_mm_s=1000*norm(br-fraction*b_red),
               cue_spin_error_mm_s=1000*norm(bc-fraction*b_cue),
               initial_spacing=norm(poses[0, 1, :2]-poses[0, 0, :2]),
               incoming_forward=a.b[:2] @ a.v/norm(a.v),
               roll_tick=roll_tick, measured_roll_normal=measured_roll,
               roll_normal=(5*(cue @ n)+2*(b_cue[:2] @ n))/7,
               spin_vs_track_mm_s=1000*abs(jt_spin-rt),
               jump=None if draw else jump, jump_observed=jump_observed)
    row.update(_launch_check(c, vc, vr, bc, br))
    for key, v in [('cue_measured', vc), ('cue_predicted', cue),
                   ('red_measured', vr), ('red_predicted', red)]:
        row[key+'_x'], row[key+'_y'] = v
    for key, variant in variants.items():
        row[key+'_jt_error_mm_s'] = 1000*abs(predictions[key] @ t-rt)
        row[key+'_rotation_error_mm_s'] = 1000*math.hypot(
            variant.tangent-jt_spin, variant.vertical-jh_spin)
    return row


def summarize(rows):
    def rms(key, subset=rows):
        return float(np.sqrt(np.mean([r[key]**2 for r in subset])))

    errors = [k for k in rows[0] if k.endswith(('_mm_s', '_error_deg', '_discrepancy_deg'))]
    direct = [r for r in rows if r['direct_tick'] is not None]
    launch = dict(shots=len(direct), matched=sum(r['direct_tick']==r['tick'] for r in direct))
    if direct:
        launch.update(rms={k:rms(k, direct) for k in direct[0]
                           if k.startswith('direct_') and k.endswith('_error')},
                      max_angle_deg=max(r['direct_angle_error'] for r in direct))
        downward = [r for r in direct if r['red_down']]
        if downward:
            def both(left, right):
                return math.hypot(rms(left, downward), rms(right, downward))/math.sqrt(2)
            launch['red_down'] = dict(
                shots=len(downward), weight_cue_mm_s=both('direct_cue_spin_error', 'direct_red_spin_error'),
                weight_red_mm_s=both('direct_downweight_cue_error', 'direct_downweight_red_error'))
    return dict(shots=len(rows), direct=launch, seventh=sum(r['capped'] for r in rows),
                red_down=sum(r['red_down'] for r in rows),
                jumps=sum(r['jump_observed'] for r in rows),
                jump_scored=sum(not r['red_down'] for r in rows),
                jump_matches=sum(r['jump']==r['jump_observed'] for r in rows if not r['red_down']),
                e_median=float(np.median([r['e_transfer'] for r in rows])),
                e_min=min(r['e_transfer'] for r in rows), e_max=max(r['e_transfer'] for r in rows),
                rms={k:rms(k) for k in errors}, maximum={k:max(r[k] for r in rows) for k in errors})


def rolling_return(c, i):
    """Exploratory cross-check only. Both balls must already be rolling.

    Over this short interval quaternion increments resolve roll speed more
    precisely than differences of float32 coordinates near a far cushion.
    """
    before = c.pose[i-16:i]
    if (i < 16 or i+1 >= len(c.pose) or not np.isfinite(c.pose[i-16:i+2]).all()
            or np.max(abs(before[:, :, 2])) > 2e-6
            or np.max(abs(norm(c.pose[i-16:i+2, :, 3:])-1)) > 1e-5):
        return None
    w = np.stack([surface_speed(before[:, j, 3:], c.radius) for j in (0, 1)], axis=1)
    v = np.diff(before[:, :, :2], axis=0)/DT
    if np.max(norm(w[:, :, :2]-v)) > .0003 or np.min(norm(v)) < .01:
        return None
    b = np.polyfit(np.arange(-5, 0), w[-5:].reshape(5, 6), 1)[1].reshape(2, 3)
    vc, vr = b[:, :2]
    white, red = before[-1, :, :3]
    a = approach(red[:2]-white[:2], vc-vr, b.sum(axis=0), white[2]-red[2], c.radius)
    hit = a.hit(signed=True)
    obs = (c.pose[i+1, :, :2]-c.pose[i, :, :2])/DT
    spin = np.array([surface_speed(c.pose[i:i+2, j, 3:], c.radius)[0] for j in (0, 1)])

    def errors(weight_downward):
        pair = pair_interval(a, hit, red_velocity=vr, red_spin=b[1], red_height=red[2],
                             weight_downward=weight_downward)
        return [dict(velocity_mm_s=1000*norm(u-obs[j]), spin_mm_s=1000*norm(bs-spin[j]))
                for j, (u, bs, _) in enumerate(pair)]

    return dict(tick=i, cue_speed=norm(vc), red_speed=norm(vr), vn=a.v @ a.n, vt=a.v @ a.t,
                h=a.b[:2] @ a.n+a.tilt*(a.v @ a.n), side=a.b[2], jt=hit.tangent, jh=hit.vertical,
                weight_faster=errors(False), weight_downward=errors(True))


def collect(paths, validation=(), *, position=None):
    # File windows can overlap. Preserve different strikes with identical motion
    # for repeatability checks, but count a trajectory only once in the scores.
    if position is not None and (len(paths) != 1 or validation or position < 1):
        raise ValueError('--position 需要单个回放文件和正整数杆序，不与 --validation 同用。')
    sources, rows, seen, tracks, overlaps, returns = [], [], {}, {}, [], []
    for group, group_paths in [('analysis', paths), ('validation', validation)]:
        for path in group_paths:
            with path.open('rb') as f:
                raw = f.read(LIMIT+1)
            sources.append(dict(sha256=hashlib.sha256(raw).hexdigest(), group=group))
            pairs = read_pairs(raw, allow_banks=True, position=position)
            for index, c in enumerate(pairs, position or 1):
                if c.record_id in seen:
                    overlaps.append(dict(file=len(sources), position=index, original=seen[c.record_id]))
                    continue
                shot = len(rows)+1
                seen[c.record_id] = shot
                track = hashlib.sha256(c.pose.astype('<f8', copy=False).tobytes()).hexdigest()
                row = dict(shot=shot, group=group, file=len(sources), position=index, record_id=c.record_id,
                           same_track_as=tracks.get(track), **measure(c))
                rows.append(row)
                if row['same_track_as'] is None:
                    for tick in c.later_ticks:
                        try:
                            entry = rolling_return(c, tick)
                        except ValueError:
                            entry = None
                        if entry is not None:
                            returns.append(dict(shot=shot, **entry))
                tracks.setdefault(track, shot)

    unique = [r for r in rows if r['same_track_as'] is None]
    if not unique:
        raise ValueError('没有可分析的单红球记录。')
    groups = {'unique':summarize(unique)}
    for name in ('analysis', 'validation'):
        subset = [r for r in unique if r['group'] == name]
        if subset:
            groups[name] = summarize(subset)
    if validation and 'validation' not in groups:
        raise ValueError('验证文件没有新增轨迹。')
    return dict(files=sources, overlaps=overlaps, shots=rows, groups=groups,
                exploratory_rolling_returns=returns, return_ball_order=['cue','red'],
                units='SI except suffixes. Spin uses R*(wy,-wx,wz). Window i -> i+1. '
                      'direct_*_error: mm/s except direct_angle_error in degrees.',
                model=dict(e=E, tangent_speed_scale=E, side_speed_scale=1., roll_factor=ROLL_FACTOR,
                           dirty_percent_hypothesis=DIRTY,
                           step_fraction=ADVANCE, jump_m_s=JUMP, dt_s=DT,
                           slide_m_s2=SLIDE, spin_decay_m_s2=SPIN_DECAY))


def _comparison(groups):
    labels = [('model', '本次公式'), ('old','指数中连同侧旋一起乘 0.95'),
              ('no_side', '忽略侧旋'), ('reversed_side', '反转侧旋符号'),
              ('unscaled', '指数项直接用完整滑速'),
              ('clean', '去除 1.0425 倍率'), ('scaled_normal', '摩擦项改乘 0.975 vₙ'),
              ('no_cap', '取消 1/7 上限'), ('no_friction', '忽略球间摩擦')]
    columns = [('analysis','分析组'), ('validation','验证组'), ('unique','全部去重')]
    html = '<tr><th>单独改变一项</th>'
    html += ''.join(f'<th>{name}</th>' for k, name in columns if k in groups)+'</tr>'
    for model, label in labels:
        html += '<tr><td>'+label+'</td>'
        for key, _ in columns:
            if key in groups:
                value = groups[key]['rms'][model+'_jt_error_mm_s']
                html += f'<td>{value:.4f}</td>'
        html += '</tr>'
    return html


def _direct_html(rows, groups):
    """Keep launch forecasts visibly separate from the 16-pose checks."""
    subset = [r for r in rows if r['direct_tick'] is not None and not r['same_track_as']]
    if not subset:
        return ''
    stats = []
    for key, label in [('analysis', '分析组'), ('validation', '验证组')]:
        if key not in groups or not groups[key]['direct']['shots']:
            continue
        d = groups[key]['direct']
        stats.append(f"""<p><b>{label}</b>　碰撞帧命中 {d['matched']} / {d['shots']}，
        红球和母球速度 RMS 误差分别为 {d['rms']['direct_red_error']:.4f} 和
        {d['rms']['direct_cue_error']:.4f} mm/s，红球方向最大误差 {d['max_angle_deg']:.6f}°。</p>""")
    downward = groups['unique']['direct'].get('red_down')
    if downward:
        stats.append(f"""<p>红球受向下冲量的 {downward['shots']} 杆中，
        把滚转倍率 1.255 给母球时，两球转动表面速度的合并 RMS 误差为
        {downward['weight_cue_mm_s']:.4f} mm/s，给红球时为 {downward['weight_red_mm_s']:.4f} mm/s。
        这里比较的是按落台时间折算的回放转角，折算方法用过本批数据。</p>""")
    parts = []
    for r in sorted(subset, key=lambda row: row['initial_spacing']):
        roll = '—' if r['measured_roll_normal'] is None else f"{r['measured_roll_normal']:+.4f}"
        parts.append(f"""<tr><td>{r['shot']:02d}</td><td>{r['initial_spacing']*100:.2f}</td>
        <td>{r['direct_tick']} / {r['tick']}</td><td>{r['incoming_forward']:+.4f}</td>
        <td>{r['b_side']:+.4f}</td><td>{r['roll_normal']:+.4f}</td><td>{roll}</td>
        <td>{r['direct_red_error']:.4f}</td><td>{r['direct_cue_error']:.4f}</td></tr>""")
    return """<h2>从出杆预测第一次碰球</h2>
    <p>以下预测仅用两球起点、半径及回放头中的初速度和角速度。适用于轻微向上出杆、
    第二毫秒落台且仍在滑动时直接撞红球的样本。按起始球心距排序。</p>"""+''.join(stats)+"""
    <div class="scroller"><table style="min-width:900px"><tr><th>杆号</th><th>距离 cm</th>
    <th>帧 预测 / 实测</th><th>碰前滚转</th><th>碰前侧旋</th><th>转滚估计</th>
    <th>转滚实测</th><th>红球误差</th><th>母球误差</th></tr>"""+''.join(parts)+"""</table></div>
    <p>滚转和侧旋为回放测得的表面速度，单位 m/s。碰前滚转取母球行进方向，负值代表后旋。
    转滚两列取碰撞连心线方向，负值表示回拉。估计值用局部碰撞模型和滑动近似，
    实测值取首个连续滚动区间起点，缺测标为 —。末两列是从出杆预测的碰后平面速度误差，单位 mm/s。</p>"""


def _spin_comparison(rows):
    parts = []
    for r in rows:
        if r['same_track_as'] or abs(r['b_side']) < .001:
            continue
        flip = '反向' if r['no_side_deg']*r['throw_deg'] < 0 else ''
        parts.append(f"""<tr><td>{r['shot']:02d}　{flip}</td><td>{r['vt']:+.4f}</td>
          <td>{r['b_side']:+.4f}</td><td>{r['side_slip']:+.4f}</td>
          <td>{r['no_side_deg']:+.4f}°</td><td>{r['old_deg']:+.4f}°</td>
          <td>{r['predicted_deg']:+.4f}°</td><td>{r['throw_deg']:+.4f}°</td></tr>""")
    if not parts:
        return ''
    return """<h2>侧旋会把偏转方向反过来吗？</h2>
    <p>保留碰撞前状态，只将侧旋设为零即可得到无侧旋列。该列是模型对照。
    “反向”表示此列和回放中的偏转异号。这里只列 |Rω_z| ≥ 0.001 m/s 的不同轨迹，速度单位为 m/s。
    旧式在指数项中把侧旋也乘了 0.95。</p><div class="scroller"><table style="min-width:820px">
    <tr><th>杆号</th><th>切向 vₜ</th><th>侧旋 Rω_z</th><th>两项之和</th><th>无侧旋</th>
    <th>旧式</th><th>新式</th><th>实测</th></tr>"""+''.join(parts)+'</table></div>'


def _shot_html(r):
    tag = '验证' if r['group']=='validation' else '分析'
    if r['same_track_as']:
        tag = f"同 {r['same_track_as']} 杆"
    branch = '1/7 上限' if r['capped'] else '摩擦限制'
    kind = '跳起' if r['jump_observed'] else '贴台'
    pred = '跳起' if r['jump'] else '贴台'
    spin_source = '母球转速变化' if r['red_down'] else '红球自转'
    if r['red_down']:
        pred = '向上受力（后旋试算）'
    launch = ('未使用中杆分解。' if r['drive_scale'] is None else
              f"按中杆假设，仰角 {r['elevation_deg']:.4f}°，速度尺度 {r['drive_scale']:.5f} m/s。")
    start_roll = '—' if r['launch_forward'] is None else f"{r['launch_forward']:+.5f}"
    split = ''
    if r['rotation_fraction'] != 1.:
        split = (f"<br>推测本帧落台后剩余 {100*r['rotation_fraction']:.3f}% 的时间。"
                 "转速反推已按此比例修正，依赖落台模型。原始误差保留在 CSV 中。")
    return f"""<details class="{r['group']}"><summary>
    <b>{r['shot']:02d}　{tag}</b><span>{r['cut_deg']:+.2f}°</span>
    <span>{r['speed']:.3f}</span><span>{branch}</span>
    <span>{r['predicted_deg']:+.5f}°</span><span>{r['throw_deg']:+.5f}°</span>
    <span>{r['red_error_mm_s']:.4f}</span><span>{r['cue_error_mm_s']:.4f}</span></summary>
    <div class="note">文件 {r['file']} 的第 {r['position']} 杆，碰撞记录在第 {r['tick']} 帧。
    先碰库 {r['rail_count']} 次。前四毫秒平均速率 {r['launch_speed']:.4f} m/s。
    {launch}
    <br>第一毫秒滚转 {start_roll} m/s，侧旋 {r['launch_side']:+.5f} m/s。{split}
    <br>法向入速 {r['vn']:.5f} m/s，切向入速 {r['vt']:+.5f} m/s，碰前球底滑速 {r['cloth_slip']:.5f} m/s。
    <br>法向滚转 {r['b_normal']:+.5f} m/s，侧旋 {r['b_side']:+.5f} m/s，
    横向滑速 {r['side_slip']:+.5f} m/s。保持入射速度不变，去掉侧旋预测偏转 {r['no_side_deg']:+.5f}°。
    <br>红球横向速度为 {r['observed_rt']*1000:+.4f} mm/s，从{spin_source}反推的横向冲量除以质量为
    {r['jt_spin']*1000:+.4f} mm/s，碰撞模型给出 {r['jt']*1000:+.4f} mm/s。
    <br>含台呢影响的表观 e 为 {r['e_transfer']:.6f}，事件字段对应的偏转角绝对值为 {r['event_abs_deg']:.5f}°。
    母球预测{pred}，回放{kind}。后续另有 {r['later_contacts']} 次球间接触，均未计入。</div></details>"""


def export(paths, out, validation=(), *, position=None):
    data = collect(paths, validation, position=position)
    out.mkdir(exist_ok=True, parents=True)
    rows, groups = data['shots'], data['groups']
    with (out/'collision.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    (out/'collision.json').write_text(json.dumps(data, indent=2, allow_nan=False), encoding='utf8')
    main = groups.get('validation', groups['unique'])
    title = '验证组' if 'validation' in groups else '全部去重'
    text = (Path(__file__).parent/'templates/collision.html').read_text(encoding='utf8')
    fields = dict(title=title, count=main['shots'], total=len(rows), unique=groups['unique']['shots'],
                  overlap=len(data['overlaps']), e=f"{groups['unique']['e_median']:.6f}",
                  red=f"{main['rms']['red_error_mm_s']:.4f}", cue=f"{main['rms']['cue_error_mm_s']:.4f}",
                  angle=f"{main['maximum']['angle_error_deg']:.6f}",
                  shots=''.join(_shot_html(r) for r in rows), comparison=_comparison(groups),
                  direct=_direct_html(rows, groups), spin=_spin_comparison(rows))
    for name, value in fields.items():
        text = text.replace('{{'+name+'}}', str(value))
    (out/'collision.html').write_text(text, encoding='utf8')
    print(f"{len(rows)} 杆，共 {groups['unique']['shots']} 条不同轨迹。"
          f"{title}红球速度 RMS 误差 {fields['red']} mm/s。")
    print(out/'collision.html')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs='+')
    parser.add_argument('--validation', nargs='+', type=Path, default=[])
    parser.add_argument('--position', type=int, help='只对单个混合回放中的指定杆做单红球分析，从 1 开始')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    try:
        export(args.sources, args.out, args.validation, position=args.position)
    except (OSError, ValueError) as error:
        parser.error(str(error))
