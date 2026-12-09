import hashlib
from pathlib import Path

import fitz

from pdfstudio.app import create_app
from pdfstudio.launch import open_launch_files


def test_open_with_imports_unicode_spaced_paths_and_file_urls(tmp_path):
    first = tmp_path / "ทดสอบ browser download.pdf"
    second = tmp_path / "another download.pdf"
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 40), "OPEN WITH PDF STUDIO")
        first.write_bytes(pdf.tobytes())
        second.write_bytes(pdf.tobytes())
    original = hashlib.sha256(first.read_bytes()).hexdigest()
    app = create_app(tmp_path / "settings", testing=True)
    try:
        documents, errors = open_launch_files(app, [str(first), second.as_uri()])
        assert not errors and len(documents) == 2
        assert [d["name"] for d in documents] == [first.name, second.name]
        assert hashlib.sha256(first.read_bytes()).hexdigest() == original
        client = app.test_client()
        config = client.get("/api/config", headers={"X-Studio-Token": app.config["STUDIO_TOKEN"]}).json
        assert config["launchedWithFiles"] and len(config["documents"]) == 2
        assert not config["launchErrors"]
    finally:
        app.extensions["workspace"].close()


def test_bad_shell_files_are_reported_without_losing_other_files(tmp_path):
    broken = tmp_path / "damaged.pdf"
    broken.write_bytes(b"not a pdf")
    app = create_app(tmp_path / "settings", testing=True)
    try:
        docs, errors = open_launch_files(app, [str(broken), str(tmp_path / "missing.pdf"), "https://example.invalid/private.pdf"])
        assert docs == [] and len(errors) == 3
        assert "damaged" in errors[0]["error"]
        assert "could not be found" in errors[1]["error"]
        assert "Download" in errors[2]["error"]
        assert app.extensions["launch_errors"] == errors
    finally:
        app.extensions["workspace"].close()


def test_oversized_shell_batch_is_rejected_before_reading_any_file(tmp_path):
    app = create_app(tmp_path / "settings", testing=True)
    try:
        docs, errors = open_launch_files(app, [str(tmp_path / f"file-{index}.pdf") for index in range(101)])
        assert not docs and len(errors) == 1 and "100" in errors[0]["error"]
        assert not app.extensions["workspace"].documents
    finally:
        app.extensions["workspace"].close()


def test_launch_waits_for_ui_and_repeated_requests_do_not_duplicate(tmp_path):
    source = tmp_path / 'launch.pdf'
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 40), 'Deferred launch')
        source.write_bytes(pdf.tobytes())
    app = create_app(tmp_path / 'data', testing=True)
    app.extensions['launch_files'] = (str(source), str(tmp_path / 'missing.pdf'))
    headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
    try:
        client = app.test_client()
        config = client.get('/api/config', headers=headers).json
        assert config['launchPending'] and not config['documents']
        assert client.post('/api/launch').status_code == 403
        first = client.post('/api/launch', headers=headers).json
        second = client.post('/api/launch', headers=headers).json
        assert first == second and len(first['documents']) == 1 and len(first['errors']) == 1
        assert len(app.extensions['workspace'].documents) == 1
        assert not client.get('/api/config', headers=headers).json['launchPending']
    finally:
        app.extensions['workspace'].close()


def test_native_preparation_preserves_source_and_is_idempotent(tmp_path):
    from pdfstudio.launch import start_launch_preparation
    source = tmp_path / 'early.pdf'
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 40), 'Prepare while the browser starts')
        original = pdf.tobytes()
        source.write_bytes(original)
    app = create_app(tmp_path / 'data', testing=True)
    app.extensions['launch_files'] = (str(source),)
    try:
        start_launch_preparation(app)
        app.extensions['launch_worker'].join(timeout=10)
        assert not app.extensions['launch_worker'].is_alive()
        assert source.read_bytes() == original
        headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
        client = app.test_client()
        config = client.get('/api/config', headers=headers).json
        assert config['launchedWithFiles'] and not config['launchPending']
        assert len(config['documents']) == 1
        assert client.post('/api/launch', headers=headers).json['documents'] == config['documents']
        assert len(app.extensions['workspace'].documents) == 1
    finally:
        app.extensions['workspace'].close()


def test_initial_configuration_is_escaped_and_not_cached(tmp_path):
    import json
    app = create_app(tmp_path, testing=True)
    try:
        with fitz.open() as pdf:
            pdf.new_page()
            doc = app.extensions['workspace'].import_bytes(pdf.tobytes(), 'safe.pdf')
        doc.name = '</script><script>untrusted</script>'
        response = app.test_client().get('/')
        html = response.get_data(as_text=True)
        assert response.headers['Cache-Control'] == 'no-store'
        payload = html.split('<script id="pdfstudio-bootstrap" type="application/json">')[1].split('</script>')[0]
        config = json.loads(payload)
        assert config['token'] == app.config['STUDIO_TOKEN']
        assert config['documents'][0]['name'] == doc.name
        assert '<script>untrusted' not in html
    finally:
        app.extensions['workspace'].close()
