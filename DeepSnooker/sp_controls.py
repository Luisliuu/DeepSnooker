"""Bounded, foreground-only input for local ShootersPool offline practice and drills."""
import argparse
import ctypes as C
from ctypes import wintypes as W
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import sys
import time


ROOT = Path(__file__).resolve().parent
OFFLINE = Path(os.environ.get('SHOOTERSPOOL_EXE', r'C:\Games\ShootersPool\bin\ShootersPool.exe'))
# VK for checking the actual key state, hardware scan code for SendInput.
KEYS = {'ctrl': (0x11, 0x1d), 'e': (0x45, 0x12), 'b': (0x42, 0x30),
        'space': (0x20, 0x39), 'f1': (0x70, 0x3b), 'h': (0x48, 0x23), 's': (0x53, 0x1f)}
BINDINGS = {'CT_MODIF_SPIN': '45', 'CT_INCR_SPEED_SIM_SHOT': '11', 'CT_SHOT_SIM_SHOT': '20',
            'englishAimingMode': '0', 'CT_CUE_ANGLE': '42'}
ESC = 0x1b
CALIBRATED = {'Xsens':'0.6', 'Ysens':'0.4', 'invert_x':'0', 'invert_y':'1'}
# Approximate magnitudes per relative count for this local setup.
GAINS = (.001751, .0213, .0218)


class Halt(RuntimeError):
    """Refuse to act, or stop an in-progress sequence."""


def training_config(home, *, drill=False):
    def read(path):
        return json.loads(path.read_text(encoding='utf-8-sig'))

    expected = 'Snooker Drills 1' if drill else 'Snooker training'
    if read(home/'settings/lastMatch.json')['game']['rules']['name'] != expected:
        raise Halt(f'需要 {expected}。')
    profiles = list((home/'profiles').glob('*.ply'))
    if len(profiles) != 1:
        raise Halt('未能唯一确定离线玩家档案。')
    profile = read(profiles[0])
    if drill and any(str(profile.get(key)) != value for key, value in
                     [('CT_SHOOT', '53'), ('CT_HELP', '48'), ('CT_ZOOM', '1')]):
        raise Halt('手动运杆、帮助键或缩放键已变化。')
    for field, value in BINDINGS.items():
        if str(profile.get(field)) != value:
            raise Halt(f'{field} 已变化，需重新核对键位和瞄准模式。')
    return {key:profile[key] for key in ('Xsens', 'Ysens', 'invert_x', 'invert_y')}


def relative_steps(x, y):
    """Interleave signed one-count movements. Total displacement is exact."""
    count = max(abs(x), abs(y))
    last_x = last_y = 0
    for i in range(1, count+1):
        nx, ny = round(x*i/count), round(y*i/count)
        yield nx-last_x, ny-last_y
        last_x, last_y = nx, ny


def settings_of(row):
    return tuple(row[k] for k in ('field_minus_328', 'left_mm', 'up_mm'))


def plan_targets(base, targets):
    """Each F1 restores the previous shot. Track rounding in the predicted state."""
    previous = settings_of(base)
    steps = []
    for q, left, up in targets:
        if not (.01 <= q <= 7 and math.hypot(left, up) <= .75*base['radius_m']*1000):
            raise ValueError('目标力度或偏移超出试算范围。')
        delta = tuple(round((a-b)/gain) for a,b,gain in zip(previous, (q,left,up), GAINS))
        steps.append(delta)
        previous = tuple(a-d*gain for a,d,gain in zip(previous, delta, GAINS))
    return steps


class Mouse(C.Structure):
    _fields_ = [('x', W.LONG), ('y', W.LONG), ('data', W.DWORD), ('flags', W.DWORD),
                ('time', W.DWORD), ('extra', C.c_size_t)]


class Keyboard(C.Structure):
    _fields_ = [('vk', W.WORD), ('scan', W.WORD), ('flags', W.DWORD),
                ('time', W.DWORD), ('extra', C.c_size_t)]


class Payload(C.Union):
    _fields_ = [('mouse', Mouse), ('keyboard', Keyboard)]


