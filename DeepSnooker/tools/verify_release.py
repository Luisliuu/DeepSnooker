"""Verify a release offline in a fresh extraction path, including the Windows launcher."""
import argparse
from pathlib import Path, PurePosixPath
import json
import os
import re
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

if __package__:
    from .release import NAME, ROOT, VERSION, WHEEL, PROJECT_NOTICES, ds_versions, sha, core_files
else:
    from release import NAME, ROOT, VERSION, WHEEL, PROJECT_NOTICES, ds_versions, sha, core_files


def check(ok,what):
    if not ok:
        raise RuntimeError(str(what))


def run(args,cwd,timeout=90):
    env = {k:v for k,v in os.environ.items() if not k.upper().startswith('PYTHON')}
    env.update(PYTHONDONTWRITEBYTECODE='1',PYTHONUTF8='1')
    result = subprocess.run(args,env=env,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                            encoding='utf8',errors='replace',timeout=timeout)
    check(result.returncode==0,(args,result.returncode,result.stdout[-1800:]))
    return result.stdout


def links(root,files):
    for f in files:
        doc = root/f
        for dest in re.findall(r'\]\(([^)]+)\)',doc.read_text(encoding='utf8')):
            if dest.startswith(('https://','http://','#')):
                continue
            target = (doc.parent/dest.split('#')[0]).resolve()
            check(target.is_relative_to(root) and target.exists(),(doc,dest))


def check_archive_entries(entries, suffix):
    # Permit only reviewed Python modules at the two inference package paths.
    prefix = PurePosixPath(NAME, 'app') if suffix == 'win-x64' else PurePosixPath(NAME+'-source')
    inference = {prefix / p.as_posix() for p in core_files()
                 if p.parent.as_posix() == 'deepsnooker/ai/models' and p.suffix == '.py'}
    private = {'.git','.cache','__pycache__','runs','external','.venv','.runtime','.wheels'}
    for entry in entries:
        rel = PurePosixPath(entry)
        parts = {p.lower() for p in rel.parts}
        check(not rel.is_absolute() and '..' not in parts and not private.intersection(parts)
              and ('models' not in parts or rel in inference), entry)


