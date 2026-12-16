"""Read-only Git provenance. Works in nested source trees and linked worktrees."""
import hashlib
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parent


def _git(where, *args):
    exe = shutil.which('git')
    if not exe:
        return None
    # Git hooks may export a different repository or index.
    env = os.environ.copy()
    for name in ('GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE',
                 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES'):
        env.pop(name, None)
    try:
        result = subprocess.run([exe, '--no-optional-locks', '-C', str(where), *args],
                                capture_output=True, env=env, timeout=15)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return result.stdout if result.returncode == 0 else None


def revision(where=ROOT, *, independent=False):
    """Allow a parent repo for the application, never for vendored dependencies."""
    if independent or Path(where).resolve().is_relative_to(ROOT/'external'):
        top = _git(where, 'rev-parse', '--show-toplevel')
        if not top or Path(top.decode('utf8').rstrip()).resolve() != Path(where).resolve():
            return None
    commit = _git(where, 'rev-parse', '--verify', 'HEAD^{commit}')
    return commit.decode('ascii').strip() if commit else None


def snapshot(where=ROOT):
    commit = revision(where)
    state = dict(git_commit=commit, git_dirty=None, git_changes=None)
    if not commit:
        return state
    status = _git(where, 'status', '--porcelain=v1', '--no-renames', '-z', '-uall')
    if status is None:
        return state
    state['git_dirty'] = bool(status)
    if status:
        entries = [row for row in status.split(b'\0') if row]
        patch = _git(where, 'diff', '--no-ext-diff', '--no-textconv', '--binary', commit, '--')
        state['git_changes'] = dict(
            paths=[row.decode('utf8', 'replace') for row in entries],
            tracked_diff_sha256=hashlib.sha256(patch).hexdigest() if patch is not None else None)
    return state
