"""Private stdin is held by DeepSnookerStudio.exe for the lifetime of the local table."""
import sys
import threading
from pathlib import Path

from studio.serve import server


def serve():
    # Each launcher owns a separate table. Never touch an existing development server.
    for requested in (*range(8790, 8800), 0):
        try:
            app = server(requested)
            break
        except OSError:
            if not requested:
                raise
    if Path(__file__).with_name('offline.py').is_file():
        from offline import start
        app.practice = lambda: start(desktop=True).split()
    with app:
        worker = threading.Thread(target=app.serve_forever, args=(.1,), daemon=True)
        worker.start()
        print(app.server_port, flush=True)
        try:
            sys.stdin.readline()
        finally:
            app.shutdown()
            worker.join()


if __name__ == '__main__':
    serve()
