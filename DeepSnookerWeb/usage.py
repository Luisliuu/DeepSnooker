"""Optional time-boxed, first-party statistics. Never persist game or user credentials."""
from collections import OrderedDict
from hashlib import sha256
from http.cookies import SimpleCookie, CookieError
from pathlib import Path
from queue import Queue, Empty, Full
from threading import Thread, Event
import json
import logging
import re
import secrets
import sqlite3
import time

OFFSET=28800
DAY=86400
ACTIVE=90
# Give independent five-second collectors three flush intervals to drain
# pre-midnight actions. A previous-day marker never counts as online today.
ROLLOVER_GRACE=15
TAG='__Host-DSDay'
KEEP=90
MANUAL={'/api/step','/api/activity','/api/enter','/api/reset','/api/decision',
        '/api/level','/api/undo','/api/redo','/api/cloth','/api/tactics','/api/suggest'}
COMPUTE={'/api/step','/api/preview','/api/cpu','/api/ai','/api/suggest','/api/tactics'}
def dayof(t):
    return (int(t)+OFFSET)//DAY

class Usage:
    def __init__(self,app,folder,report,clock=time.time):
        self.app=app
        self.folder=Path(folder)
        self.report=Path(report)
        self.clock=clock
        self.stop=Event()
        self.events=Queue(8192)
        self.rooms=getattr(app,'rooms',app)
        self.rooms.record_frame=self.frame_event
        self.worker=Thread(target=self.collect,daemon=True,name='table-usage')

    def frame_event(self,kind,duration,at=None):
        # The same bounded queue as manual actions. A blocked disk cannot stall play.
        try:
            self.events.put_nowait((int(self.clock()) if at is None else at,None,kind,duration))
        except Full:
            logging.warning('Skipped match summary: analytics queue full')

    def __call__(self,env,start):
        path=env.get('PATH_INFO')
        if path and path.startswith('/api/friend/'):
            path='/api/'+path[len('/api/friend/'):]
        post=env.get('REQUEST_METHOD')=='POST'
        if not ((post and path in (MANUAL|COMPUTE)) or
                (env.get('REQUEST_METHOD')=='GET' and path in ('/game','/duel','/studio','/flat'))):
            return self.app(env,start)
        def respond(status,headers,*args):
            try:
                now=int(self.clock())
                if status.startswith('503 ') and path in COMPUTE:
                    self.events.put_nowait((now,None,False))
                elif status.startswith('2') and not env.get('ds.viewer') and (not post or path in MANUAL):
                    d=dayof(now)
                    try: item=SimpleCookie(env.get('HTTP_COOKIE','')).get(TAG)
                    except CookieError:item=None
                    token=item.value if item else ''
                    if not re.fullmatch(str(d)+r'\.[0-9a-f]{32}',token):
                        token=str(d)+'.'+secrets.token_hex(16)
                        ttl=(d+1)*DAY-OFFSET-now
                        headers=list(headers)+[('Set-Cookie',f'{TAG}={token}; Path=/; Max-Age={ttl}; Secure; HttpOnly; SameSite=Lax')]
                    self.events.put_nowait((now,sha256(token.encode('ascii')).digest(),path=='/api/step'))
            except Full:
                pass
            except Exception:
                logging.warning('Skipped invalid usage event')
            return start(status,headers,*args)
        return self.app(env,respond)

    def collect(self):
        pending=[]
        db=None
        while True:
            try:
                if db is None:
                    db=Ledger(self.folder/'history.sqlite3')
                crowd=self.rooms.audience()
                if not pending:
                    for _ in range(self.events.qsize()):
                        try:pending.append(self.events.get_nowait())
                        except Empty:break
                now=int(self.clock())
                db.update(now,pending,crowd)
                pending.clear()
                tmp=self.report.with_suffix('.tmp')
                tmp.write_text(json.dumps(db.snapshot(now),separators=(',',':')),encoding='ascii')
                tmp.replace(self.report)
            except Exception:
                logging.exception('History update unavailable. Game unaffected.')
            if self.stop.is_set():
                if db:db.sql.close()
                return
            self.stop.wait(5)

    def __enter__(self):
        self.worker.start()
        return self
    def __exit__(self,*args):
        self.rooms.record_frame=None
        self.stop.set()
        self.worker.join(timeout=3)

