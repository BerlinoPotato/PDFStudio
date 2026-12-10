"""Small on-device preferences, shared by desktop and browser launches."""
from contextlib import contextmanager
import json
import os
import threading
import uuid

DEFAULTS = {"confirmQuit": True, "confirmCloseDocument": True, "confirmRefreshPdf": True, "keepReadyInTray": True}

# Windows in one engine and independent engine processes share the same profile.
_preferences_lock = threading.Lock()


@contextmanager
def _profile_lock(path):
    with _preferences_lock, path.with_suffix(".lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        # Closing the descriptor releases the OS lock, including on exceptions.
        yield


class Preferences:
    def __init__(self, data_dir):
        self.path = data_dir / "preferences.json"

    def read(self):
        try:
            with _profile_lock(self.path):
                return self._read()
        except OSError:
            # A read-only profile can still supply the last atomically saved snapshot.
            return self._read()

    def _read(self):
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        return {key: data.get(key) if isinstance(data, dict) and isinstance(data.get(key), bool) else default for key, default in DEFAULTS.items()}

    def update(self, patch):
        if not isinstance(patch, dict) or any(key not in DEFAULTS or not isinstance(value, bool) for key, value in patch.items()):
            raise ValueError("Choose a valid preference.")
        with _profile_lock(self.path):
            value = {**self._read(), **patch}
            temporary = self.path.with_name("preferences-" + uuid.uuid4().hex + ".tmp")
            try:
                temporary.write_text(json.dumps(value), encoding="utf-8")
                os.replace(temporary, self.path)
            finally:
                temporary.unlink(missing_ok=True)
            return value
