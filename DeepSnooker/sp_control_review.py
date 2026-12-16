"""Compare one controller target batch against the next saved training window. Read only."""
import argparse
import csv
from datetime import datetime
import json
import math
from pathlib import Path

from sp_controls import settings_of
from sp_inputs import load_inputs


def compare(log, base, after):
    plan = log[0]
    goals = plan.get('targets')
    if not goals or not plan['shoot'] or log[-1].get('status') != 'sent':
        raise ValueError('需要已完成出杆的目标值批次。')
    if [e['step'] for e in log if e.get('key')=='space'] != list(range(1, len(goals)+1)):
        raise ValueError('日志中的出杆序列不完整。')
    if base[-1]['record_id'] != plan['base_id']:
        raise ValueError('起点回放与本次控制记录不符。')
    n = len(goals)
    previous = {r['record_id'] for r in base}
    if (len(after)<n or any(r['record_id'] in previous for r in after[-n:])
            or (len(after)>n and after[-n-1]['record_id'] != plan['base_id'])):
        raise ValueError('未找到连续的新杆，检查是否漏打、误选回放或保存过晚。')
    if any(r['layout_id'] != base[-1]['layout_id'] for r in after[-n:]):
        raise ValueError('球位已变，无法按同一球位评分。')
    result = []
    for i,(r,goal) in enumerate(zip(after[-n:], goals),1):
        q,x,y = settings_of(r)
        power,dx,dy = plan['steps'][i-1]
        result.append(dict(step=i, position=r['position'], power_dy=power, tip_dx=dx, tip_dy=dy,
                           target_q=goal[0], actual_q=q, error_q=q-goal[0],
                           target_left_mm=goal[1], actual_left_mm=x, target_up_mm=goal[2],
                           actual_up_mm=y, tip_error_mm=math.hypot(x-goal[1],y-goal[2]),
                           azimuth_deg=r['azimuth_deg'], elevation_deg=r['elevation_deg'],
                           speed_xy_m_s=r['speed_xy_m_s'], record_id=r['record_id']))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('log',type=Path)
    parser.add_argument('base',type=Path)
    parser.add_argument('replay',type=Path)
    args = parser.parse_args()
    try:
        log = [json.loads(line) for line in args.log.read_text(encoding='utf8').splitlines()]
        if args.replay.stat().st_mtime < datetime.fromisoformat(log[-1]['utc']).timestamp():
            raise ValueError('回放早于实验完成时间。')
        result = compare(log,load_inputs(args.base),load_inputs(args.replay))
        dest = args.log.parent/'target_errors.csv'
        if dest.exists():
            with dest.open(encoding='utf-8-sig',newline='') as stream:
                prior = list(csv.DictReader(stream))
            if prior != [{k:str(v) for k,v in row.items()} for row in result]:
                raise ValueError('已有不同的核验结果，保留原文件。')
        else:
            with dest.open('x',encoding='utf-8-sig',newline='') as stream:
                writer = csv.DictWriter(stream,fieldnames=list(result[0]))
                writer.writeheader()
                writer.writerows(result)
        for r in result:
            print(f"{r['step']}  q {r['actual_q']:.6f}  左 {r['actual_left_mm']:+.5f} mm  "
                  f"上 {r['actual_up_mm']:+.5f} mm  击点距离误差 {r['tip_error_mm']:.5f} mm")
        print(f"最大力度参数误差 {max(abs(r['error_q']) for r in result):.6f}，"
              f"最大击点距离误差 {max(r['tip_error_mm'] for r in result):.5f} mm")
        print(dest)
    except (ValueError, KeyError, IndexError, OSError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
