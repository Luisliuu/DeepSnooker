"""Read candidate cue offsets and launch state from saved Snooker training v6 files."""
import argparse
import csv
import hashlib
import json
import math
from pathlib import Path
import struct

import numpy as np

from sp_impact import VERTICAL_GAIN, centre_from_field
from sp_pair import frame_count, frames, read_records
from sp_training import DT, LIMIT, POSE


def _cue_axes(azimuth, elevation):
    """Rows are forward along the cue, left and up in the cue frame."""
    a, e = map(math.radians, (azimuth, elevation))
    ca, sa, ce, se = math.cos(a), math.sin(a), math.cos(e), math.sin(e)
    return np.array([[ce*ca, ce*sa, -se], [-sa, ca, 0.], [se*ca, se*sa, ce]])


def spin_residual_deg(left, up, azimuth, elevation, omega):
    """Compare the spin axis with an impulse along the cue. No fit to spin magnitude."""
    if not math.hypot(left, up) or not math.hypot(*omega):
        return None
    _, lateral, high = _cue_axes(azimuth, elevation)
    torque = up*lateral-left*high
    return math.degrees(math.atan2(math.hypot(*np.cross(torque, omega)), torque @ omega))


def _pose(raw, pos):
    if raw[pos+1]:
        raise ValueError('缺少起杆时的台上球。')
    p = POSE.unpack_from(raw, pos+2)
    if (not all(map(math.isfinite, p)) or max(map(abs, p[:3])) > 2
            or abs(math.hypot(*p[3:])-1) > 1e-5):
        raise ValueError('无效的起杆球位或姿态。')
    return p[:2]


def _shot(raw, k):
    header = struct.unpack_from('<8d', raw, k-328)
    field, left, up, x, y, r, az, el = header
    velocity = struct.unpack_from('<3d', raw, k-256)
    omega = struct.unpack_from('<3d', raw, k-232)
    geometry, = struct.unpack_from('<d', raw, k-200)
    rho = math.hypot(left, up)
    if (not all(map(math.isfinite, (*header, *velocity, *omega, geometry)))
            or not .025 <= r <= .027 or rho > r or abs(el) > 90
            or math.hypot(*velocity) > 100 or math.hypot(*omega) > 10000):
        raise ValueError('击点、球半径、仰角或初始运动字段无效。')
    count = frame_count(raw, k)
    motion = hashlib.sha256()
    layout = hashlib.sha256(struct.pack('<d', r))
    state = [b'']*22
    events = 0
    for tick, _, codes, slots, end in frames(raw, k, count):
        # Expand held slots. Keep event timing and type, omit opaque event metadata.
        for index, pos in enumerate(slots):
            if pos is not None:
                state[index] = raw[pos+1:pos+46]
        events += len(codes)
        motion.update(struct.pack(f'<B{len(codes)}I', len(codes), *codes))
        motion.update(b''.join(state))
        if tick == 0:
            cue = _pose(raw, slots[0])
            if math.dist(cue, (x, y)) > 1e-6:
                raise ValueError('回放头与首帧母球位置不一致。')
            active = sum(raw[pos+1] == 0 for pos in slots)
            for index, ball in enumerate(state):
                if not ball[0]:
                    layout.update(bytes([index])+ball[1:9])
            red = (None, None) if raw[slots[1]+1] else _pose(raw, slots[1])
        elif tick == 1:
            next_cue = cue if slots[0] is None else _pose(raw, slots[0])
            tick_speed = math.dist(next_cue, cue)/DT
    centre = centre_from_field(field, el, (left, up))
    speed = math.hypot(*velocity[:2])
    row = dict(
        left_mm=left*1000, up_mm=up*1000, left_R=left/r, up_R=up/r, offset_R=rho/r,
        speed_xy_m_s=speed, speed_xyz_m_s=math.hypot(*velocity),
        first_interval_xy_m_s=tick_speed, azimuth_deg=az, elevation_deg=el,
        vx_m_s=velocity[0], vy_m_s=velocity[1], vz_m_s=velocity[2],
        wx_rad_s=omega[0], wy_rad_s=omega[1], wz_rad_s=omega[2],
        spin_residual_deg=spin_residual_deg(left, up, az, el, omega),
        field_minus_328=field, field_minus_200=geometry,
        centre_xy_m_s=centre.xy if centre else None,
        centre_vz_m_s=centre.vz if centre else None,
        centre_first_xy_m_s=centre.first[0] if centre else None,
        centre_xy_error_mm_s=1000*(speed-centre.xy) if centre else None,
        centre_vz_error_mm_s=1000*(velocity[2]-centre.vz) if centre else None,
        centre_first_error_mm_s=1000*(tick_speed-centre.first[0]) if centre else None,
        radius_m=r, cue_x_m=x, cue_y_m=y, red1_x_m=red[0], red1_y_m=red[1],
        layout_id=layout.hexdigest(), motion_id=motion.hexdigest(), events=events,
        active_balls=active, frames=count, record_id=hashlib.sha256(raw[k:end]).hexdigest())
    return row, end


