"""Shared Studio payload plus the offline Windows x64 build."""
from pathlib import Path
import argparse
import os
import subprocess
import sys
from tempfile import TemporaryDirectory

HERE=Path(__file__).resolve().parent
if __package__:
    from .core_path import CORE as ROOT
else:
    from core_path import CORE as ROOT
sys.path.insert(0,str(ROOT/'tools'))
import release as base

VERSION=base.ds_versions.STUDIO
NAME='DeepSnookerStudio'
DEFAULT=HERE.parents[1]/'releases'/('Studio-'+VERSION)


def stage_application(dst):
    # Both platforms use the same runtime assets, models and notices.
    app=dst/'app'
    base.copy(base.ds_versions.MANIFEST,app/'versions.toml')
    for rel in base.core_files():
        base.copy(ROOT/rel,app/rel)
    for name in base.WEB:
        base.copy(ROOT/'room'/name,app/'room'/name)
    base.copy_portable_models_and_notices(dst)
    for name in ['__init__.py','core_path.py','serve.py','index.html','studio.css','main.js','director.js','interior.js','finishes.js','cloth.js','pockets.js','returns.js','cues.js','venues.js','theatre.js','hall.js','hand.js','rig.js','vendor/open-palm.glb','vendor/open-palm.LICENSE.txt',
                 'play/music.js','play/afterhours.mp3','play/rainlight.mp3','play/frame-three.mp3',
                 'play/sound.js','play/table.wav','scene.js','materials.js','resin.js','catalogue.js','equipment.js','equipment.css','capture.js','soundtrack.js','demo.py','check.py','vendor/three.js','vendor/rounded.js',
                 'vendor/merge.js','vendor/mp4.js','vendor/three.LICENSE.txt','vendor/mp4.LICENSE.txt']:
        base.copy(HERE/name,app/'studio'/name)
    for vendor in ('three','mp4','open-palm'):
        base.copy(HERE/'vendor'/(vendor+'.LICENSE.txt'),dst/'licenses'/(vendor+'.txt'))
    base.copy(HERE/'host.py',app/'host.py')
    base.copy(HERE.parent/'SOUND.md',dst/'licenses/Billiards-Audio.md')
    base.copy(HERE.parent/'CHANGELOG.md',dst/'CHANGELOG.md')
    base.copy(HERE/'LESSONS.md',dst/'LESSONS.md')


def stage_practice(dst):
    """Add the private Web room without replacing the Studio API or its session."""
    from zipfile import ZipFile
    repo = ROOT.parent
    sys.path.insert(0, str(repo/'DeepSnookerWeb'))
    sys.path.insert(0, str(repo/'DeepSnookerOffline/tools'))
    from pack_web import stage_web, WHEEL
    from payload import tune
    wheel = repo/'.cache/web-deps'/WHEEL
    expected = (repo/'DeepSnookerWeb/requirements.txt').read_text('ascii').split('sha256:')[1].strip()
    if not wheel.is_file() or base.sha(wheel) != expected:
        raise RuntimeError('Download the pinned Waitress wheel to .cache/web-deps first')
    stage_web(dst, private=True)
    tune(dst/'app', desktop=True)
    with ZipFile(wheel) as source:
        for member in source.infolist():
            path = Path(member.filename)
            if path.parts[0] == 'waitress' and path.suffix == '.py' and '..' not in path.parts:
                source.extract(member, dst/'app')
        (dst/'licenses/Waitress.txt').write_bytes(source.read('waitress-3.0.2.dist-info/LICENSE.txt'))
    with (dst/'licenses/NOTICE.txt').open('a', encoding='utf8') as f:
        f.write('Offline play uses Waitress 3.0.2 (ZPL 2.1). See Waitress.txt.\n')


def assemble(dst,work):
    stage_application(dst)
    (dst/'README.txt').write_text((HERE/'README.md').read_text(encoding='utf8'),encoding='utf-8-sig')
    (dst/'demo.cmd').write_bytes(b'@echo off\r\ncd /d "%~dp0"\r\nruntime\\python.exe -I -B -X utf8 app\\studio\\demo.py %*\r\nif errorlevel 1 pause\r\n')
    base.build_runtime(ROOT/'.runtime',dst/'runtime',ROOT/'.wheels'/base.WHEEL)
    stage_practice(dst)
    with (dst/'licenses/NOTICE.txt').open('a',encoding='utf8') as file:
        file.write('Edited billiards recordings (CC0 1.0). See Billiards-Audio.md.\n')
        file.write('Studio '+VERSION+' includes Three.js 0.166.1 with two helpers and mp4-muxer 5.2.2 (MIT). Open Palm Hand by Mint (CC0), see open-palm.txt.\n')
    launcher=(HERE/'Launcher.cs').read_text(encoding='utf8').replace('@VERSION@',VERSION)
    (work/'Studio.cs').write_text(launcher,encoding='utf8')
    base.icon(work/'studio.ico')
    compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([str(compiler),'/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
                    '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/win32icon:studio.ico',
                    '/out:'+NAME+'.exe','Studio.cs'],cwd=work,check=True)
    executable=dst/(NAME+'.exe')
    base.copy(work/executable.name,executable)
    subprocess.run([str(executable),'--check'],check=True,timeout=55,cwd=dst)
    subprocess.run([str(dst/'runtime/python.exe'),'-I','-B','-X','utf8','-m','studio.check'],
                   check=True,timeout=120,cwd=dst)


def build(out):
    base.ds_versions.sync()
    folder=out/NAME
    archive=out/(NAME+'-'+VERSION+'-win-x64.zip')
    if folder.exists() or archive.exists():
        raise FileExistsError('Choose a new --out directory to keep previous builds intact.')
    out.mkdir(parents=True,exist_ok=True)
    with TemporaryDirectory(dir=out) as temp:
        work=Path(temp)
        assemble(work/NAME,work)
        base.archive(work/NAME,work/archive.name)
        (work/NAME).rename(folder)
        (work/archive.name).rename(archive)
    (out/'SHA256SUMS.txt').write_text(base.sha(archive)+'  '+archive.name+'\n',encoding='utf8')
    print(folder,archive,base.sha(archive),sep='\n')


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--out',type=Path,default=DEFAULT)
    build(p.parse_args().out.resolve())
