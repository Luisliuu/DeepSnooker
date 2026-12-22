import subprocess,zipfile,concurrent.futures,hashlib,pathlib,shutil
base=pathlib.Path(__file__).resolve().parents[1]/'.tools'
base.mkdir(exist_ok=True)
hashes = {
    'wv':'d035807b2aaba871e8c014759626f566e96934e6ce6f0587056ee81d5228c373',
    'py313':'ea7541c98f77b6f344460b88db6e677573069979bcbf0ba18747cc2c125aba25',
    'sdk/build-tools/35.0.0':'5753c679a1b90bcf6fbc9945a2ce39dfb9e74f1df0831a1e1866ae5b594326f0',
    'gradle':'f397b287023acdba1e9f6fc5ea72d22dd63669d59ed4a289a29b1a76eee151c6',
    'sdk/platforms/android-35':'0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0',
    'jdk':'c51781710ff93fc7694668fe701c6b813aabda4e9dad6227a7d6734425b3b3ff',
}
def fetch(url,path):
    if not path.exists():
        subprocess.run(['curl.exe','--fail','--location','--silent','--show-error','--retry','3','--max-time','480','-o',str(path)+'.tmp',url],check=True)
        pathlib.Path(str(path)+'.tmp').replace(path)
def install(spec):
    url,folder,root=spec
    path=base/url.split('/')[-1]
    fetch(url,path)
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    if digest!=hashes[folder]:raise ValueError('Unexpected download contents: '+folder)
    if folder=='gradle':
        fetch(url+'.sha256',base/'gradle.sha256')
        assert digest==(base/'gradle.sha256').read_text().strip()
    print(folder,path.stat().st_size,digest,flush=True)
    dst=base/folder
    if dst.exists():return
    tmp=base/(path.stem+'.extract')
    with zipfile.ZipFile(path) as z:
        z.extractall(tmp)
    dst.parent.mkdir(parents=True,exist_ok=True)
    (next(tmp.iterdir()) if root else tmp).rename(dst)
    if root:tmp.rmdir()
specs=[
('https://api.nuget.org/v3-flatcontainer/python/3.13.9/python.3.13.9.nupkg','py313',False),
('https://dl.google.com/android/repository/build-tools_r35_windows.zip','sdk/build-tools/35.0.0',True),
('https://dl.google.com/android/repository/platform-35_r02.zip','sdk/platforms/android-35',True),
('https://cdn.azul.com/zulu/bin/zulu17.60.17-ca-jdk17.0.16-win_x64.zip','jdk',True),
('https://downloads.gradle.org/distributions/gradle-8.11.1-bin.zip','gradle',True),
('https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3405.78/microsoft.web.webview2.1.0.3405.78.nupkg','wv',False)]
with concurrent.futures.ThreadPoolExecutor(5) as pool:
    list(pool.map(install,specs))
