"""Stable loopback gateway for blue/green releases. Administration is local files only."""
from contextlib import ExitStack, closing, nullcontext
import argparse
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import shutil
import subprocess
import sqlite3
import sys
import tempfile
import threading
import time
import uuid

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
from round_store import connect, identity, initialise
from rollout_worker import Worker
from web_assets import public_files

NAME = re.compile(r'[A-Za-z0-9][A-Za-z0-9_-]{0,63}')
HOME = tuple(path.removeprefix('home/') for path in public_files() if path.startswith('home/'))
PUBLIC = ('/', '/match','/practice','/tutorial','/docs','/healthz','/api/versions','/api/layouts')
FIELDS = ('REQUEST_METHOD','PATH_INFO','QUERY_STRING','CONTENT_TYPE','CONTENT_LENGTH','REMOTE_ADDR',
          'HTTP_HOST','HTTP_ORIGIN','HTTP_COOKIE','HTTP_X_DEEPSNOOKER_ROOM','HTTP_X_DEEPSNOOKER_SAVE',
          'HTTP_X_REAL_IP','HTTP_SEC_FETCH_SITE','HTTP_ACCEPT_ENCODING','HTTP_IF_NONE_MATCH','wsgi.url_scheme')


def atomic(file, data):
    tmp = file.with_name(file.name+'.'+uuid.uuid4().hex+'.tmp')
    with tmp.open('x',encoding='utf8') as f:
        json.dump(data,f,ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    tmp.replace(file)


def read(file):
    return json.loads(file.read_bytes())


def check_name(name):
    if not isinstance(name,str) or not NAME.fullmatch(name):
        raise ValueError('Use a release identifier with letters, numbers, hyphen or underscore')
    return name


def manifest(folder):
    return {p.relative_to(folder).as_posix():hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(folder.rglob('*')) if p.is_file() and '__pycache__' not in p.parts}


def verify(folder):
    actual = manifest(folder)
    actual.pop('manifest.json',None)
    if read(folder/'manifest.json') != actual:
        raise ValueError('Release checksum mismatch: '+folder.name)
    return folder/'app'


def backup(root, settings):
    dest = root/'backups'/(time.strftime('%Y%m%d-%H%M%S')+'-'+uuid.uuid4().hex[:8])
    dest.mkdir(parents=True,mode=0o700)
    for path in (Path(settings['db']),Path(settings['key']).parents[1]/'history.sqlite3'):
        if path.is_file():
            with closing(sqlite3.connect(path,timeout=10)) as src, closing(sqlite3.connect(dest/path.name)) as dst:
                src.backup(dst)
                if dst.execute('PRAGMA quick_check').fetchone()!=('ok',):
                    raise RuntimeError('Invalid backup')
    key = Path(settings['key'])
    if key.exists():
        shutil.copyfile(key,dest/'resume.key')
        (dest/'resume.key').chmod(0o600)
    shutil.copyfile(root/'active.json',dest/'active.json')
    return dest.name


def response(start,status,msg):
    raw = json.dumps({'error':msg},ensure_ascii=False).encode()
    start(status,[('Content-Type','application/json'),('Cache-Control','private, no-store'),
                  ('Content-Length',str(len(raw)))])
    return [raw]


class Gateway:
    def __init__(self,root,settings):
        import web_server
        if (HERE/'compute09.py').exists():
            import compute09 as compute
        else:
            import compute
        self.heavy,self.reject = compute.HEAVY,web_server.Reject
        self.site = web_server.site_for(settings['port'],origin=settings['origin'])
        self.cookie = web_server.cookie_value
        self.root,self.cfg = root,settings
        self.limit = settings['tables']
        self.lock = threading.RLock()
        self.updating = set()
        self.users = {}
        self.workers = {}
        self.gate = compute.Scheduler(settings['jobs'],self.limit-settings['jobs'])
        self.record = read(root/'active.json')
        self.previous_backup = None
        self.last_report = None
        self.record_frame = None
        self.started = time.monotonic()
        self.empty_since = {}
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self.manage,daemon=True)
        if (root/'config.json').exists() and not all(Path(settings[k]).is_file() for k in ('db','key')):
            raise RuntimeError('Private recovery files missing. Restore the original database and key.')
        initialise(settings['db'], self.site.origin)
        self.db = connect(settings['db'])
        builds = self.owners() | {self.active}
        if len(builds)>2:
            raise RuntimeError('More than two live versions')
        try:
            for name in builds:
                self.workers[name] = self.boot(name)
        except BaseException:
            self.close()
            raise

    @property
    def active(self):
        return self.record['active']

    def owners(self):
        return {r[0] for r in self.db.execute('SELECT DISTINCT build FROM tables')}

    def boot(self,name):
        folder = verify(self.root/'releases'/check_name(name))
        w = Worker(folder,name,self.cfg)
        try:
            portal = self.record.get('portal',{}).get(name)
            if portal:
                w.meta = w.call('home',verify(self.root/'portals'/check_name(portal)))
            self.probe(w)
            with self.gate.slot('step'):
                if not w.call('test_shot',timeout=20):
                    raise RuntimeError('Trial shot failed')
            return w
        except BaseException:
            w.close()
            raise

    def probe(self,w):
        from urllib.parse import urlsplit
        for path in ('/healthz','/match','/practice','/api/versions'):
            env = dict(REQUEST_METHOD='GET', PATH_INFO=path, HTTP_HOST=urlsplit(self.site.origin).netloc,
                       HTTP_X_REAL_IP='127.0.0.1', REMOTE_ADDR='127.0.0.1')
            status,_,body,_ = w.call('http',(env,b''),timeout=8)
            if not status.startswith('200 ') or not body:
                raise RuntimeError('Health check failed: '+path)
            if path=='/healthz' and not json.loads(body)['ok']:
                raise RuntimeError('Unhealthy release')

    def switch(self,target, *, automatic=False):
        check_name(target)
        with self.lock:
            old = self.active
            if target==old:
                raise ValueError('Already active')
            if target not in self.workers and len(self.workers)>=2:
                raise RuntimeError('Previous release is still draining')
            w = self.workers.get(target)
        if not automatic:
            self.previous_backup = backup(self.root,self.cfg)
        fresh = w is None
        if fresh:
            w = self.boot(target)
        try:
            self.probe(w)
            with self.lock:
                current = self.workers.get(old)
                if current and (w.meta['core'],w.meta['friends']) != (current.meta['core'],current.meta['friends']):
                    raise RuntimeError('Incompatible core or game modes. Migration required.')
                record = dict(self.record,active=target,previous=None if automatic else old,
                              prior_portal=None)
                atomic(self.root/'active.json',record)
                self.workers[target] = w
                self.record = record
                self.empty_since.clear()
        except BaseException:
            if fresh:
                w.close()
            raise

    def update_home(self, name):
        # Versions keep their own gameplay assets. Only the portal is replaceable.
        w = self.workers[self.active]
        folder = verify(self.root/'portals'/check_name(name)) if name else None
        if len(w.meta['prefixes'])>=12 and name:
            raise ValueError('Publish a new build before adding more portal versions')
        old = self.record.get('portal',{}).get(self.active)
        record = dict(self.record,portal={**self.record.get('portal',{}),self.active:name},
                      prior_portal=old)
        w.meta = w.call('home',folder)
        try:
            atomic(self.root/'active.json',record)
        except BaseException:
            w.meta = w.call('home',verify(self.root/'portals'/old) if old else None)
            raise
        self.record = record

    def target(self,env,data):
        path = env['PATH_INFO']
        active = self.active
        if path.startswith('/static/'):
            prefix = path.split('/')[2]
            for w in self.workers.values():
                if prefix in w.meta['prefixes']:
                    return w.build,None
        if path in PUBLIC or path.startswith('/home/'):
            return active,None
        friend = path=='/duel' or path.startswith('/api/friend/')
        token = identity(self.cookie(env.get('HTTP_COOKIE',''),self.site.cookie+('Friend' if friend else '')))
        row = None
        if token:
            if friend:
                row = self.db.execute('SELECT build,id FROM tables WHERE member1=? OR member2=?',
                                      (token,token)).fetchone()
                if not row:
                    row = self.db.execute('SELECT build,id FROM tables JOIN viewers ON id=room WHERE digest=? AND viewers.seen>?',
                                          (token,time.time()-45)).fetchone()
            else:
                row = self.db.execute('SELECT build,id FROM tables WHERE id=?',('P:'+token,)).fetchone()
        if not row and path=='/api/friend/join' and isinstance(data.get('code'),str):
            row = self.db.execute('SELECT build,id FROM tables WHERE id=?',('F:'+data['code'],)).fetchone()
        if not row and path=='/api/friend/watch' and isinstance(data.get('code'),str):
            row = self.db.execute('SELECT build,id FROM tables JOIN watches ON id=room WHERE digest=?',
                                  (identity(data['code']),)).fetchone()
        return row if row else (active,None)

    def __call__(self,env,start):
        path = env['PATH_INFO']
        length = int(env.get('CONTENT_LENGTH') or 0)
        if length>16384:
            return response(start,'413 Payload Too Large','请求过大。')
        body = env['wsgi.input'].read(length) if length else b''
        data = {}
        if body and path in ('/api/reset','/api/friend/join','/api/friend/watch'):
            try:
                value = json.loads(body)
                if isinstance(value,dict):
                    data = value
            except (ValueError,RecursionError):
                pass
        # Never accept routing or control fields from the network.
        req = {k:env[k] for k in FIELDS if k in env}
        with self.lock:
            build,key = self.target(req,data)
            if key in self.updating:
                return response(start,'503 Service Unavailable','正在切换新球局，请稍后重试。')
            if path=='/api/reset' and build!=self.active and data.get('newFrame') is True:
                if self.users.get(key):
                    return response(start,'409 Conflict','请等待上一杆结束后再开局。')
                req['ds.replace'] = build
                build = self.active
            w = self.workers.get(build)
            if not w:
                return response(start,'503 Service Unavailable','正在恢复原球桌。')
            if 'ds.replace' in req:
                self.updating.add(key)
            if key:
                self.users[key] = self.users.get(key,0)+1
            w.inflight += 1
        try:
            cmd = path.rsplit('/',1)[-1]
            heavy = env['REQUEST_METHOD']=='POST' and cmd in self.heavy
            with self.gate.slot(cmd) if heavy else nullcontext():
                status,headers,raw,viewer = w.call('http',(req,body))
                env['ds.viewer'] = viewer
            with self.lock:
                if status.startswith('500'):
                    w.errors += 1
                elif status.startswith('2') and heavy:
                    w.errors = 0
            start(status,headers+[('X-DeepSnooker-Build',build)])
            return [raw]
        except self.reject as exc:
            return response(start,'503 Service Unavailable',str(exc))
        except (OSError,EOFError,RuntimeError,TimeoutError):
            with self.lock:
                w.errors += 1
            return response(start,'503 Service Unavailable','正在恢复服务，请同步球局，不要重复出杆。')
        finally:
            with self.lock:
                if key:
                    self.users[key] -= 1
                    if not self.users[key]:
                        del self.users[key]
                    self.updating.discard(key)
                w.inflight -= 1

    def audience(self):
        with self.lock:
            workers=list(self.workers.values())
        counts=[0,0,0]
        for worker in workers:
            current,events=worker.call('audience',timeout=4)
            counts=[a+b for a,b in zip(counts,current)]
            if self.record_frame:
                for event in events:
                    self.record_frame(*event)
        return tuple(counts)

    def sweep(self):
        try:
            result = self._sweep()
        except (OSError,EOFError,RuntimeError,TimeoutError):
            if not self.last_report:
                raise
            # The monitor thread must survive a worker exit. Preserve the last
            # counts and explicitly flag the incomplete sample for operators.
            return dict(self.last_report,degraded=True)
        self.last_report = result
        return result

    def _sweep(self):
        with self.lock:
            workers = list(self.workers.values())
            active = self.active
        if not workers:
            raise RuntimeError('Restarting workers')
        rows,events,counts = [],[],{}
        cached = 0
        matchmaking = None
        for w in workers:
            report = w.call('sweep',timeout=6)
            # Only the active build accepts new tickets. Daily totals share one ledger.
            if w.build == active:
                matchmaking = report.get('matchmaking')
            cached += report['cached']
            for t in report['tables']:
                rows.append(dict(t,slot=len(rows)+1,build=w.build))
            events.extend(report['events'])
            for key,count in report['counts'].items():
                counts[key] = counts.get(key,0)+count
        return dict(report,matchmaking=matchmaking if self.active == active else None,
                    tables=rows,used=len(rows),cached=cached,capacity=self.limit,
                    free=self.limit-len(rows),counts=counts,events=sorted(events,key=lambda e:e['ago'])[:16],
                    uptime=int(time.monotonic()-self.started),active=self.active,
                    workers={w.build:dict(pid=w.meta['pid'],requests=w.inflight) for w in workers},
                    jobs=self.gate.running,peak=self.gate.stats['peak'],waiting=len(self.gate.waiting),
                    degraded=False,sampled=int(time.time()))

    def maintain(self):
        for name,w in list(self.workers.items()):
            try:
                w.call('health',timeout=3)
                if w.errors>=3:
                    raise RuntimeError('Repeated server errors')
            except Exception:
                logging.exception('Worker failed: %s',name)
                fallback = self.record.get('previous')
                if name==self.active and fallback:
                    try:
                        self.switch(fallback,automatic=True)
                    except Exception:
                        logging.exception('Fallback unavailable, recovering original worker')
                with self.lock:
                    if w.inflight:
                        continue
                    self.workers.pop(name)
                w.close()
                with self.lock:
                    required = name==self.active or name in self.owners()
                if required:
                    replacement = self.boot(name)
                    with self.lock:
                        self.workers[name] = replacement
                continue
            with self.lock:
                if name==self.active or w.inflight or name in self.owners():
                    self.empty_since.pop(name,None)
                    continue
                if time.monotonic()-self.empty_since.setdefault(name,time.monotonic()) < self.cfg['grace']:
                    continue
                self.workers.pop(name)
            w.close()
        with self.lock:
            missing = (self.owners() | {self.active}) - self.workers.keys()
        for name in missing:
            new = self.boot(name)
            with self.lock:
                self.workers[name] = new

    def manage(self):
        while not self.stop.wait(.5):
            request = self.root/'request.json'
            try:
                if request.exists():
                    op = read(request)
                    result = dict(id=op['id'])
                    try:
                        if op['expect']!=self.active:
                            raise RuntimeError('Active release changed')
                        if op['cmd']=='publish':
                            self.switch(op['target'])
                        elif op['cmd']=='rollback':
                            self.switch(self.record['previous'])
                        elif op['cmd']=='home':
                            self.update_home(op['target'])
                        elif op['cmd']=='undo-home':
                            self.update_home(self.record.get('prior_portal'))
                        else:
                            raise ValueError('Invalid operation')
                        result.update(ok=True,active=self.active,backup=self.previous_backup)
                    except Exception as e:
                        logging.exception('Release not applied')
                        result.update(ok=False,error=str(e))
                    atomic(self.root/'result.json',result)
                    request.unlink()
                self.maintain()
            except Exception:
                logging.exception('Rollout monitor failure')
                self.stop.wait(1)

    def close(self):
        self.stop.set()
        if self.thread.is_alive():
            self.thread.join(90)
        for w in self.workers.values():
            w.close()
        self.gate.close()
        self.db.close()


