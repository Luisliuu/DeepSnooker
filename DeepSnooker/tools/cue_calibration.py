"""Offline calibration of cue offsets, squirt and signed side spin. No game writes."""
import argparse
from collections import Counter
import csv
from dataclasses import dataclass
from datetime import datetime
import json
import math
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
from deepsnooker.physics.cue import ENDMASS, RADIUS, ROOM_TIP_MM, MAX_ELEVATION, cue_impact

R_MM = 1000 * RADIUS
FIELDS = ('来源', '球杆编号', '批次', '分组', '杆号', '计划左塞mm', '计划球速m_s',
          '杆轴左mm', '杆轴高mm', '皮头曲率半径mm', '接触左mm', '接触高mm',
          '实际仰角deg', '初始水平球速m_s', '初始左偏角deg', '初始侧旋rad_s', '备注')


def write_csv(path, rows, fields):
    with path.open('x', newline='', encoding='utf-8-sig') as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        writer.writerows(rows)


def number(row, name):
    value = float(row[name])
    if not math.isfinite(value):
        raise ValueError(f'{name} 须为有限数')
    return value


def pair(row, prefix):
    names = (prefix+'左mm', prefix+'高mm')
    if not any(row[k] for k in names):
        return None
    if not all(row[k] for k in names):
        raise ValueError(f'请同时填写{prefix}的左右与高低读数')
    return tuple(number(row, k) for k in names)


@dataclass(frozen=True)
class Shot:
    key: str
    batch: str
    split: str
    axis: tuple | None
    projected: tuple | None
    measured: tuple | None
    elevation: float
    speed: float
    angle: float
    spin: float

    @property
    def contact(self):
        return self.measured if self.measured is not None else self.projected

    @classmethod
    def parse(cls, row):
        axis, measured = pair(row, '杆轴'), pair(row, '接触')
        projected = None
        if row['皮头曲率半径mm']:
            r = number(row, '皮头曲率半径mm')
            if r <= 0:
                raise ValueError('皮头曲率半径必须大于零')
            if axis is not None:
                projected = tuple(a * R_MM / (R_MM + r) for a in axis)
        if measured is None and projected is None:
            raise ValueError('缺少接触点，请实测或提供杆轴偏移与皮头曲率半径')
        if math.hypot(*(measured if measured is not None else projected)) > ROOM_TIP_MM:
            raise ValueError('接触点超出引擎范围')
        if row['分组'] not in ('fit', 'check') or not row['批次'] or not row['杆号']:
            raise ValueError('请填写批次、分组 fit/check 和杆号')
        shot = cls(row['杆号'], row['批次'], row['分组'], axis, projected, measured,
                   number(row, '实际仰角deg'), number(row, '初始水平球速m_s'),
                   number(row, '初始左偏角deg'), number(row, '初始侧旋rad_s'))
        if not (0 <= shot.elevation <= MAX_ELEVATION and shot.speed > 0 and abs(shot.angle) < 90):
            raise ValueError('请核对仰角、初始水平球速和带符号的前向偏角')
        return shot


def read_csv(path):
    shots, keys, batches = [], set(), {}
    identity = None
    with path.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or Counter(reader.fieldnames) != Counter(FIELDS):
            raise ValueError('请使用联合标定表，旧表的远端横移和侧旋绝对值无法替代初始带符号观测')
        for i, row in enumerate(reader, 2):
            try:
                if None in row or None in row.values():
                    raise ValueError('列数不匹配')
                row = {k: v.strip() for k, v in row.items()}
                if row['来源'] not in ('实台', '合成') or not row['球杆编号']:
                    raise ValueError('请填来源（实台或合成）及球杆编号')
                current = (row['来源'], row['球杆编号'])
                if identity is not None and current != identity:
                    raise ValueError('每份数据只允许一种来源和一支球杆')
                identity = current
                s = Shot.parse(row)
                if s.key in keys:
                    raise ValueError('杆号重复')
                if batches.setdefault(s.batch, s.split) != s.split:
                    raise ValueError('同一批次不能同时用于拟合和复核')
                keys.add(s.key)
                shots.append(s)
            except ValueError as exc:
                raise ValueError(f'第 {i} 行，{exc}') from exc
    for split in ('fit', 'check'):
        sides = [s.contact[0] for s in shots if s.split == split]
        if not sides or not min(sides) < 0 < max(sides):
            raise ValueError(f'{split} 组需要左右两侧的实测或换算打点')
    return identity, shots


def response(offset, elevation, speed, eta):
    """Match initial planar ball speed. Both speed and spin are linear in drive."""
    v, hit = cue_impact(1., *offset, 90., elevation, extended_tip=True, endmass_fraction=eta)
    ratio = speed / math.hypot(*v['velocity'][:2])
    return hit['deflection_deg'], hit['side_rad_s'] * ratio


