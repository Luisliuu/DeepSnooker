"""Private stdin is held by DeepSnooker.exe for the lifetime of the local table."""
import sys
import threading

from room_server import server


def serve():
    # Each launcher owns a separate table. Never touch an existing development server.
    for requested in (*range(8765, 8775), 0):
        try:
            app = server(requested)
            break
        except OSError:
            if not requested:
                raise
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
