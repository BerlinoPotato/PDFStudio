"""Exercise the real native pipe/window lifecycle using synthetic documents only."""
import json
import time
import os
import subprocess
from pathlib import Path

import fitz
from werkzeug.serving import make_server

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pdfstudio.app import create_app
from pdfstudio.desktop import DesktopWindows
from pdfstudio.native_host import NativeRuntime
from pdfstudio.window_transfer import create_transfer

def click_dialog_action(window, label):
    selector = ("Array.from(document.querySelectorAll('dialog[open] button'))"
                ".find(button => button.textContent.trim() === " + json.dumps(label) + ")")
    deadline = time.monotonic() + 5
    while not window.evaluate_js("Boolean(" + selector + ")"):
        assert time.monotonic() < deadline, f'{label} was unavailable in the quit dialog'
        time.sleep(.05)
    window.evaluate_js(selector + ".click()")


root = (Path('build/native-host-integration') / str(time.time_ns())).resolve()
app = create_app(root)
with fitz.open() as pdf:
    pdf.new_page().insert_text((40, 60), 'Native host verification')
    doc = app.extensions['workspace'].import_bytes(pdf.tobytes(), 'Synthetic native test.pdf')
runtime = NativeRuntime()
started = time.perf_counter()
runtime.preload()
manager = DesktopWindows(runtime)
server = make_server('127.0.0.1', 0, app, threaded=True)
host = manager.add(app, f'http://127.0.0.1:{server.server_port}', server)
result = {}
second = None
try:
    assert host.window.events.first_page.ready.wait(30), 'First PDF did not render'
    result['firstPageMs'] = round((time.perf_counter() - started) * 1000)
    assert host.window.evaluate_js('Boolean(window.__pdfStudioReady)') is True
    assert host.window.evaluate_js("document.querySelector('.source-select').textContent.includes('Synthetic native test')") is True
    assert host.window.evaluate_js('window.pdfStudioTrayAvailable') is True
    host.window.evaluate_js('window.__trayVerification = "retained"')
    host.window.close()
    assert host.window.events.parked.ready.wait(5), 'Last window did not move to tray'
    assert host.window.events.suspended.ready.wait(5), 'Hidden renderer did not suspend'
    assert not host.window.events.closed.is_set()
    reopened = time.perf_counter()
    host.window.show()
    assert host.window.events.resumed_frame.ready.wait(5), 'Tray reopening did not paint'
    result['trayReopenMs'] = round((time.perf_counter() - reopened) * 1000)
    assert host.window.evaluate_js('window.__trayVerification') == 'retained'
    result['trayPreservedWorkspace'] = True
    incoming = root / 'Explorer reopened.pdf'
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 60), 'Tray Explorer reopening')
        pdf.save(incoming)
    for name in ('parked', 'suspended', 'resumed_frame'):
        getattr(host.window.events, name).ready.clear()
    host.window.close()
    assert host.window.events.suspended.ready.wait(5)
    reopened = time.perf_counter()
    forward = subprocess.run([str(Path('vendor/native-host/PDFStudio.exe').resolve()), '--data-dir', str(root), str(incoming)],
                             env={**os.environ, 'PDFSTUDIO_ENGINE_OVERRIDE': sys.executable,
                                  'PDFSTUDIO_ENGINE_SCRIPT': str(Path('run.py').resolve())},
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                             timeout=15, creationflags=subprocess.CREATE_NO_WINDOW)
    result['nativeHandoffMs'] = round((time.perf_counter() - reopened) * 1000)
    assert forward.returncode == 0, forward.stderr
    assert host.window.events.resumed_frame.ready.wait(5)
    deadline = time.perf_counter() + 10
    while not host.window.evaluate_js("document.body.textContent.includes('Tray Explorer reopening')"):
        assert time.perf_counter() < deadline, 'Explorer PDF did not become readable'
        time.sleep(.05)
    result['explorerFromTrayMs'] = round((time.perf_counter() - reopened) * 1000)
    result['explorerReusedTrayWorkspace'] = len(app.extensions['workspace'].documents) == 2
    assert result['explorerReusedTrayWorkspace']
    host.window.restore()
    assert isinstance(host.window.is_cursor_outside(), bool)
    key = create_transfer(app.extensions['workspace'], doc.id, {'mode': 'Read'})
    opened = time.perf_counter()
    second = manager.open_transfer(root, key)
    assert second.window.events.first_page.ready.wait(30), 'Additional PDF did not render'
    result['additionalFirstPageMs'] = round((time.perf_counter() - opened) * 1000)
    assert second.window.native_pid == host.window.native_pid
    app.extensions['preferences'].update({'keepReadyInTray': False})
    host.window.close()
    click_dialog_action(host.window, 'Quit PDF Studio')
    assert host.window.events.closed.ready.wait(5)
    assert second.window.evaluate_js("document.querySelector('.source-select').textContent.includes('Synthetic native test')") is True
    result['independentWindowAfterOriginalClose'] = True
    second.window.close()
    click_dialog_action(second.window, 'Keep working')
    assert not second.window.events.closed.is_set()
    assert second.window.evaluate_js("document.querySelector('.source-select').textContent.includes('Synthetic native test')")
    result['lastCloseUsesOtherWindowsChoiceAndCanCancel'] = True
    second.app.extensions['preferences'].update({'keepReadyInTray': True})
    second.window.close()
    assert second.window.events.parked.ready.wait(5)
    second.window.request_exit()
    click_dialog_action(second.window, 'Keep working')
    assert not second.window.events.closed.is_set()
    second.app.extensions['preferences'].update({'keepReadyInTray': False})
    second.window.close()
    click_dialog_action(second.window, 'Quit PDF Studio')
    assert second.window.events.closed.ready.wait(5)
    runtime.process.wait(timeout=10)
    runtime.listener.join(timeout=10)
    result['hostExitedAfterLastWindow'] = runtime.process.returncode == 0
    root.mkdir(parents=True, exist_ok=True)
    (root / 'result.json').write_text(json.dumps(result, indent=2))
    print(json.dumps(result), flush=True)
finally:
    runtime.abort()
    manager.close_all()
