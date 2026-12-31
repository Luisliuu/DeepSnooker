"""Private frame journals. Only committed engine results enter the archive."""
from contextlib import closing, contextmanager
import hashlib
import json
import logging
import re
import secrets
import sqlite3
import time
import zlib
import career

from room_server import VERSIONS
from rooms import Reject

DAY = 86400
SCHEMA = 1
SHOT_FIELDS = """action clearance strike pots off_table flight first first_contacts events stop
done state points penalty foul reward player scratch duration ticks paths start initial_speed_m_s
cue_velocity omega caught_start pull nominated_ball free_ball_used free_ball_on""".split()


def dump(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=False, allow_nan=False)


def fingerprint(token):
    return hashlib.sha256(token.encode()).hexdigest()


def valid(value, size):
    return isinstance(value, str) and re.fullmatch('[a-f0-9]{%d}' % size, value)


def journal_event(cmd, before, result, data, now):
    """Small index for lists/statistics, plus full positions and exact animation for review."""
    state = result['state']
    shot = 'paths' in result
    plan = result.get('plan') or {}
    decisions = plan.get('decisions', [])
    if cmd == 'decision':
        choice = data['decision']
        field = {'nominate':'ball', 'place':'position', 'choose_break':'value'}.get(choice)
        decisions = [dict(decision=choice)]
        if field:
            decisions[0][field] = data.get(field)
    summary = dict(kind=cmd, at=now, shot=shot, player=result.get('player', before['turn']),
                   scores=state['scores'], turn=state['turn'], best=state['best'],
                   run=state['break_score'], done=state['done'], winner=state['winner'],
                   ending=state['ending'], decisions=decisions)
    payload = dict(before=before, state=state)
    if shot:
        summary.update(points=result['points'], penalty=result['penalty'], foul=result['foul'],
                       pots=result['pots'], first=result['first'], duration=result['duration'],
                       on=before['on'], action=result['action'], nomination=result.get('nominated_ball'),
                       free_ball=result.get('free_ball_used'), scratch=result['scratch'],
                       initial_speed_m_s=result.get('initial_speed_m_s'))
        summary['markers'] = career.markers(dict(result,before=before))
        summary['guide'] = data.get('_guide') if data.get('_guide') in career.GUIDES else 'unknown'
        payload.update({k:result[k] for k in SHOT_FIELDS if k in result})
        # A CPU decision may move the cue ball or replace the previous position.
        # The actual pre-impact layout is always result.start, not before.balls.
    return dump(summary), zlib.compress(dump(payload).encode(), 2)


