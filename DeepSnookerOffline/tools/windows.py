from pathlib import Path
import zipfile,os,sys,subprocess,shutil,hashlib,json
root=Path(__file__).resolve().parents[1]
os.chdir(root)
source=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/'out/Web/DeepSnookerWeb'
wv=Path(os.environ.get('DS_OFFLINE_TOOLS','.tools'))/'wv'
out=Path('out/DeepSnooker')
dist=Path('dist')
dist.mkdir(exist_ok=True)
if out.exists():
    if out.is_symlink() or out.is_junction() or out.resolve().parent!=root/'out':raise ValueError('Unexpected folder')
    shutil.rmtree(out)
data=out/'resources'
ignore=shutil.ignore_patterns('*.pyc','__pycache__','*.log','*.db','*.key','*.p12','*.jks','*.keystore','.env*')
for src in [Path('out/app'),source/'runtime']:
    shutil.copytree(src,data/src.name,ignore=ignore)
for name in ['NOTICE.txt','NumPy.txt']:
    shutil.copy2(source/'licenses'/name,data/'app/licenses'/name)
for name in ['LICENSE.txt','NOTICE.txt']:
    shutil.copy2(wv/name,data/'app/licenses'/('WebView2-'+name))
for name in ['Core','WinForms']:
    shutil.copy2(wv/('lib/net462/Microsoft.Web.WebView2.'+name+'.dll'),data)
shutil.copy2(wv/'build/native/x64/WebView2Loader.dll',data)
(out/'使用说明.txt').write_text(Path('windows/使用说明.txt').read_text('utf8'),'utf-8-sig')
compiler=Path(os.environ['WINDIR'])/'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
def compile_cs(script,dest,opts):
    subprocess.run([str(compiler),'/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
                    r'/win32icon:out\DeepSnooker.ico','/out:'+str(dest),'/r:System.Windows.Forms.dll',
                    '/r:System.Drawing.dll',*opts,str(Path('windows')/(script+'.cs'))],check=True)
def verify(dest):
    r=subprocess.run([str(dest),'--self-test'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=140)
    print(dest.name,r.returncode,r.stdout[:450],r.stderr[:650],flush=True)
    if r.returncode!=0:raise RuntimeError('Self-test failed')
    assert json.loads(r.stdout)['ai_shots']>=1
    (Path('out')/(dest.stem+'.test.json')).write_bytes(r.stdout)
main=out/'DeepSnooker.exe'
compile_cs('Game',main,['/r:'+str(p) for p in data.glob('Microsoft.*.dll')])
verify(main)
portable=dist/'DeepSnooker-0.8.1-offline.1-win-x64.zip'
with zipfile.ZipFile(portable,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for path in sorted(out.rglob('*')):
        if path.is_file():z.write(path,path.relative_to('out').as_posix())
digest=hashlib.sha256(portable.read_bytes()).hexdigest()
Path('out/BuildId.cs').write_text('static class BuildId {public const string Hash="v081-'+digest[:20]+'";}','ascii')
single=portable.with_suffix('.exe')
compile_cs('Portable',single,['/resource:'+str(portable)+',game.zip','/r:System.IO.Compression.dll',
                              '/r:System.IO.Compression.FileSystem.dll',r'out\BuildId.cs'])
print(single,single.stat().st_size,flush=True)
