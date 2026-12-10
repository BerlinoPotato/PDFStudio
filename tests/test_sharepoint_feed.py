import io
import urllib.error
import urllib.request
from email.message import Message

import pytest


@pytest.fixture
def feed(monkeypatch):
    from pdfstudio import sharepoint_feed
    monkeypatch.setenv("PDFSTUDIO_SHAREPOINT_DRIVE_ID", "b!123")
    monkeypatch.setenv("PDFSTUDIO_SHAREPOINT_FOLDER_ID", "ABC123")
    monkeypatch.setattr(sharepoint_feed, "get_access_token", lambda: "test-token")
    return sharepoint_feed


class Response(io.BytesIO):
    def __init__(self, data, length=None):
        super().__init__(data)
        self.status = self.code = 200
        self.msg = "OK"
        self.headers = Message()
        if length is not None:
            self.headers["Content-Length"] = str(length)

    def info(self):
        return self.headers


def transport(monkeypatch, responses):
    calls = []
    def get(handler, request):
        calls.append((request.full_url, request.get_header("Authorization"), request.timeout))
        reply = responses.pop(0)
        if isinstance(reply, Exception):
            raise reply
        if isinstance(reply, str):
            headers = Message()
            headers["Location"] = reply
            return redirect_response(headers)
        return reply
    monkeypatch.setattr(urllib.request.HTTPSHandler, "https_open", get)
    return calls


def redirect_response(headers):
    reply = Response(b"")
    reply.code = reply.status = 302
    reply.headers = headers
    return reply


def test_catalog_and_preauthenticated_redirect(monkeypatch, feed):
    url = "https://talapparel.sharepoint.com/download?temporary=sample"
    calls = transport(monkeypatch, [url, Response(b"signed catalog")])
    assert feed.read_catalog() == b"signed catalog"
    assert calls[0][0].endswith("/items/ABC123:/stable-release.json:/content")
    assert calls[0][0].startswith("https://graph.microsoft.com/v1.0/drives/")
    assert calls[0][1] == "Bearer test-token"
    assert calls[1][0:2] == (url, None)
    assert all(0 < call[2] <= 60 for call in calls)


@pytest.mark.parametrize("url", ["http://talapparel.sharepoint.com/file", "https://user@talapparel.sharepoint.com/file",
                                 "https://untrusted.example/file", "https://talapparel.sharepoint.com:444/file"])
def test_reject_unsafe_redirect(monkeypatch, feed, url):
    calls = transport(monkeypatch, [url])
    with pytest.raises(ValueError):
        feed.read_catalog()
    assert len(calls) == 1


@pytest.mark.parametrize("size,ok", [(16384, True), (16385, False)])
def test_catalog_size_without_content_length(monkeypatch, feed, size, ok):
    transport(monkeypatch, [Response(b"x" * size)])
    if ok:
        assert len(feed.read_catalog()) == size
    else:
        with pytest.raises(ValueError):
            feed.read_catalog()


@pytest.mark.parametrize("status,match", [(403, "access"), (401, "sign in"), (404, "found")])
def test_status_errors_hide_temporary_url(monkeypatch, feed, status, match):
    transport(monkeypatch, [urllib.error.HTTPError("https://example.test/?temporary=secret", status, "secret", {}, None)])
    with pytest.raises(ValueError, match=match) as caught:
        feed.read_catalog()
    assert "secret" not in str(caught.value)


def test_offline(monkeypatch, feed):
    transport(monkeypatch, [urllib.error.URLError("secret")])
    with pytest.raises(ValueError, match="reach"):
        feed.read_catalog()


@pytest.mark.parametrize("mode", ["complete", "short", "over", "existing"])
def test_stage_installer(monkeypatch, feed, tmp_path, mode):
    monkeypatch.setattr(feed, "INSTALLER_LIMIT", 10)
    destination = tmp_path / "staged.exe"
    if mode == "existing":
        destination.write_bytes(b"original")
    body = b"12345678901" if mode == "over" else b"12345"
    transport(monkeypatch, [Response(body, 8 if mode == "short" else None)])
    if mode == "complete":
        feed.download_installer("PDFStudio-Setup-0.1.118.exe", destination)
        assert destination.read_bytes() == body
    else:
        with pytest.raises(ValueError):
            feed.download_installer("PDFStudio-Setup-0.1.118.exe", destination)
        if mode == "existing":
            assert destination.read_bytes() == b"original"
        else:
            assert not destination.exists()


def test_unsafe_installer_path(feed, tmp_path):
    with pytest.raises(ValueError, match="name"):
        feed.download_installer("../evil.exe", tmp_path / "out")


def test_configuration_requires_valid_folder_and_auth(monkeypatch, feed):
    monkeypatch.setattr(feed, "auth_available", lambda: True)
    assert feed.configuration_available()
    monkeypatch.setenv("PDFSTUDIO_SHAREPOINT_FOLDER_ID", "../other")
    assert not feed.configuration_available()
    monkeypatch.setenv("PDFSTUDIO_SHAREPOINT_FOLDER_ID", "ABC")
    monkeypatch.setattr(feed, "auth_available", lambda: False)
    assert not feed.configuration_available()


def test_source_identity_tracks_folder_drive_and_tenant(monkeypatch, feed):
    monkeypatch.setenv("PDFSTUDIO_ENTRA_TENANT_ID", "tenant-a")
    identities = [feed.source_identity()]
    for name, value in [("PDFSTUDIO_ENTRA_TENANT_ID", "tenant-b"), ("PDFSTUDIO_SHAREPOINT_DRIVE_ID", "b!234"),
                        ("PDFSTUDIO_SHAREPOINT_FOLDER_ID", "XYZ")]:
        monkeypatch.setenv(name, value)
        identities.append(feed.source_identity())
    assert len(set(identities)) == 4
    assert feed.source_identity() == identities[-1]

def test_redirect_loop_terminates(monkeypatch, feed):
    calls = transport(monkeypatch, ["https://talapparel.sharepoint.com/loop"] * 15)
    with pytest.raises(ValueError, match="redirect"):
        feed.read_catalog()
    assert 1 < len(calls) < 15
    assert all(auth is None for _, auth, _ in calls[1:])


def test_multichunk_installer(monkeypatch, feed, tmp_path):
    class ChunkedResponse(Response):
        def read1(self, size):
            assert 0 < size <= 1024 * 1024
            return super().read1(min(size, 4096))

    payload = bytes(range(256)) * 5000
    transport(monkeypatch, [ChunkedResponse(payload, len(payload))])
    destination = tmp_path / "complete.exe"
    feed.download_installer("PDFStudio-Setup-0.1.118.exe", destination)
    assert destination.read_bytes() == payload

@pytest.mark.parametrize("status,via_cdn,clears", [(401, False, True), (403, False, False), (401, True, False)])
def test_only_graph_401_invalidates_token_used(monkeypatch, feed, status, via_cdn, clears):
    tokens_used = []
    def get_token():
        tokens_used.append("test-rejected")
        return tokens_used[-1]
    monkeypatch.setattr(feed, "get_access_token", get_token)
    rejected = []
    monkeypatch.setattr(feed, "invalidate_access_token", rejected.append, raising=False)
    responses = ["https://talapparel.sharepoint.com/download"] if via_cdn else []
    responses.append(urllib.error.HTTPError("https://example.test", status, "error", {}, None))
    transport(monkeypatch, responses)
    with pytest.raises(ValueError):
        feed.read_catalog()
    assert rejected == (["test-rejected"] if clears else [])
    assert len(tokens_used) == 1