class Input(C.Structure):
    _fields_ = [('kind', W.DWORD), ('payload', Payload)]


class Windows:
    """No window activation or process modification. Only release may run after focus loss."""
    def __init__(self, *, drill=False):
        if sys.platform != 'win32' or C.sizeof(Input) != (40 if C.sizeof(C.c_void_p)==8 else 28):
            raise Halt('需要 Windows 和正确的 INPUT 布局。')
        user = C.WinDLL('user32', use_last_error=True)
        kernel = C.WinDLL('kernel32', use_last_error=True)

        def bind(func, result, *args):
            func.restype, func.argtypes = result, args
            return func

        self.front = bind(user.GetForegroundWindow, W.HWND)
        self.window_pid = bind(user.GetWindowThreadProcessId, W.DWORD, W.HWND, C.POINTER(W.DWORD))
        self.title = bind(user.GetWindowTextW, C.c_int, W.HWND, W.LPWSTR, C.c_int)
        self.async_state = bind(user.GetAsyncKeyState, C.c_short, C.c_int)
        self.send = bind(user.SendInput, W.UINT, W.UINT, C.POINTER(Input), C.c_int)
        self.open = bind(kernel.OpenProcess, W.HANDLE, W.DWORD, W.BOOL, W.DWORD)
        self.image = bind(kernel.QueryFullProcessImageNameW, W.BOOL, W.HANDLE, W.DWORD,
                          W.LPWSTR, C.POINTER(W.DWORD))
        self.close = bind(kernel.CloseHandle, W.BOOL, W.HANDLE)
        self.hwnd = self.front()
        if not self.hwnd:
            raise Halt('没有可用前台窗口。')
        self.pid = self.owner()
        # PROCESS_QUERY_LIMITED_INFORMATION for executable path only.
        handle = self.open(0x1000, False, self.pid)
        if not handle:
            raise Halt('无法验证前台程序路径。')
        try:
            path = C.create_unicode_buffer(32768)
            size = W.DWORD(len(path))
            if not self.image(handle, 0, path, C.byref(size)) or Path(path.value) != OFFLINE:
                raise Halt('前台程序不是本机指定的离线版，未发送输入。')
        finally:
            self.close(handle)
        title = C.create_unicode_buffer(256)
        self.title(self.hwnd, title, len(title))
        if title.value.casefold() != 'shooterspool':
            raise Halt('前台不是离线版主窗口。')
        self.home = Path(os.environ['APPDATA'])/'ShootersPool'
        self.drill = drill
        self.settings = training_config(self.home, drill=drill)
        if drill and self.settings != CALIBRATED:
            raise Halt('挑战模式的鼠标设置与标定不一致。')
        self.check()

    def owner(self):
        pid = W.DWORD()
        if not self.window_pid(self.hwnd, C.byref(pid)):
            raise Halt('目标窗口已消失。')
        return pid.value

    def check(self):
        if self.async_state(ESC) & 0x8000:
            raise Halt('Esc 已按下，终止本组。')
        if self.front() != self.hwnd or self.owner() != self.pid:
            raise Halt('离线窗口已失焦，终止本组。')

    def ready(self):
        if training_config(self.home, drill=self.drill) != self.settings:
            raise Halt('设置发生变化。')
        self.check()
        if any(self.down(vk) for vk in [0x10, 0x12, 0x01, 0x02, *(v[0] for v in KEYS.values())]):
            raise Halt('已有按键或鼠标键按住，取消操作。')

    def down(self, vk):
        return bool(self.async_state(vk) & 0x8000)

    def emit(self, packet):
        if self.send(1, C.byref(packet), C.sizeof(packet)) != 1:
            raise Halt(f'系统未接收输入，Windows 错误码 {C.get_last_error()}。')

    def key(self, name, pressed):
        if self.drill and name == 'f1':
            raise Halt('挑战模式禁止自动重开。')
        if pressed:
            self.check()
        flags = 0x0008 if pressed else 0x0008 | 0x0002  # SCANCODE, KEYUP
        self.emit(Input(1, Payload(keyboard=Keyboard(0, KEYS[name][1], flags, 0, 0))))

    def move(self, dx, dy):
        self.check()
        # MOVE | MOVE_NOCOALESCE, no button, no absolute screen coordinates.
        self.emit(Input(0, Payload(mouse=Mouse(dx, dy, 0, 0x2001, 0, 0))))

    def zoom_button(self, pressed):
        if pressed:
            self.check()
        self.emit(Input(0, Payload(mouse=Mouse(0, 0, 0, 2 if pressed else 4, 0, 0))))


