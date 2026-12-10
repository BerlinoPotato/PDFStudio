import io
from datetime import date
from pathlib import Path

from PIL import Image
from pdfstudio.app import create_app


def test_capture_lifecycle_and_source_pixels(tmp_path):
    state = tmp_path / "state"
    folder = tmp_path / "chosen"
    folder.mkdir()
    app = create_app(state, testing=True)
    client = app.test_client()
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    def post(action, payload=None):
        return client.post("/api/paste-folder/" + action, headers=headers, json=payload or {})
    app.extensions["choose_folder"] = lambda current: None
    assert post("choose", {"enable": True}).json == {"path": "", "enabled": False}
    app.extensions["choose_folder"] = lambda current: str(folder)
    assert post("choose", {"enable": True}).json == {"path": str(folder), "enabled": True}
    opened = []
    app.extensions["open_folder"] = opened.append
    assert post("open", {"path": str(tmp_path)}).status_code == 200
    assert opened == [str(folder)]
    ws = app.extensions["workspace"]
    raw = io.BytesIO()
    Image.new("RGBA", (7, 3), (255, 42, 17, 121)).save(raw, "PNG")
    doc = ws.import_bytes(raw.getvalue(), "original.png")
    asset = ws.add_asset(raw.getvalue(), "signature.png")
    original = folder / f"Clipboard-{date.today():%Y-%m-%d}-001.png"
    original.write_bytes(b"keep")
    for source in ({"id": doc.id}, {"assetId": asset["id"]}):
        result = post("capture", source)
        assert result.status_code == 200
        output = folder / result.json["name"]
        with Image.open(output) as image:
            assert image.size == (7, 3)
            assert image.getpixel((0, 0)) == (255, 42, 17, 121)
    # A delayed paste must never follow a later selection to another folder.
    other = tmp_path / "other"
    other.mkdir()
    app.extensions["choose_folder"] = lambda current: str(other)
    assert post("choose").json == {"path": str(other), "enabled": True}
    assert post("capture", {"id": doc.id, "expectedFolder": str(folder)}).status_code == 400
    assert not list(other.iterdir())
    app.extensions["choose_folder"] = lambda current: str(folder)
    post("choose")
    assert len(list(folder.iterdir())) == 3
    assert original.read_bytes() == b"keep"
    second = create_app(state, testing=True)
    response = second.test_client().get("/api/paste-folder", headers={"X-Studio-Token": second.config["STUDIO_TOKEN"]})
    assert response.json == {"path": str(folder), "enabled": False}
    folder.rename(tmp_path / "unavailable")
    failure = post("capture", {"id": doc.id})
    assert failure.status_code == 400 and str(folder) in failure.json["error"]
    assert ws.document(doc.id).source_path.read_bytes() == raw.getvalue()
    assert post("enable", {"enabled": False}).json["enabled"] is False
    assert post("capture", {"id": doc.id}).json == {"saved": False}
    for instance in [app, second]:
        instance.extensions["imports"].close()
        instance.extensions["workspace"].close()


def test_browser_capture_uses_native_dialog_helper(tmp_path, monkeypatch):
    import json
    from types import SimpleNamespace
    from pdfstudio import dialogs
    app = create_app(tmp_path, testing=True)
    selected = tmp_path / "captures"
    selected.mkdir()
    def select_folder(command, **options):
        payload = json.loads(Path(command[-2]).read_text(encoding="utf-8"))
        assert payload["kind"] == "folder"
        Path(command[-1]).write_text(json.dumps({"path": str(selected)}), encoding="utf-8")
        return SimpleNamespace(returncode=0)
    monkeypatch.setattr(dialogs.subprocess, "run", select_folder)
    try:
        response = app.test_client().post("/api/paste-folder/choose",
            headers={"X-Studio-Token": app.config["STUDIO_TOKEN"]}, json={"enable": True, "path": str(tmp_path)})
        assert response.json == {"path": str(selected), "enabled": True}
    finally:
        app.extensions["imports"].close()
        app.extensions["workspace"].close()
