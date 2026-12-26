"""Server clock, append-only revisions, one shared catalogue for both editors."""
import json
import re
import sqlite3
import time
from contextlib import closing
from core import digest, pack, insist, validate

LIMIT=32
PAGE=25
def clock():return int(time.time()*1000)

def phase(row,now):
    if row['op']=='delete':return 'deleted'
    if row['withdrawn']:return 'withdrawn'
    if row['item']['until'] and now>=row['item']['until']:return 'expired'
    if row['start']>now:return 'scheduled'
    return 'live'

def ordering(row):
    return (-row['pin'],-row['start'],-row['at'],row['id'])

def active(rows,now):
    return sorted([x for x in rows if phase(x,now)=='live'],key=ordering)

def ticker(item):
    return dict(zh=item['line'] or item['title'],en=item['lineEn'] or item['titleEn'] or
                'New announcement on the home page.',until=item['until'])

def entry(old,cmd,rid,now,actor):
    insist(type(cmd) is dict)
    op=cmd.get('op')
    target=cmd.get('target')
    insist(isinstance(target,str) and (not target or re.fullmatch('[0-9a-f]{32}',target)))
    insist(op in ('save','pin','unpin','withdraw','delete','restore'))
    insist((not target and op=='save') or old,'找不到公告，请刷新。',409)
    if op in ('delete','restore'):
        insist((phase(old,now)=='deleted')==(op=='restore'),'该条公告的删除状态已变化，请刷新。',409)
    elif old:
        insist(phase(old,now) in ('live','scheduled'),'该公告已结束，可从历史记录复制。',409)
    row=dict(old or {},id=target or rid,revision=rid,at=now,actor=actor,op=op,withdrawn=False)
    if op=='save':
        insist(set(cmd)=={'op','target','item','start','pinned'})
        item=validate(cmd['item'])
        start=cmd['start']
        insist(type(start) is int and 0<=start<=4102444800000 and type(cmd['pinned']) is bool)
        insist(not start or start>now,'预约时间已过，请重新设置或选择立即发布。')
        insist(not item['until'] or item['until']>(start or now),'截止时间必须晚于发布时间。')
        if item['ticker']:
            insist(len(json.dumps(ticker(item),ensure_ascii=True).replace('<',r'\u003c'))<=1550,'请缩短滚动提醒。')
        keep=old and phase(old,now)=='live' and not start
        row.update(item=item,start=start or (old['start'] if keep else now),
                   pin=((old or {}).get('pin') or now) if cmd['pinned'] else 0,
                   op='edit' if old else 'create',content=rid)
    else:
        insist(set(cmd)=={'op','target'})
        if op in ('withdraw','delete','restore'):row['withdrawn']=True
        else:
            insist(bool(old['pin'])==(op=='unpin'),'置顶状态已变化，请刷新。',409)
            row['pin']=now if op=='pin' else 0
    return row

class Catalog:
    def __init__(self,path,legacy=None):
        self.path=path
        with closing(sqlite3.connect(path)) as db,db:
            db.execute('CREATE TABLE IF NOT EXISTS revisions(seq INTEGER PRIMARY KEY, rid TEXT UNIQUE, id TEXT, body BLOB)')
            db.execute('CREATE INDEX IF NOT EXISTS by_id ON revisions(id,seq)')
            db.execute('CREATE TABLE IF NOT EXISTS latest(id TEXT PRIMARY KEY, seq INTEGER)')
            if legacy and legacy.get('notice') and not db.execute('SELECT 1 FROM revisions LIMIT 1').fetchone():
                key=legacy['revision']
                self.add(db,dict(id=key,revision=key,content=key,item=legacy['notice'],actor='legacy',
                                 op='import',pin=0,at=clock(),start=clock(),withdrawn=False))
    @staticmethod
    def add(db,row):
        seq=db.execute('INSERT INTO revisions(rid,id,body) VALUES (?,?,?)',
                       (row['revision'],row['id'],pack(row))).lastrowid
        db.execute('INSERT OR REPLACE INTO latest VALUES (?,?)',(row['id'],seq))
    def run(self,action='status',version='',cmd=None,rid='',actor='device',now=None):
        now=clock() if now is None else now
        with closing(sqlite3.connect(self.path,timeout=5)) as db,db:
            db.execute('BEGIN IMMEDIATE' if action!='status' else 'BEGIN')
            def stamp():
                return digest(str(db.execute('SELECT rid FROM revisions ORDER BY seq DESC LIMIT 1').fetchone()).encode())
            rows={}
            latest={}
            for raw, in db.execute('SELECT body FROM latest JOIN revisions USING(seq)'):
                x=json.loads(raw)
                latest[x['id']]=x
                if phase(x,now) in ('live','scheduled'):rows[x['id']]=x
            if action=='projection':return active(rows.values(),now)
            page=0
            if action=='status':
                if cmd is not None:
                    insist(type(cmd) is dict and set(cmd)=={'page'})
                    page=cmd['page']
                    insist(type(page) is int and 0<=page<=1000000)
            else:
                insist(action in ('update','check') and re.fullmatch('[0-9a-f]{32}',rid) and type(cmd) is dict)
                insist(version==stamp(),'其他管理员或本机已更新公告，请刷新后核对。',409)
                insist(isinstance(cmd.get('target'),str))
                row=entry(latest.get(cmd['target']),cmd,rid,now,actor)
                rows[row['id']]=row
                if row['withdrawn']:rows.pop(row['id'])
                insist(len(rows)<=LIMIT,'最多同时保留 32 条展示中或待发布公告。')
                if action=='update':
                    insist(not db.execute('SELECT 1 FROM revisions WHERE rid=?',(rid,)).fetchone(),'该请求已处理。',409)
                    self.add(db,row)
                    latest[row['id']]=row
            current=active(rows.values(),now)+sorted([x for x in rows.values() if phase(x,now)=='scheduled'],key=lambda x:x['start'])
            deleted=sorted((x for x in latest.values() if x['op']=='delete'),key=lambda x:-x['at'])
            # One deletion hides all versions from normal history. Restore never republishes.
            records=[]
            skip=page*PAGE
            for key,raw in db.execute('SELECT id,body FROM revisions ORDER BY seq DESC'):
                if latest[key]['op']=='delete':continue
                if skip:
                    skip-=1
                    continue
                x=json.loads(raw)
                records.append(dict(x,latest=latest[key]['revision']==x['revision']))
                if len(records)>PAGE:break
            return dict(version=stamp(),revision=rid,previewOnly=action=='check',items=current,now=now,page=page,
                        trash=deleted[page*PAGE:(page+1)*PAGE],trashMore=len(deleted)>(page+1)*PAGE,
                        records=records[:PAGE],more=len(records)>PAGE)

