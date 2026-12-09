import io

import pytest

from pdfstudio.app import create_app
from pdfstudio.source_formats import read_source

LIMIT = 64 * 1024 * 1024


@pytest.fixture
def studio(tmp_path):
    app = create_app(tmp_path, testing=True)
    yield app, app.test_client(), {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    app.extensions["imports"].close()
    app.extensions["sources"].close()
    app.extensions["workspace"].close()


@pytest.mark.parametrize("name", ["a.json", "a.md", "a.sql", "a.xml", "a.csv", "a.vtt", ".env", "README"])
def test_imports_do_not_run_pdf_worker(studio, monkeypatch, name):
    app, _, _ = studio
    def unexpected(*args, **kwargs):
        pytest.fail("source import called PDF worker")
    monkeypatch.setattr("pdfstudio.source_worker.render_pdf", unexpected)
    doc = app.extensions["workspace"].import_bytes(b"sample", name)
    assert doc.pages == [] and doc.source.text == "sample"


def test_large_json_boundary_and_page_context(studio):
    app, client, headers = studio
    raw = b'{"body":"' + b"a" * (LIMIT-11) + b'"}'
    assert len(raw) == LIMIT
    doc = app.extensions["workspace"].import_bytes(raw, "record.json")
    url = f"/api/documents/{doc.id}/source"
    first = client.get(url, headers=headers).json
    assert first["paged"] and first["totalChars"] == LIMIT
    assert first["nextOffset"] == len(first["text"]) == 65536
    last = client.get(url + f"?offset={LIMIT-5}&limit=5", headers=headers).json
    assert last["text"] == 'aaa"}' and last["jsonContext"]["inString"]
    assert last["jsonContext"]["depth"] == 1
    with pytest.raises(ValueError, match="64 MiB"):
        read_source(raw+b"x", "record.json")


def test_paged_markdown_assets_fences_and_unicode(studio):
    app, client, headers = studio
    raw = ("# \U0001f331\n\n" + "x\n" * 140000 + "\n```sql\nSELECT 1;\n```\n![label](label.png)").encode()
    image = "data:image/png;base64,AAAA"
    source = read_source(raw, "guide.md", assets={"label.png": ("image", image)})
    doc = app.extensions["workspace"].import_source(raw, "guide.md", source)
    url = f"/api/documents/{doc.id}/source"
    pos = source.text.index("SELECT")
    page = client.get(url + f"?offset={pos}&limit=9", headers=headers).json
    assert page["text"] == "SELECT 1;" and page["markdownFence"] == "```sql"
    assert source.html == "" and source.assets["label.png"][1] == image


def test_raw_draft_save_preserves_all_64_mib(studio, tmp_path):
    app, client, headers = studio
    path = tmp_path / "result.md"
    app.extensions["choose_save"] = lambda *_: str(path)
    raw = b"#\n" + b"x" * (LIMIT - 6) + "🌱".encode()
    response = client.post("/api/text-drafts/save?name=notes.md", headers=headers,
                           data=raw, content_type="text/plain;charset=utf-8")
    assert response.status_code == 200 and response.json["saved"]
    assert path.stat().st_size == LIMIT
    with path.open("rb") as stream:
        stream.seek(-4, 2)
        assert stream.read() == raw[-4:]
    response = client.post("/api/text-drafts/save", headers=headers,
                           data=raw+b"x", content_type="text/plain")
    assert response.status_code in (400, 413)


def test_large_markdown_resolves_percent_encoded_companion():
    raw = ("plain\n" * 45000 + "![label](%C3%89%74iquette.png)").encode()
    image = "data:image/png;base64,AAAA"
    source = read_source(raw, "guide.md", assets={"étiquette.png": ("image", image)})
    assert source.assets.get("étiquette.png") == ("image", image)