def predict(shots, eta, axis_scale=None):
    return np.array([response(s.contact if axis_scale is None else
                              tuple(axis_scale*a for a in s.axis), s.elevation, s.speed, eta)
                     for s in shots])


def calibrate_offsets(shots):
    """Estimate a shared scale only from paired geometry, never from ball motion."""
    paired = [s for s in shots if s.measured is not None and s.axis is not None]
    train = [s for s in paired if s.split == 'fit']
    denom = sum(x*x + y*y for x, y in (s.axis for s in train))
    if not denom:
        return None
    if not math.isfinite(denom):
        raise ValueError('杆轴偏移过大，请核对读数与单位')
    scale = sum(a*b for s in train for a, b in zip(s.axis, s.measured)) / denom
    result = dict(axis_to_contact_scale=scale)
    for split in ('fit', 'check'):
        sample = [s for s in paired if s.split == split]
        if sample:
            errors = [math.dist(s.measured, [scale*a for a in s.axis]) for s in sample]
            result[split] = dict(n=len(sample), contact_rmse_mm=math.hypot(*errors)/math.sqrt(len(errors)))
    return result


def fit(shots, scales):
    # For each eta, side-spin gain has a closed form least-squares solution.
    # Only one degree of freedom remains for bounded scalar minimization.
    train = [s for s in shots if s.split == 'fit']
    observed = np.array([(s.angle, s.spin) for s in train])

    def objective(eta):
        y = predict(train, eta)
        side = y[:, 1]
        norm = side @ side
        if not math.isfinite(norm) or norm <= 0:
            raise ValueError('侧旋信号不足或超出数值范围，无法估计倍率')
        gain = max(0., float((side @ observed[:, 1]) / norm))
        y[:, 1] *= gain
        loss = float(np.sum(((y - observed) / scales)**2))
        if not math.isfinite(loss):
            raise ValueError('误差超出数值范围，请核对读数和误差尺度')
        return loss, eta, gain

    # Search the engine's allowed interval. Keep both boundary solutions.
    lo, hi = 0., 1.
    for _ in range(50):
        a, b = lo + (hi-lo)/3, hi - (hi-lo)/3
        if objective(a)[0] < objective(b)[0]:
            hi = b
        else:
            lo = a
    best = min(objective(e) for e in (0., (lo+hi)/2, 1., ENDMASS['standard']))
    return objective(ENDMASS['standard'])[2], best[1], best[2]


def analyze(shots, angle_scale=.1, spin_scale=1.):
    scales = (angle_scale, spin_scale)
    if not all(math.isfinite(s) and s > 0 for s in scales):
        raise ValueError('两个误差尺度必须为有限正数')
    fixed_gain, eta, gain = fit(shots, scales)
    standard = ENDMASS['standard']
    models = {'standard': (standard, 1., None), 'spin_only': (standard, fixed_gain, None),
              'joint': (eta, gain, None)}
    if all(s.axis is not None and math.hypot(*s.axis) <= ROOM_TIP_MM for s in shots):
        models['axis_direct'] = (standard, 1., 1.)
    geometry = calibrate_offsets(shots)
    if geometry:
        k = geometry['axis_to_contact_scale']
        if k > 0 and all(s.axis is not None and k*math.hypot(*s.axis) <= ROOM_TIP_MM for s in shots):
            models['joint_from_axis'] = (eta, gain, k)
    report = dict(angle_scale_deg=angle_scale, spin_scale_rad_s=spin_scale,
                  engine_radius_mm=R_MM, measured_contacts=sum(s.measured is not None for s in shots),
                  total=len(shots), geometry=geometry, warnings=[], models={})
    if eta in (0., 1.) or gain == 0 or fixed_gain == 0:
        report['warnings'].append('拟合触及边界，请核对符号、量纲和模型适用范围')
    if any(s.measured is None for s in shots):
        report['warnings'].append('含球形皮头估算打点，参数依赖曲率和球径假设')
    if 'axis_direct' not in models:
        report['warnings'].append('杆轴读数缺失或超出引擎范围，未做杆轴直传对照')
    if geometry and not 0 < geometry['axis_to_contact_scale'] <= 1:
        report['warnings'].append('杆轴到接触点的比例不符合球形皮头近似，请核对坐标与读数')
    if any(s.spin * s.contact[0] > 0 for s in shots):
        report['warnings'].append('含侧旋与打点同号的记录，请核对旋向和接近中杆时的读数误差')
    obs = np.array([(s.angle, s.spin) for s in shots])
    rows = []
    for name, (fraction, factor, axis_scale) in models.items():
        pred = predict(shots, fraction, axis_scale)
        pred[:, 1] *= factor
        err = pred - obs
        summary = dict(endmass_fraction=fraction, side_spin_gain=factor, axis_scale=axis_scale)
        for split in ('fit', 'check'):
            e = err[[s.split == split for s in shots]]
            summary[split] = dict(n=len(e), angle_mae_deg=float(np.abs(e[:, 0]).mean()),
                                  spin_mae_rad_s=float(np.abs(e[:, 1]).mean()),
                                  normalized_rmse=float(np.sqrt(np.mean((e / scales)**2))))
        report['models'][name] = summary
        for s, (angle, spin), (da, dw) in zip(shots, pred, err):
            used = s.contact if axis_scale is None else tuple(axis_scale*a for a in s.axis)
            rows.append(dict(杆号=s.key, 批次=s.batch, 分组=s.split, 对照=name,
                             输入左mm=used[0], 输入高mm=used[1], 实际仰角deg=s.elevation, 初始水平球速m_s=s.speed,
                             接触点来源='表中给定' if s.measured else '球形估算',
                             接触左mm=s.contact[0], 接触高mm=s.contact[1],
                             几何估算左mm=s.projected[0] if s.projected else None,
                             几何估算高mm=s.projected[1] if s.projected else None,
                             记录左偏角deg=s.angle, 预测左偏角deg=angle, 角差deg=da,
                             记录侧旋rad_s=s.spin, 预测侧旋rad_s=spin, 侧旋差rad_s=dw))
    return report, rows


