from pathlib import Path

import pytest
import fitz

from pdfstudio.app import create_app


@pytest.fixture
def windows(tmp_path):
    apps = [create_app(tmp_path / "shared", testing=True) for _ in range(2)]
    try:
        yield apps
    finally:
        for app in apps:
            app.extensions["imports"].close()
            app.extensions["sources"].close()
            app.extensions["workspace"].close()


def post(app, keys, authenticated=True):
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]} if authenticated else {}
    return app.test_client().post("/api/documents/close-all", json={"ids": keys}, headers=headers)


def test_close_all_preserves_originals_other_windows_and_later_files(windows, tmp_path):
    first, other = windows
    ws = first.extensions["workspace"]
    other_ws = other.extensions["workspace"]
    with fitz.open() as pdf:
        pdf.new_page()
        raw = pdf.tobytes()
    original = tmp_path / "source.pdf"
    original.write_bytes(raw)
    doc = ws.import_pdf(original, original.name, reference=True)
    second = ws.import_bytes(b"draft input", "notes.md")
    retained = ws.import_bytes(b"new arrival", "later.txt")
    another = other_ws.import_pdf(original, original.name, reference=True)
    keys = [doc.id, second.id]
    assert post(first, keys, authenticated=False).status_code == 403
    assert set(ws.documents) == {*keys, retained.id}
    reply = post(first, [doc.id, another.id, second.id, doc.id])
    assert reply.status_code == 200 and reply.json["closed"] == keys
    assert set(ws.documents) == {retained.id}
    assert not second.path.exists()
    assert original.read_bytes() == raw
    assert other_ws.document(another.id, working=False).path == original
    repeated = post(first, keys)
    assert repeated.status_code == 200 and repeated.json["closed"] == []
    assert post(first, []).status_code == 200


def test_close_all_validates_snapshot_before_removal_and_rejects_pending_import(windows):
    app = windows[0]
    ws = app.extensions["workspace"]
    doc = ws.import_bytes(b"keep open", "a.txt")
    assert post(app, [doc.id, "../x"]).status_code == 400
    assert doc.id in ws.documents and doc.path.is_file()
    ws.reserved_imports = 1
    try:
        assert post(app, [doc.id]).status_code == 409
        assert doc.id in ws.documents and doc.path.is_file()
    finally:
        ws.reserved_imports = 0


def test_in_use_working_file_does_not_leave_partial_close(windows, monkeypatch):
    app = windows[0]
    ws = app.extensions["workspace"]
    docs = [ws.import_bytes(name.encode(), name) for name in ("a.txt", "b.txt")]
    original_unlink = Path.unlink
    def file_in_use(path, *args, **kwargs):
        if path == docs[0].path:
            raise PermissionError("In use by synthetic reader")
        return original_unlink(path, *args, **kwargs)
    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", file_in_use)
        reply = post(app, [doc.id for doc in docs])
    assert reply.status_code == 200 and not ws.documents
    assert docs[0].path.exists() and not docs[1].path.exists()
