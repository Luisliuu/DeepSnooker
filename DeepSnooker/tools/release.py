"""Build portable Windows x64 and source archives offline from explicitly selected files."""
import argparse
import sys
import hashlib
from pathlib import Path
import os
import shutil
import struct
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
from tempfile import TemporaryDirectory
import json

ROOT = Path(__file__).resolve().parents[1]
PORTABLE = ROOT/'tools/portable'
sys.path.insert(0, str(ROOT))
import ds_versions
VERSION = ds_versions.CORE
NAME = f'DeepSnooker-{VERSION}'
PROJECT_NOTICES = ('LICENSE', 'COMMERCIAL.md', 'THIRD_PARTY_LICENSES.md')
APP = '''ds_versions ds_runs ds_revision ds_defaults geometry physics sp_evidence sp_training sp_motion sp_impact sp_lab sp_rails
         sp_pocket sp_middle sp_multiball sp_schedule sp_engine sp_clearance sp_spread sp_policy sp_rules sp_cue_net sp_player sp_position sp_breaks snooker_room room_train room_server'''.split()
WEB = ('index.html','client.js','board.js','room.js','table.js','room.css','desk.js','desk.css','pivot.js','pivot.css',
       'play/sound.js','play/table.wav')
WHEEL = 'numpy-2.3.5-cp312-cp312-win_amd64.whl'
WHEEL_HASH = '3063a187613e49f61a6d44e23f6b3aeefcec8f8a8c839a8f45e5db7b1f146b2f'
PYFILES = '''python.exe python3.dll python312.dll vcruntime140.dll vcruntime140_1.dll LICENSE.txt'''.split()


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def copy(src,dst):
    dst.parent.mkdir(parents=True,exist_ok=True)
    if src.suffix.lower()=='.cmd':
        dst.write_bytes(src.read_bytes().replace(b'\r\n',b'\n').replace(b'\n',b'\r\n'))
    else:
        shutil.copyfile(src,dst)


