import io
import shutil

import fitz
import pytest

from pdfstudio.app import create_app
from pdfstudio import engine
from pdfstudio.storage import Workspace


def make_pdf(path, text="Original"):
    with fitz.open() as pdf:
        pdf.new_page().insert_text((40, 40), text)
        path.write_bytes(pdf.tobytes())
    return path.read_bytes()


def test_read_routes_and_close_never_copy_or_delete_original(tmp_path):
    source = tmp_path / "original.pdf"
    raw = make_pdf(source)
    app = create_app(tmp_path / "settings", testing=True)
    workspace = app.extensions["workspace"]
    client = app.test_client()
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    try:
        doc = workspace.import_pdf(source, source.name, reference=True)
        for suffix in ("file", "text"):
            response = client.get(f"/api/documents/{doc.id}/{suffix}", headers=headers)
            assert response.status_code == 200
            response.close()
        assert doc.path == source
        assert not list(workspace.root.glob("*.pdf"))
        assert client.delete(f"/api/documents/{doc.id}", headers=headers).status_code == 200
        assert source.read_bytes() == raw
    finally:
        workspace.close()
    assert source.read_bytes() == raw


def test_working_copy_recovery_and_export_preserve_original(tmp_path):
    source = tmp_path / "original.pdf"
    raw = make_pdf(source)
    workspace = Workspace(tmp_path / "settings")
    try:
        doc = workspace.import_pdf(source, source.name, reference=True)
        workspace.document(doc.id)
        assert doc.path != source and doc.path.read_bytes() == raw
        doc.path.unlink()
        assert workspace.document(doc.id).path.read_bytes() == raw
        # Simulate clearing the entire session folder, while retaining the source.
        assert workspace.root.resolve().is_relative_to(tmp_path.resolve())
        shutil.rmtree(workspace.root)
        assert workspace.document(doc.id, working=False).path.read_bytes() == raw
        result = engine.combine(workspace, [{"id": doc.id, "pages": [1], "rotation": 90}])
        with fitz.open(stream=result, filetype="pdf") as pdf:
            assert pdf[0].rotation == 90
        assert source.read_bytes() == raw
        doc.path.unlink()
        make_pdf(source, "Changed externally")
        with pytest.raises(ValueError, match="has changed"):
            workspace.document(doc.id)
        workspace.close_document(doc.id)
        assert source.exists()
    finally:
        workspace.close()


def test_missing_source_and_upload_have_actionable_errors_and_can_close(tmp_path):
    source = tmp_path / "original.pdf"
    raw = make_pdf(source)
    app = create_app(tmp_path / "settings", testing=True)
    workspace = app.extensions["workspace"]
    client = app.test_client()
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    try:
        native = workspace.import_pdf(source, source.name, reference=True)
        uploaded = workspace.import_bytes(raw, "uploaded.pdf")
        source.unlink()
        uploaded.path.unlink()
        for doc in (native, uploaded):
            response = client.get(f"/api/documents/{doc.id}/file", headers=headers)
            assert response.status_code == 400
            assert "Add the original file again" in response.json["error"]
            assert "WinError" not in response.json["error"]
            assert client.get("/api/config", headers=headers).status_code == 200
            assert client.delete(f"/api/documents/{doc.id}", headers=headers).status_code == 200
        assert workspace.root.resolve().is_relative_to(tmp_path.resolve())
        shutil.rmtree(workspace.root)
        response = client.post("/api/import-jobs", headers=headers,
                               data={"files": (io.BytesIO(raw), "retry.pdf")})
        assert response.status_code == 200
        app.extensions["imports"].worker.join(10)
        state = app.extensions["imports"].status(response.json["id"])
        assert state["done"] and not state["errors"]
    finally:
        app.extensions["imports"].close()
        workspace.close()


@pytest.mark.parametrize("mixed", [False, True])
def test_native_picker_import_uses_selected_original_and_rejects_unknown_keys(tmp_path, mixed):
    source = tmp_path / "original.pdf"
    raw = make_pdf(source)
    app = create_app(tmp_path / "settings", testing=True)
    order = [{"html": "native-item-1"}, {"file": 0}]
    app.extensions["choose_files"] = lambda: {"paths": [str(source)], "order": order} if mixed else [str(source)]
    client = app.test_client()
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    try:
        selected = client.post("/api/choose-files", headers=headers, json={}).json
        assert selected["native"]
        assert selected.get("order") == (order if mixed else None)
        assert selected["files"][0]["name"] == source.name
        assert str(source.parent) not in str(selected["files"][0]["key"])
        assert set(selected["files"][0]) == {"key", "name"}
        response = client.post("/api/import-paths", headers=headers,
                               json={"keys": [selected["files"][0]["key"]]})
        assert response.status_code == 200
        app.extensions["imports"].worker.join(10)
        state = app.extensions["imports"].status(response.json["id"])
        assert state["done"] and not state["errors"]
        document = app.extensions["workspace"].documents[state["documents"][0]["id"]]
        assert document.path == source and source.read_bytes() == raw
        assert client.post("/api/import-paths", headers=headers, json={"keys": [str(source)]}).status_code == 400
    finally:
        app.extensions["imports"].close()
        app.extensions["workspace"].close()