def stage(root, name, src, *, portal=False):
    """Stage a trusted, immutable release; never copy an entire workspace."""
    dest = root/('portals' if portal else 'releases')/check_name(name)
    dest.parent.mkdir(parents=True,exist_ok=True)
    if dest.exists():
        raise FileExistsError('Build labels are immutable: '+name)
    with tempfile.TemporaryDirectory(dir=dest.parent) as directory:
        release = Path(directory)/'release'
        out = release/'app'
        out.mkdir(parents=True)
        if portal:
            files = [(src/f,out/f) for f in HOME]
        elif (src/'DeepSnookerWeb'/'web_server.py').exists():
            paths = subprocess.check_output(['git','-C',str(src),'ls-files','-z','--',
                'DeepSnooker','DeepSnookerStudio/studio','DeepSnookerWeb','versions.toml'])
            files = [(src/p,release/p.replace('DeepSnookerWeb/','app/',1))
                     for p in paths.decode().strip('\0').split('\0')]
        else:
            if not all((src/k).is_file() for k in ('web_server.py','rooms.py','round_store.py','studio/serve.py')):
                raise ValueError('Expected a prepared application directory')
            files = [(f,out/f.relative_to(src)) for f in src.rglob('*')
                     if f.is_file() and '__pycache__' not in f.parts and f.suffix!='.pyc']
        for f,dst in files:
            if f.is_symlink() or 'runs' in f.relative_to(src).parts or f.suffix in ('.key','.sqlite3','.pem'):
                raise ValueError('Refusing private or linked data')
            dst.parent.mkdir(parents=True,exist_ok=True)
            shutil.copyfile(f,dst)
        atomic(release/'manifest.json',manifest(release))
        release.rename(dest)
    return dest


