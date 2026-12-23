import hashlib,re,os,shutil,sys,zipfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
source=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'out/Web/DeepSnookerWeb'
out=root/'out'
app=out/'app'
if not (source/'app/web_server.py').is_file():raise SystemExit('Missing prepared game')
out.mkdir(exist_ok=True)
if app.exists():
    if app.is_symlink() or app.is_junction() or app.resolve().parent!=out: raise SystemExit('Invalid app path')
    shutil.rmtree(app)
ignore=shutil.ignore_patterns('*.pyc','__pycache__','.git*','.env*','check_*.py','usage.py','compute.py','table_watch.py','rollout*.py','round_store.py','*~','*.log','*.db','*.sqlite*','*.key','*.p12')
shutil.copytree(source/'app',app,ignore=ignore)
sys.path.insert(0,str(root/'tools'))
from payload import tune
tune(app)
licenses=app/'licenses'
licenses.mkdir()
for name in ['LICENSE','COMMERCIAL.md','THIRD_PARTY_LICENSES.md']:
    shutil.copy2(source/name,licenses)
for name in ['Billiards-Audio.md','open-palm.txt','Python.txt','three.txt','mp4.txt','Waitress.txt']:
    shutil.copy2(source/'licenses'/name,licenses/name)
assets=root/'android/app/src/main/assets'
assets.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(assets/'game.zip','w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for p in sorted(app.rglob('*')):
        if p.is_file():
            if p.suffix.lower() not in {'.py','.npz','.json','.jpg','.webp','.svg','.html','.js','.css','.toml','.glb','.mp3','.wav','.txt','.md',''}: raise ValueError(p)
            z.write(p,p.relative_to(app).as_posix())
digest=hashlib.sha256((assets/'game.zip').read_bytes()).hexdigest()
(assets/'game.sha256').write_text(digest,'ascii')
print('Payload',digest)
