"""Frame layout for v6 practice exports and a stricter first-red contact reader."""
from dataclasses import dataclass
import hashlib
import math
import struct

import numpy as np

from sp_training import LIMIT, POSE, PREFIX, SLOTS

FRAME = struct.Struct('<I28xI')
EVENT = 112


@dataclass
class Contact:
    pose: np.ndarray
    tick: int
    radius: float
    angle: float
    hits: int
    record_id: str
    rail_ticks: tuple = ()
    later_ticks: tuple = ()
    elevation_field: float = 0.
    launch_field: tuple = (0., 0., 0.)
    angular_field: tuple = (0., 0., 0.)
    free_end: int = 0  # first unrelated event or next contact, exclusive
    azimuth_field: float = 0.
    drive_field: float = 0.
    tip_fields_m: tuple = (0., 0.)


def frame_count(raw, k, minimum=2):
    count, = struct.unpack_from('<I', raw, k+10)
    if not minimum <= count <= min(90000, (len(raw)-k-14)//58):
        raise ValueError('帧数异常。')
    return count


def frames(raw, k, count):
    """Yield tick, event payload start, codes, 22 slot offsets (None if held), end."""
    offset = k+14
    for i in range(count):
        tick, c = FRAME.unpack_from(raw, offset)
        offset += FRAME.size
        if tick != i or c > 16 or offset+c*EVENT+22 > len(raw):
            raise ValueError('帧号或事件数量异常。')
        codes = [struct.unpack_from('<I', raw, offset+8+j*EVENT)[0] for j in range(c)]
        if i == 0 and codes != [26]:
            raise ValueError('起杆事件不符。')
        event_start = offset
        offset += EVENT*c
        slots = [None]*22
        for slot in range(22):
            if raw[offset] == 1 and i:
                offset += 1
                continue
            if raw[offset] != 0 or offset+46 > len(raw) or raw[offset+1] > 1:
                raise ValueError('未识别的球位记录。')
            slots[slot] = offset
            offset += 46
        yield i, event_start, codes, slots, offset


def _shot(raw, k, *, allow_banks=False):
    drive, left, up = struct.unpack_from('<3d', raw, k-328)
    x, y, r = struct.unpack_from('<3d', raw, k-304)
    if not .025 <= r <= .027:
        raise ValueError('球半径异常。')
    count = frame_count(raw, k, minimum=18)
    pose = np.empty((count, 2, 7))
    hits = []
    rails = []
    first_other = count
    for i, offset, codes, slots, end in frames(raw, k, count):
        if i and codes == [0, 37]:
            # Two records describe one impact. The second includes a candidate unsigned angle.
            pair = [struct.unpack_from('<2i', raw, offset+j*EVENT+16) for j in (0, 1)]
            if pair[0] != pair[1] or set(pair[0]) != {0, 1}:
                raise ValueError('碰撞双方不符。')
            angle, = struct.unpack_from('<d', raw, offset+EVENT+56)
            if not 0 <= angle <= math.pi/2:
                raise ValueError('角度字段异常。')
            hits.append((i, angle))
        elif allow_banks and not hits and codes == [1]:
            rails.append(i)
        elif i and codes:
            first_other = min(i, first_other)
            if not set(codes) <= {1, 2, 27}:
                raise ValueError('不支持此事件布局。')
        for slot, pos in enumerate(slots):
            if pos is None:
                if slot < 2:
                    pose[i, slot] = pose[i-1, slot]
                continue
            parked = raw[pos+1]
            if slot >= 2 and not parked:
                raise ValueError('请在只留母球后从栏上拖回第一颗红球。')
            if slot < 2:
                if parked and (not hits or i <= hits[0][0]+1):
                    raise ValueError('首次碰撞附近缺球。')
                pose[i, slot] = POSE.unpack_from(raw, pos+2)
    if not hits:
        raise ValueError('缺少球球碰撞记录。')
    i, angle = hits[0]
    free_end = min(first_other, count, *(h[0] for h in hits[1:]))
    if i < 16 or (rails and rails[-1] >= i-16) or free_end <= i+1:
        raise ValueError('碰撞附近有其他事件或有效帧不足。')
    track = pose[:i+2]
    if (not np.isfinite(track).all()
            or not np.allclose(track[0, 0, :2], [x, y], atol=1e-6, rtol=0)
            or np.max(abs(track[:, :, :3])) > 2
            or np.max(abs(track[:i, 1]-track[0, 1])) > 1e-8
            or np.max(abs(np.linalg.norm(track[:, :, 3:], axis=2)-1)) > 1e-5
            or np.max(np.linalg.norm(np.diff(track[:, :, :3], axis=0), axis=2)) > .025):
        raise ValueError('球位、初始状态或旋转不符。')
    record_id = hashlib.sha256(raw[k:end]).hexdigest()
    return Contact(pose, i, r, angle, len(hits), record_id, tuple(rails),
                   tuple(h[0] for h in hits[1:]), struct.unpack_from('<d', raw, k-272)[0],
                   struct.unpack_from('<3d', raw, k-256),
                   struct.unpack_from('<3d', raw, k-232), free_end,
                   struct.unpack_from('<d', raw, k-280)[0], drive, (left, up)), end


def read_records(raw, parse_shot, *, header_bytes, **options):
    """Locate the first header and require exact boundaries for subsequent shots."""
    if len(raw) > LIMIT or not raw.startswith(PREFIX):
        raise ValueError('需要 Snooker training v6 文件，最大 16 MiB。')
    k = raw.find(SLOTS, len(PREFIX), 65536)
    if k < header_bytes:
        raise ValueError('缺少球位头。')
    try:
        while True:
            record, offset = parse_shot(raw, k, **options)
            yield record
            if offset == len(raw):
                return
            k = offset+344
            if not raw.startswith(SLOTS, k):
                raise ValueError('多杆分界或尾部数据不符。')
    except (IndexError, struct.error) as error:
        raise ValueError('回放数据不完整。') from error


def read_pairs(raw, *, allow_banks=False, position=None):
    """Require strict contacts for selected shots, validate frame boundaries throughout."""
    if position is None:
        yield from read_records(raw, _shot, header_bytes=328, allow_banks=allow_banks)
        return
    index = 0

    def select(data, k):
        nonlocal index
        index += 1
        if index == position:
            return _shot(data, k, allow_banks=allow_banks)
        for *_, end in frames(data, k, frame_count(data, k)):
            pass
        return None, end

    selected = [c for c in read_records(raw, select, header_bytes=328) if c is not None]
    if not selected:
        raise ValueError('回放中没有指定杆序。杆序从 1 开始。')
    yield from selected
