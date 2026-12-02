"""Optional PowerPoint PDF export, with bounded waiting and cooperative cleanup."""
from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from .processes import check_cancelled
from .storage import app_root


def converter_binary():
    if sys.platform != 'win32':
        return None
    helper = app_root() / 'vendor/native-host/PowerPointConverter.exe'
    if not helper.is_file():
        return None
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CLASSES_ROOT, r'PowerPoint.Application\CLSID'):
            return helper
    except OSError:
        return None


def _finish(process, temporary):
    # COM calls cannot be interrupted safely. Let the helper close only its own
    # presentation when the call returns. Keep its input alive until then.
    try:
        process.wait()
    finally:
        temporary.cleanup()


def powerpoint_to_pdf(source: Path, destination: Path, *, cancel=None, timeout=60):
    check_cancelled(cancel)
    binary = converter_binary()
    if binary is None:
        return None
    temporary = tempfile.TemporaryDirectory(prefix='pdfstudio-powerpoint-')
    folder = Path(temporary.name)
    process = None
    try:
        staged = folder / ('source' + source.suffix.lower())
        shutil.copyfile(source, staged)
        output, cancelled = folder / 'converted.pdf', folder / 'cancel'
        check_cancelled(cancel)
        # Do not put PowerPoint in a kill-on-close job: COM can attach to an
        # existing user session. The helper closes its own read-only copy only.
        process = subprocess.Popen([str(binary), str(staged), str(output), str(cancelled)],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        deadline = time.monotonic() + timeout
        while process.poll() is None:
            check_cancelled(cancel)
            if time.monotonic() >= deadline:
                return None
            time.sleep(.05)
        check_cancelled(cancel)
        if process.returncode or not output.is_file():
            return None
        with output.open('rb') as stream:
            if stream.read(5) != b'%PDF-':
                return None
        destination.mkdir(parents=True, exist_ok=True)
        target = destination / (source.stem + '.pdf')
        shutil.copyfile(output, target)
        return target
    except OSError:
        return None
    finally:
        if process is not None and process.poll() is None:
            (folder / 'cancel').touch()
            threading.Thread(target=_finish, args=(process, temporary),
                             name='pdfstudio-powerpoint-cleanup', daemon=True).start()
        else:
            temporary.cleanup()
