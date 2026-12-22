"""Compile an unsigned Android package in a short, ASCII-only staging path."""
import hashlib, os, pathlib, shutil, subprocess, sys, tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
tools=Path(os.environ.get('DS_OFFLINE_TOOLS',root/'.tools'))
stage=Path(tempfile.gettempdir())/('DSAPK-'+hashlib.sha256(os.environ.get('DS_BUILD_CACHE',str(root)).encode()).hexdigest()[:10])
stage.mkdir(exist_ok=True)
if not stage.is_relative_to(Path(tempfile.gettempdir())) or stage.is_symlink() or stage.is_junction(): raise SystemExit('Invalid stage')
print('Staging in',stage,flush=True)
env=os.environ.copy()
env.update(JAVA_HOME=str(tools/'jdk'),ANDROID_HOME=str(tools/'sdk'),ANDROID_SDK_ROOT=str(tools/'sdk'),
           GRADLE_USER_HOME=str(stage/'cache'),ANDROID_USER_HOME=str(stage/'user'),
           DS_PYTHON=str(tools/'py313/tools/python.exe'),PYTHONUTF8='1',PYTHONNOUSERSITE='1')
for v in ['PYTHONHOME','PYTHONPATH','CLASSPATH']:env.pop(v,None)
arm_phone='-PdsArmPhone=true' in sys.argv[1:]
work=stage/('game080-phone' if arm_phone else 'game080')
shutil.copytree(root/'android',work,dirs_exist_ok=True,ignore=shutil.ignore_patterns('build','.gradle','local.properties'))
for f in (work/'app/src').rglob('*'):
    if f.is_file() and not (root/'android'/f.relative_to(work)).is_file():
        f.unlink()
cmd=[str(tools/'gradle/bin/gradle.bat'),'--console=plain','--no-daemon',*sys.argv[1:]]
if not sys.argv[1:]:cmd.append(':app:assembleRelease')
out=root/'out'
if arm_phone:out=out/'arm64'
out.mkdir(exist_ok=True,parents=True)
with (out/'android.log').open('w',encoding='utf8') as log:
    p=subprocess.run(cmd,cwd=work,env=env,stdout=log,stderr=subprocess.STDOUT)
print((out/'android.log').read_text('utf-8',errors='replace')[-1800:])
if p.returncode:sys.exit(p.returncode)
if not sys.argv[1:] or ':app:assembleRelease' in sys.argv:
    shutil.copy2(work/'app/build/outputs/apk/release/app-release-unsigned.apk',out/'unsigned.apk')
