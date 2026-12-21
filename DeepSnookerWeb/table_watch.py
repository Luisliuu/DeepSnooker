"""Local read-only dashboard feed. Never register the monitor with the Web app."""
import json
import logging
from pathlib import Path
from threading import Event, Thread
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent if HERE.name == 'app' else HERE


class TableWatch:
    def __init__(self, rooms, port, *, directory=ROOT / 'runs', interval=5):
        self.rooms, self.port, self.directory = rooms, port, directory
        self.interval = interval
        self.stop = Event()
        self.worker = Thread(target=self._loop, name='table-watch', daemon=True)
        self.failed = False

    def _write(self, name, content):
        dest = self.directory / name
        tmp = dest.with_suffix('.tmp')
        tmp.write_text(content, encoding='utf8')
        # A Windows reader can briefly hold the destination without delete
        # sharing. Keep the previous snapshot intact until replacement succeeds.
        for delay in (0.02, 0.05, 0.1):
            try:
                tmp.replace(dest)
                return
            except PermissionError:
                time.sleep(delay)
        tmp.replace(dest)

    def publish(self, *, running=True, first=False):
        # Always release idle tables, even on read-only media or a full disk.
        record = self.rooms.sweep()
        record.update(port=self.port, updated=int(time.time()), running=running)
        try:
            self.directory.mkdir(parents=True, exist_ok=True)
            data = json.dumps(record, allow_nan=False, separators=(',', ':'))
            self._write(f'tables-{self.port}.js', f'window.tableSnapshot({data});\n')
            if first or self.failed:
                self._write('latest.js', f'window.tablePort={self.port};\n')
            self.failed = False
        except OSError:
            if not self.failed:
                logging.exception('无法更新本机球桌监控文件，自动回收仍在运行。')
            self.failed = True

    def _loop(self):
        while not self.stop.wait(self.interval):
            self.publish()

    def __enter__(self):
        self.publish(first=True)
        self.worker.start()
        return self

    def __exit__(self, *args):
        self.stop.set()
        self.worker.join()
        self.publish(running=False)
