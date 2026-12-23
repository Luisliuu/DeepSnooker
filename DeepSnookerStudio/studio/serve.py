"""DeepSnooker Studio. The original referee, shot solver and AI in a separate process."""
import argparse
from http.server import ThreadingHTTPServer
import math
from pathlib import Path
import sys
from threading import RLock
from urllib.parse import urlsplit,parse_qs
import webbrowser

ROOT=Path(__file__).resolve().parent
if __package__ in (None,''):
    from core_path import CORE
else:
    from .core_path import CORE
sys.path.insert(0,str(CORE))
from ds_versions import STUDIO
from room_server import Handler, Session, Conflict, WEB

STATIC={
    '/play/music.js':(ROOT/'play/music.js','text/javascript'),
    **{'/play/'+name+'.mp3':(ROOT/'play'/(name+'.mp3'),'audio/mpeg')
       for name in ('afterhours','rainlight','frame-three')},
    '/play/sound.js':(ROOT/'play/sound.js','text/javascript'),
    '/play/table.wav':(ROOT/'play/table.wav','audio/wav'),
    '/vendor/open-palm.glb':(ROOT/'vendor/open-palm.glb','model/gltf-binary'),
    '/':(ROOT/'index.html','text/html'),'/flat':(WEB/'index.html','text/html'),
    '/studio.css':(ROOT/'studio.css','text/css'),
    '/equipment.css':(ROOT/'equipment.css','text/css'),
    **{'/'+k+'.js':(ROOT/(k+'.js'),'text/javascript') for k in
       ('main','scene','materials','resin','catalogue','equipment','interior','finishes','cloth','pockets','returns','cues','venues','theatre','hall','hand','rig','director','capture','soundtrack','vendor/three','vendor/mp4','vendor/rounded','vendor/merge')}
}
CAMERAS=('wide','top','cue','close','follow','side','bridge','club','orbit')
LAYERS=('guide','trail','dots','cueStick','hand','followCue','clean','hold','stats')


def validate_director(data):
    allowed={'camera','finish','baize','cueModel','cueShaft','cueButt','cueJoint','cueTone','cueWear',
             'venue','speed','azimuth','pitch','distance','target','seek_ms','play','focus',*LAYERS}
    spec={k:v for k,v in data.items() if k!='version'}
    if not spec or set(spec)-allowed:
        raise ValueError('未知镜头指令。')
    for k in (*LAYERS,'play','cueJoint'):
        if k in spec and type(spec[k]) is not bool:
            raise ValueError(k+' 需要布尔值。')
    if 'camera' in spec and spec['camera'] not in CAMERAS:
        raise ValueError('未知机位。')
    if 'finish' in spec and spec['finish'] not in ('walnut','mahogany','graphite'):
        raise ValueError('未知球桌材质。')
    if 'baize' in spec and spec['baize'] not in ('classic','tournament','emerald','vivid','pine','meadow','brushed','teal'):
        raise ValueError('未知台呢外观。')
    for k in ('cueModel','cueButt'):
        if k in spec and spec[k] not in ('ebony','olive','rose','snake','burl','tulip','macassar','maple'):
            raise ValueError('未知球杆或后把。')
    if 'cueShaft' in spec and spec['cueShaft'] not in ('ash','honey','smoked','fine','maple','birdseye'):
        raise ValueError('未知前节。')
    if 'cueTone' in spec and spec['cueTone'] not in ('white','ivory','cream'):
        raise ValueError('未知母球颜色。')
    if 'cueWear' in spec and spec['cueWear'] not in ('new','used'):
        raise ValueError('未知母球成色。')
    if 'venue' in spec and spec['venue'] not in ('club','theatre','hall'):
        raise ValueError('未知球房。')
    if 'focus' in spec and spec['focus'] not in ('table','cue','contact','slide','net','pocket','lights','house','reverse'):
        raise ValueError('未知取景目标。')
    def number(x,lo,hi):
        return type(x) in (int,float) and lo<=x<=hi and math.isfinite(x)
    for k,low,high in [('azimuth',-360,360),('pitch',1,90),('distance',.17,12),('seek_ms',0,36000)]:
        if k in spec and not number(spec[k],low,high):
            raise ValueError(k+' 超出范围。')
    if 'speed' in spec and (not number(spec['speed'],.1,4) or spec['speed'] not in (.1,.25,.5,1,2,4)):
        raise ValueError('不支持的回放速度。')
    if 'target' in spec:
        a=spec['target']
        if type(a) is not list or len(a)!=2 or not number(a[0],0,1.778) or not number(a[1],0,3.569):
            raise ValueError('目标应为台面坐标 [x, y]，单位米。')
    return spec