def icon(path):
    """Six balls, matching the room's masthead. ICO contains multiple BGRA bitmaps."""
    sizes = (16,32,48,64)
    offset = 6+16*len(sizes)
    entries,images = [],[]
    for n in sizes:
        centers = [(16,6),(10.5,15.5),(21.5,15.5),(5,25),(16,25),(27,25)]
        pixels = bytearray()
        for y in reversed(range(n)):
            for x in range(n):
                count = 0
                for j in range(3):
                    for i in range(3):
                        a,b = (x+(i+.5)/3)*32/n,(y+(j+.5)/3)*32/n
                        count += any((a-c)**2+(b-d)**2 < 4.65**2 for c,d in centers)
                pixels.extend((41,46,136,round(count*255/9)))
        bits = struct.pack('<IiiHHIIiiII',40,n,n*2,1,32,0,len(pixels),0,0,0,0)
        image = bits + pixels + bytes(((n+31)//32)*4*n)
        entries.append(struct.pack('<BBBBHHII',n,n,0,0,1,32,len(image),offset))
        images.append(image)
        offset += len(image)
    path.write_bytes(struct.pack('<HHH',0,1,len(sizes))+b''.join(entries+images))


def build_runtime(home,dst,wheel):
    if sha(wheel)!=WHEEL_HASH:
        raise ValueError('NumPy wheel digest differs from the local build input')
    for filename in PYFILES:
        copy(home/filename,dst/filename)
    # Keep only Python code in the stdlib archive, never the developer's installation.
    omit={'__pycache__','site-packages','idlelib','ensurepip','tkinter','turtledemo','venv','test'}
    with ZipFile(dst/'python312.zip','w',ZIP_STORED) as lib:
        for p in sorted((home/'Lib').rglob('*.py')):
            rel = p.relative_to(home/'Lib')
            if not omit.intersection(rel.parts):
                lib.write(p,rel.as_posix())
    for p in (home/'DLLs').iterdir():
        if (p.suffix in ('.dll','.pyd') and not p.name.startswith(('_test','_ctypes_test','_tkinter','tcl','tk'))):
            copy(p,dst/'DLLs'/p.name)
    (dst/'python312._pth').write_text(
        'python312.zip\n.\nDLLs\npackages\n../app\n',encoding='ascii')
    with ZipFile(wheel) as archive:
        for item in archive.infolist():
            p = Path(item.filename)
            if item.is_dir() or 'tests' in p.parts or '__pycache__' in p.parts:
                continue
            if '..' in p.parts or p.parts[0] not in ('numpy','numpy.libs','numpy-2.3.5.dist-info'):
                raise ValueError(item.filename)
            archive.extract(item,dst/'packages')
    notices=dst.parent/'licenses'
    copy(dst/'LICENSE.txt',notices/'Python.txt')
    copy(dst/'packages/numpy-2.3.5.dist-info/LICENSE.txt',notices/'NumPy.txt')
    (notices/'NOTICE.txt').write_text(
        'DeepSnooker '+VERSION+' / Windows x64\n'
        'CPython 3.12.14 (selected runtime files, standard library repacked) and accompanying runtime DLLs.\n'
        'NumPy 2.3.5 (local CPython 3.12 wheel, tests omitted). Bundled libraries are listed in NumPy.txt.\n'
        'See Python.txt and NumPy.txt for the included notices. Built for local offline use.\n'
        'Local NumPy wheel SHA-256: '+WHEEL_HASH+'\n',encoding='utf8')


def core_files():
    """Use the same explicit list for both portable applications."""
    yield from (Path(name+'.py') for name in APP)
    manifest = (ROOT/'tools/source-files.txt').read_text(encoding='utf8')
    for name in manifest.splitlines():
        if name.startswith('deepsnooker/') and name.endswith('.py'):
            rel = Path(name)
            if '..' in rel.parts or not (ROOT/rel).resolve().is_relative_to(ROOT/'deepsnooker'):
                raise ValueError(name)
            yield rel


def copy_project_notices(folder):
    # versions.toml and the project notices share a root in both source layouts.
    for name in PROJECT_NOTICES:
        copy(ds_versions.MANIFEST.parent/name, folder/name)
    # An extracted core source archive already carries the bundled notice.
    audio = ds_versions.MANIFEST.parent/('licenses/Billiards-Audio.md'
                                        if ds_versions.MANIFEST.parent == ROOT else 'DeepSnookerStudio/SOUND.md')
    copy(audio, folder/'licenses/Billiards-Audio.md')


def copy_portable_models_and_notices(folder):
    copy_project_notices(folder)
    for name in ('MODEL_LICENSE.md', 'pot_v1.npz', 'position_v1.npz'):
        copy(ROOT/'weights'/name, folder/'app/weights'/name)


def portable(folder,work):
    home = ROOT/'.runtime'
    copy(ds_versions.MANIFEST, folder/'app/versions.toml')
    for rel in core_files():
        copy(ROOT/rel,folder/'app'/rel)
    for name in WEB:
        copy(ROOT/'room'/name,folder/'app/room'/name)
    copy(ROOT/'results/master_v1.json',folder/'results/master_v1.json')
    copy(ROOT/'results/line_014_seed46.json',folder/'results/line_014_seed46.json')
    copy(ROOT/'results/century_119.json',folder/'results/century_119.json')
    copy(ROOT/'results/position_v1.json',folder/'results/position_v1.json')
    copy_portable_models_and_notices(folder)
    copy(PORTABLE/'host.py',folder/'app/host.py')
    copy(PORTABLE/'train.cmd',folder/'train.cmd')
    (folder/'README.txt').write_text((PORTABLE/'README.txt').read_text(encoding='utf8'),encoding='utf-8-sig')
    (folder/'docs').mkdir()
    player = (ROOT/'docs/PLAYER.md').read_text(encoding='utf8')
    player = player.partition('## 源码版复现')[0].rstrip()+'\n'
    player = player.replace('在项目目录执行','在便携版目录执行')
    player = player.replace(r'.\.venv\Scripts\python.exe -X utf8 room_train.py',r'.\train.cmd')
    (folder/'docs/PLAYER.md').write_text(player,encoding='utf8')
    copy(ROOT/'docs/MULTIBALL.md',folder/'docs/MULTIBALL.md')
    copy(ROOT/'docs/SQUIRT.md',folder/'docs/SQUIRT.md')
    doc = (ROOT/'docs/ROOM.md').read_text(encoding='utf8').splitlines()
    doc[2] = ('双击 DeepSnooker.exe，保留控制窗口。网页地址以窗口实际显示为准。'
              '关闭控制窗口即结束本局。详细启动说明见 [README.txt](../README.txt)。')
    guide = '\n'.join(doc)
    guide = guide.replace('在 DeepSnooker 目录用项目的 Python 运行。','在包根目录用 runtime\\python.exe 运行。')
    guide = guide.replace('在项目目录执行','在便携版目录执行')
    guide = guide.replace(r'.\.venv\Scripts\python.exe -X utf8 room_train.py',r'.\train.cmd')
    for f in ('snooker_room','room_train','sp_engine'):
        guide = guide.replace(f'(../{f}.py)',f'(../app/{f}.py)')
    guide = guide.replace('[既有袋口模型](MIDDLE.md)','既有袋口模型')
    guide = guide.split('运行 ' + chr(96) + r'.\.venv\Scripts\python.exe')[0]
    (folder/'docs/ROOM.md').write_text(guide.rstrip()+'\n',encoding='utf8')
    build_runtime(home,folder/'runtime',ROOT/'.wheels'/WHEEL)
    csc = Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    icon(work/'room.ico')
    launcher = (PORTABLE/'Launcher.cs').read_text(encoding='utf8').replace('@VERSION@', VERSION)
    (work/'Launcher.cs').write_text(launcher,encoding='utf8')
    subprocess.run([str(csc),'/nologo','/target:winexe','/platform:x64','/optimize+',
                    '/codepage:65001','/r:System.Windows.Forms.dll','/r:System.Drawing.dll',
                    '/win32icon:room.ico','/out:DeepSnooker.exe',str(work/'Launcher.cs')],
                   cwd=work,check=True)
    copy(work/'DeepSnooker.exe',folder/'DeepSnooker.exe')


def source(folder):
    copy(ds_versions.MANIFEST, folder/'versions.toml')
    copy_project_notices(folder)
    # Use a manifest so even a file in a new untracked directory cannot enter the ZIP.
    for line in (ROOT/'tools/source-files.txt').read_text(encoding='utf8').splitlines():
        rel=Path(line)
        if rel.is_absolute() or '..' in rel.parts or (ROOT/rel).resolve().is_relative_to(ROOT) is False:
            raise ValueError(line)
        copy(ROOT/rel,folder/rel)


def archive(folder,target):
    with ZipFile(target,'x',ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(folder.rglob('*')):
            if p.is_file():
                z.write(p,p.relative_to(folder.parent).as_posix())
    with ZipFile(target) as z:
        if z.testzip() is not None:
            raise ValueError('ZIP integrity check failed')


def build(out):
    ds_versions.sync()
    if out.exists():
        raise FileExistsError(f'输出目录已经存在。请使用新的 --out 目录。{out}')
    cache = ROOT/'.cache'
    cache.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='release-',dir=cache) as temp:
        work = Path(temp)
        app = work/NAME
        src = work/(NAME+'-source')
        portable(app,work)
        source(src)
        manifest = {p.relative_to(app).as_posix():sha(p) for p in sorted(app.rglob('*')) if p.is_file()}
        (app/'licenses/files.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
        outputs = []
        for folder,suffix in ((app,'win-x64'),(src,'source')):
            target = work/f'{NAME}-{suffix}.zip'
            archive(folder,target)
            outputs.append(target)
        out.mkdir(parents=True)
        shutil.copytree(app,out/NAME)
        for f in outputs:
            copy(f,out/f.name)
        (out/'SHA256SUMS.txt').write_text(''.join(sha(f)+'  '+f.name+'\n' for f in outputs),encoding='ascii')
        print(out)


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=ROOT/'dist'/VERSION)
    build(parser.parse_args().out.resolve())
