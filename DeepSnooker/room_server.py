"""Loopback-only web adapter for a single shared DeepSnooker room."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit, parse_qs
from urllib.request import urlopen
import webbrowser

from deepsnooker.environment.room import Room
from deepsnooker.physics.clearance import TABLE
from ds_versions import API, VERSIONS

WEB = Path(__file__).resolve().parent/'room'
STATIC = {'/client.js':('client.js','text/javascript'), '/board.js':('board.js','text/javascript'),
          '/play/sound.js':('play/sound.js','text/javascript'), '/play/table.wav':('play/table.wav','audio/wav'),
          '/pivot.js':('pivot.js','text/javascript'), '/pivot.css':('pivot.css','text/css'),
          '/desk.js':('desk.js','text/javascript'), '/desk.css':('desk.css','text/css'),
          '/':('index.html','text/html'), '/room.css':('room.css','text/css'),
          '/room.js':('room.js','text/javascript'), '/table.js':('table.js','text/javascript')}


class Conflict(Exception):
    pass


class Session:
    frames = 'room'

    def __init__(self):
        self.room = Room()
        self.lock = Lock()
        self.last = None

    def read(self, since):
        with self.lock:
            if since == str(self.room.version):
                return None
            return dict(state=self.room.observe(),last=self.last)

    def command(self, cmd, data):
        if not isinstance(data,dict):
            raise ValueError('需要 JSON 对象。')
        with self.lock:
            room = self.room
            if data.get('version') != room.version:
                raise Conflict('球局已变化，请同步后再操作。')
            current = room.observe()
            cpu_turn = current['cpu']==current['turn']
            if cmd=='clearance':
                return room.clearance(data['action'])
            strict=data.get('strict_clearance',False)
            if type(strict) is not bool:
                raise ValueError('strict_clearance 需要布尔值。')
            if cmd=='cpu':
                if not cpu_turn:
                    raise ValueError('当前未轮到 AI 球手。')
                self.last = room.player_step(frames=self.frames)
                return self.last
            if cmd=='tactics':
                return room.tactics()
            if current['cpu'] is not None:
                if cpu_turn and cmd in ('preview','step','ai','suggest','decision'):
                    raise ValueError('请等待 AI 球手完成本回合。')
                if cmd=='ai':
                    raise ValueError('人机对战中请本人出杆。')
                if (current['pending'] or current['tie_choice']) and cmd in ('step','suggest','preview'):
                    raise ValueError('请先完成判罚选择。')
            if cmd=='preview':
                return room.preview(data['action'], frames=self.frames,strict_clearance=strict)
            if cmd in ('suggest','ai'):
                samples = data.get('samples',8)
                if type(samples) is not int or not 0<=samples<=16:
                    raise ValueError('网页每个候选动作允许 0 到 16 次试杆。')
                opts = dict(noise=data.get('noise',0.),samples=samples)
                if cmd=='suggest':
                    return room.suggest(**opts)
                self.last = room.ai_step(frames=self.frames,**opts)
                return self.last
            if cmd=='step':
                self.last = room.step(data['action'],frames=self.frames,noise=data.get('noise',0.),strict_clearance=strict)
                return self.last
            if cmd=='reset':
                state = room.reset(data.get('preset','practice'),balls=data.get('balls'),
                                   mode=data.get('mode'),cloth=data.get('cloth'),on=data.get('on'),
                                   cue_profile=data.get('cue_profile'),cpu=data.get('cpu'),
                                   level=data.get('level','standard'))
            elif cmd=='level':
                state = room.set_level(data['level'])
            elif cmd=='decision':
                state = room.decide(data['decision'],ball=data.get('ball'),position=data.get('position'),
                                    value=data.get('value'))
            elif cmd=='cloth':
                state = room.set_cloth(data['cloth'],cue_profile=data.get('cue_profile'))
            elif cmd in ('undo','redo'):
                state = room.undo(redo=cmd=='redo')
            else:
                raise ValueError('未知请求。')
            self.last = None
            return dict(state=state)


class Handler(BaseHTTPRequestHandler):
    server_version = 'DeepSnookerRoom/'+API

    def log_message(self, *args):
        pass

    def allowed(self):
        authority = '127.0.0.1:'+str(self.server.server_port)
        origin = self.headers.get('Origin')
        return (self.headers.get('Host') == authority and
                (origin is None or origin == 'http://'+authority) and
                self.headers.get('Sec-Fetch-Site') in (None,'none','same-origin'))

    def reply(self,code,obj=None,mime='application/json'):
        data = b'' if obj is None else obj if isinstance(obj,bytes) else json.dumps(
            obj,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode()
        try:
            self.send_response(code)
            self.send_header('Content-Type',mime+'; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Content-Security-Policy',
                             "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; "
                             "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
            self.send_header('Content-Length',str(len(data)))
            self.end_headers()
            if data:
                self.wfile.write(data)
        except (ConnectionResetError,BrokenPipeError,ConnectionAbortedError):
            pass

    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        url = urlsplit(self.path)
        if url.path in STATIC:
            file, mime = STATIC[url.path]
            return self.reply(200,(WEB/file).read_bytes(),mime)
        if url.path=='/api/versions':
            return self.reply(200,VERSIONS)
        if url.path=='/api/table':
            return self.reply(200,TABLE)
        if url.path=='/api/state':
            result = self.server.session.read(parse_qs(url.query).get('since',[None])[0])
            return self.reply(200 if result else 204,result)
        self.reply(404)

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        if not self.path.startswith('/api/') or self.headers.get_content_type()!='application/json':
            return self.reply(400,dict(error='请使用 JSON 接口。'))
        try:
            length = int(self.headers.get('Content-Length','0'))
            if not 0<length<=16384:
                raise ValueError('请求大小无效。')
            data = json.loads(self.rfile.read(length))
            response = self.server.session.command(self.path[5:],data)
        except Conflict as exc:
            return self.reply(409,dict(error=str(exc)))
        except (ValueError,KeyError,TypeError,OverflowError,RecursionError) as exc:
            return self.reply(400,dict(error=str(exc)))
        self.reply(200,response)


def server(port=8765):
    # Windows SO_REUSEADDR can bind another listener's port. Keep tables independent.
    class LocalServer(ThreadingHTTPServer):
        allow_reuse_address = False
    httpd = LocalServer(('127.0.0.1',port),Handler)
    httpd.session = Session()
    return httpd


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--port',type=int,default=8765)
    p.add_argument('--no-open',action='store_true')
    args = p.parse_args()
    try:
        app = server(args.port)
    except OSError as exc:
        if not args.no_open:
            url = f'http://127.0.0.1:{args.port}/'
            try:
                with urlopen(url+'api/state',timeout=3) as response:
                    if response.headers.get('Server','').startswith('DeepSnookerRoom/'):
                        webbrowser.open(url)
                        return
            except OSError:
                pass
        p.error(f'无法打开本机端口 {args.port}，已有球房可直接访问，或改用 --port 8766。{exc}')
    with app:
        url = f'http://127.0.0.1:{app.server_port}/'
        print('DeepSnooker 虚拟球房  '+url+'\n保留这个窗口。按 Ctrl+C 停止服务。',flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__=='__main__':
    main()
