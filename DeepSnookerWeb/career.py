"""Owner-scoped frame aggregates. No paths, emails or opponent identifiers are retained."""
import coach
import json
import logging
import math
import zlib
from collections import Counter

from rooms import Reject

SIZES = {'rack': (1.778, 3.569), 'eight': (1.778, 3.569),
         'rush8': (1.778, 3.569), 'heyball': (1.270, 2.540)}
GUIDES = ('simple', 'full', 'off')
ONLINE = ('queue', 'public', 'friend')
SCHEMA = """
    CREATE TABLE IF NOT EXISTS career_frames(
      owner TEXT NOT NULL, frame TEXT NOT NULL REFERENCES frames(id) ON DELETE CASCADE, revision TEXT NOT NULL,
      stamp INTEGER, channel TEXT, payload TEXT, PRIMARY KEY(owner,frame));
    CREATE INDEX IF NOT EXISTS career_source ON career_frames(frame);
    CREATE INDEX IF NOT EXISTS career_recent ON career_frames(owner,channel,stamp DESC);
"""
COUNTS = ('shots','productive','pots','long','fouls','scratch','points','fifties','centuries','black')


def markers(result):
    start = result.get('start') or {}
    # Save only positions needed to count successful object balls. Old replays
    # have identical fields in the compressed body.
    try:
        features=coach.measure(result)
    except (TypeError, KeyError, ValueError, IndexError, ArithmeticError):
        features={}
    return dict(coach=features,positions={k:start[k] for k in result['pots'] if k != 'cue' and k in start},
                cue=start.get('cue'), groups=result['state'].get('groups'),
                opening=result.get('before', {}).get('opening', False))


def analyse(events, seat, preset):
    width, length = SIZES[preset]
    snooker = preset == 'rack'
    counts, cells, guides = Counter(), Counter(), set()
    high = run = 0
    for ev in events:
        if not ev['shot']:
            if ev['turn'] != seat:
                run = 0
            continue
        if ev['player'] != seat:
            run = 0
            continue
        guides.add(ev.get('guide') if ev.get('guide') in GUIDES else 'unknown')
        counts['shots'] += 1
        counts['scratch'] += int(bool(ev['scratch']))
        if ev['foul'] or ev['penalty']:
            counts['fouls'] += 1
            run = 0
            continue
        m = ev.get('markers', {})
        balls = [k for k in ev['pots'] if k != 'cue']
        if snooker:
            balls = balls if ev['points'] > 0 else []
            gain = max(0, ev['points'])
            counts['points'] += gain
        else:
            group = (m.get('groups') or [None, None])[seat]
            black = '8' in balls and ev['done'] and ev['winner'] == seat
            counts['black'] += int(black)
            balls = [k for k in balls if (black if k == '8' else
                     m.get('opening') or (k.isdigit() and int(int(k) > 8) == group))]
            gain = len(balls)
        counts['productive'] += int(bool(balls))
        counts['pots'] += len(balls)
        if snooker:
            for threshold, key in ((50,'fifties'), (100,'centuries')):
                counts[key] += int(run < threshold <= run + gain)
        run += gain
        high = max(high, run)
        if ev['turn'] != seat:
            run = 0
        for ball in balls:
            pos = m.get('positions', {}).get(ball)
            if not pos:
                continue
            x, y = pos
            if not (0 <= x <= width and 0 <= y <= length):
                continue
            # Baulk is on the left. The short axis runs down the display.
            cells[min(9,int(10*x/width))*20 + min(19,int(20*y/length))] += 1
            if m.get('cue') and math.dist(m['cue'], pos) >= length / 2:
                counts['long'] += 1
    guide = ('unknown' if not guides or 'unknown' in guides else
             next(iter(guides)) if len(guides) == 1 else 'mixed')
    last = events[-1]
    ending = {'认输':'concede', '掉线超时':'disconnect'}.get(last.get('ending'),'')
    return dict(preset=preset, guide=guide, won=last['winner']==seat, high=high, ending=ending,
                score=[last['scores'][seat],last['scores'][1-seat]], map=dict(cells),
                **{k:counts[k] for k in COUNTS})


