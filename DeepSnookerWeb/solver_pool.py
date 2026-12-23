"""Bootstrap a release's CPU pool before the first task is deserialised."""
from concurrent.futures import ProcessPoolExecutor
import multiprocessing
from multiprocessing.connection import wait
import os
from pathlib import Path
import sys
import threading


def _initialise(folder):
    # spawn replays rollout.py, including older gateways that put their own
    # directory at sys.path[0]. Keep this module free of game imports until
    # the release path is first, before unpickling a Room or importing _solve.
    sys.path.insert(0, str(folder))
    sys.modules.pop('round_store', None)
    import web_server
    from deepsnooker.rules import referee
    core = folder if (folder / 'room_server.py').is_file() else folder.parent / 'DeepSnooker'
    if (Path(web_server.__file__).resolve().parent != folder
            or Path(referee.__file__).resolve() != core / 'deepsnooker/rules/referee.py'):
        raise RuntimeError('Solver loaded a different release')

    parent = multiprocessing.parent_process()
    def watch():
        wait([parent.sentinel])
        os._exit(1)
    threading.Thread(target=watch, daemon=True).start()


def pinned_pool(workers, folder):
    return ProcessPoolExecutor(max_workers=workers, mp_context=multiprocessing.get_context('spawn'),
                               initializer=_initialise, initargs=(Path(folder).resolve(),))