class Records:
    def __init__(self, path, clock=time.time):
        self.path, self.clock = path, clock
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self.connect() as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.executescript("""
                CREATE TABLE IF NOT EXISTS frames(
                  id TEXT PRIMARY KEY, created INTEGER, updated INTEGER, mode TEXT, info TEXT,
                  cursor INTEGER, revision TEXT);
                CREATE TABLE IF NOT EXISTS participants(
                  owner TEXT, frame TEXT REFERENCES frames ON DELETE CASCADE, seat INTEGER,
                  PRIMARY KEY(owner,frame));
                CREATE TABLE IF NOT EXISTS events(
                  frame TEXT REFERENCES frames ON DELETE CASCADE, seq INTEGER,
                  summary TEXT, body BLOB, PRIMARY KEY(frame,seq));
                CREATE TABLE IF NOT EXISTS links(
                  token TEXT PRIMARY KEY, owner TEXT, frame TEXT REFERENCES frames ON DELETE CASCADE,
                  upto INTEGER, expires INTEGER, UNIQUE(owner,frame));
                CREATE INDEX IF NOT EXISTS frame_age ON frames(updated);
                CREATE INDEX IF NOT EXISTS seat_frame ON participants(frame);
                CREATE INDEX IF NOT EXISTS link_frame ON links(frame);
            """)
            db.executescript(career.SCHEMA)
        self.cleanup_at = 0
        self.cleanup()

    @contextmanager
    def connect(self, write=False):
        with closing(sqlite3.connect(self.path, timeout=.25)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            if write:
                db.execute('PRAGMA max_page_count=786432')
                db.execute('BEGIN IMMEDIATE')
            yield db

    def cleanup(self):
        now = int(self.clock())
        if now >= self.cleanup_at:
            with self.connect(True) as db:
                db.execute('DELETE FROM links WHERE expires<=?', (now,))
                db.execute('DELETE FROM frames WHERE updated<=?', (now-30*DAY,))
            self.cleanup_at = now+3600

    def capture(self, game, cmd, before, result, data, owners, mode):
        # Called under the game's write lock, never from a poll/preview animation.
        # A disk failure must not turn a committed stroke into a retried write.
        try:
            if cmd == 'reset':
                game.journal = None
                return
            if cmd == 'restore' or not any(owners):
                return
            self.cleanup()
            game.journal = self._record(getattr(game, 'journal', None), cmd, before,
                                        result, data, owners, mode)
        except Exception:
            game.journal = None
            logging.exception('Replay storage unavailable. Current game remains playable.')

    def _record(self, ref, cmd, before, result, data, owners, mode):
        move = cmd in ('undo','redo')
        now = int(self.clock())
        if not move:
            summary, blob = journal_event(cmd, before, result, data, now)
        with self.connect(True) as db:
            row = None
            if ref:
                row = db.execute('SELECT * FROM frames WHERE id=? AND revision=?', ref).fetchone()
                if row and not any(db.execute('SELECT 1 FROM participants WHERE frame=? AND owner=?',
                                              (ref[0], owner)).fetchone() for owner in owners if owner):
                    row = None
            if not row:
                if move:
                    return None
                fid, seq = secrets.token_hex(16), 0
                info = dict(schema=SCHEMA, versions=VERSIONS, level=before['level'],
                            cpu=before['cpu'], preset=before['preset'], initial=before['scores'],
                            prior_shots=before['shots'])
                if mode in career.ONLINE and data.get('_guide') in career.GUIDES:
                    info['guide'] = data['_guide']
                db.execute('INSERT INTO frames VALUES (?,?,?,?,?,0,NULL)', (fid,now,now,mode,dump(info)))
                for seat, owner in enumerate(owners):
                    if owner:
                        db.execute('INSERT OR IGNORE INTO participants VALUES (?,?,?)', (owner,fid,seat))
            else:
                fid, seq = row['id'], row['cursor']
            if move:
                seq += 1 if cmd == 'redo' else -1
                if seq < 0 or (seq and not db.execute('SELECT 1 FROM events WHERE frame=? AND seq=?',
                                                      (fid,seq)).fetchone()):
                    return None
                db.execute('DELETE FROM links WHERE frame=? AND upto>?', (fid,seq))
            else:
                db.execute('DELETE FROM events WHERE frame=? AND seq>?', (fid,seq))
                seq += 1
                db.execute('INSERT INTO events VALUES (?,?,?,?)', (fid,seq,summary,blob))
            rev = secrets.token_hex(12)
            db.execute('UPDATE frames SET cursor=?, revision=?, updated=? WHERE id=?', (seq,rev,now,fid))
            if move or result['state']['done']:
                career.update(db, fid)
            return fid, rev

    def request(self, owner, args):
        if not isinstance(args, dict):
            raise Reject(400, '回放请求无效。')
        op, fid, token = (args.get(k) for k in ('op','id','link'))
        if op == 'career':
            self.cleanup()
            return career.report(self,owner,args,int(self.clock())-30*DAY)
        if op not in ('list','read','shot','share','revoke'):
            raise Reject(400, '回放请求无效。')
        now = int(self.clock())
        self.cleanup()
        with self.connect(op in ('share','revoke')) as db:
            if op != 'list':
                # Keep access checks, link snapshot and body on the same database revision.
                if not db.in_transaction:
                    db.execute('BEGIN')
            if op == 'list':
                rows = db.execute("""SELECT f.*,p.seat FROM participants p JOIN frames f ON p.frame=f.id
                  WHERE p.owner=? AND f.cursor>0 AND f.updated>? ORDER BY f.updated DESC, f.rowid DESC""",
                                  (owner,now-30*DAY))
                results = []
                for row in rows:
                    item = self.describe(db,row,row['cursor'],False)
                    if item['shots']:
                        results.append(item)
                    if len(results)==100:
                        break
                return dict(frames=results)
            row = None
            if valid(token,48) and op in ('read','shot'):
                row = db.execute("""SELECT f.*,l.upto FROM frames f JOIN links l ON l.frame=f.id
                    WHERE l.token=? AND l.expires>? AND f.updated>?""",
                                 (fingerprint(token),now,now-30*DAY)).fetchone()
            elif not token and valid(fid,32):
                row = db.execute("""SELECT f.*,p.seat FROM participants p JOIN frames f ON f.id=p.frame
                    WHERE p.owner=? AND f.id=? AND f.updated>?""",(owner,fid,now-30*DAY)).fetchone()
            if not row:
                raise Reject(404, '找不到这份回放，或分享已失效。')
            fid = row['id']
            upto = row['upto'] if token else row['cursor']
            if op == 'shot':
                if not token and args.get('revision') != row['revision']:
                    raise Reject(409, '记录已变化，请重新打开本局。')
                seq = args.get('seq')
                if type(seq) is not int or not 1 <= seq <= upto:
                    raise Reject(404, '该杆不在回放范围内。')
                event = db.execute('SELECT summary,body FROM events WHERE frame=? AND seq=?',
                                   (fid,seq)).fetchone()
                if not event or not json.loads(event['summary'])['shot']:
                    raise Reject(404, '该杆不存在。')
                return json.loads(zlib.decompress(event['body']))
            if op == 'revoke':
                db.execute('DELETE FROM links WHERE owner=? AND frame=?',(owner,fid))
                return dict(ok=True)
            if op == 'share':
                if not upto or args.get('revision') != row['revision']:
                    raise Reject(409,'记录已变化，请重新打开后分享。')
                key = secrets.token_hex(24)
                db.execute('INSERT OR REPLACE INTO links VALUES (?,?,?,?,?)',
                           (fingerprint(key),owner,fid,upto,now+7*DAY))
                return dict(link=key,expires=now+7*DAY)
            item = self.describe(db,row,upto,True)
            if not token:
                item['shared'] = bool(db.execute('SELECT 1 FROM links WHERE frame=? AND owner=? AND expires>?',
                                                 (fid,owner,now)).fetchone())
            return item

    @staticmethod
    def describe(db, row, upto, detailed):
        item = dict(mode=row['mode'],created=row['created'],shots=0,**json.loads(row['info']))
        if 'seat' in row.keys():
            item.update(id=row['id'],seat=row['seat'],revision=row['revision'])
        if detailed:
            item['events'] = []
        for seq, raw in db.execute('SELECT seq,summary FROM events WHERE frame=? AND seq<=? ORDER BY seq',
                                   (row['id'],upto)):
            event = json.loads(raw)
            item['shots'] += int(event['shot'])
            if detailed:
                event.pop('markers',None)
                event.pop('guide',None)
                item['events'].append(dict(seq=seq,**event))
            item.update({k:event[k] for k in ('scores','done','winner','ending')})
        return item
