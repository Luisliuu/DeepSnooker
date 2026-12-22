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
shutil.copy2(root/'shared/offline.py',app)
def patch(rel,func):
    path=app/rel
    data=func(path.read_text('utf-8'))
    path.write_text(data,encoding='utf8',newline='\n')
def replace(s,a,b):
    if s.count(a)!=1:raise RuntimeError(f"Unexpected upstream version near {a[:42]}")
    return s.replace(a,b)
def web(s):
    s=replace(s,'from table_watch import ROOT, TableWatch\n','')
    return s[:s.index('\ndef choose_ip()')].rstrip()+'\n'
patch('web_server.py',web)
for p in ('studio/serve.py','room_server.py'):
    patch(p,lambda s:replace(s,'import webbrowser\n','').replace('def main():','def main():\n    import webbrowser'))
def exporter(s):
    s=replace(s,'function download(blob,name){',"""async function download(blob,name){
  if (window.DSExport && blob) {
    const bytes=new Uint8Array(await blob.arrayBuffer()), id=String(Date.now());
    if (window.dsExportRead) throw Error('请先完成上一次保存。');
    window.dsExportRead=(key,offset)=>key===id ?
      btoa(String.fromCharCode(...bytes.subarray(offset,offset+32768))) : null;
    window.DSExport.choose(id,name.split('.').pop());
    return;
  }""")
    return s.replace('download(blob,file+', 'await download(blob,file+').replace('download(clip,file+', 'await download(clip,file+')
patch('studio/capture.js',exporter)
def offline_copy(s):
    for a,b in [('同一浏览器的其他页面也会同步。',''),('当前浏览器没有','本机没有'),
                ('同一浏览器的 3D 和 2D','本机的 3D 和 2D'),('在线球房','离线球房'),
                ('正在重新连接服务器','正在重新连接本机引擎'),('视频已生成，请查看浏览器下载','视频已生成，请选择保存位置'),
                ('浏览器不支持本地视频编码，请使用新版 Chrome 或 Edge，仍可保存图片。','当前设备不支持本地视频编码，仍可保存图片。'),
                ('请使用支持 WebGL 2 的现代浏览器并启用硬件加速。','请更新系统 WebView 并确认设备支持 WebGL 2。'),
                ('请用支持 WebGL 2 的浏览器打开，或切换到 2D 球房。','请更新系统 WebView，或切换到 2D 球房。')]:
        s=s.replace(a,b)
    return s
for f in ['home/site.js','room/room.js','studio/main.js','studio/capture.js']:patch(f,offline_copy)
def local_lobby(s):
    s=s[:s.index('function friendLobby(')]
    s=replace(s,"const friends=match?friendLobby($,pick):null;","const friends=null;")
    s=replace(s,"if(match&&friends.fromLink())$('friendMode').checked=true;","")
    s=replace(s,"if(busy||$('friendMode').checked)return;","if(busy)return;")
    return s
patch('home/site.js',local_lobby)
def portal(s):
    s=re.sub(r'(?s)    <section id="friends".*?</section>\n(?=    <button class="primary" id="start")','',s)
    s=re.sub(r'(?m)^.*<label><input type="radio" name="opponent" value="friend".*\n','',s)
    s=re.sub(r'(?s)  <h2>好友约战</h2>.*?(?=  <h2>个人球局存档</h2>)','',s)
    s=replace(s,'项目文档</a>','玩法说明</a>')
    s=re.sub('    <a href="https://github[^\n]+','    <span class="offline">离线版 · 0.8.0</span>',s)
    s=replace(s,'</head>','<style>.offline{color:var(--gold);font:13px system-ui}@media(max-width:600px){html:not([data-page=home]) .offline{display:none}.brand{font-size:17px;gap:7px}}</style>\n</head>')
    if '<article>' in s:
        s=s.replace('项目文档','玩法说明').replace('浏览器会记住上次选择','应用会记住上次选择')
        s=re.sub(r'  <p>同一浏览器.*?</p>','  <p>本机独立计算，无需联网。回到首页可以继续本局。退出应用或系统清理进程后，未保存的球局会结束。</p>',s)
        s=s[:s.index('  <p>Python 接口')]+'  <p>DeepSnooker Studio 0.8.0 · 物理引擎 0.15.0 · 离线版 1</p>\n'+s[s.index('</article>'):]
    if 'href="https://' in s:raise RuntimeError('Unexpected external link')
    return s
for p in ('home/index.html','home/docs.html'):patch(p,portal)
# The only owner is the native shell. No online scheduler, seat reporting, or plan quotas.
patch('rooms.py',lambda s:replace(s,'self.plans = Bucket(0.5, 3, self.touched)','self.plans = Bucket(22, 40, self.touched)'))
(app/'table-use.js').write_text('// Private offline session, no activity reporting.\n','utf8')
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
            if p.suffix.lower() not in {'.py','.npz','.jpg','.webp','.svg','.html','.js','.css','.toml','.glb','.mp3','.wav','.txt','.md',''}: raise ValueError(p)
            z.write(p,p.relative_to(app).as_posix())
digest=hashlib.sha256((assets/'game.zip').read_bytes()).hexdigest()
(assets/'game.sha256').write_text(digest,'ascii')
print('Payload',digest)
