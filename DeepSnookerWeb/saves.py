"""Small authenticated, browser-held positions. No cookies, replay or Python pickles."""
import base64
import hashlib
import hmac
import json
import logging
import os
from pathlib import Path
import random
import secrets
import threading
import zlib

from room_server import Conflict, VERSIONS
from rooms import Reject
from studio.serve import StudioSession
from deepsnooker.rules.referee import upgrade_pending

HERE = Path(__file__).resolve().parent
DEFAULT_KEY = (HERE.parent if HERE.name == 'app' else HERE) / 'runs' / 'private' / 'resume.key'
MAX_TOKEN = 15800  # Leave room for the JSON envelope inside the 16 KiB proxy limit.
INITIAL = (random.Random(42).getstate(), random.Random('42/black').getstate())
_KEY_LOCK = threading.Lock()


def read_key(path):
    """Only this service secret persists. Never replace an existing key on read failure."""
    with _KEY_LOCK:
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            try:
                fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | getattr(os, 'O_BINARY', 0), 0o600)
            except FileExistsError:
                pass
            else:
                with os.fdopen(fd, 'wb') as f:
                    f.write(secrets.token_bytes(32))
        key = path.read_bytes()
        if len(key) != 32:
            raise OSError('Invalid resume key length')
        return key


class BrowserSaves:
    def __init__(self, origin, key_file=None):
        self.path = Path(key_file) if key_file else DEFAULT_KEY
        self.context = ('DeepSnooker/save/1/' + VERSIONS['core']['version'] + '/' + origin + '\0').encode()
        self.key = None
        self.warned = False

    def sign(self, blob):
        if self.key is None:
            self.key = read_key(self.path)
        return hmac.digest(self.key, self.context + blob, hashlib.sha256)

    def attach(self, game, result):
        # Called under the session lock. The returned wrapper must not become game.last.
        if result is None or game.room.version <= 1:
            return result
        room = game.room
        if not hasattr(game, '_save_id'):
            game._save_id = secrets.token_hex(12)
        cache = getattr(game, '_save_cache', None)
        if cache and cache[0] == room.version:
            return dict(result, checkpoint=cache[1])
        checkpoint = {'id': game._save_id, 'token': None}
        if not room._state['done']:
            try:
                rng = [r.getstate() for r in (room._rng, room._lots)]
                payload = [room.version, room._state, game.caught,
                           [x if x != seed else None for x, seed in zip(rng, INITIAL)]]
                if getattr(game, 'journal', None):
                    payload.append(game.journal)
                raw = json.dumps(payload, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
                blob = zlib.compress(raw, 3)
                token = base64.urlsafe_b64encode(self.sign(blob) + blob).decode('ascii')
                if len(token) > MAX_TOKEN:
                    raise ValueError('Position exceeds checkpoint limit')
                checkpoint['token'] = token
            except (OSError, TypeError, ValueError, OverflowError):
                # A committed shot must never appear to have failed because storage is unavailable.
                if not self.warned:
                    logging.warning('Browser saves unavailable. Check the private key and checkpoint size.')
                    self.warned = True
                return dict(result, checkpoint=None)
        game._save_cache = room.version, checkpoint
        return dict(result, checkpoint=checkpoint)

    def restore(self, game, data):
        if data.get('version') != 1 or game.room.version != 1:
            raise Conflict('只能恢复到空桌。')
        token = data.get('token')
        try:
            if (set(data) != {'version', 'token'} or not isinstance(token, str)
                    or not 44 < len(token) <= MAX_TOKEN):
                raise ValueError()
            signed = base64.b64decode(token, altchars=b'-_', validate=True)
            blob = signed[32:]
            if (base64.urlsafe_b64encode(signed).decode('ascii') != token or
                    not hmac.compare_digest(signed[:32], self.sign(blob))):
                raise ValueError()
            # Authenticate the version and origin before decompressing any browser input.
            version, state, caught, rng, *journal = json.loads(zlib.decompress(blob))
            if state['done'] or version <= 1:
                raise ValueError()
            # Stage the whole game before touching the destination, including pending.before.
            restored = StudioSession()
            room = restored.room
            upgrade_pending(state)
            room._state = state
            room.version = version + 1
            restored.caught = caught
            for r, seq, seed in zip((room._rng, room._lots), rng, INITIAL, strict=True):
                r.setstate(seed if seq is None else (seq[0], tuple(seq[1]), seq[2]))
            result = restored.read(None)
        except OSError:
            raise Reject(503, '存档校验暂不可用，请稍后重试。本机存档仍保留。') from None
        except (ValueError, TypeError, KeyError, IndexError, zlib.error, OverflowError):
            raise Reject(400, '存档损坏或与当前服务器不兼容，本机存档仍保留。') from None
        game.room, game.caught = restored.room, restored.caught
        game.last = game._prediction = None
        game.journal = journal[0] if journal else None
        game._bag_past.clear()
        game._bag_future.clear()
        game.director = dict(revision=0, version=room.version, settings={})
        return result