def build(db, row):
    fid = row['id']
    info = json.loads(row['info'])
    mode, preset = row['mode'], info.get('preset')
    if (mode not in ('ai', *ONLINE) or preset not in SIZES or info.get('prior_shots') != 0
            or mode == 'ai' and info.get('cpu') not in (0,1)):
        return []
    rows = db.execute('SELECT seq,summary FROM events WHERE frame=? AND seq<=? ORDER BY seq',
                      (fid,row['cursor'])).fetchall()
    if not rows or len(rows) != row['cursor']:
        return []
    end = json.loads(rows[-1]['summary'])
    if not end['done'] or end['winner'] not in (0,1):
        return []
    events = []
    for entry in rows:
        ev = json.loads(entry['summary'])
        if ev['shot'] and 'coach' not in ev.get('markers',{}) and (ev.get('first') or ev.get('pots')):
            blob = db.execute('SELECT body FROM events WHERE frame=? AND seq=?',
                              (fid,entry['seq'])).fetchone()[0]
            ev['markers'] = markers(json.loads(zlib.decompress(blob)))
        events.append(ev)
    if not any(e['shot'] for e in events):
        return []
    def player_data(seat):
        data = analyse(events,seat,preset)
        data['coach'] = coach.collect(events,seat)
        if mode in ONLINE and info.get('guide') in GUIDES:
            data['guide'] = info['guide']
        return json.dumps(data,separators=(',',':'))
    return [(owner,fid,row['revision'],row['updated'],'ai' if mode=='ai' else 'online',
             player_data(seat))
            for owner,seat in db.execute('SELECT owner,seat FROM participants WHERE frame=?',(fid,))
            if seat in (0,1) and (mode != 'ai' or seat != info['cpu'])]


def update(db, fid):
    # This runs inside the journal transaction. Invalidate the previous verdict
    # even when a corrupt replay cannot be indexed again.
    db.execute('DELETE FROM career_frames WHERE frame=?',(fid,))
    try:
        row = db.execute('SELECT * FROM frames WHERE id=?',(fid,)).fetchone()
        db.executemany('INSERT OR REPLACE INTO career_frames VALUES (?,?,?,?,?,?)', build(db,row))
    except Exception:
        logging.exception('Could not index completed frame')


def backfill(store, owner, channel, cutoff):
    # Decode old journals in short read batches outside the writer lock.
    modes = ('ai',) if channel == 'ai' else ONLINE
    missing = False
    pending = []
    with store.connect() as db:
        db.execute('BEGIN')
        rows = db.execute("""SELECT f.* FROM participants p JOIN frames f ON f.id=p.frame
            JOIN events e ON e.frame=f.id AND e.seq=f.cursor
            LEFT JOIN career_frames c ON c.owner=p.owner AND c.frame=f.id
            WHERE p.owner=? AND f.updated>? AND f.mode IN (%s) AND (c.owner IS NULL OR json_type(c.payload,'$.coach') IS NULL)
            AND json_extract(f.info,'$.prior_shots')=0
            AND json_extract(f.info,'$.preset') IN ('rack','eight','rush8','heyball')
            AND CASE WHEN json_valid(e.summary) THEN json_extract(e.summary,'$.done') END=1
            ORDER BY f.updated DESC""" % ','.join('?' for _ in modes), (owner,cutoff,*modes))
        for row in rows:
            try:
                pending.extend(build(db,row))
            except (ValueError, TypeError, IndexError, KeyError, zlib.error):
                missing = True
            if len(pending) >= 40:
                break
    if pending:
        with store.connect(True) as db:
            for entry in pending:
                # Undo or a new branch may have committed while building.
                db.execute("""INSERT OR REPLACE INTO career_frames SELECT ?,?,?,?,?,?
                    WHERE EXISTS(SELECT 1 FROM frames WHERE id=? AND revision=?)""",
                           (*entry,entry[1],entry[2]))
    return len(pending)>=40, missing


def report(store, owner, args, cutoff):
    channel = args.get('channel')
    if not owner or channel not in ('ai','online') or set(args)-{'op','channel'}:
        raise Reject(400,'生涯档案请求无效。')
    more, partial = backfill(store,owner,channel,cutoff)
    if more:
        return dict(groups=[],more=True,partial=partial)
    buckets = {}
    with store.connect() as db:
        for entry in db.execute("""SELECT c.payload,c.stamp,f.id FROM career_frames c
                LEFT JOIN frames f ON f.id=c.frame AND f.updated>? AND f.revision=c.revision
                WHERE f.id IS NOT NULL AND c.owner=? AND c.channel=? ORDER BY c.stamp DESC,c.frame DESC""",
                (cutoff,owner,channel)):
            row = json.loads(entry['payload'])
            key = row['preset'],row['guide']
            if key not in buckets:
                buckets[key] = dict(preset=key[0],guide=key[1],channel=channel,
                    games=0,wins=0,high=0,map=Counter(),recent=[],counts=Counter(),trend=[],examples={},**dict.fromkeys(COUNTS,0))
            group = buckets[key]
            group['map'].update(row['map'])
            coach.merge(group,row,entry)
            group['games'] += 1
            group['wins'] += int(row['won'])
            group['high'] = max(group['high'],row['high'])
            for k in COUNTS:
                group[k] += row[k]
            if len(group['recent']) < 6:
                group['recent'].append(dict(at=entry['stamp'],id=entry['id'],won=row['won'],
                                             score=row['score'],high=row['high'],ending=row.get('ending','')))
    return dict(groups=list(buckets.values()),more=more,partial=partial)