class StudioSession(Session):
    frames='studio'

    def __init__(self):
        super().__init__()
        # Keep the visible ball rails alongside the authoritative room. A
        # reader must not see a new version with the previous shot's rails.
        self.lock=RLock()
        self.caught=[]
        self._bag_past=[]
        self._bag_future=[]
        self.director=dict(revision=0,version=self.room.version,settings={})

    def read(self,since):
        with self.lock:
            result=super().read(since)
            if result:
                result['state']['caught']=self.caught
            return result

    def _update_bags(self,cmd,result):
        if cmd=='undo':
            self._bag_future.append(self.caught)
            self.caught=self._bag_past.pop()
            return
        self._bag_past=(self._bag_past+[self.caught])[-100:]
        if cmd=='redo':
            self.caught=self._bag_future.pop()
            return
        self._bag_future.clear()
        # On-table balls take precedence after the referee has respotted
        # colours, replaced the cue ball or restored a previous layout.
        pending=[] if cmd=='reset' else list(result.get('caught_start',self.caught))
        pending.extend([e['ball'],e['pocket']] for e in result.get('events',[]) if e['kind']=='pot')
        self.caught=[pair for pair in pending if pair[0] not in result['state']['balls']]

    def command(self,cmd,data):
        if cmd!='director':
            with self.lock:
                version=self.room.version
                result=super().command(cmd,data)
                if 'paths' in result and 'start' in result:
                    result['caught_start']=[pair for pair in self.caught if pair[0] not in result['start']]
                if self.room.version!=version:
                    self._update_bags(cmd,result)
                    result['state']['caught']=self.caught
                return result
        if not isinstance(data,dict):
            raise ValueError('需要 JSON 对象。')
        with self.lock:
            if data.get('version')!=self.room.version:
                raise Conflict('请先读取最新球局。')
            spec=validate_director(data)
            self.director=dict(revision=self.director['revision']+1,version=self.room.version,settings=spec)
            return self.director


class StudioHandler(Handler):
    server_version='DeepSnookerStudio/'+STUDIO
    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        url=urlsplit(self.path)
        if url.path == '/offline' and hasattr(self.server, 'practice'):
            # Only the packaged host supplies this callback. The independent
            # practice service never receives the Studio table or its controls.
            origin, token = self.server.practice()
            port = urlsplit(origin).port
            self.send_response(303)
            self.send_header('Location', origin+'/')
            self.send_header('Set-Cookie', f'DSPractice{port}={token}; HttpOnly; Path=/; SameSite=Strict')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        if url.path in STATIC:
            path,mime=STATIC[url.path]
            return self.reply(200,path.read_bytes(),mime)
        if url.path=='/api/director':
            session=self.server.session
            with session.lock:
                item=session.director
            if str(item['revision'])==parse_qs(url.query).get('since',[''])[0]:
                return self.reply(204)
            return self.reply(200,item)
        return super().do_GET()


def server(port=8790):
    class Local(ThreadingHTTPServer):
        allow_reuse_address=False
    app=Local(('127.0.0.1',port),StudioHandler)
    app.session=StudioSession()
    return app


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--port',type=int,default=8790)
    p.add_argument('--no-open',action='store_true')
    args=p.parse_args()
    try:
        app=server(args.port)
    except OSError:
        if args.no_open:
            raise
        app=server(0)
    with app:
        url='http://127.0.0.1:'+str(app.server_port)+'/'
        print('DeepSnooker Studio   '+url+'\n保留此窗口，按 Ctrl+C 结束。',flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            app.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__=='__main__':
    main()
