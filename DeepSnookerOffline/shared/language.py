"""English documents and ES modules for a single local, authenticated table."""
import hashlib
from web_server import WebApp, PORTAL, TABLE_PAGES
from offline_ui import locale_ui as ui

# These strings are introduced by the native packaging step.
ui.words.update({
    '离线版': 'Offline', '玩法说明': 'How to play', '离线球房': 'Offline table',
    '离线版 · 0.8.1': 'Offline · 0.8.1',
    '玩法说明 · DeepSnooker': 'How to play · DeepSnooker',
    '正在重新连接本机引擎': 'Reconnecting to the local engine',
    '请更新系统 WebView，或切换到 2D 球房。': 'Update the system WebView or switch to the 2D room.',
    '本机的 3D 和 2D 共用球桌。需要保留球形时，请在工具里保存。':
        '3D and 2D share the same table. Save your layout in Tools to keep it.',
    '请更新系统 WebView 并确认设备支持 WebGL 2。': 'Update the system WebView and check WebGL 2 support.',
    '请先完成上一次保存。': 'Finish the previous save first.',
    '当前设备不支持本地视频编码，仍可保存图片。':
        'This device cannot encode video. You can still save an image.',
    '视频已生成，请选择保存位置': 'Video ready. Choose where to save it',
    '本机没有可恢复的球局，请重新选择练习或比赛。':
        'No saved game on this device. Choose a practice drill or match.',
    '继续将替换球位、比分、待处理判罚和上一杆回放。':
        'Continuing replaces the layout, scores, pending decisions and last replay.',
    '在右上角「球桌设置」拖动杆后距离滑杆，可向前或向后各移动 20 厘米。也可按住 Shift 滚动滚轮或双指张合。关闭调节开关锁定当前距离，重新开启后点「复位」回到默认位置。应用会记住上次选择。':
        'In Table settings, move the cue camera up to 20 cm in either direction. '
        'You can also hold Shift and scroll, or pinch with two fingers. '
        'Turn adjustment off to lock the distance. Turn it back on and tap Reset to restore the default. '
        'The app remembers your choice.',
    '引擎根据出杆速度、杆头偏移和仰角计算母球运动，处理滑动、滚动、旋转、多球碰撞和袋口接触。个人球局可随时切换辅助。完整模拟按当前杆法和力度试算球路与停点，未选力度时以 20% 预演。简易扩散只提示首碰方向。零辅助关闭线路、球心吸附和放大镜。':
        'Stroke speed, tip offset and elevation determine cue ball motion. The engine models sliding, '
        'rolling, spin, multi-ball impacts and pocket contacts. Switch guides at any time. '
        'Full path previews the shot and resting positions at the chosen power, or 20% by default. '
        'Simple shows the first contact directions. Off disables lines, centre snap and magnification.',
    '离线版 1': 'Offline edition', '物理引擎 0.15.0 · 离线版 1': 'Physics 0.15.0 · Offline',
    '本机独立计算，无需联网。回到首页可以继续本局。退出应用或系统清理进程后，未保存的球局会结束。':
        'Play offline on this device. Resume from Home. Closing the app ends any unsaved game.',
})


def resource(mime, text):
    raw = text.encode()
    return mime, raw, None, 'W/"' + hashlib.sha256(raw).hexdigest()[:32] + '"'


class OfflineGame(WebApp):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.assets['/en/switch.js'] = resource('text/javascript', ui.SWITCH)
        for path, asset in list(self.assets.items()):
            if not path.startswith('/static/'):
                continue
            _, _, version, name = path.split('/', 3)
            if '/vendor/' not in path and path.endswith(('.css', '.js')):
                asset = resource(asset[0], ui.script(path, asset[1].decode()))
            self.assets[ui.LOCALE_PATH + path] = asset
            self.assets['/en/ui/' + name] = asset

    def route(self, env):
        path = env['PATH_INFO']
        en = path == '/en' or path.startswith('/en/')
        source = (path[3:] or '/') if en else path
        if env['REQUEST_METHOD'] not in ('GET', 'HEAD') or source not in PORTAL + TABLE_PAGES:
            return super().route(env)
        status, mime, body, headers = super().route(dict(env, PATH_INFO=source))
        if status == 200 and body:
            body = ui.document(source, body.decode(), en, offline=True).encode()
        elif en and status == 303:
            headers = [(k, '/en'+v if k == 'Location' else v) for k,v in headers]
        return status, mime, body, headers
