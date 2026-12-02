"""Exercise native entry, Explorer reuse, and independent windows with test PDFs."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import threading
import time
from urllib.request import Request, build_opener, ProxyHandler

import fitz

parser = argparse.ArgumentParser()
parser.add_argument('exe')
parser.add_argument('--source', action='store_true')
args = parser.parse_args()
exe = str(Path(args.exe).resolve())
root = (Path('build/native-entry') / str(time.time_ns())).resolve()
root.mkdir(parents=True)
files = [root / 'First test.pdf', root / 'ทดสอบ & second file.pdf']
for path in files:
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 60), 'Synthetic native entry verification')
        pdf.save(path)
env = {**os.environ, 'PDFSTUDIO_TRACE_STARTUP': '1'}
if args.source:
    env.update(PDFSTUDIO_ENGINE_OVERRIDE=str(Path('build/desktop-venv/Scripts/python.exe').resolve()),
               PDFSTUDIO_ENGINE_SCRIPT=str(Path('run.py').resolve()))
child = subprocess.Popen([exe, '--data-dir', str(root), str(files[0])], env=env,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                         text=True, encoding='utf-8', creationflags=subprocess.CREATE_NO_WINDOW)
lines = []
def read():
    for line in child.stdout:
        lines.append(line)
threading.Thread(target=read, daemon=True).start()
client = build_opener(ProxyHandler({}))
def wait_for(predicate, timeout=30):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if predicate():
            return
        if child.poll() is not None:
            raise AssertionError('Native entry exited: ' + ''.join(lines[-15:]))
        time.sleep(.05)
    raise AssertionError('Native entry check timed out: ' + ''.join(lines[-15:]))
def api(record, path, body=None):
    request = Request(f"http://127.0.0.1:{record['port']}/api/{path}",
                      data=None if body is None else json.dumps(body).encode(),
                      headers={'X-Studio-Token': record['token'], 'Content-Type': 'application/json'})
    with client.open(request, timeout=10) as response:
        return json.load(response)
first = second = None
try:
    wait_for(lambda: any('Native host: first-page' in line for line in lines))
    first = json.loads((root / 'desktop-session.json').read_text())
    assert first['pid'] == child.pid
    config = api(first, 'config')
    assert len(config['documents']) == 1
    forwarded = subprocess.run([exe, '--data-dir', str(root), str(files[1])], env=env,
                               capture_output=True, timeout=20, creationflags=subprocess.CREATE_NO_WINDOW)
    assert forwarded.returncode == 0, forwarded.stderr
    wait_for(lambda: len(api(first, 'config')['documents']) == 2)
    assert json.loads((root / 'desktop-session.json').read_text())['token'] == first['token']
    config = api(first, 'config')
    assert files[1].name in [doc['name'] for doc in config['documents']]
    api(first, 'windows/new', {'id': config['documents'][0]['id'], 'state': {'mode': 'Read'}})
    wait_for(lambda: json.loads((root / 'desktop-session.json').read_text())['token'] != first['token'])
    second = json.loads((root / 'desktop-session.json').read_text())
    assert second['token'] != first['token'] and second['pid'] == child.pid
    wait_for(lambda: len(api(second, 'config')['documents']) == 1)
    api(first, 'quit', {})
    assert len(api(second, 'config')['documents']) == 1
    assert child.poll() is None
    api(second, 'quit', {})
    child.wait(timeout=15)
    assert child.returncode == 0
    print('PASS: native entry, Unicode/space paths, Explorer reuse, independent windows, and final shutdown', flush=True)
finally:
    (root / 'process.log').write_text(''.join(lines), encoding='utf-8')
    if child.poll() is None:
        for record in (first, second):
            if record:
                try: api(record, 'quit', {})
                except OSError: pass
        try: child.wait(timeout=15)
        except subprocess.TimeoutExpired: child.terminate()
