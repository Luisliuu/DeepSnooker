"""One-time enrolment for this Windows profile. Never export the private key."""
from pathlib import Path
import os
import subprocess
import sys
from core import keytool,sign,verify,IDENTITY,insist

def data_dir():
    return Path(os.environ['LOCALAPPDATA'])/'DeepSnookerPublisher'

def create(folder):
    folder.mkdir(exist_ok=True,parents=True)
    key=folder/'bulletin_ed25519'
    pub=key.with_suffix('.pub')
    if not key.exists() and not pub.exists():
        subprocess.run([keytool(),'-q','-t','ed25519','-N','','-C','DeepSnooker-Announcements','-f',str(key)],
                       check=True,capture_output=True,timeout=15)
    if not key.is_file() or not pub.is_file():
        raise RuntimeError('Device key is incomplete. Enrol the device manually.')
    kind,material,*_=pub.read_text('ascii').split()
    insist(kind=='ssh-ed25519')
    allowed=folder/'allowed'
    allowed.write_bytes(f'{IDENTITY} {kind} {material}\n'.encode())
    raw,_=sign(key,'status')
    verify(raw,allowed)
    return allowed

if __name__=='__main__':
    import shutil
    if len(sys.argv)!=3 or sys.argv[1]!='--enrol':
        raise SystemExit('Use --enrol PUBLIC_DIRECTORY')
    dest=Path(sys.argv[2])
    assert dest.is_dir()
    allowed=create(data_dir())
    shutil.copyfile(allowed,dest/'allowed')
    print('Device ready. Public verification file only.')

