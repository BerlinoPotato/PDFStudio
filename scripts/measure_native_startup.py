"""Time a native cold launch with a synthetic PDF and isolated profile."""
import argparse
import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler

import fitz

parser = argparse.ArgumentParser()
parser.add_argument('exe')
parser.add_argument('--name', default='baseline')
parser.add_argument('--source', action='store_true')
parser.add_argument('--require-first-page', action='store_true')
args = parser.parse_args()
root = (Path('build/native-startup') / args.name).resolve()
root.mkdir(parents=True, exist_ok=True)
source = root / 'Startup test.pdf'
with fitz.open() as doc:
    doc.new_page().insert_text((40, 60), 'Synthetic startup timing document')
    doc.save(source)
events = {}
log = []
ready = threading.Event()
started = time.perf_counter()
child = subprocess.Popen([str(Path(args.exe).resolve()), *(['run.py'] if args.source else []), '--new-window', '--data-dir', str(root), str(source)],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), env={**os.environ, 'PDFSTUDIO_TRACE_STARTUP': '1'})


def read_output():
    for line in child.stdout:
        elapsed = round((time.perf_counter() - started) * 1000)
        log.append(f'{elapsed} ms {line.rstrip()}')
        for name, pattern in [('firstPagePainted', 'Native host: first-page'), ('nativeHostReady', 'Native host: ready'), ('windowShown', 'Native host: shown'), ('webviewReady', 'Native host: core-ready'), ('engineReady', 'PDF Studio is ready:'), ('nativeNavigation', '"GET / HTTP'),
                              ('configuration', '"GET /api/config'), ('pdfImported', '"POST /api/launch'),
                              ('pdfBytesRequested', '"GET /api/documents/')]:
            if pattern in line and name not in events:
                events[name] = elapsed
                print(name, elapsed, flush=True)
        if ('firstPagePainted' if args.require_first_page else 'pdfBytesRequested') in events:
            ready.set()


thread = threading.Thread(target=read_output, daemon=True)
thread.start()
try:
    deadline = time.perf_counter() + 70
    while not ready.wait(.25):
        if child.poll() is not None:
            thread.join(timeout=1)
            raise RuntimeError('Native startup exited before PDF loading: ' + '\n'.join(log[-12:]))
        if time.perf_counter() >= deadline:
            raise RuntimeError('Native startup did not reach PDF loading within 70 seconds')
finally:
    (root / 'timing.json').write_text(json.dumps(events, indent=2))
    (root / 'process.log').write_text('\n'.join(log))
    try:
        record = json.loads((root / 'desktop-session.json').read_text())
        request = Request(f"http://127.0.0.1:{record['port']}/api/quit", data=b'{}',
                          headers={'X-Studio-Token': record['token'], 'Content-Type': 'application/json'})
        build_opener(ProxyHandler({})).open(request, timeout=5).close()
        child.wait(timeout=12)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        child.terminate()
    print(json.dumps(events), flush=True)
