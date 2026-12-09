"""Development-only sampling of native startup; writes no document contents."""
import faulthandler
import runpy
import sys
import threading
import time
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
output = root / 'build/native-startup/source-profile.log'
stream = output.open('w', buffering=1)
started = time.perf_counter()
stack = {}


def profile(frame, event, arg):
    name = frame.f_code.co_filename.replace('\\', '/')
    if event == 'call' and any(part in name for part in ('/webview/', '/clr_loader/', '/pythonnet/')):
        stack[id(frame)] = time.perf_counter()
    elif event == 'return':
        before = stack.pop(id(frame), None)
        if before is not None:
            elapsed = time.perf_counter() - before
            if elapsed > .08:
                stream.write(f'{time.perf_counter()-started:.3f}s {elapsed:.3f}s {name}:{frame.f_code.co_name}\n')


faulthandler.dump_traceback_later(3, repeat=True, file=stream)
sys.setprofile(profile)
threading.setprofile(profile)
sys.argv[0] = str(root / 'run.py')
try:
    runpy.run_path(sys.argv[0], run_name='__main__')
finally:
    sys.setprofile(None)
    threading.setprofile(None)
    faulthandler.cancel_dump_traceback_later()
    stream.close()
