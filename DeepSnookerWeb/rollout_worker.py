"""A private pipe to a version-pinned WebApp. No worker listens on a network port."""
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor
from multiprocessing.connection import wait
from io import BytesIO
import logging
import multiprocessing
import os
from pathlib import Path
import sys
import threading
from queue import SimpleQueue, Empty
import time


def guard_parent():
    """Stop a pool child if its release process dies without closing the queue."""
    parent = multiprocessing.parent_process()

    def watch():
        wait([parent.sentinel])
        os._exit(1)

    threading.Thread(target=watch,daemon=True).start()


def serve_worker(pipe, folder, build, config):
    # A fresh interpreter per release prevents Python module and model cache mixing.
    sys.path.insert(0,str(folder))
    # The spawn bootstrap may have imported the launcher's copy.
    sys.modules.pop('round_store',None)
    import web_server as web
    from round_store import Ledger
    from rooms import Rooms
    if (folder/'compute09.py').exists():
        from compute09 import Scheduler
    else:
        from compute import Scheduler

    class ReleaseScheduler(Scheduler):
        def _new_pool(self):
            return ProcessPoolExecutor(max_workers=self.workers,mp_context=multiprocessing.get_context('spawn'),
                                       initializer=guard_parent)

    site = web.site_for(config['port'], origin=config.get('origin'))
    ledger = Ledger(config['db'],build,site.origin)
    pool = Rooms(config['tables'],jobs=config['jobs'],ledger=ledger)
    args = {'usage': config['stats']} if hasattr(web, 'Friends') else {}
    app = web.WebApp(site, pool, save_key=config['key'], **args)
    events = SimpleQueue()
    if config['stats'] and hasattr(pool,'audience'):
        pool.record_frame = lambda k,d: events.put((k,d,int(time.time())))
        for seat in pool.seats.values():
            if seat.friend:
                seat.friend.record = pool.record_frame
    lock = threading.Lock()

    def describe():
        return dict(pid=os.getpid(),core=ledger.core, friends=hasattr(app,'friends'),
                    prefixes=sorted({p.split('/')[2] for p in app.assets if p.startswith('/static/')}))

    def load_home(path):
        assets = web.read_assets(portal=path,**args)
        if not all(assets[k][1] and b'</html>' in assets[k][1].lower() for k in web.PORTAL):
            raise ValueError('Invalid portal pages')
        # Never mutate the dictionary seen by an in-flight request.
        previous = {k:v for k,v in app.assets.items() if k.startswith('/static/')}
        app.assets = {**previous, **assets}
        return describe()

    def request(env, body):
        capture = []
        env['wsgi.input'] = BytesIO(body)
        response = b''.join(app(env,lambda status,headers:capture.append((status,headers))))
        if ledger.failed:
            raise RuntimeError('Recovery ledger unavailable')
        return (*capture[0], response, bool(env.get('ds.viewer')))

    def run(number, cmd, payload):
        try:
            if ledger.failed:
                raise RuntimeError('Worker requires recovery')
            if cmd == 'http':
                value = request(*payload)
            elif cmd == 'sweep':
                value = pool.sweep()
            elif cmd == 'audience':
                data=[]
                try:
                    while True:
                        data.append(events.get_nowait())
                except Empty:
                    pass
                value=(pool.audience() if hasattr(pool,'audience') else (0,0,0), data)
            elif cmd == 'home':
                value = load_home(payload)
            elif cmd == 'health':
                value = describe()
            elif cmd == 'test_shot':
                trial = Rooms(1,jobs=1)
                trial.scheduler = scheduler
                seat = trial.enter(None,'127.0.0.1')
                trial.handle(*seat,'reset',dict(version=1,mode='match',preset='rack',cpu=1),None)
                state = trial.handle(*seat,'step',dict(version=2,action=dict(azimuth_deg=90,drive=.1)),None)['state']
                value = state['shots']==1 and state['version']==3
            else:
                raise ValueError('Unknown worker command')
            reply = (number,True,value)
        except Exception as exc:
            logging.exception('Release worker request failed')
            reply = (number,False,type(exc).__name__)
        with lock:
            pipe.send(reply)

    with ReleaseScheduler(config['jobs'],max(0,config['tables']-config['jobs'])) as scheduler:
        pool.scheduler = scheduler
        with ThreadPoolExecutor(max_workers=config['tables']+10) as executor:
            pipe.send((0,True,describe()))
            try:
                while True:
                    item = pipe.recv()
                    if item is None:
                        break
                    executor.submit(run,*item)
            except (EOFError, BrokenPipeError):
                pass
    ledger.db.close()


class Worker:
    def __init__(self, folder, build, config):
        ctx = multiprocessing.get_context('spawn')
        self.pipe, other = ctx.Pipe()
        self.build = build
        self.lock = threading.Lock()
        self.requests = {}
        self.number = self.inflight = self.errors = 0
        self.proc = ctx.Process(target=serve_worker, args=(other,Path(folder),build,config))
        self.proc.start()
        other.close()
        try:
            if not self.pipe.poll(70):
                raise TimeoutError('Worker did not start')
            self.meta = self.pipe.recv()[2]
        except BaseException:
            self.close()
            raise
        self.reader = threading.Thread(target=self._receive,daemon=True)
        self.reader.start()

    def _receive(self):
        try:
            while True:
                n,ok,result = self.pipe.recv()
                with self.lock:
                    future = self.requests.pop(n,None)
                if future:
                    if ok:
                        future.set_result(result)
                    else:
                        future.set_exception(RuntimeError(result))
        except (OSError, EOFError):
            with self.lock:
                for f in self.requests.values():
                    f.set_exception(ConnectionError('Worker stopped'))
                self.requests.clear()

    def call(self, command, payload=None, timeout=110):
        with self.lock:
            if not self.proc.is_alive():
                raise ConnectionError('Worker unavailable')
            self.number += 1
            number = self.number
            future = self.requests[number] = Future()
            try:
                self.pipe.send((number,command,payload))
            except BaseException:
                del self.requests[number]
                raise
        return future.result(timeout)

    def close(self):
        if self.proc.is_alive():
            try:
                self.pipe.send(None)
            except (EOFError, OSError):
                pass
            self.proc.join(12)
            if self.proc.is_alive():
                self.proc.terminate()
        self.proc.join(5)
        self.pipe.close()
