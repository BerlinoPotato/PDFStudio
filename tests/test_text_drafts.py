import pytest

from pdfstudio.app import create_app


@pytest.fixture
def studio(tmp_path):
    app = create_app(tmp_path / "workspace", testing=True)
    yield app, app.test_client(), {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    app.extensions["workspace"].close()


def test_preview_markdown_is_local_and_authenticated(studio):
    app, client, headers = studio
    data = {"text": "# Title\n\n**Important**\n\n![Unavailable](https://example.org/pic.png)"}
    assert client.post("/api/text-drafts/markdown", json=data).status_code == 403
    response = client.post("/api/text-drafts/markdown", json=data, headers=headers)
    assert response.status_code == 200
    html = response.json["html"]
    assert "<strong>Important</strong>" in html and "<h1>Title</h1>" in html
    assert "Unavailable" in html and "example.org" not in html
    assert "Content-Security-Policy" in html


def test_save_draft_cancellation_collision_and_unicode(studio, tmp_path):
    app, client, headers = studio
    data = {"name": "Pasted text.md", "text": "# 中文\r\n\n"}
    app.extensions["choose_save"] = lambda *_: None
    response = client.post("/api/text-drafts/save", json=data, headers=headers)
    assert response.status_code == 200 and response.json["saved"] is False
    path = tmp_path / data["name"]
    path.write_bytes(b"original")
    app.extensions["choose_save"] = lambda *_: str(path)
    response = client.post("/api/text-drafts/save", json=data, headers=headers)
    assert response.status_code == 200 and response.json["saved"] is True
    assert path.read_bytes() == b"original"
    assert (tmp_path / "Pasted text_2.md").read_bytes() == data["text"].encode("utf-8")


@pytest.mark.parametrize("value", [None, 3, "a" * (64 * 1024 * 1024 + 1)], ids=["null", "number", "oversize"])
def test_draft_invalid_text(studio, value):
    app, client, headers = studio
    app.extensions["choose_save"] = lambda *_: pytest.fail("Invalid input reached save dialog")
    assert client.post("/api/text-drafts/save", json={"text": value}, headers=headers).status_code == 400



def test_working_markdown_uses_only_its_captured_companions(studio):
    from pdfstudio.source_formats import read_source
    app, client, headers = studio
    raw = b"![Label](label.png)"
    image = "data:image/png;base64,AQID"
    source = read_source(raw, "guide.md", assets={"label.png": ("image", image)})
    doc = app.extensions["workspace"].import_source(raw, "guide.md", source)
    data = {"text": "Edited\n\n![Label](label.png)", "documentId": doc.id}
    response = client.post("/api/text-drafts/markdown", json=data, headers=headers)
    assert response.status_code == 200 and image in response.json["html"]
    del data["documentId"]
    response = client.post("/api/text-drafts/markdown", json=data, headers=headers)
    assert image not in response.json["html"]


def test_uploaded_dotfile_keeps_its_display_name(studio):
    import io
    from werkzeug.datastructures import FileStorage
    app, _, _ = studio
    jobs = app.extensions["imports"]
    job = jobs.start([FileStorage(stream=io.BytesIO(b"MODE=offline"), filename=".env")])
    jobs.worker.join(timeout=30)
    state = jobs.status(job)
    assert state["done"] and not state["errors"]
    assert state["documents"][0]["name"] == ".env"
    assert state["files"][0]["name"] == ".env"

def test_pasted_plain_lines_survive_default_markdown_preview(studio):
    _, client, headers = studio
    response = client.post("/api/text-drafts/markdown", json={"text": "one\ntwo"}, headers=headers)
    assert "<br" in response.json["html"]