def read_inputs(raw):
    """Return every shot in order, including misses. Reject partial files as a unit."""
    return [dict(position=i, **row) for i, row in
            enumerate(read_records(raw, _shot, header_bytes=328), 1)]


def _read(path):
    with Path(path).open('rb') as stream:
        return stream.read(LIMIT+1)


def load_inputs(path):
    """Read a single local replay. Positions start at 1 within each replay."""
    return read_inputs(_read(path))


def _pair_layout(row):
    if row['active_balls'] != 2 or row['red1_x_m'] is None:
        raise ValueError('单红球预测需要台上只有母球和第一颗红球。')
    return dict(cue=(row['cue_x_m'], row['cue_y_m']),
                red=(row['red1_x_m'], row['red1_y_m']), radius=row['radius_m'])


def launch_state(row):
    """Keyword arguments for sp_impact.direct_slide, using only the initial state."""
    return dict(**_pair_layout(row),
                velocity=tuple(row[f'v{k}_m_s'] for k in 'xyz'),
                angular=tuple(row[f'w{k}_rad_s'] for k in 'xyz'))


def scale_launch(reference, drive):
    """Predict launch vectors if only the v6 drive changes, with identical cue and aim.

    Local check for small offsets only. No propagation, table response or layout assumed.
    """
    source = reference['field_minus_328']
    if not (math.isfinite(source) and math.isfinite(drive) and source > 0 and drive > 0
            and 0 <= reference['offset_R'] <= .1 and 0 <= reference['elevation_deg'] < 10):
        raise ValueError('仅用于正力度、小仰角、偏移不超过 0.1 R 的同一击点。')
    scale = drive/source
    v = tuple(scale*reference[f'v{k}_m_s'] for k in 'xyz')
    w = tuple(scale*reference[f'w{k}_rad_s'] for k in 'xyz')
    if not (math.hypot(*v) <= 100 and math.hypot(*w) <= 10000):
        raise ValueError('预测初始运动超出回放读取范围。')
    return dict(velocity=v, angular=w)


def transfer_launch(reference, target):
    """Exploratory same-tip, same-drive prediction using only reference velocities.

    Assume the same cue and table. The target provides only the setup. Checked
    on one change of aim and elevation at one left/draw offset.
    """
    if (not all(reference[k] == target[k] for k in ('radius_m', 'left_mm', 'up_mm', 'field_minus_328'))
            or not reference['field_minus_328'] > 0
            or not all(0 <= r['elevation_deg'] < 10 for r in (reference, target))):
        raise ValueError('需要相同的球半径、击点和正的力度字段，并保持小仰角。')
    source = _cue_axes(reference['azimuth_deg'], reference['elevation_deg'])
    dest = _cue_axes(target['azimuth_deg'], target['elevation_deg'])
    rotation = dest.T @ source
    factor = np.array([1., 1., VERTICAL_GAIN])
    v = np.array([reference[f'v{k}_m_s'] for k in 'xyz'])
    w = np.array([reference[f'w{k}_rad_s'] for k in 'xyz'])
    return dict(**_pair_layout(target), velocity=tuple((rotation @ (v/factor))*factor),
                angular=tuple(rotation @ w))


def collect(sources):
    files, rows, seen, motions = [], [], {}, {}
    for source in map(Path, sources):
        paths = sorted(source.glob('*.rpy')) if source.is_dir() else [source]
        if not paths:
            raise ValueError(f'{source.name} 中没有 .rpy 文件。')
        for path in paths:
            raw = _read(path)
            try:
                entries = read_inputs(raw)
            except ValueError as error:
                raise ValueError(f'{path.name} 解析失败。{error}') from error
            files.append(dict(file=len(files)+1, name=path.name, sha256=hashlib.sha256(raw).hexdigest()))
            for entry in entries:
                record = entry['record_id']
                number = len(rows)+1
                motion = entry['motion_id']
                rows.append(dict(row=number, file=len(files), same_record_as=seen.get(record),
                                 same_motion_as=motions.get(motion), **entry))
                seen.setdefault(record, number)
                motions.setdefault(motion, number)
    if not rows:
        raise ValueError('未指定回放。')
    return dict(files=files, records=len(rows), distinct_records=len(seen),
                distinct_motions=len(motions), shots=rows,
                format='Snooker training v6', interval_s=DT,
                interpretation='Centre predictions use the raw -328 field, not gauge percent. '
                               'Errors are observed minus predicted. Input method requires a label.')