def operate(root,cmd,target=None):
    op = dict(cmd=cmd,target=target,id=uuid.uuid4().hex,expect=read(root/'active.json')['active'])
    request = root/'request.json'
    tmp = root/(op['id']+'.json')
    atomic(tmp,op)
    try:
        os.link(tmp,request)
    finally:
        tmp.unlink()
    deadline = time.monotonic()+150
    while time.monotonic()<deadline:
        if not request.exists() and (root/'result.json').exists():
            result = read(root/'result.json')
            if result['id']==op['id']:
                if not result['ok']:
                    raise RuntimeError(result['error'])
                return result
        time.sleep(.25)
    raise TimeoutError('No acknowledgement. Inspect status before retrying.')


def serve(root,cfg):
    from waitress import create_server
    from usage import Usage
    from table_watch import TableWatch
    report = Path(cfg['report'])
    report.mkdir(mode=0o700,parents=True,exist_ok=True)
    with ExitStack() as stack:
        guard = stack.enter_context((root/'instance.lock').open('a+b'))
        if os.name=='nt':
            import msvcrt
            guard.seek(0)
            msvcrt.locking(guard.fileno(),msvcrt.LK_NBLCK,1)
        else:
            import fcntl
            fcntl.flock(guard,fcntl.LOCK_EX | fcntl.LOCK_NB)
        gateway = Gateway(root,cfg)
        stack.callback(gateway.close)
        port = cfg['port']
        app = gateway
        if cfg['stats']:
            app = stack.enter_context(Usage(gateway,Path(cfg['key']).parents[1],report/f'usage-{port}.json'))
        server = create_server(app,host='127.0.0.1',port=port,threads=cfg['tables']+10,
                        connection_limit=128,max_request_header_size=16384,
                        max_request_body_size=16385,channel_timeout=110,
                        expose_tracebacks=False,ident='DeepSnooker')
        stack.callback(server.close)
        stack.enter_context(TableWatch(gateway,port,directory=report))
        gateway.thread.start()
        print('Ready',gateway.site.origin,gateway.active,flush=True)
        server.run()


