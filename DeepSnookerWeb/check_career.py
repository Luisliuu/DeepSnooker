import math
import tempfile
import json
import unittest
from pathlib import Path
import check_web  # Configure the same source paths as the local Web app.
from room_server import Session
import records, career

def live_frame(store,owner,preset,mode,guide,loser=1):
    game=Session()
    before=game.command('reset',dict(version=game.room.version,mode='match',preset=preset,
                                      cpu=1 if mode=='ai' else None))['state']
    data=dict(version=before['version'],action=dict(azimuth_deg=5,drive=7))
    shot=game.command('step',data)
    ref=store._record(None,'step',before,shot,dict(data,_guide=guide),[owner],mode)
    game.room.concede(loser)
    return store._record(ref,'concede',shot['state'],dict(state=game.room.observe(),player=loser),
                         {},[owner],mode)
from rooms import Reject


def event(p=0, gain=1, guide='full', **values):
    shot=dict(player=p,turn=p,points=gain,guide=guide,shot=True,scratch=False,penalty=0,foul=None,
              pots={'red1':0},markers={'positions':{'red1':[.1,3.5]},'cue':[.1,.1]},
              scores=[10,9],winner=0,done=True)
    return dict(shot,**values)


class TestCareer(unittest.TestCase):
    def setUp(self):
        root=tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.now=1800000000
        self.db=records.Records(Path(root.name)/'replays.sqlite',lambda:self.now)

    def report(self,owner='A',mode='ai'):
        return self.db.request(owner,dict(op='career',channel=mode))['groups']

    def test_simulated_miss_to_practice(self):
        # A synthetic, almost straight red to the corner. Use the actual
        # engine result for both indexing and restoring the drill.
        game=Session()
        game.command('reset',dict(version=1,preset='rack',mode='match',cpu=1))
        balls={'cue':[1.04,1.04],'red1':[.65,.65],'black':[1.28,2.78]}
        game.room._state.update(balls=balls,on='red',in_hand=False)
        before=game.room.observe()
        angle=225+math.degrees(.0035/(math.hypot(.39,.39)-.0525))
        shot=game.command('step',dict(version=before['version'],
                                     action=dict(azimuth_deg=angle,drive=2.6,up_mm=-6)))
        ref=self.db._record(None,'step',before,shot,{'_guide':'simple'},['A'],'ai')
        game.room.concede(0)
        self.db._record(ref,'concede',shot['state'],dict(state=game.room.observe()),{},['A'],'ai')
        group=self.report()[0]
        self.assertEqual(len(group['trend']),1)
        drill=group['examples']['standard']
        self.assertEqual((drill['shot'],drill['target'],drill['pocket']),(1,'red1','LB'))
        reset=Session().command('reset',dict(version=1,balls=drill['balls'],mode='practice'))
        self.assertEqual(reset['state']['balls'],{k:balls[k] for k in ('cue','red1')})

    def test_personal_breaks(self):
        events=[event(gain=7) for _ in range(15)]+[event(1,gain=7) for _ in range(16)]
        events+=[event(gain=7) for _ in range(8)]
        stats=career.analyse(events,0,'rack')
        self.assertEqual([stats[k] for k in ('high','points','fifties','centuries','shots','long')],
                         [105,161,2,1,23,23])
        self.assertEqual(stats['map'],{19:23})
        self.assertEqual(career.analyse(events,1,'rack')['high'],112)

    def test_safety_foul_and_guide(self):
        no=event(guide='off',gain=0,pots={})
        foul=event(guide='simple',gain=0,pots={'cue':1,'red1':3},scratch=True,penalty=4,foul='push')
        stats=career.analyse([no,foul,event()],0,'rack')
        self.assertEqual([stats[k] for k in ('fouls','shots','scratch','pots','productive','guide')],
                         [1,3,1,1,1,'mixed'])
        self.assertEqual(career.analyse([event(guide=None),no],0,'rack')['guide'],'unknown')

    def test_eight_rules(self):
        markers=dict(groups=[0,1],cue=[.1,.1],positions={'1':[.07,.7],'10':[.04,.06],'8':[1.269,2.539]})
        own=event(pots={'1':0,'10':1},markers=markers,done=False)
        black=event(pots={'8':3},gain=0,markers=markers)
        stats=career.analyse([own,black],0,'heyball')
        self.assertEqual([stats[k] for k in ('pots','long','high','black','map')],[2,1,2,1,{5:1,199:1}])
        self.assertEqual(career.analyse([dict(black,winner=1,foul='bad')],0,'heyball')['pots'],0)
        legal=event(pots={'10':0,'8':0},markers=dict(markers,opening=True),done=False)
        self.assertEqual(career.analyse([legal,black],0,'rush8')['pots'],2)

    def test_undo_redo_branch_and_expiry(self):
        ref=live_frame(self.db,'A','rack','ai','off')
        self.assertEqual(self.report()[0]['games'],1)
        self.assertEqual(self.report('B'),[])
        self.assertEqual(self.report('A','online'),[])
        ref=self.db._record(ref,'undo',None,None,{},['A'],'ai')
        self.assertEqual(self.report(),[])
        ref=self.db._record(ref,'redo',None,None,{},['A'],'ai')
        self.assertEqual(self.report()[0]['games'],1)
        self.assertEqual(self.report()[0]['recent'][0]['id'],ref[0])
        self.now+=31*records.DAY
        self.db.cleanup()
        self.assertEqual(self.report(),[])
        with self.db.connect() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM career_frames').fetchone()[0],0)

    def test_existing_replay_without_guide(self):
        fid,_=live_frame(self.db,'A','rack','ai','off')
        with self.db.connect(True) as db:
            db.execute('DELETE FROM career_frames')
            row=db.execute('SELECT summary,body FROM events WHERE seq=1').fetchone()
            s=json.loads(row[0])
            s.pop('guide')
            s.pop('markers')
            body=json.loads(records.zlib.decompress(row[1]))
            for obj in [s,body]:
                obj.update(points=1,foul=None,penalty=0,pots={'red1':3})
            db.execute('UPDATE events SET summary=?,body=? WHERE seq=1',
                       (json.dumps(s),records.zlib.compress(json.dumps(body).encode())))
        self.assertEqual(self.report()[0]['guide'],'unknown')
        self.assertEqual(sum(self.report()[0]['map'].values()),1)
        self.assertEqual(self.report()[0]['games'],1)
        with self.db.connect() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM career_frames').fetchone()[0],1)

    def test_old_history_batches(self):
        fid,_=live_frame(self.db,'A','rack','ai','off')
        with self.db.connect(True) as db:
            db.execute('DELETE FROM career_frames')
            for i in range(42):
                other='%032x' % i
                db.execute('INSERT INTO frames SELECT ?,created,updated,mode,info,cursor,revision FROM frames WHERE id=?',(other,fid))
                db.execute('INSERT INTO participants VALUES (?,?,0)',('A',other))
                db.execute('INSERT INTO events SELECT ?,seq,summary,body FROM events WHERE frame=?',(other,fid))
        data=self.db.request('A',dict(op='career',channel='ai'))
        self.assertTrue(data['more'])
        self.assertEqual(self.report()[0]['games'],43)
        self.assertEqual(len(self.report()[0]['recent']),6)
        self.assertEqual(self.report()[0]['games'],43)

    def test_account_on_second_seat(self):
        fid,_=live_frame(self.db,'A','rack','ai','full')
        with self.db.connect(True) as db:
            db.execute("UPDATE frames SET info=json_set(info,'$.cpu',0)")
            db.execute("UPDATE participants SET seat=1")
            db.execute("UPDATE events SET summary=json_set(summary,'$.player',1,'$.winner',1)")
            career.update(db,fid)
        self.assertEqual(self.report()[0]['wins'],1)
        self.assertEqual(self.report()[0]['shots'],1)

    def test_private(self):
        for bad in [{'link':'1'*48},{'owner':'B'},{'id':'2'*32},{'channel':'all'}]:
            with self.assertRaises(Reject):
                self.db.request('A',dict({'op':'career','channel':'ai'},**bad))

    def test_ignored_modes_and_partial(self):
        for mode in ('practice','local'):
            live_frame(self.db,'A','rack',mode,'off')
        fid,_=live_frame(self.db,'A','rack','ai','full')
        with self.db.connect(True) as db:
            db.execute("UPDATE frames SET info=json_set(info,'$.prior_shots',1) WHERE id=?",(fid,))
            career.update(db,fid)
        self.assertEqual(self.report(),[])
        self.assertEqual(self.report('A','online'),[])


if __name__ == '__main__':
    unittest.main()