def verify(folder,full):
    sums = dict(line.split('  ')[::-1] for line in
                (folder/'SHA256SUMS.txt').read_text(encoding='ascii').splitlines())
    cache = ROOT/'.cache'
    cache.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='解压 测试 ',dir=cache) as tmp:
        stage = Path(tmp)
        for suffix in ('win-x64','source'):
            p = folder/f'{NAME}-{suffix}.zip'
            check(sha(p)==sums[p.name],p.name)
            with ZipFile(p) as archive:
                check(archive.testzip() is None,'ZIP integrity')
                check_archive_entries(archive.namelist(), suffix)
                archive.extractall(stage)
            print(p.name, p.stat().st_size, 'bytes',flush=True)
        app = stage/NAME
        src = stage/(NAME+'-source')
        for package, models in ((app, app/'app/weights'), (src, src/'weights')):
            for notice in PROJECT_NOTICES:
                check(sha(package/notice) == sha(ds_versions.MANIFEST.parent/notice), notice)
            check(sha(models/'MODEL_LICENSE.md') == sha(ROOT/'weights/MODEL_LICENSE.md'),
                  'model license')
            links(package, ['COMMERCIAL.md'])
        manifest = json.loads((app/'licenses/files.json').read_text(encoding='utf8'))
        check(all(sha(app/p)==digest for p,digest in manifest.items()),'portable manifest')
        check(all(sha(folder/NAME/p)==digest for p,digest in manifest.items()),'ready-to-run folder')
        links(app,['docs/PLAYER.md','docs/ROOM.md','docs/MULTIBALL.md','docs/SQUIRT.md'])
        report = json.loads((app/'results/master_v1.json').read_text(encoding='utf8'))
        check(report['weights_sha256']==sha(app/'app/weights/pot_v1.npz'),'evaluated master weights')
        position=json.loads((app/'results/position_v1.json').read_text(encoding='utf8'))
        check(position['training']['weights_sha256']==sha(app/'app/weights/position_v1.npz'),'position weights')
        run([app/'DeepSnooker.exe','--check'],stage)
        py = app/'runtime/python.exe'
        code = """
import sys
from pathlib import Path
from snooker_room import Room
root=Path(sys.executable).resolve().parents[1]
assert all(Path(p).resolve().is_relative_to(root) for p in sys.path),sys.path
import json
from threading import Thread
from http.client import HTTPConnection
from room_server import server
with server(0) as app:
    worker = Thread(target=app.serve_forever,args=(.05,),daemon=True)
    worker.start()
    def request(method,path,data=None):
        conn=HTTPConnection('127.0.0.1',app.server_port,timeout=15)
        try:
            conn.request(method,path,body=data,headers={'Content-Type':'application/json'})
            response=conn.getresponse()
            assert response.status==200,response.status
            return response.read()
        finally:
            conn.close()
    def post(command,**args):
        return json.loads(request('POST','/api/'+command,json.dumps(args).encode()))
    try:
        assert b'value="master"' in request('GET','/')
        s=post('reset',version=1,mode='match',cpu=0,preset='cut',level='master')['state']
        assert s['level']=='master'
        out=post('cpu',version=s['version'])
        assert out['plan']['model']=='pot_v1' and out['points']==1 and out['paths']
        s=post('reset',version=out['state']['version'],mode='match',cpu=0,preset='line',level='century')['state']
        out=post('cpu',version=s['version'])
        assert out['plan']['position_model']=='position_v1' and len(out['plan']['sequence'])==3 and out['points']==1
        s=post('reset',version=out['state']['version'],mode='match',cpu=0,preset='line',level='precise')['state']
        out=post('cpu',version=s['version'])
        assert out['plan']['noise']==.25 and out['points']==1
    finally:
        app.shutdown()
        worker.join()
# 0.12.0 predates the rail/obstruction rules. Preserve its original data,
# then replay the fixture generated by the published 0.14.0 engine.
import hashlib
old=(root/'results/century_119.json').read_bytes().replace(bytes([13,10]),bytes([10]))
assert hashlib.sha256(old).hexdigest()=='647aef194d6e5e707d3204cb2490e5b7d7db174ccb46ed1eee7f449cb5629cd1'
assert json.loads(old)['score']==119
demo=json.loads((root/'results/line_014_seed46.json').read_text(encoding='utf8'))
assert demo['seed']==46 and demo['engine']=='0.14.0'

replay=Room('line',mode='match')
for turn in demo['shots']:
    for d in turn['decisions']:
        replay.decide(**d)
    if turn['action'] is not None:
        result=replay.step(turn['action'],frames=True)
        assert result['state']['break_score']==turn['score']
        for key in ('points','first','foul','pots'):
            assert result[key]==turn[key], (key,turn,result[key])
assert replay.observe()['best']==demo['score']==120
room=Room('draw')
draw=room.preview(dict(azimuth_deg=0,drive=2.7,up_mm=-13),frames=True)
assert draw['clearance']['effective_deg']==4.1 and draw['pots']=={'red1':'RM'}
assert abs(draw['state']['balls']['cue'][0]-.4652857367074296)<1e-6
out=room.step(dict(azimuth_deg=0,drive=2.8,up_mm=-13),frames=True)
assert abs(out['state']['balls']['cue'][0]-.3573188389405051)<1e-6
assert out['pots']=={'red1':'RM'} and out['state']['balls']['cue'][0]<.4
assert room.undo()['balls']==out['start']
room.reset('pack')
shot=room.step(dict(azimuth_deg=90,drive=2.4),frames=True)
assert shot['stop']=='rest' and shot['first_contacts']==['red1']
assert len(shot['events'])>20 and any(e.get('wave',0)>0 for e in shot['events'])
room.reset('spin')
move=dict(azimuth_deg=90,drive=1.5,left_mm=6,elevation_deg=10)
spin=room.preview(move,frames=True)
assert -1.14<spin['strike']['deflection_deg']<-1.12
assert -3.1<spin['left_at_550_mm']<-3
room.set_cloth('standard',cue_profile='off')
assert room.preview(move,frames=True)['left_at_550_mm']>8
s=room.reset('jump',cue_profile='auto')
assert s['max_drive']==8 and s['max_elevation_deg']==85
jump=room.step(s['practice_shot'],frames=True)
assert jump['first']=='red1' and jump['flight']['over'][0]['ball']=='blue'
assert 88<jump['flight']['peak_mm']<89 and not jump['off_table']
s=room.reset('masse')
hook=room.step(s['practice_shot'],frames=True)
assert hook['first']=='red1' and not hook['flight']['over']
assert max(p[1] for p in hook['paths']['cue'])-hook['paths']['cue'][-1][1]>.1
ref=Room('rack',mode='match')
opening=ref.decide('place',position=[.72,.57])
assert opening['in_hand'] and opening['shots']==0
miss=ref.step(dict(drive=.1,azimuth_deg=90))
assert miss['state']['pending']['miss']
back=ref.decide('replace')
assert back['balls']==opening['balls'] and back['scores']==[0,4]
ref.reset('freeball')
assert ref.step(dict(drive=.1,azimuth_deg=0))['state']['free_ball']
ref.decide('accept')
ref.decide('nominate',ball='blue')
assert ref.ai_step()['state']['scores']==[0,5]
from room_server import Session
from room_train import self_play
app=Session()
def request(cmd, **params):
    return app.command(cmd,dict(version=app.room.version,**params))
request('reset',preset='freeball',mode='match',cpu=1)
request('step',action=dict(drive=.1,azimuth_deg=0))
plan=request('tactics')
assert plan['free_ball']=='blue' and plan['strategy']=='attack'
played=request('cpu')
assert played['plan']==plan and played['state']['scores']==[0,5] and played['paths']
assert list(self_play(Room('cut',mode='match'),8))[-1]['done']
s=room.reset('cut')
assert s['solver']=='hybrid'
p=room.suggest(noise=1,samples=3)
assert p['evaluation']['completed']==3 and room.observe()==s
assert room.ai_step(noise=1,samples=3)['plan']==p
assert Room('cut',solver='legacy').preview(p['action'])['pots']==Room('cut').preview(p['action'])['pots']
"""
        run([py,'-I','-B','-X','utf8','-c',code],stage)
        run(['cmd.exe','/d','/c','train.cmd','--preset','line','--episodes','2',
             '--steps','3','--noise','0.5'],app)
        training=next((app/'runs').glob('*_room'))
        metadata = json.loads((training/'metadata.json').read_text(encoding='utf8'))
        check(metadata['engine_version']==VERSION and metadata['status']=='completed','training provenance')
        check(metadata['git_commit'] is None,'portable app must not claim an enclosing Git repository')
        rows = (training/'transitions.jsonl').read_text(encoding='utf8').splitlines()
        check(len(rows)==6 and all('reward' in json.loads(r) for r in rows),'training records')
        check(any('evaluation' in json.loads(r)['plan'] for r in rows),'sampled planning')
        print('EXE, web API, isolated Python, draw, undo, touching pack, squirt comparison, jump, masse, hybrid, paired planning, in-hand, miss, free ball, tactical opponent, trained master, three-shot plan, precise execution, self-play and 6 training steps passed',flush=True)
        expected = set((ROOT/'tools/source-files.txt').read_text(encoding='utf8').splitlines())
        expected.add('versions.toml')
        expected.update(PROJECT_NOTICES)
        check({p.relative_to(src).as_posix() for p in src.rglob('*') if p.is_file()}==expected,
              'source manifest')
        links(src,['docs/PLAYER.md','README.md','docs/HYBRID.md','docs/ROOM.md','docs/EXPERIMENTS.md','docs/BENCHMARKS.md','docs/RELEASE.md'])
        node = shutil.which('node')
        if node:
            print(run([node,src/'tests/check_room_ui.cjs',app/'app/room'],stage),flush=True)
        if full:
            runtime = ROOT/'.runtime/python.exe'
            (src/'.wheels').mkdir()
            shutil.copyfile(ROOT/'.wheels'/WHEEL,src/'.wheels'/WHEEL)
            run([runtime,'-X','utf8','manage.py','setup'],src,240)
            run(['cmd.exe','/d','/c','start.cmd','all'],src,300)
            test = next((src/'runs').glob('*_all'))
            check(json.loads((test/'run.json').read_text(encoding='utf8'))['status']=='passed','all')
            compare = json.loads((test/'compare.json').read_text(encoding='utf8'))
            check(len(compare)==8 and all(compare.values()),'reference outputs')
            print([line for line in (test/'tests.log').read_text(encoding='utf8').splitlines()
                   if line.startswith(('Ran ','OK','skipped'))])
            print('Fresh offline source setup and 8 reference files passed')
        print('Checksums, source manifest and README links passed')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path,nargs='?',default=ROOT/'dist'/VERSION)
    parser.add_argument('--full',action='store_true')
    a=parser.parse_args()
    verify(a.folder.resolve(),a.full)
