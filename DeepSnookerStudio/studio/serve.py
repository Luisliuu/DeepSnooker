"""DeepSnooker Studio. The original referee, shot solver and AI in a separate process."""
import argparse
from http.server import ThreadingHTTPServer
import math
from pathlib import Path
import sys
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
    '/vendor/open-palm.glb':(ROOT/'vendor/open-palm.glb','model/gltf-binary'),
    '/':(ROOT/'index.html','text/html'),'/flat':(WEB/'index.html','text/html'),
    '/studio.css':(ROOT/'studio.css','text/css'),
    **{'/'+k+'.js':(ROOT/(k+'.js'),'text/javascript') for k in
       ('main','scene','materials','interior','finishes','cloth','pockets','cues','venues','hand','rig','director','capture','vendor/three','vendor/mp4','vendor/rounded','vendor/merge')}
}
CAMERAS=('wide','top','cue','close','follow','side','bridge','club','orbit')
LAYERS=('guide','trail','dots','cueStick','hand','clean','hold','stats')


def validate_director(data):
    allowed={'camera','finish','cueModel','venue','speed','azimuth','pitch','distance','target','seek_ms','play','focus',*LAYERS}
    spec={k:v for k,v in data.items() if k!='version'}
    if not spec or set(spec)-allowed:
        raise ValueError('未知镜头指令。')
    for k in (*LAYERS,'play'):
        if k in spec and type(spec[k]) is not bool:
            raise ValueError(k+' 需要布尔值。')
    if 'camera' in spec and spec['camera'] not in CAMERAS:
        raise ValueError('未知机位。')
    if 'finish' in spec and spec['finish'] not in ('walnut','mahogany','graphite'):
        raise ValueError('未知球桌材质。')
    if 'cueModel' in spec and spec['cueModel'] not in ('ebony','olive','rose'):
        raise ValueError('未知球杆。')
    if 'venue' in spec and spec['venue'] not in ('club','theatre','hall'):
        raise ValueError('未知球房。')
    if 'focus' in spec and spec['focus'] not in ('table','cue','contact'):
        raise ValueError('未知取景目标。')
    def number(x,lo,hi):
        return type(x) in (int,float) and lo<=x<=hi and math.isfinite(x)
    for k,low,high in [('azimuth',-360,360),('pitch',1,90),('distance',.17,12),('seek_ms',0,30000)]:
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
        self.director=dict(revision=0,version=self.room.version,settings={})

    def command(self,cmd,data):
        if cmd!='director':
            return super().command(cmd,data)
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
