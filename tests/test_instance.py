import json
from pathlib import Path
import threading

import fitz
from werkzeug.serving import make_server

from pdfstudio.app import create_app
from pdfstudio.instance import publish_session, clear_session, forward_files, session_path


def test_handoff_authentication_queue_and_existing_documents(tmp_path):
    app = create_app(tmp_path, testing=True)
    activated = threading.Event()
    app.extensions['activate'] = activated.set
    client = app.test_client()
    headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
    source = tmp_path / 'another.pdf'
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 50), 'Keep this source')
        raw = pdf.tobytes()
        source.write_bytes(raw)
    workspace = app.extensions['workspace']
    existing = workspace.import_bytes(raw, 'already-open.pdf')
    try:
        body = dict(files=[str(source)], requestId='request-1')
        assert client.post('/api/open-files', json=body).status_code == 403
        assert client.post('/api/open-files', json=body, headers=headers).json['accepted']
        assert activated.wait(1)
        assert client.post('/api/open-files', json=body, headers=headers).json['accepted']
        assert client.get('/api/open-files', headers=headers).json['pending']
        result = client.post('/api/open-files/take', json={}, headers=headers).json
        assert not result['errors'] and len(result['documents']) == 1
        assert not client.get('/api/open-files', headers=headers).json['pending']
        assert workspace.document(existing.id).path.read_bytes() == raw
        assert source.read_bytes() == raw and len(workspace.documents) == 2
    finally:
        workspace.close()


def test_real_loopback_handoff_and_stale_record(tmp_path):
    app = create_app(tmp_path, testing=True)
    server = make_server('127.0.0.1', 0, app, threaded=True)
    thread = threading.Thread(target=server.serve_forever)
    thread.start()
    token = app.config['STUDIO_TOKEN']
    try:
        publish_session(server.server_port, token, tmp_path)
        assert forward_files([str(tmp_path / 'queued.pdf')], tmp_path)
        clear_session('other-session', tmp_path)
        assert session_path(tmp_path).exists()
        clear_session(token, tmp_path)
        assert not forward_files([], tmp_path)
        session_path(tmp_path).write_text('{broken')
        assert not forward_files([], tmp_path)
        publish_session(server.server_port, 'wrong-token', tmp_path)
        assert not forward_files([], tmp_path)
    finally:
        server.shutdown(); thread.join(); server.server_close()
        app.extensions['workspace'].close()


def test_closing_new_window_restores_previous_explorer_target(tmp_path):
    publish_session(12345, 'first-window', tmp_path)
    publish_session(12346, 'second-window', tmp_path)
    clear_session('second-window', tmp_path)
    assert json.loads(session_path(tmp_path).read_text())['token'] == 'first-window'
    clear_session('first-window', tmp_path)
    assert not session_path(tmp_path).exists()
