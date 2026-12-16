"""Reproducible shot and camera example. Uses a running Studio instance on this PC."""
import argparse
from http.client import HTTPConnection
import json


class Studio:
    def __init__(self, port=8790):
        self.port = port
        self.version = self.request('state')['state']['version']
        self.request('director')  # Check we're connected to Studio before modifying a layout.

    def request(self, path, **payload):
        con = HTTPConnection('127.0.0.1', self.port, timeout=60)
        try:
            if payload:
                body = json.dumps(dict(version=self.version, **payload))
                con.request('POST', '/api/'+path, body, {'Content-Type':'application/json'})
            else:
                con.request('GET', '/api/'+path)
            response = con.getresponse()
            data = json.loads(response.read() or b'{}')
            if response.status != 200:
                raise RuntimeError(data.get('error', '请核对 Studio 启动窗口中的端口'))
            if 'state' in data and path != 'preview':
                self.version = data['state']['version']
            return data
        finally:
            con.close()


def lesson(studio, name):
    preset = 'draw' if name == 'follow' else name
    s = studio.request('reset', preset=preset, mode='practice', cloth='standard')['state']
    action = {
        'draw': dict(azimuth_deg=0, drive=2.7, up_mm=-12, elevation_deg=1.5),
        'follow': dict(azimuth_deg=0, drive=2.7, up_mm=12, elevation_deg=1.5),
        'spin': dict(azimuth_deg=90, drive=1.5, left_mm=6, elevation_deg=10)
    }.get(name, s.get('practice_shot'))
    # Preview and shoot share an exact, noise-free action. Preview leaves the table untouched.
    plan = studio.request('preview', action=action)
    result = studio.request('step', action=action, noise=0)
    assert plan['paths'] == result['paths']
    studio.request('director', camera='bridge' if name=='bridge' else 'top' if name in ('spin', 'masse') else 'close' if name=='rail' else 'side',
                   speed=.1 if name == 'jump' else .25, dots=True, trail=True, stats=True, hand=True, cueStick=True,
                   seek_ms=0, play=True, hold=True, clean=False)
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='重摆当前 Studio 球桌并演示一杆，首碰暂停。')
    parser.add_argument('lesson', choices=['draw','follow','spin','jump','masse','rail','bridge'], default='draw', nargs='?')
    parser.add_argument('--port', type=int, default=8790)
    args = parser.parse_args()
    r = lesson(Studio(args.port), args.lesson)
    print(json.dumps(dict(action=r['action'], clearance=r['clearance'], first=r['first'], duration_ms=r['duration'],
                          flight=r['flight'], end=r['state']['balls']), ensure_ascii=False, indent=2))
