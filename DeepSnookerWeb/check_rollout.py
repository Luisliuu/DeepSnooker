"""End-to-end blue/green rehearsal with private snapshots and no production traffic."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
import json
from pathlib import Path
import re
import shutil
import sqlite3
import unittest
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))


def verify(source, root, load=False):
    if (source/'web_server.py').exists():
        sys.path.insert(0,str(source))
    import rollout as r
    origin = 'https://release.example.com'
    cfg = dict(origin=origin, port=18791, tables=32 if load else 4, jobs=2, db=str(root/'tables.sqlite3'),
               key=str(root/'private'/'resume.key'), stats=True, grace=0)
    blue = r.stage(root,'blue',source)
    green = r.stage(root,'green',source)
    # Change only the staged referee in the disposable second release. A
    # launcher-bound CPU pool would return the right headers but the wrong rule.
    referee = next(green.rglob('deepsnooker/rules/referee.py'))
    with referee.open('a',encoding='utf8') as f:
        f.write("\n_original_rules = rules\n"
                "def rules(*args, **kwargs):\n"
                "    s, score = _original_rules(*args, **kwargs)\n"
                "    if s['mode']=='practice': score['solver_build']='green'\n"
                "    return s, score\n")
    portal = root/'home'
    shutil.copytree(blue/'app/home',portal)
    for dest, tag in [(green/'app/home','GREEN'),(portal,'HOT')]:
        for filename in ('index.html','site.css'):
            with (dest/filename).open('ab') as f:
                f.write(('\n/* '+tag+' */').encode())
    (green/'manifest.json').unlink()
    r.atomic(green/'manifest.json',r.manifest(green))
    r.stage(root,'hot',portal,portal=True)
    r.atomic(root/'active.json',dict(active='blue',previous=None))
    def call(path,seat=None,data=None,status=200,build=None,**kw):
        body = json.dumps(data).encode() if data is not None else b''
        env = dict(HTTP_HOST='release.example.com',HTTP_ORIGIN=origin,REMOTE_ADDR='127.0.0.1',
                   HTTP_X_REAL_IP='127.0.0.1',PATH_INFO=path,REQUEST_METHOD='POST' if body else 'GET',
                   CONTENT_TYPE='application/json',CONTENT_LENGTH=str(len(body)),HTTP_X_DEEPSNOOKER_SAVE='1')
        env['wsgi.input'] = BytesIO(body)
        if seat:
            env.update(HTTP_COOKIE=seat[0],HTTP_X_DEEPSNOOKER_ROOM=seat[1])
        headers = []
        env.update(kw)
        raw = b''.join(g(env,lambda s,h:headers.append((s,dict(h)))))
        result,fields = headers[0]
        assert int(result[:3])==status,(path,result,raw[:100])
        if build:
            assert fields.get('X-DeepSnooker-Build')==build,(path,build,fields.get('X-DeepSnooker-Build'))
        if path.startswith('/api/') and raw:
            raw = json.loads(raw)
            if 'Set-Cookie' in fields:
                return (fields['Set-Cookie'].split(';')[0],raw['nonce']),raw
        return raw

    def enter(label,ip='127.0.0.1'):
        seat,_ = call('/api/enter',data={},build=label,HTTP_X_REAL_IP=ip)
        call('/api/reset',seat,dict(version=1,mode='match',cpu=1,preset='rack',level='standard'),build=label)
        return seat

    def friend(cmd,*args,**kw):
        return call('/api/friend/'+cmd,*args,**kw)

    with sqlite3.connect(root/'history.sqlite3') as db:
        db.execute('CREATE TABLE sentinel (n INTEGER)')
        db.execute('INSERT INTO sentinel VALUES (123)')
    db.close()
    g = r.Gateway(root,cfg)
    try:
        with_friends = g.workers['blue'].meta['friends']
        print('Modes:', 'personal + friends' if with_friends else 'HK personal only')
        a = enter('blue')
        shot = dict(version=2,action=dict(azimuth_deg=90,drive=.1))
        start = call('/api/step',a,shot,build='blue')
        assert start['state']['pending'] and start['checkpoint']['token']
        call('/api/step',a,shot,status=409)
        call('/api/state',(a[0],'unrelated'),status=410)
        call('/api/reset',a,dict(version=3),status=403,HTTP_ORIGIN='https://other.invalid')
        if with_friends:
            host,room = friend('create',data={'guide':'simple','seconds':90,'watch':True})
        else:
            call('/duel',status=404)
            call('/api/friend/create',data={},status=404)
        prefix = re.search(rb'/static/[0-9a-f]+/home/site.css',call('/match')).group().decode()
        css = call(prefix)
        old_pid = g.workers['blue'].meta['pid']
        g.update_home('hot')
        assert b'HOT' in call('/') and call(prefix)==css and g.workers['blue'].meta['pid']==old_pid
        g.update_home(None)
        assert b'HOT' not in call('/')
        print('PASS portal update, prior assets and rollback without restart')
        def players(label, count):
            for i in range(count):
                if i>=9:
                    time.sleep(.37)
                yield enter(label,'127.0.0.'+str(10+i))
        if load:
            seats = list(players('blue',14 if with_friends else 15))
        with ThreadPoolExecutor(max_workers=2) as pool:
            change = pool.submit(g.switch,'green')
            hits = 0
            while not change.done():
                assert call('/api/state',a,build='blue')['state']==start['state']
                time.sleep(.11)
                hits+=1
            change.result()
        assert hits and b'GREEN' in call('/',build='green')
        assert call(prefix)==css
        print('PASS online switch with',hits,'successful reads on the old frame')
        b = enter('green','127.0.0.2')
        # The same browser can keep importing Studio modules after the default
        # build changes. The HTML and the whole bootstrap must agree on a prefix.
        versions = set()
        for seat, label in ((a,'blue'),(b,'green')):
            studio = call('/studio', seat, build=label)
            flat = call('/flat', seat, build=label)
            asset = re.search(rb'src="(/static/[0-9a-f]{24})/main.js"',studio)[1]
            versions.add(asset)
            assert asset+b'/pivot.js' in studio and asset+b'/room.js' in flat
            js = call(asset.decode()+'/main.js',build=label)
            for name in ('/room.js','/client.js','/director.js'):
                path = asset.decode()+name
                assert path.encode() in js and call(path,build=label)
        assert len(versions)==2
        print('PASS old and new Studio and 2D pages boot from their respective versions')
        if with_friends:
            guest,_ = friend('join',data={'code':room['friend']['code']},build='blue')
            observer,_ = friend('watch',data={'code':room['friend']['watch']},build='blue')
            friend('ready',guest,{'version':1})
            info = friend('ready',host,{'version':1})['friend']
            leader,other = (guest,host) if info['me'] else (host,guest)
            friend('step',other,shot,status=403)
            result = friend('step',leader,shot,build='blue')
            assert result['state']['pending']
            assert friend('state',other)['state']==result['state']
            assert friend('state',observer,build='blue')['state']==result['state']
            assert g.audience()==(1,2,1)
            friend('step',observer,shot,status=403,build='blue')
        if load:
            seats.extend([b,*players('green',15)])
            with ThreadPoolExecutor(max_workers=32) as pool:
                results = list(pool.map(lambda s:call('/api/step',s,shot),seats))
            assert all(x['state']['shots']==1 for x in results)
            assert g.sweep()['used']==32 and g.gate.stats['peak']==2
            print('PASS 32 tables across both builds,',len(results),'simultaneous shots, peak jobs 2')
        while g.sweep()['used']<cfg['tables']:
            enter('green','127.0.0.3')
        call('/api/enter',data={},status=503)
        print('PASS combined capacity, cookie isolation and unchanged prior game')
        backup = root/'backups'/g.previous_backup
        assert (backup/'resume.key').read_bytes()==Path(cfg['key']).read_bytes()
        with sqlite3.connect(backup/'history.sqlite3') as db:
            assert db.execute('SELECT n FROM sentinel').fetchone()==(123,)
        db.close()
        g.close()
        g = r.Gateway(root,cfg)
        expected = dict(start['state'],can_undo=False,can_redo=False)
        assert call('/api/state',a,build='blue')['state']==expected
        assert call('/api/state',b,build='green')['state']['version']==(3 if load else 2)
        call('/api/step',a,shot,status=409)
        if with_friends:
            for user in (leader,other):
                assert friend('state',user,build='blue')['state']==result['state']
            reloaded=friend('state',observer,build='blue')['friend']
            assert reloaded['viewer'] and reloaded['seconds']==90 and reloaded['remainingMs']>0
            friend('decision',other,dict(version=3,decision='play_again'))
            assert friend('state',leader)['state']['version']==4
        print('PASS restart, pending ruling, seat identity, backup and no duplicate shot')
        call('/api/reset',a,dict(version=2,newFrame=True),status=409)
        call('/api/reset',(a[0],'wrong'),dict(version=3,newFrame=True),status=409)
        assert call('/api/state',a)['state']==expected
        call('/api/reset',a,dict(version=3,newFrame=True,preset='draw'),build='green')
        assert call('/api/state',a)['state']['version']==4
        g.switch('blue')
        assert call('/api/state',b,build='green')['state']['version']==(3 if load else 2)
        assert b'GREEN' not in call('/')
        print('PASS confirmed new frame and rollback without deleting green games')
        assert not g.sweep()['degraded']
        g.workers['blue'].proc.terminate()
        g.workers['blue'].proc.join(10)
        assert g.sweep()['degraded']
        with unittest.TestCase().assertLogs(level='ERROR') as captured:
            g.maintain()
        assert 'Worker failed: blue' in captured.output[0] and not g.sweep()['degraded']
        assert g.active=='green' and call('/api/state',a)['state']['shots']==0
        opening = call('/api/reset',a,dict(version=4,preset='lineup',mode='practice'),build='green')
        action = dict(azimuth_deg=135.8404,drive=1.6,elevation_deg=1.5)
        probe = dict(version=opening['state']['version'],action=action)
        for cmd in ('preview','step'):
            result = call('/api/'+cmd,a,probe,build='green')
            assert result['solver_build']=='green' and 'black' in result['pots']
            assert result['state']['balls']['black']==[.889,3.245]
        assert call('/api/state',a)['state']['caught']==[]
        print('PASS staged referee in CPU pool during preview and step')
        if with_friends:
            assert friend('state',leader)['state']['version']==4
        assert a[0].split('=',1)[1].encode() not in Path(cfg['db']).read_bytes()
        print('PASS worker crash, automatic fallback and per-build recovery')
        if load:
            g.close()
            with sqlite3.connect(cfg['db']) as db:
                db.execute("UPDATE tables SET seen=seen-100 WHERE build='blue' AND id LIKE 'P:%'")
            db.close()
            g = r.Gateway(root,cfg)
            snap = g.sweep()
            assert snap['cached'] and snap['used']+snap['cached']==32
            enter('green','127.0.1.1')
            call('/api/enter',seats[0],{},build='blue')
            assert g.sweep()['used']==snap['used']+2
            print('PASS old cache leaves room for new arrivals and can still resume')
    finally:
        g.close()


if __name__=='__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--source',type=Path,default=HERE.parent)
    cli.add_argument('--load',action='store_true')
    args=cli.parse_args()
    with tempfile.TemporaryDirectory() as d:
        verify(args.source.resolve(),Path(d),args.load)