class Ledger:
    def __init__(self,path):
        self.sql=sqlite3.connect(path,timeout=1)
        self.sql.executescript('''
            PRAGMA secure_delete=ON;
            CREATE TABLE IF NOT EXISTS today (k BLOB PRIMARY KEY, d INTEGER, recent INTEGER,
                seconds INTEGER, shots INTEGER) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS days (d INTEGER PRIMARY KEY, players INTEGER DEFAULT 0,
                seconds INTEGER DEFAULT 0, shots INTEGER DEFAULT 0, busy INTEGER DEFAULT 0,
                first INTEGER, last INTEGER);
            CREATE TABLE IF NOT EXISTS frames (
                d INTEGER PRIMARY KEY, started INTEGER DEFAULT 0, finished INTEGER DEFAULT 0,
                elapsed INTEGER DEFAULT 0, abandoned INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS audience (
                d INTEGER, q INTEGER, n INTEGER, tables_sum INTEGER, tables_peak INTEGER,
                players_sum INTEGER, players_peak INTEGER, viewers_sum INTEGER, viewers_peak INTEGER,
                PRIMARY KEY(d,q)) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS slots (d INTEGER, q INTEGER, n INTEGER, total INTEGER,
                peak INTEGER, stamp INTEGER, PRIMARY KEY(d,q)) WITHOUT ROWID;
        ''')
        self.waiting=OrderedDict()

    def update(self,now,events,crowd=None):
        sql=self.sql
        current=dayof(now)
        with sql:
            def ensure(d,at):
                sql.execute('INSERT OR IGNORE INTO days (d,first,last) VALUES(?,?,?)',(d,at,at))
            ensure(current,now)
            # The INSERT above takes the SQLite write lock. A second collector
            # can already have sampled a later day before this batch arrived.
            watermark=max(now,sql.execute('SELECT last FROM days ORDER BY d DESC LIMIT 1').fetchone()[0])
            current=dayof(watermark)
            oldest=dayof(watermark-ROLLOVER_GRACE)
            if oldest<current and sql.execute(
                    'SELECT 1 FROM days WHERE d=? AND players>0 AND NOT EXISTS '
                    '(SELECT 1 FROM today WHERE d=?)',(oldest,oldest)).fetchone():
                # A previous collector version may have purged the details.
                oldest=current
            deltas={}
            for event in sorted(events,key=lambda e:e[0]):
                ts,key,hit=event[:3]
                d=dayof(ts)
                if d>current or d<current-1: continue
                ensure(d,ts)
                if len(event)==4:
                    sql.execute('INSERT OR IGNORE INTO frames(d) VALUES(?)',(d,))
                    sql.execute('''UPDATE frames SET started=started+?, finished=finished+?,
                                elapsed=elapsed+?, abandoned=abandoned+? WHERE d=?''',
                                (hit=='start',hit=='finish',event[3] if hit=='finish' else 0,hit=='abandon',d))
                    continue
                if key is None:
                    sql.execute('UPDATE days SET busy=busy+1 WHERE d=?',(d,))
                    continue
                delta=deltas.setdefault(d,[0,0,0])
                delta[2]+=int(hit)
                if d<oldest:
                    # Late hits remain countable, their distinct owners and
                    # intervals do not. Never replace a whole day with a tail.
                    continue
                r=sql.execute('SELECT recent,seconds,shots FROM today WHERE k=? AND d=?',(key,d)).fetchone()
                last,elapsed,shots=r or self.waiting.get((d,key),(ts,0,0))
                gap=max(0,ts-last)
                if gap<=ACTIVE:
                    elapsed+=gap
                elif not shots:
                    elapsed=0
                last=max(ts,last)
                if hit or shots:
                    self.waiting.pop((d,key),None)
                    delta[0]+=int(r is None)
                    delta[1]+=elapsed-(r[1] if r else 0)
                    sql.execute('INSERT OR REPLACE INTO today VALUES(?,?,?,?,?)',(key,d,last,elapsed,shots+int(hit)))
                else:
                    self.waiting[(d,key)]=(last,elapsed,0)
                    self.waiting.move_to_end((d,key))
                    if len(self.waiting)>4096:self.waiting.popitem(last=False)
            for item,v in list(self.waiting.items()):
                if item[0]<oldest or now-v[0]>ACTIVE:self.waiting.pop(item,None)
            for d,(players,seconds,shots) in deltas.items():
                sql.execute('UPDATE days SET players=players+?,seconds=seconds+?,shots=shots+? WHERE d=?',
                            (players,seconds,shots,d))
            sql.execute('DELETE FROM today WHERE d<?',(oldest,))
            for table in ('days','slots','frames','audience'):
                sql.execute(f'DELETE FROM {table} WHERE d<?',(current-KEEP+1,))
            online=sql.execute('SELECT count(*) FROM today WHERE d=? AND recent>? AND recent<=?',
                               (current,watermark-ACTIVE,watermark)).fetchone()[0]
            if now<watermark:
                self.online=online
                return
            q=((now+OFFSET)%DAY)//900
            prev=sql.execute('SELECT first,last FROM days WHERE d=?',(current,)).fetchone()
            if prev[0]==prev[1] or now-prev[1]>=4:
                sql.execute('''INSERT INTO slots VALUES(?,?,1,?,?,?)
                    ON CONFLICT(d,q) DO UPDATE SET n=n+1,total=total+excluded.total,
                    stamp=CASE WHEN excluded.peak>peak THEN excluded.stamp ELSE stamp END,
                    peak=max(peak,excluded.peak)''',(current,q,online,online,now))
                if crowd is not None:
                    tables,players,viewers=crowd
                    sql.execute('''INSERT INTO audience VALUES(?,?,1,?,?,?,?,?,?)
                        ON CONFLICT(d,q) DO UPDATE SET n=n+1,
                        tables_sum=tables_sum+excluded.tables_sum,tables_peak=max(tables_peak,excluded.tables_peak),
                        players_sum=players_sum+excluded.players_sum,players_peak=max(players_peak,excluded.players_peak),
                        viewers_sum=viewers_sum+excluded.viewers_sum,viewers_peak=max(viewers_peak,excluded.viewers_peak)''',
                        (current,q,tables,tables,players,players,viewers,viewers))
                sql.execute('UPDATE days SET last=? WHERE d=?',(now,current))
            self.online=online

    def snapshot(self,now):
        return {'at':now,'online':self.online,
                'frames':list(self.sql.execute('SELECT d,started,finished,elapsed,abandoned FROM frames ORDER BY d')),
                'audience':list(self.sql.execute('SELECT * FROM audience ORDER BY d,q')),
                'days':list(self.sql.execute('SELECT d,players,seconds,shots,busy,first,last FROM days ORDER BY d')),
                'slots':list(self.sql.execute('SELECT d,q,n,total,peak,stamp FROM slots ORDER BY d,q'))}