def main():
    cli = argparse.ArgumentParser(description='DeepSnooker local release manager')
    cli.add_argument('--root',required=True,type=Path,help='Private directory outside the release tree')
    sub = cli.add_subparsers(dest='cmd',required=True)
    first = sub.add_parser('init')
    first.add_argument('build')
    first.add_argument('--port',type=int,default=8791)
    first.add_argument('--origin')
    first.add_argument('--tables',type=int,default=32)
    first.add_argument('--jobs',type=int,default=2)
    first.add_argument('--grace',type=int,default=120)
    first.add_argument('--usage-dir',type=Path)
    first.add_argument('--report',type=Path)
    for name in ('publish','stage','home'):
        p = sub.add_parser(name)
        p.add_argument('build')
        p.add_argument('--source',type=Path)
    for name in ('serve','status','rollback','undo-home','backup'):
        sub.add_parser(name)
    args = cli.parse_args()
    os.umask(0o077)
    root = args.root.resolve()
    root.mkdir(parents=True,mode=0o700,exist_ok=True)
    if args.cmd=='init':
        if (root/'active.json').exists() or (root/'config.json').exists():
            cli.error('Already configured')
        if not (1<=args.jobs<=min(2,args.tables) and args.tables<=32 and args.grace>=0):
            cli.error('Require 1–32 tables, 1–2 jobs and non-negative grace')
        if args.usage_dir and not args.origin:
            cli.error('Statistics require an HTTPS origin')
        from web_server import site_for
        site = site_for(args.port,origin=args.origin)
        verify(root/'releases'/check_name(args.build))
        folder = (args.usage_dir or root).resolve()
        key = folder/'private'/'resume.key'
        from saves import read_key
        read_key(key)
        cfg = dict(port=site.port,origin=args.origin,tables=args.tables,jobs=args.jobs,
                   grace=args.grace,stats=bool(args.usage_dir),db=str(root/'tables.sqlite3'),
                   key=str(key),report=str((args.report or root/'runs').resolve()))
        initialise(cfg['db'],site.origin)
        atomic(root/'config.json',cfg)
        atomic(root/'active.json',dict(active=args.build,previous=None))
    elif args.cmd in ('stage','publish','home'):
        if args.source or args.cmd=='stage':
            stage(root,args.build,(args.source or HERE.parent).resolve(),portal=args.cmd=='home')
        if args.cmd!='stage':
            print(operate(root,args.cmd,args.build))
    elif args.cmd=='serve':
        serve(root,read(root/'config.json'))
    elif args.cmd=='status':
        cfg = read(root/'config.json')
        print(read(root/'active.json'))
        with closing(connect(cfg['db'])) as db:
            print('Saved tables',db.execute('SELECT build,count(*) FROM tables GROUP BY build').fetchall())
        monitor = Path(cfg['report'])/('tables-%s.js'%cfg['port'])
        if monitor.is_file():
            snap = json.loads(monitor.read_text('utf8').split('(',1)[1].rsplit(')',1)[0])
            print('Snapshot age',round(time.time()-snap['updated'],1),'s',
                  {k:snap.get(k) for k in ('running','workers','used','cached','waiting','peak')})
    elif args.cmd=='backup':
        print(backup(root,read(root/'config.json')))
    else:
        print(operate(root,args.cmd))


if __name__=='__main__':
    main()