def plan(demo=False):
    n = 0
    for batch, split in [('A', 'fit'), ('B', 'check')]:
        for speed in (1.8, 3.):
            for repeat in range(2):
                for x in (0, 3, -3, 6, -6, 9, -9):
                    n += 1
                    row = dict(批次=batch, 分组=split, 杆号=n, 计划左塞mm=x, 计划球速m_s=speed)
                    if demo:
                        # Synthetic observations with deliberate, reproducible perturbations.
                        el = 2. + repeat
                        angle, side = response((x, 0.), el, speed, .052)
                        row.update(来源='合成', 球杆编号='demo', 杆轴左mm=x*(R_MM+10)/R_MM,
                                   杆轴高mm=0, 皮头曲率半径mm=10, 接触左mm=x, 接触高mm=0,
                                   实际仰角deg=el, 初始水平球速m_s=speed,
                                   初始左偏角deg=angle+.01*math.sin(n),
                                   初始侧旋rad_s=side*1.2+.1*math.cos(n))
                    yield row


def main():
    parser = argparse.ArgumentParser(description='离线标定打点、侧旋和挤压角。结果不会写入游戏。')
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument('--template', type=Path, help='创建空白 UTF-8 记录表')
    action.add_argument('--input', type=Path, help='分析一支球杆的 CSV')
    action.add_argument('--demo', action='store_true', help='使用明确标记的合成数据验证流程')
    parser.add_argument('--angle-scale', type=float, default=.1, help='角度误差尺度，单位 °')
    parser.add_argument('--spin-scale', type=float, default=1., help='侧旋误差尺度，单位 rad/s')
    args = parser.parse_args()
    try:
        if args.template:
            write_csv(args.template, plan(), FIELDS)
            print(args.template)
            return
        folder = ROOT / 'runs' / datetime.now().strftime('%Y%m%d_%H%M%S_%f_cue_calibration')
        folder.mkdir(parents=True)
        print(folder, flush=True)
        path = args.input
        if args.demo:
            path = folder / 'synthetic.csv'
            write_csv(path, plan(demo=True), FIELDS)
        (source, cue), shots = read_csv(path)
        report, rows = analyze(shots, args.angle_scale, args.spin_scale)
        report.update(source=source, cue_id=cue)
        with (folder / 'summary.json').open('x', encoding='utf8') as f:
            json.dump(report, f, indent=2, ensure_ascii=False, allow_nan=False)
        write_csv(folder / 'residuals.csv', (dict(来源=source, 球杆编号=cue, **r) for r in rows),
                  ['来源', '球杆编号', *rows[0]])
        print(f'{source}数据，球杆 {cue}，{len(shots)} 杆。参数仅供离线对照。')
        if report['geometry']:
            print(f"杆轴偏移到接触点偏移的拟合比例 {report['geometry']['axis_to_contact_scale']:.5f}")
        for warning in report['warnings']:
            print(warning)
        for name, data in report['models'].items():
            check = data['check']
            print(f"{name:12} η={data['endmass_fraction']:.3%}  侧旋倍率={data['side_spin_gain']:.4f}"
                  f"  复核平均绝对误差 {check['angle_mae_deg']:.4f}° / {check['spin_mae_rad_s']:.4f} rad/s")
    except (ValueError, OSError, csv.Error) as exc:
        parser.error(str(exc))


if __name__ == '__main__':
    main()
