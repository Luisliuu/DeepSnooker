"""Review one Line break from ordered v6 local replay windows, without sending inputs."""
import argparse
import hashlib
import math
from dataclasses import dataclass
from pathlib import Path
import struct

import numpy as np

from sp_engine import propagate
from sp_pair import EVENT, frame_count, frames
from sp_training import LIMIT, POSE, SLOTS

PREFIX = b'\x09\0\0\0version:6\x10\0\0\0Snooker Drills 1'
RADIUS = struct.pack('<d', .02619375)
COLORS = '黄绿棕蓝粉黑'


@dataclass
class Stroke:
    digest: str
    fields: tuple
    start: np.ndarray
    end: np.ndarray
    active: tuple
    hit: int
    potted: tuple
    rails: list


def read_drill(raw):
    """The Line metadata preceding the 22 slots varies with the shot."""
    if len(raw) > LIMIT or not raw.startswith(PREFIX):
        raise ValueError('需要 Snooker Drills 1 v6 回放，最大 16 MiB。')
    offset = len(PREFIX)
    try:
        while offset < len(raw):
            radius = raw.find(RADIUS, offset+40, offset+65536)
            if radius < 0 or (offset != len(PREFIX) and radius != offset+56):
                raise ValueError('未识别的挑战回放分界。')
            fields = struct.unpack_from('<15d', raw, radius-40)
            k = raw.find(SLOTS, radius+80, radius+4096)
            while k >= 0 and raw[k+10:k+14] == bytes(4):
                k = raw.find(SLOTS, k+10, radius+4096)
            if k < 0 or not np.isfinite(fields).all():
                raise ValueError('出杆数据或球位头异常。')
            pos = np.empty((22, 2))
            out = np.zeros(22, dtype=bool)
            rails, pots = [], []
            hit = 0
            for i, event, codes, slots, offset in frames(raw, k, frame_count(raw, k)):
                for j, slot in enumerate(slots):
                    if slot is not None:
                        out[j] = raw[slot+1]
                        pos[j] = POSE.unpack_from(raw, slot+2)[:2]
                if i == 0:
                    start = pos.copy()
                    active = tuple(j for j in range(22) if not out[j])
                    if 0 not in active or not np.allclose(start[0], fields[3:5], atol=1e-6, rtol=0):
                        raise ValueError('母球起点不符。')
                for index, code in enumerate(codes):
                    a, b = struct.unpack_from('<2i', raw, event+index*EVENT+16)
                    if code == 0 and not hit and 0 in (a, b):
                        hit = b if not a else a
                    if code == 1:
                        rails.append((i, a, b))
                    if code == 2:
                        pots.append(a)
            if not np.isfinite([start, pos]).all() or hit not in active or hit == 0:
                raise ValueError('需要有首碰的有效出杆。')
            if set(pots) != {j for j in active if out[j]}:
                raise ValueError('落袋事件与末帧状态不一致。')
            yield Stroke(hashlib.sha256(raw[k:offset]).hexdigest(), fields, start, pos,
                         active, hit, tuple(pots), rails)
    except (IndexError, struct.error) as error:
        raise ValueError('回放数据不完整。') from error


def review(shots):
    """Only the alternating, single-pot red/color phase, starting from a full table."""
    score = 0
    last = None
    active = set(range(22))
    for i, shot in enumerate(shots, 1):
        if set(shot.active) != active:
            raise ValueError('台上球数或编号不连续。')
        if last is not None:
            keep = sorted(active.difference(last.potted))
            if not last.potted or not np.allclose(last.end[keep], shot.start[keep], rtol=0, atol=1e-6):
                raise ValueError('球位不连续或混入下一次挑战。')
        hit = shot.hit
        if (hit <= 15) != (i % 2 == 1) or shot.potted not in ((), (hit,)):
            raise ValueError('仅支持红彩交替、单球进袋或末杆未进。')
        if shot.potted:
            score += 1 if hit <= 15 else hit-14
            if hit <= 15:
                active.remove(hit)
        # Do not use post-shot positions, contacts or the identity of the target for prediction.
        ids = sorted(set(shot.active) - {0})
        f = shot.fields
        result = propagate(shot.start[0], f[9:12], f[12:15], targets=shot.start[ids],
                           weave=True, duration_ms=18000, endpoint=True)
        if result.stop != 'rest':
            raise ValueError(f'第 {i} 杆模型未能算至静止，{result.stop}。')
        labels = ['cue', 'red'] + [f'ball_{j}' for j in range(2, len(ids)+1)]
        by_name = dict(zip(labels, [0]+ids))
        predicted = tuple(by_name[p['ball']] for p in result.pots)
        error = np.linalg.norm(result.final[0, :2]-shot.end[0])*1000
        yield dict(shot=i, target=f'红{hit}' if hit <= 15 else COLORS[hit-16],
                   potted=bool(shot.potted), score=score, azimuth_deg=round(f[6], 4),
                   speed_xy_m_s=round(math.hypot(*f[9:11]), 4), elevation_deg=round(f[7], 4),
                   up_mm=round(f[2]*1000, 3), same_pots=predicted == shot.potted,
                   cue_error_mm=round(float(error), 3))
        last = shot


def combine(paths):
    # Only collapse an identical suffix/prefix at a window boundary.
    tail = []
    for path in paths:
        with path.open('rb') as stream:
            raw = stream.read(LIMIT+1)
        window = list(read_drill(raw))
        ids = [shot.digest for shot in window]
        overlap = min(len(tail), len(ids))
        while overlap and tail[-overlap:] != ids[:overlap]:
            overlap -= 1
        yield from window[overlap:]
        tail = ids


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    args = parser.parse_args()
    try:
        rows = list(review(combine(args.files)))
        if not rows:
            raise ValueError('无出杆记录。')
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print('杆序  目标  结果  累计  方位°     初速 m/s  仰角°    上偏 mm  落袋一致  白球误差 mm')
    for r in rows:
        outcome = '进' if r['potted'] else '失'
        same = '是' if r['same_pots'] else '否'
        print(f"{r['shot']:>3}   {r['target']:<3}   {outcome}   {r['score']:>3}  "
              f"{r['azimuth_deg']:>8.4f}   {r['speed_xy_m_s']:>6.4f}    "
              f"{r['elevation_deg']:>6.3f}   {r['up_mm']:>6.3f}     {same}       {r['cue_error_mm']:>6.2f}")
    median = np.median([r['cue_error_mm'] for r in rows])
    print(f"单杆 {rows[-1]['score']} 分，进球 {sum(r['potted'] for r in rows)} 个。"
          f"回放初态复算落袋一致 {sum(r['same_pots'] for r in rows)}/{len(rows)}，"
          f"母球停点误差中位数 {median:.2f} mm。")


if __name__ == '__main__':
    main()