def pause(device, seconds):
    until = time.monotonic()+seconds
    while True:
        device.check()
        remaining = until-time.monotonic()
        if remaining <= 0:
            return
        time.sleep(min(.01, remaining))


def hold(device, name, x=0, y=0, *, display=False):
    if name not in KEYS or (name in ('ctrl','b') and x) or (name in ('f1', 'space') and (x or y)):
        raise ValueError('不支持的动作。')
    device.ready()
    vk = KEYS[name][0]
    start = time.monotonic()
    device.key(name, True)
    try:
        moving = bool(x or y)
        pause(device, .14 if moving else .075)
        if not device.down(vk):
            raise Halt(f'{name} 未按住。')
        for dx, dy in relative_steps(x, y):
            if not device.down(vk):
                raise Halt(f'{name} 提前松开。')
            device.move(dx, dy)
            pause(device, .010)
        if moving:
            pause(device, .12)
        if display and name in ('ctrl','h'):
            pause(device, 12.)
    finally:
        # A stop, focus loss or failed movement must not leave the key pressed.
        device.key(name, False)
    elapsed = time.monotonic()-start
    pause(device, .12)
    if device.down(vk):
        raise Halt(f'{name} 未松开，请检查键盘。')
    return dict(key=name, dx=x, dy=y, held_ms=round(elapsed*1000, 1))


def zoom(device, dy, *, pitch=False):
    """Vertical camera movement. Use the zoom button only for distance."""
    if not device.drill or not 1 <= abs(dy) <= 1600:
        raise ValueError('仅允许挑战模式中的有限视角缩放。')
    device.ready()
    if not pitch:
        device.zoom_button(True)
    try:
        pause(device, .15)
        for offset in range(0, abs(dy), 8):
            if device.down(1) == pitch:
                raise Halt('缩放键状态已变化。')
            step = min(8, abs(dy)-offset)
            device.move(0, step if dy > 0 else -step)
            pause(device, .012)
        pause(device, .14)
    finally:
        if not pitch:
            device.zoom_button(False)
    return dict(key='pitch' if pitch else 'zoom', dy=dy)


def manual(device, rate, draw=120):
    """One straight mouse stroke in a verified local drill, in counts/second."""
    if not device.drill or not 100 <= rate <= 4200 or not 30 <= draw <= 300:
        raise ValueError('请检查挑战模式和运杆参数。')
    device.ready()
    device.key('s', True)
    try:
        pause(device, .20)
        for i in range(0, draw, 3):
            if not device.down(KEYS['s'][0]):
                raise Halt('S 已松开。')
            device.move(0, min(3, draw-i))
            pause(device, .012)
        pause(device, .35)
        start = time.perf_counter()
        delivered = 0
        while delivered < draw+80:
            device.check()
            if not device.down(KEYS['s'][0]):
                raise Halt('S 已松开。')
            goal = min(draw+80, round(rate*(time.perf_counter()-start+.004)))
            if goal > delivered:
                device.move(0, delivered-goal)
                delivered = goal
            # Short deadlines keep individual forward movements close to 4 ms apart.
            while time.perf_counter()-start < delivered/rate:
                pass
        elapsed = time.perf_counter()-start
        pause(device, .2)
    finally:
        device.key('s', False)
    pause(device, .12)
    if device.down(KEYS['s'][0]):
        raise Halt('S 未松开，请检查键盘。')
    return dict(key='s', rate=rate, draw=draw, elapsed=elapsed)