def stroke_series(rows):
    """Compare a series in acquisition order, without inferring which control was used."""
    first = rows[0]

    def spread(key):
        values = [r[key] for r in rows]
        return max(values)-min(values)

    def distance(r, a, b):
        return math.hypot(r[a]-first[a], r[b]-first[b])

    def rising(key):
        return all(b[key] > a[key] for a, b in zip(rows, rows[1:])) if len(rows) > 1 else None

    deflection = [math.remainder(math.degrees(math.atan2(r['vy_m_s'], r['vx_m_s']))
                                 -r['azimuth_deg'], 360) if r['speed_xy_m_s'] else None
                  for r in rows]
    layout_keys = ('layout_id', 'active_balls', 'cue_x_m', 'cue_y_m', 'red1_x_m', 'red1_y_m', 'radius_m')
    same_layout = all(all(r[k] == first[k] for k in layout_keys) for r in rows)
    return dict(rows=[r['row'] for r in rows], speeds_xy_m_s=[r['speed_xy_m_s'] for r in rows],
                raw_328=[r['field_minus_328'] for r in rows], deflection_deg=deflection,
                speed_increasing=rising('speed_xy_m_s'), raw_328_increasing=rising('field_minus_328'),
                raw_328_span=spread('field_minus_328'), speed_span_m_s=spread('speed_xy_m_s'),
                same_initial_xy_layout=same_layout,
                max_tip_drift_mm=max(distance(r, 'left_mm', 'up_mm') for r in rows),
                max_azimuth_drift_deg=max(abs(math.remainder(r['azimuth_deg']-first['azimuth_deg'], 360))
                                          for r in rows),
                elevation_span_deg=spread('elevation_deg'))


def export(sources, out, *, stroke=None, last=None):
    if last is not None and (len(sources) != 1 or Path(sources[0]).is_dir() or last < 1):
        raise ValueError('--last 需要单个回放文件和正整数杆数。')
    if stroke not in (None, 'mouse', 'space'):
        raise ValueError('出杆方式仅支持 mouse 或 space。')
    data = collect(sources)
    if last is not None and last > len(data['shots']):
        raise ValueError('回放中的杆数少于 --last，无法确定该组范围。')
    selected = data['shots'][-last:] if last is not None else data['shots']
    for row in data['shots']:
        row['reported_stroke'] = None
    if stroke or last is not None:
        for row in selected:
            row['reported_stroke'] = stroke
        unique = {}
        for row in selected:
            unique.setdefault(row['record_id'], row)
        series = data['series'] = stroke_series(list(unique.values()))
        print('所选出杆按帧段去重后的平面初速 (m/s)', [round(s, 6) for s in series['speeds_xy_m_s']])
        print('对应的 -328 原始值', series['raw_328'])
        print(f"相对首杆最大击点偏移 {series['max_tip_drift_mm']:.5f} mm，"
              f"最大方位差 {series['max_azimuth_drift_deg']:.5f}°，仰角极差 {series['elevation_span_deg']:.5f}°。")
    payload = json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False)
    out.mkdir(parents=True, exist_ok=True)
    (out/'inputs.json').write_text(payload, encoding='utf8')
    with (out/'inputs.csv').open('w', encoding='utf-8-sig', newline='') as stream:
        writer = csv.DictWriter(stream, fieldnames=list(data['shots'][0]))
        writer.writeheader()
        writer.writerows(data['shots'])
    print(f"{len(data['files'])} 份回放，{data['records']} 条记录，按帧段去重后 {data['distinct_records']} 条。")
    centres = [r for r in data['shots'] if r['centre_xy_m_s'] is not None and not r['same_record_as']]
    if centres:
        error = max(abs(r['centre_first_error_mm_s']) for r in centres)
        print(f"中杆 {len(centres)} 条，-328 字段 {len(set(r['field_minus_328'] for r in centres))} 个值，"
              f"首帧区间平面速度最大绝对误差 {error:.5f} mm/s。")
    print('击点为候选偏移，力度条刻度尚未标定。', out/'inputs.csv')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path, nargs='+')
    parser.add_argument('--stroke', choices=['mouse', 'space'], help='实际出杆方式，按操作者记录填写')
    parser.add_argument('--last', type=int, help='只标注和比较单个文件的最后 N 杆，保留之前的原始行')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    try:
        export(args.sources, args.out, stroke=args.stroke, last=args.last)
    except (OSError, ValueError) as error:
        parser.error(str(error))
