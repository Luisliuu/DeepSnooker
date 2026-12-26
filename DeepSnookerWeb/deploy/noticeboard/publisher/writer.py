"""One-shot writer. No network, no caller-selected paths, double signature check."""
import os
from pathlib import Path
import stat
import tempfile
from core import HOME, ROOT, MAX, verify, change, current, insist

def commit(raw,home,allowed,history):
    req=verify(raw,allowed)
    insist(req['action']=='update')
    insist(home.is_file() and home.resolve()==home)
    old=home.read_bytes()
    new=change(old,req)
    replace_page(home,history,old,new,req['id'])
    return current(new)

def replace_page(home,history,old,new,rid):
    insist(home.is_file() and home.resolve()==home)
    history.mkdir(parents=True,exist_ok=True)
    backup=history/(rid+'.html')
    with backup.open('xb') as f:
        f.write(old)
        f.flush()
        os.fsync(f.fileno())
    st=home.stat()
    path=None
    try:
        with tempfile.NamedTemporaryFile(dir=home.parent,delete=False) as f:
            path=Path(f.name)
            f.write(new)
            f.flush()
            if hasattr(os,'fchown'):
                os.fchown(f.fileno(),st.st_uid,st.st_gid)
            os.fchmod(f.fileno(),stat.S_IMODE(st.st_mode)) if hasattr(os,'fchmod') else os.chmod(path,stat.S_IMODE(st.st_mode))
            os.fsync(f.fileno())
        insist(home.read_bytes()==old and home.stat().st_ino==st.st_ino,'首页正在更新。',409)
        os.replace(path,home)
    finally:
        if path is not None and path.exists():
            path.unlink()
    for f in sorted(history.glob('*.html'),key=lambda f:f.stat().st_mtime,reverse=True)[40:]:
        f.unlink()

def main():
    import fcntl
    state=Path('/var/lib/ds-notice-write')
    os.umask(0o077)
    with (state/'lock').open('a+b') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        job=Path('/run/ds-notice-api/pending')
        try:
            with os.fdopen(os.open(job,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
                st=os.fstat(f.fileno())
                insist(stat.S_ISREG(st.st_mode) and 0<st.st_size<=MAX)
                commit(f.read(MAX+1),HOME,ROOT/'allowed',state/'history')
        except Exception as e:
            print('Notice update rejected',type(e).__name__)
        finally:
            job.unlink(missing_ok=True)

if __name__=='__main__':
    main()

