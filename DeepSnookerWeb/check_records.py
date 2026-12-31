"""Replay journal integration tests, no external service or permanent data."""
import json
import sqlite3
import unittest
from unittest.mock import patch
import check_web
from records import Records, DAY

A = 'a'*64
B = 'b'*64
SHOT = dict(drive=.32, azimuth_deg=85, left_mm=2)


class JournalTests(unittest.TestCase):
    def setUp(self):
        self.web = check_web.WebTest()
        self.web.setUp()
        self.addCleanup(self.web.doCleanups)
        self.now = 100*DAY
        self.path = self.web.key_path.parent / 'journal.db'
        self.install()
        self.start()

    def install(self):
        self.db = self.web.app.rooms.records = Records(self.path, lambda: self.now)

    def cookie(self, owner):
        return f'{self.web.app.site.cookie}Records={owner}'

    def start(self):
        key,nonce = self.web.join()
        self.seat = (key+'; '+self.cookie(A),nonce)
        self.version = 1

    def cmd(self, name, **params):
        result = self.web.call('/api/'+name,seat=self.seat,data=dict(version=self.version,**params),
                               HTTP_X_DEEPSNOOKER_SAVE='1')[0]
        if 'version' in result.get('state',{}):
            self.version = result['state']['version']
        return result

    def api(self, op='list', owner=A, status=200, **args):
        return self.web.call('/api/records',status,data=dict(op=op,**args),HTTP_COOKIE=self.cookie(owner))[0]

    def ref(self):
        frame = self.api()['frames'][0]
        return {k:frame[k] for k in ('id','revision')}

    def test_exact_and_private(self):
        page = self.web.call('/replays')[0]
        self.assertNotIn(b'data-web=',page)
        self.assertNotIn(b'table-use.js',page)
        self.cmd('reset',mode='match',preset='rack')
        self.cmd('preview',action=SHOT)
        self.assertFalse(self.api()['frames'])
        result = self.cmd('step',action=SHOT)
        self.assertTrue(result['state']['pending'])
        self.cmd('decision',decision='replace')
        self.cmd('step',action=SHOT)
        ref = self.ref()
        frame = self.api('read',**ref)
        self.assertEqual([e['kind'] for e in frame['events']],['step','decision','step'])
        self.assertEqual(frame['shots'],2)
        play = self.api('shot',seq=1,**ref)
        for k in ('start','paths','ticks','omega','state','events','action'):
            self.assertEqual(play[k],result[k])
        self.assertEqual(play['start'],self.api('shot',seq=3,**ref)['start'])
        self.assertNotIn('checkpoint',play)
        self.assertFalse(self.api(owner=B)['frames'])
        for op in ('read','share','shot','revoke'):
            self.api(op,B,404,seq=1,**ref)
        self.api('shot',status=404,seq=2,**ref)
        self.web.call('/api/records',403,data={'op':'list'},HTTP_ORIGIN='https://else.invalid')
        self.assertEqual(len(self.web.app.rooms.seats),1)

    def test_links_are_snapshots(self):
        self.cmd('reset',mode='practice')
        self.cmd('step',action=SHOT)
        ref = self.ref()
        key = self.api('share',**ref)['link']
        self.cmd('step',action=SHOT)
        self.api('share',status=409,**ref)
        self.api('shot',status=409,seq=1,**ref)
        other = self.api('read',B,link=key)
        self.assertNotIn('id',other)
        self.assertNotIn('revision',other)
        self.assertEqual(other['shots'],1)
        self.api('shot',B,404,seq=2,link=key)
        self.api('share',B,404,link=key)
        self.api('revoke',B,404,link=key)
        new = self.api('share',**self.ref())['link']
        self.api('read',B,404,link=key)
        self.now += 7*DAY
        self.api('read',B,404,link=new)
        self.now += 23*DAY
        self.assertFalse(self.api()['frames'])

    def test_undo_redo_branch(self):
        self.cmd('reset',mode='practice')
        self.cmd('step',action=SHOT)
        self.cmd('step',action=SHOT)
        link = self.api('share',**self.ref())['link']
        self.cmd('undo')
        self.assertEqual(self.api()['frames'][0]['shots'],1)
        self.api('read',B,404,link=link)
        self.cmd('redo')
        self.assertEqual(self.api()['frames'][0]['shots'],2)
        self.cmd('undo')
        self.cmd('step',action=dict(drive=.2,azimuth_deg=33))
        self.assertEqual(self.api('shot',seq=2,**self.ref())['action']['azimuth_deg'],33)

    def test_restore_and_stale_branch(self):
        self.cmd('reset',mode='practice')
        old = self.cmd('step',action=SHOT)['checkpoint']['token']
        first = self.ref()
        self.web.restart()
        self.install()
        self.start()
        self.cmd('restore',token=old)
        self.cmd('step',action=SHOT)
        self.assertEqual(self.ref()['id'],first['id'])
        self.assertEqual(self.api()['frames'][0]['shots'],2)
        self.start()
        self.cmd('restore',token=old)
        self.cmd('step',action=SHOT)
        self.assertNotEqual(self.ref()['id'],first['id'])
        self.assertEqual(self.api()['frames'][0]['prior_shots'],1)

    def test_complete_frame_black(self):
        self.cmd('reset',mode='match',balls=dict(cue=[.415,1.445],black=[.99,1.585]))
        self.cmd('step',action=dict(drive=.99,azimuth_deg=13.68))
        ref = self.ref()
        frame = self.api('read',**ref)
        self.assertEqual((frame['done'],frame['winner'],frame['scores']), (True,0,[7,0]))
        shot = self.api('shot',seq=1,**ref)
        self.assertEqual(shot['pots'],{'black':'RM'})
        self.assertTrue(any(e['kind']=='pot' for e in shot['events']))

    def test_full_frame_miss_ruling(self):
        self.cmd('reset',mode='match',preset='rack')
        for i in range(3):
            self.cmd('step',action=dict(azimuth_deg=83,drive=.24))
            if i<2:
                self.cmd('decision',decision='replace')
        ref = self.ref()
        frame = self.api('read',**ref)
        self.assertEqual((frame['shots'],frame['winner'],frame['scores']), (3,1,[0,12]))
        self.assertEqual([e['seq'] for e in frame['events'] if e['shot']],[1,3,5])
        self.assertEqual(self.api('shot',seq=5,**ref)['state']['ending'],frame['ending'])

    def test_browser_career(self):
        self.cmd('reset',mode='match',preset='rack',cpu=1)
        self.cmd('step',action=SHOT,_guide='simple')
        with self.db.connect() as db:
            self.assertEqual(json.loads(db.execute('SELECT summary FROM events').fetchone()[0])['guide'],'simple')
        # Finish a separate synthetic frame with the same owner. Local AI
        # tables have no online concession endpoint.
        from check_career import live_frame
        from records import fingerprint
        live_frame(self.db,fingerprint(A),'rack','ai','simple')
        report = self.api('career',channel='ai')['groups']
        self.assertEqual([(g['guide'],g['games']) for g in report],[('simple',1)])
        self.assertEqual(self.api('career',channel='ai',owner=B)['groups'],[])
        self.api('career',channel='ai',link='1'*48,status=400)

    def test_computer(self):
        self.cmd('reset',mode='match',preset='rack',cpu=0)
        shot = self.cmd('cpu')
        frame = self.api('read',**self.ref())
        self.assertEqual((frame['mode'],frame['seat'],frame['cpu']),('ai',1,0))
        self.assertEqual(self.api('shot',seq=1,**self.ref())['action'],shot['action'])

    def test_friend_game_and_rematch(self):
        def enter(person, op, **args):
            data, headers = self.web.call('/api/friend/'+op,data=args,HTTP_COOKIE=self.cookie(person))
            return (headers['Set-Cookie'].split(';')[0]+'; '+self.cookie(person), data['nonce']),data['friend']
        host, info = enter(A,'create',watch=True)
        guest,_ = enter(B,'join',code=info['code'])
        viewer,_ = enter('c'*64,'watch',code=info['watch'])
        def send(seat,op,v,**args):
            return self.web.call('/api/friend/'+op,seat=seat,data=dict(version=v,**args))[0]
        for op in ('ready','again'):
            send(guest,op,info['version'])
            info = send(host,op,info['version'])['friend']
            first,second = (guest,host) if info['me'] else (host,guest)
            r = send(first,'step',info['version'],action=SHOT)
            info = send(second,'concede',r['state']['version'])['friend']
        a,b = self.api()['frames'],self.api(owner=B)['frames']
        self.assertEqual(len(a),2)
        self.assertNotEqual(a[0]['id'],a[1]['id'])
        self.assertFalse(self.api(owner='c'*64)['frames'])
        for x,y in zip(a,b):
            self.assertTrue(x['done'])
            self.assertEqual(x['id'],y['id'])
            self.assertEqual(x['seat']+y['seat'],1)
            self.assertEqual(x['winner'],0)
        frame = self.api('read',**self.ref())
        self.assertEqual(frame['events'][-1]['kind'],'concede')
        self.assertEqual(frame['events'][-1]['player'],1)
        self.assertNotIn('nonce',json.dumps(frame))

    def test_queue_and_clock(self):
        self.web.app.rooms.idle = self.web.app.rooms.inactive = 180
        users = {}
        def q(person, action, offer=''):
            result, headers = self.web.call('/api/friend/queue',
                seat=users.get(person,(self.cookie(person),'')),
                data=dict(action=action,tab=person[:32],offer=offer), HTTP_X_DS_PLAYER=person)
            if 'Set-Cookie' in headers:
                users[person] = (headers['Set-Cookie'].split(';')[0]+'; '+self.cookie(person),'')
            return result
        q(A,'start')
        ticket = q(B,'start')['offer']
        self.web.now += 5
        q(A,'confirm',ticket)
        self.assertEqual(q(B,'confirm',ticket)['phase'],'playing')
        for person in (A,B):
            info = self.web.call('/api/friend/status',seat=users[person])[0]
            users[person] = (users[person][0],info['nonce'])
            if info['friend']['me']==0:
                actor=person
        for t in (20,40,60,70):
            self.web.now = t
            for person in (A,B):
                state = self.web.call('/api/friend/state',seat=users[person])[0]['state']
        self.assertTrue(state['pending'])
        seat=users[B if actor==A else A]
        current = self.web.call('/api/friend/decision', seat=seat,
            data=dict(version=state['version'],decision='accept'))[0]['state']
        self.web.call('/api/friend/step', seat=seat,data=dict(action=SHOT,version=current['version']))
        record = self.api('read',**self.ref())
        self.assertEqual((record['mode'],record['shots']),('queue',1))
        self.assertEqual([e['kind'] for e in record['events']],['clock','decision','step'])
        self.assertEqual(self.api(owner=B)['frames'][0]['id'],record['id'])
        self.assertNotIn('queue_owner',json.dumps(record))

    def test_storage_failure_does_not_retry_shot(self):
        self.cmd('reset',mode='practice')
        with self.assertLogs(level='ERROR'), patch.object(self.db,'_record',side_effect=sqlite3.OperationalError()):
            r = self.cmd('step',action=SHOT)
        self.assertEqual(r['state']['shots'],1)
        self.cmd('step',action=SHOT)
        self.assertEqual(self.api()['frames'][0]['prior_shots'],1)


if __name__ == '__main__':
    unittest.main()
