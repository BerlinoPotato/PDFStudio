"""Interactive check: cancel then save in a separate native test workspace."""
from pathlib import Path
import json
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fitz
from werkzeug.serving import make_server
from pdfstudio.app import create_app
from pdfstudio.desktop import DesktopWindows
from pdfstudio.native_host import NativeRuntime

root = (Path('build/save-dialog-qa') / str(time.time_ns())).resolve()
root.mkdir(parents=True)
app = create_app(root / 'profile', testing=True)
with fitz.open() as pdf:
    pdf.new_page().insert_text((50, 60), 'Synthetic Save As verification')
    raw = pdf.tobytes()
    doc = app.extensions['workspace'].import_bytes(raw, 'Save dialog test.pdf')
runtime = NativeRuntime()
runtime.preload()
manager = DesktopWindows(runtime)
server = make_server('127.0.0.1', 0, app, threaded=True)
host = manager.add(app, f'http://127.0.0.1:{server.server_port}', server)
client = app.test_client()
headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
try:
    assert host.window.events.first_page.ready.wait(30)
    assert '0.1.034' in host.window.evaluate_js("document.querySelector('.app-version').textContent")
    app.extensions['choose_save'] = lambda name, folder: host.window.choose_save(name, str(root))
    artifact = client.post('/api/export/original', json={'id': doc.id}, headers=headers).json
    print('Test window ready. Cancel the first dialog, then Save in the second.', flush=True)
    first = client.post('/api/save', json=artifact, headers=headers).json
    assert first['cancelled'], first
    print('Cancel verified. Save the next dialog to the preset test folder.', flush=True)
    second = client.post('/api/save', json=artifact, headers=headers).json
    assert not second['cancelled'], second
    assert Path(second['path']).read_bytes() == raw
    result = dict(cancelled=True, savedBytes=len(raw), sourcePreserved=doc.path.read_bytes() == raw)
    (root / 'result.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result), flush=True)
finally:
    host.window.destroy()
    runtime.abort()
    manager.close_all()