def validate(steps, shoot, settle, tilt=None, aim=None):
    if aim is not None and (len(aim) != len(steps) or any(abs(i)>3600 for i in aim)):
        raise ValueError('瞄准需每杆一个水平位移，单次上限为 3600。')
    if tilt is not None and (len(tilt) != len(steps) or any(abs(i)>400 for i in tilt)):
        raise ValueError('仰角调节需每杆一个 B 纵向位移，单次上限为 400。')
    if not 1 <= len(steps) <= 5 or (len(steps)>1 and not shoot):
        raise ValueError('每组 1 到 5 杆，多杆需指定 --shoot。')
    if not 5 <= settle <= 40:
        raise ValueError('等待时间限定在 5 到 40 秒。')
    for power, x, y in steps:
        if abs(power)>400 or max(abs(x), abs(y))>180:
            raise ValueError('每杆调速位移上限为 400，击点单轴上限为 180。')


def execute(device, steps, *, shoot=False, reset=False, settle=16, record=print, tilt=None, aim=None):
    validate(steps, shoot, settle, tilt, aim)
    for i, (power, x, y) in enumerate(steps, 1):
        def action(key, dx=0, dy=0):
            record(dict(step=i, **hold(device, key, dx, dy)))
        if i > 1:
            pause(device, settle)
        if i > 1 or reset:
            action('f1')
            pause(device, 1.)
        if power:
            action('ctrl', 0, power)
        if x or y:
            action('e', x, y)
        if tilt and tilt[i-1]:
            action('b', 0, tilt[i-1])
        if aim and aim[i-1]:
            device.ready()
            dx = aim[i-1]
            quantum = 1 if abs(dx) <= 600 else (32 if getattr(device, 'drill', False) else 8)
            for offset in range(0,abs(dx),quantum):
                step = min(quantum,abs(dx)-offset)
                device.move(step if dx>0 else -step,0)
                pause(device,.010)
            pause(device,.18)
            record(dict(step=i,key='aim',dx=dx,dy=0))
        if shoot:
            action('space')


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    group = parser.add_mutually_exclusive_group()
    group.add_argument('--step', action='append', type=int, nargs=3, metavar=('POWER_DY','TIP_DX','TIP_DY'))
    group.add_argument('--target', action='append', type=float, nargs=3, metavar=('Q','LEFT_MM','UP_MM'))
    parser.add_argument('--base', type=Path, help='当前上一杆所在的完整回放，用最后一杆作为目标调节起点')
    parser.add_argument('--reset', action='store_true', help='第一杆前也先按 F1')
    parser.add_argument('--tilt', type=int, nargs='+', help='每杆设定打点后，按住 B 的相对纵向位移')
    parser.add_argument('--aim-dx', type=int, nargs='+', help='每杆瞄准时不按键的水平相对位移')
    parser.add_argument('--shoot', action='store_true', help='各步调节后按空格')
    parser.add_argument('--settle', type=float, default=16., help='下一次 F1 前的等待秒数')
    parser.add_argument('--delay', type=int, default=0, choices=range(16), help='启动后留出切换到游戏前台的秒数')
    parser.add_argument('--live', action='store_true', help='允许对已在前台的离线训练实际发送输入')
    parser.add_argument('--status', action='store_true', help='只核对前台和配置')
    parser.add_argument('--drill',action='store_true',help='本机单机 Snooker Drills 1，限单杆且禁用重开')
    parser.add_argument('--gauge',action='store_true',help='仅在挑战中按住 Ctrl 12 秒以读取力度条')
    parser.add_argument('--tutorial',action='store_true',help='仅在挑战中按住 H 显示教程')
    parser.add_argument('--stroke-rate',type=int,help='仅用于挑战，S 键手动前送计数/秒')
    parser.add_argument('--draw',type=int,default=120)
    parser.add_argument('--zoom', type=int, help='挑战模式下单独调整镜头，左键纵向位移')
    parser.add_argument('--pitch', type=int, help='挑战模式下调整镜头俯仰，纵向位移')
    args = parser.parse_args()
    try:
        if args.delay and (args.status or args.live):
            if sys.platform != 'win32':
                raise Halt('需要 Windows。')
            check_key = C.WinDLL('user32').GetAsyncKeyState
            print(f'{args.delay} 秒后检查游戏前台，按 Esc 取消。', flush=True)
            deadline = time.monotonic()+args.delay
            while time.monotonic() < deadline:
                if check_key(ESC) & 0x8000:
                    raise Halt('已取消。')
                time.sleep(.01)
        if args.stroke_rate is not None and (not args.drill or args.shoot or args.gauge or args.tutorial
                                            or not 100<=args.stroke_rate<=4200 or not 30<=args.draw<=300):
            raise Halt('手动出杆仅用于单机挑战，不能和空格同时出杆。')
        if args.drill and (args.target or args.reset or len(args.step or [])>1):
            raise Halt('挑战模式只允许单杆相对调节，禁止重开。')
        if any(v is not None and not 1 <= abs(v) <= 1600 for v in (args.zoom, args.pitch)):
            raise Halt('缩放位移绝对值需在 1 到 1600 之间。')
        views = sum((args.gauge, args.tutorial, args.zoom is not None, args.pitch is not None))
        if views and (views > 1 or not args.drill or args.step or args.shoot or args.tilt
                      or args.aim_dx or args.stroke_rate is not None):
            raise Halt('读取力度条、教程或缩放不能与其他操作同时执行。')
        if args.status:
            device = Windows(drill=args.drill)
            device.ready()
            print('Offline foreground', device.hwnd, device.pid, device.settings)
            return
        if bool(args.target) != bool(args.base):
            raise ValueError('--target 和 --base 必须一起指定。')
        steps = args.step or [(0, 0, 0)]
        base_id = None
        if args.target:
            from sp_inputs import load_inputs
            base = load_inputs(args.base)[-1]
            base_id = base['record_id']
            steps = plan_targets(base, args.target)
            args.reset = True
        validate(steps, args.shoot, args.settle, args.tilt, args.aim_dx)
        if not args.live:
            print('Preview only', steps, 'tilt', args.tilt, 'aim', args.aim_dx, 'reset', args.reset,
                  'space', args.shoot, 'stroke_rate', args.stroke_rate, 'draw', args.draw,
                  'zoom', args.zoom, 'pitch', args.pitch, 'tutorial', args.tutorial, 'gauge', args.gauge)
            return
        device = Windows(drill=args.drill)
        device.ready()
        if args.zoom is not None:
            print(zoom(device, args.zoom))
            return
        if args.pitch is not None:
            print(zoom(device, args.pitch, pitch=True))
            return
        if args.gauge or args.tutorial:
            print(hold(device,'h' if args.tutorial else 'ctrl',display=True))
            return
        if args.target and device.settings != CALIBRATED:
            raise Halt('当前灵敏度或反转设置与标定条件不一致。')
        now = datetime.now(timezone.utc)
        folder = ROOT/'runs'/now.strftime('%Y%m%d_%H%M%S_%f_controls')
        folder.mkdir(parents=True)
        log = folder/'controls.jsonl'
        print(folder, flush=True)

        def record(entry):
            print(entry, flush=True)
            with log.open('a', encoding='utf8') as stream:
                stream.write(json.dumps(dict(utc=datetime.now(timezone.utc).isoformat(), **entry),
                                        ensure_ascii=False)+'\n')
        record(dict(status='begun', steps=steps, targets=args.target, base_id=base_id, drill=args.drill,
                    shoot=args.shoot or args.stroke_rate is not None, stroke_rate=args.stroke_rate,
                    draw=args.draw, reset=args.reset, tilt=args.tilt, aim=args.aim_dx,
                    settle=args.settle, settings=device.settings))
        try:
            execute(device, steps, shoot=args.shoot, reset=args.reset, settle=args.settle,
                    record=record, tilt=args.tilt, aim=args.aim_dx)
            if args.stroke_rate is not None:
                record(manual(device, args.stroke_rate, args.draw))
        except (Exception, KeyboardInterrupt) as error:
            record(dict(status='stopped', reason=str(error)))
            raise
        record(dict(status='sent'))
    except (Halt, OSError, ValueError, KeyError) as error:
        parser.error(str(error))


if __name__ == '__main__':
    main()
