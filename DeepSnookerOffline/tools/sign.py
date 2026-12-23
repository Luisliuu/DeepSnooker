"""Local release signing, no credentials in the APK or command-line arguments."""
from pathlib import Path
import subprocess,os,secrets,hashlib,zipfile,io,sys
base=Path(__file__).resolve().parents[1]
os.chdir(base)
arm_phone=sys.argv[1:]==['--arm-phone']
if sys.argv[1:] and not arm_phone:raise SystemExit('usage: sign.py [--arm-phone]')
out=Path('out/arm64' if arm_phone else 'out')
pvt=Path(os.environ.get('DS_OFFLINE_SIGNING',base/'.private'))
deps=Path(os.environ.get('DS_OFFLINE_TOOLS','.tools'))
pvt.mkdir(mode=0o700,exist_ok=True)
store=pvt/'DeepSnooker-release.p12'
password=pvt/'release-pass.txt'
if (arm_phone or os.getenv("DS_OFFLINE_SIGNING")) and not all(p.is_file() for p in [store,password,pvt/'certificate.txt',out/'unsigned.apk']):
    raise SystemExit('Phone build requires original release credentials and unsigned phone APK')
if not password.exists() and not store.exists():
    with password.open('x',encoding='ascii') as f:f.write(secrets.token_urlsafe(36)+'\n')
if not password.exists():raise SystemExit('Missing original key password')
if not store.exists():
    if (pvt/'certificate.txt').exists():raise SystemExit('Please restore original release key')
    subprocess.run([str(deps/'jdk/bin/keytool.exe'),'-genkeypair','-keystore',str(store),'-storetype','PKCS12',
            '-storepass:file',str(password),'-alias','offline','-keyalg','RSA','-keysize','3072',
            '-validity','10000','-dname','CN=DeepSnooker Offline'],check=True)
tools=deps/'sdk/build-tools/35.0.0'
signer=[str(deps/'jdk/bin/java.exe'),'-jar',str(tools/'lib/apksigner.jar')]
dest=out/'DeepSnooker-0.8.1-offline.2-arm64.apk' if arm_phone else Path('dist/DeepSnooker-0.8.1-offline.1-android.apk')
dest.parent.mkdir(exist_ok=True)
subprocess.run(signer+['sign','--ks',str(store),'--ks-pass','file:'+str(password),'--ks-key-alias','offline',
            '--v4-signing-enabled','false','--out',str(dest),str(out/'unsigned.apk')],check=True)
info=subprocess.check_output(signer+['verify','--verbose','--print-certs',str(dest)],encoding='utf8')
print("APK signature verified")
cert=next(l for l in info.splitlines() if 'certificate SHA-256 digest:' in l)
if (pvt/'certificate.txt').exists():
    if (pvt/'certificate.txt').read_text()!=cert:raise SystemExit('Unexpected release certificate')
else:(pvt/'certificate.txt').write_text(cert,encoding='ascii')
(out/'verify-apk.txt').write_text(info,encoding='utf8')
subprocess.run([str(tools/'zipalign.exe'),'-c','-P','16','4',str(dest)],check=True)
badging=subprocess.check_output([str(tools/'aapt2.exe'),'dump','badging',str(dest)],encoding='utf8')
(out/'apk-manifest.txt').write_text(badging,encoding='utf8')
assert 'com.deepsnookerstudio.offline.GameActivity' in badging
if not arm_phone:
    assert "versionCode='5'" in badging and "versionName='0.8.1-offline.1'" in badging
if arm_phone:
    assert "versionCode='6'" in badging and "versionName='0.8.1-offline.2'" in badging
    assert "native-code: 'arm64-v8a'" in badging and 'x86_64' not in badging
    assert all(f'Verified using v{v} scheme (APK Signature Scheme v{v}): true' in info for v in [2,3])
    legacy=subprocess.check_output(signer+['verify','--verbose','--min-sdk-version','23',
                                            '--max-sdk-version','23',str(dest)],encoding='utf8')
    assert 'Verified using v1 scheme (JAR signing): true' in legacy
    (out/'verify-jar.txt').write_text(legacy,encoding='utf8')
with zipfile.ZipFile(dest) as apk:
    assert apk.testzip()==None
    game=apk.read('assets/game.zip')
    assert hashlib.sha256(game).hexdigest()==apk.read('assets/game.sha256').decode()
    assert game==Path('android/app/src/main/assets/game.zip').read_bytes()
    if arm_phone:
        assert not any('x86_64' in n for n in apk.namelist())
        with zipfile.ZipFile('dist/DeepSnooker-0.8.1-offline.1-android.apk') as original:
            assert game==original.read('assets/game.zip')
    for abi in (['arm64-v8a'] if arm_phone else ['arm64-v8a','x86_64']):
        assert 'lib/'+abi+'/libpython3.13.so' in apk.namelist()
        # With a single ABI Chaquopy puts the native modules in requirements-common.
        modules=[]
        for suffix in (abi,'common'):
            with zipfile.ZipFile(io.BytesIO(apk.read('assets/chaquopy/requirements-'+suffix+'.imy'))) as wheels:
                for n in wheels.namelist():
                    if '_multiarray_umath' in n and n.endswith('.so'):
                        with wheels.open(n) as lib:modules.append(lib.read(20))
        assert len(modules)==1 and modules[0][:6]==b'\x7fELF\x02\x01'
        assert int.from_bytes(modules[0][18:20],'little')=={'arm64-v8a':183,'x86_64':62}[abi]
    assert not any(n.endswith(('.p12','.jks','.keystore','.env')) for n in apk.namelist())
print('ABI / archive / payload / alignment passed')
if arm_phone:
    digest=hashlib.sha256(dest.read_bytes()).hexdigest()
    (out/'SHA256SUMS.txt').write_text(f'{digest}  {dest.name}\n', encoding='ascii')
    print(dest, dest.stat().st_size, digest)
