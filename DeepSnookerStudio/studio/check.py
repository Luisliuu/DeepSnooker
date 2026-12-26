"""Small offline checks for the Studio transport and its physical units."""
from http.client import HTTPConnection
import hashlib
import json
import math
import threading
import unittest

if __package__:
    from .serve import STATIC, server
    from .demo import Studio, lesson
else:
    from serve import STATIC, server
    from demo import Studio, lesson
from room_server import Session


class StudioTests(unittest.TestCase):
    def setUp(self):
        self.app=server(0)
        self.port=self.app.server_port
        self.thread=threading.Thread(target=self.app.serve_forever,args=(.05,),daemon=True)
        self.thread.start()
        self.addCleanup(self.app.server_close)
        self.addCleanup(self.thread.join)
        self.addCleanup(self.app.shutdown)
        self.client=Studio(self.port)

    def get(self,path,code=200,payload=None,headers=None):
        con=HTTPConnection("127.0.0.1",self.port,timeout=20)
        try:
            con.request('GET' if payload is None else 'POST',path,
                        json.dumps(payload) if payload is not None else None,
                        headers or {'Content-Type':'application/json'})
            result=con.getresponse()
            data=result.read()
            self.assertEqual(result.status,code,path)
            return data
        finally:
            con.close()

    def test_versions(self):
        from ds_versions import VERSIONS
        self.assertEqual(json.loads(self.get('/api/versions')), VERSIONS)

    def test_assets(self):
        for path in (*STATIC, '/client.js','/board.js','/room.js','/table.js','/room.css','/pivot.js','/pivot.css'):
            self.assertTrue(self.get(path))
        self.get('/serve.py',404)
        self.get('/api/state',403,headers={'Origin':'https://example.org'})

    def test_recording_bank(self):
        # The mixer's slot offsets are specific to this edited 48 kHz bank.
        bank=self.get('/play/table.wav')
        self.assertEqual(hashlib.sha256(bank).hexdigest(),
                         '3fe9ade1fdd80ca29e3213db8044b4169685b80a21757f1bd0932387336f3db5')
        self.assertIn(b'export function shotAudio',self.get('/play/sound.js'))
        self.assertIn(b'export function musicPlayer',self.get('/play/music.js'))
        for name in ('afterhours','rainlight','frame-three'):
            data = self.get('/play/'+name+'.mp3')
            self.assertTrue(data.startswith(b'ID3') or data[:1]==b'\xff')
            self.assertGreater(len(data),100000)

    def test_camera_version(self):
        before=self.client.request('state')
        v=self.client.version
        item=self.client.request('director',camera='side',speed=.25,stats=True,seek_ms=100)
        self.assertEqual(self.client.request('director'),item)
        self.get('/api/director?since='+str(item['revision']),204)
        self.assertEqual(before,self.client.request('state'))
        self.get('/api/director',409,dict(version=v-1,camera='top'))
        for invalid in [dict(target=[9,0]),dict(hold=1),dict(speed=.8),dict(url='file'),dict(pitch=-1)]:
            self.get('/api/director',400,dict(version=v,**invalid))

    def test_equivalent_trajectories(self):
        a=dict(azimuth_deg=90,drive=1.3,left_mm=5,up_mm=-7,elevation_deg=6)
        room=Session().command('preview',dict(version=1,action=a))
        frame=self.client.request('preview',action=a)
        self.assertNotIn('omega',room)
        self.assertNotIn('slip_m_s',frame)
        for slip, (vx,vy,_), (wx,wy,_) in zip(room['slip_m_s']['cue'], frame['cue_velocity'], frame['omega']['cue'], strict=True):
            self.assertAlmostEqual(slip, math.hypot(vx-.02619375*wy,vy+.02619375*wx), delta=.000052)
        self.assertAlmostEqual(room['initial_speed_m_s'], math.hypot(*frame['cue_velocity'][0]), places=5)
        self.assertEqual(room['initial_speed_m_s'], frame['initial_speed_m_s'])
        self.assertEqual(frame['paths'],room['paths'])
        self.assertEqual(frame['events'],room['events'])
        self.assertEqual(len(frame['ticks']),len(frame['omega']['cue']))
        self.assertEqual(len(frame['ticks']),len(frame['cue_velocity']))
        self.assertGreater(math.hypot(*frame['cue_velocity'][0]),.2)
        self.assertGreater(math.hypot(*frame['omega']['cue'][0]),1)
        self.assertEqual(self.client.request('state')['state']['version'],1)

    def test_rail_transport(self):
        model=self.client.request('table')
        self.assertAlmostEqual(model['cue_length'],1.45)
        self.assertEqual(len(model['pockets']),6)
        s=self.client.request('reset',preset='rail',mode='practice')['state']
        a=s['practice_shot']
        limit=self.client.request('clearance',action=a)
        self.assertEqual(limit['effective_deg'],29.9)
        self.get('/api/step',400,dict(version=s['version'],action=a,strict_clearance=True))
        trial=self.client.request('preview',action=a)
        self.assertEqual(trial['clearance'],limit)
        self.assertEqual(trial['action']['elevation_deg'],limit['min_deg'])
        self.assertEqual(self.client.request('state')['state'],s)

    def test_obstruction_and_bridge_controls(self):
        rig=self.client.request('director',camera='bridge',hand=True,followCue=True)
        self.assertTrue(rig['settings']['hand'])
        self.assertTrue(rig['settings']['followCue'])
        self.get('/api/director',400,dict(version=1,followCue=1))
        self.assertEqual(self.client.request('director',camera='club')['settings']['camera'],'club')
        self.get('/api/director',400,dict(version=1,hand=1))
        self.get('/hand.js')
        self.get('/rig.js')
        self.get('/vendor/open-palm.glb')
        table=self.client.request('table')
        self.assertEqual(table['ball_margin'],.00025)
        self.assertAlmostEqual(table['shaft'][-1][0],table['cue_length']+table['backswing'])
        a=self.client.request('reset',preset='bridge',mode='practice')['state']['practice_shot']
        self.get('/api/step',400,dict(version=self.client.version,action=a,strict_clearance=True))
        b=self.client.request('preview',action=a)
        flat=Session()
        flat.command('reset',dict(version=1,preset='bridge',mode='practice'))
        c=flat.command('step',dict(version=2,action=a))
        self.assertEqual(b['clearance'],c['clearance'])
        self.assertEqual(c['clearance']['ranges_deg'],[[18.3,85.]])
        self.assertEqual(b['paths'],c['paths'])
        self.assertEqual(b['events'],c['events'])

    def test_material_selection(self):
        self.get('/finishes.js')
        self.get('/cloth.js')
        self.get('/pockets.js')
        self.get('/returns.js')
        state=self.client.request('state')
        for name in ('walnut','mahogany','graphite'):
            result=self.client.request('director',finish=name)
            self.assertEqual(result['settings']['finish'],name)
            self.assertEqual(state,self.client.request('state'))
        self.get('/api/director',400,dict(version=1,finish='other'))

        for name in ('classic','tournament','emerald','vivid','pine','meadow','brushed','teal'):
            result=self.client.request('director',baize=name,focus='lights')
            self.assertEqual(result['settings']['baize'],name)
            self.assertEqual(state,self.client.request('state'))
        self.get('/api/director',400,dict(version=1,baize='standard'))

    def test_rail_history(self):
        request=self.client.request
        request('reset',preset='cut',mode='practice')
        action=dict(azimuth_deg=0,drive=.971)
        self.assertEqual(request('preview',action=action)['caught_start'],[])
        self.assertEqual(request('state')['state']['caught'],[])
        shot=request('step',action=action)
        rail=[['red1','RM']]
        self.assertEqual(shot['state']['caught'],rail)
        self.assertEqual(request('state')['last']['caught_start'],[])
        self.assertEqual(request('preview',action=action)['caught_start'],rail)
        self.assertEqual(request('undo',back=True)['state']['caught'],[])
        self.assertEqual(request('redo',back=True)['state']['caught'],rail)
        self.assertEqual(request('reset',preset='cut')['state']['caught'],[])
        self.assertEqual(request('undo',back=True)['state']['caught'],rail)
        self.assertEqual(request('state')['state']['caught'],rail)

    def test_studio_equipment(self):
        current=self.client.request('state')
        for cue,venue in [('ebony','club'),('olive','theatre'),('rose','hall'),('snake','theatre'),
                          ('burl','club'),('tulip','hall'),('macassar','theatre'),('maple','club')]:
            options=dict(cueModel=cue,venue=venue,hand=False)
            self.assertEqual(self.client.request('director',**options)['settings'],options)
        for tone in ('white','ivory','cream'):
            for wear in ('new','used'):
                options=dict(cueTone=tone,cueWear=wear,dots=False)
                self.assertEqual(self.client.request('director',**options)['settings'],options)
        for shaft in ('ash','honey','smoked','fine','maple','birdseye'):
            for joint in (True,False):
                options=dict(cueModel='olive',cueShaft=shaft,cueButt='maple',cueJoint=joint)
                self.assertEqual(self.client.request('director',**options)['settings'],options)
        for value in ('true','false',1,0,None,{}):
            self.get('/api/director',400,dict(version=self.client.version,cueJoint=value))
        for key in ('cueModel','cueShaft','cueButt','venue','cueTone','cueWear'):
            for value in ('undefined',True,0,None,{}):
                self.get('/api/director',400,dict(version=self.client.version,**{key:value}))
        self.assertEqual(current,self.client.request('state'))

    def test_venue_cameras(self):
        before=self.client.request('state')
        for name in ('theatre','hall'):
            self.get('/'+name+'.js')
            for focus in ('house','reverse'):
                settings=dict(venue=name,focus=focus)
                self.assertEqual(self.client.request('director',**settings)['settings'],settings)
        self.assertEqual(before,self.client.request('state'))

    def test_lessons(self):
        for name in ['jump','masse','draw','follow','spin','rail','bridge']:
            r=lesson(self.client,name)
            self.assertGreater(r['duration'],0)
            if name=='jump':
                self.assertEqual(r['first'],'red1')
                self.assertGreater(max(p[2] for p in r['paths']['cue']),.0524)
                self.assertEqual(r['flight']['over'][0]['ball'],'blue')
            if name=='draw':
                draw=r['paths']['cue'][r['ticks'].index(400)][0]
            if name=='follow':
                self.assertGreater(r['paths']['cue'][r['ticks'].index(400)][0],draw+.08)
            self.assertEqual(self.client.request('director')['version'],self.client.version)


if __name__=='__main__':
    unittest.main()
