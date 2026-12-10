import base64
import hashlib
import json

import pytest

from pdfstudio.app import create_app


@pytest.fixture
def feed(tmp_path, monkeypatch):
    folder = tmp_path / "release"
    folder.mkdir()
    monkeypatch.setenv("PDFSTUDIO_RELEASE_FOLDER", str(folder))
    app = create_app(tmp_path / "data", testing=True)
    client = app.test_client()
    client.environ_base["HTTP_X_STUDIO_TOKEN"] = app.config["STUDIO_TOKEN"]
    return app, client, folder


def test_settings_and_missing_folder(feed):
    app, client, folder = feed
    response = client.get("/api/updates")
    assert response.status_code == 200
    assert response.json["folder"] == str(folder)
    folder.rmdir()
    result = client.post("/api/updates/check", json={})
    assert result.status_code == 400
    assert "unavailable" in result.json["error"]


def test_change_folder_persists_and_cancel_preserves_choice(feed):
    app, client, folder = feed
    chosen = folder.parent / "shared"
    chosen.mkdir()
    app.extensions["choose_folder"] = lambda current: str(chosen)
    assert client.post("/api/updates/folder", json={}).json["folder"] == str(chosen)
    app.extensions["choose_folder"] = lambda current: None
    assert client.post("/api/updates/folder", json={}).json["folder"] == str(chosen)
    second = create_app(folder.parent / "data", testing=True)
    restarted = second.test_client()
    assert restarted.get("/api/updates", headers={"X-Studio-Token":second.config["STUDIO_TOKEN"]}).json["folder"] == str(chosen)


def manifest(folder, version):
    name = f"PDFStudio-Setup-{version}.exe"
    payload = b"installer fixture"
    (folder / name).write_bytes(payload)
    return dict(product="PDF Studio", channel="stable", version=version, installer=name,
                sha256=hashlib.sha256(payload).hexdigest())


def sign_fixture(folder, data):
    from pdfstudio.updates import powershell_json
    raw = json.dumps(data).encode()
    result = powershell_json("""
$r=[Security.Cryptography.RSA]::Create()
$b=[Convert]::FromBase64String($inputData.payload)
$s=$r.SignData($b,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
@{signature=[Convert]::ToBase64String($s);publicKey=$r.ToXmlString($false)} | ConvertTo-Json -Compress
""", {"payload":base64.b64encode(raw).decode()})
    (folder / "stable-release.json").write_text(json.dumps(dict(payload=base64.b64encode(raw).decode(),signature=result["signature"])))
    return result["publicKey"]


@pytest.mark.parametrize(("version","status"),[("0.0.999","current"),("0.1.115","current"),("0.10.001","available")])
def test_signed_version_comparison(feed, monkeypatch, version, status):
    from pdfstudio import updates
    app, client, folder = feed
    monkeypatch.setattr(updates,"PUBLIC_KEY",sign_fixture(folder, manifest(folder,version)))
    monkeypatch.setattr(updates,"__version__","0.1.115")
    assert client.post("/api/updates/check",json={}).json["status"] == status


@pytest.mark.parametrize("corruption", ["checksum","signature","channel","filename","version"])
def test_bad_release_is_blocked(feed, monkeypatch, corruption):
    from pdfstudio import updates
    app, client, folder = feed
    data = manifest(folder,"5.0.000")
    if corruption in {"channel","filename","version"}:
        key = {"channel":"channel","filename":"installer","version":"version"}[corruption]
        data[key] = {"channel":"beta","filename":"../other.exe","version":"5.1.beta"}[corruption]
    monkeypatch.setattr(updates,"PUBLIC_KEY",sign_fixture(folder,data))
    if corruption == "checksum":
        (folder / data["installer"]).write_bytes(b"changed")
    if corruption == "signature":
        catalog = folder / "stable-release.json"
        value = json.loads(catalog.read_text())
        value["payload"] = base64.b64encode(b"changed manifest").decode()
        catalog.write_text(json.dumps(value))
    assert client.post("/api/updates/check",json={}).status_code == 400


def test_install_rechecks_stages_and_requires_confirmation(feed, monkeypatch):
    from pdfstudio import updates
    app, client, folder = feed
    data = manifest(folder,"5.0.000")
    monkeypatch.setattr(updates,"PUBLIC_KEY",sign_fixture(folder,data))
    offer = client.post("/api/updates/check",json={}).json["offer"]
    launched = []
    monkeypatch.setattr(updates,"start_installer",lambda path: launched.append(path.read_bytes()))
    monkeypatch.setattr(updates,"confirm_install",lambda version: False)
    assert client.post("/api/updates/install",json={"offer":offer}).json["status"] == "canceled"
    assert not launched
    monkeypatch.setattr(updates,"confirm_install",lambda version: True)
    assert client.post("/api/updates/install",json={"offer":offer}).json["status"] == "started"
    assert launched == [b"installer fixture"]
    (folder / data["installer"]).write_bytes(b"changed")
    assert client.post("/api/updates/install",json={"offer":offer}).status_code == 400
    assert len(launched) == 1


def test_verification_detects_corrupt_installer_even_at_current_version(feed, monkeypatch):
    from pdfstudio import updates
    app, client, folder = feed
    data = manifest(folder, updates.__version__)
    monkeypatch.setattr(updates, "PUBLIC_KEY", sign_fixture(folder, data))
    (folder / data["installer"]).write_bytes(b"corrupt")
    assert client.post("/api/updates/check", json={}).status_code == 400


def test_publish_rejects_older_catalog_without_signing_authority(feed, monkeypatch):
    from scripts import release_feed
    app, client, folder = feed
    monkeypatch.setattr(release_feed, "PUBLIC_KEY", sign_fixture(folder, manifest(folder, "1.10.100")))
    manifest(folder, "1.9.101")
    catalog = folder / "stable-release.json"
    original = catalog.read_bytes()
    with pytest.raises(ValueError, match="newer stable release"):
        release_feed.publish(folder, "1.9.101")
    assert catalog.read_bytes() == original


def test_publisher_signs_valid_catalog_with_an_isolated_test_key(feed, monkeypatch):
    from uuid import uuid4
    from pdfstudio import updates
    from scripts import release_feed
    app, client, folder = feed
    provider = release_feed.KEY_PROVIDER.replace("PDFStudio-Stable-Release-v1", "PDFStudio-Test-" + uuid4().hex)
    monkeypatch.setattr(release_feed, "KEY_PROVIDER", provider)
    create = provider.replace("::UseExistingKey","::UseNonExportableKey") + release_feed.OPEN_EXISTING
    public = updates.powershell_json(create + "$r.ToXmlString($false) | ConvertTo-Json -Compress", {})
    try:
        monkeypatch.setattr(release_feed, "PUBLIC_KEY", public)
        data = manifest(folder, "1.0.000")
        release_feed.publish(folder, data["version"])
        signed, _ = updates.read_release(folder, public)
        assert signed == data
        updates.verify_installer(folder, signed)
    finally:
        updates.powershell_json(provider + release_feed.OPEN_EXISTING +
                                "$r.PersistKeyInCsp=$false;$r.Clear();'true'", {})


def test_sharepoint_preserves_old_explicit_folder_and_new_default(feed, monkeypatch):
    from pdfstudio import updates
    app, client, folder = feed
    monkeypatch.delenv("PDFSTUDIO_RELEASE_FOLDER")
    monkeypatch.setattr(updates.sharepoint_feed, "configuration_available", lambda: True)
    assert client.get("/api/updates").json["source"] == "sharepoint"
    # Existing releases stored an explicitly chosen local folder as a JSON string.
    settings = folder.parent / "data" / "release-folder.json"
    settings.write_text(json.dumps(str(folder)), encoding="utf-8")
    assert client.get("/api/updates").json["source"] == "local"
    result = client.post("/api/updates/source", json={"source":"sharepoint"}).json
    assert result["source"] == "sharepoint" and result["folder"] == str(folder)
    restarted = create_app(settings.parent, testing=True)
    second = restarted.test_client()
    second.environ_base["HTTP_X_STUDIO_TOKEN"] = restarted.config["STUDIO_TOKEN"]
    assert second.get("/api/updates").json["source"] == "sharepoint"
    assert second.post("/api/updates/source", json={"source":"local"}).json["folder"] == str(folder)
    assert second.post("/api/updates/source", json={"source":"unknown"}).status_code == 400


def test_remote_catalog_then_verified_staging_with_confirmation(feed, monkeypatch):
    from pdfstudio import updates
    app, client, folder = feed
    release = manifest(folder,"7.0.001")
    monkeypatch.setattr(updates,"PUBLIC_KEY",sign_fixture(folder,release))
    provider = updates.sharepoint_feed
    monkeypatch.setattr(provider,"configuration_available",lambda: True)
    monkeypatch.setattr(provider,"source_identity",lambda: "TAL/test-drive/test-folder")
    monkeypatch.setattr(provider,"read_catalog",lambda:(folder / "stable-release.json").read_bytes())
    downloads = []
    def download(name,dest):
        downloads.append(name)
        dest.write_bytes((folder / name).read_bytes())
    monkeypatch.setattr(provider,"download_installer",download)
    client.post("/api/updates/source",json={"source":"sharepoint"})
    offer = client.post("/api/updates/check",json={}).json["offer"]
    assert not downloads
    client.post("/api/updates/source",json={"source":"local"})
    assert client.post("/api/updates/install",json={"offer":offer}).status_code == 400
    client.post("/api/updates/source",json={"source":"sharepoint"})
    calls=[]
    monkeypatch.setattr(updates,"confirm_install",lambda version:calls.append(version) or False)
    assert client.post("/api/updates/install",json={"offer":offer}).json["status"]=="canceled"
    assert calls==[release["version"]] and downloads==[release["installer"]]
    (folder / release["installer"]).write_bytes(b"incomplete")
    assert client.post("/api/updates/install",json={"offer":offer}).status_code == 400
    assert len(calls)==1
    monkeypatch.setattr(provider,"source_identity",lambda:"different folder")
    assert client.post("/api/updates/install",json={"offer":offer}).status_code == 400
    assert len(downloads)==2

def test_denied_remote_check_keeps_current_version_available(feed, monkeypatch):
    from pdfstudio import updates
    _, client, _ = feed
    monkeypatch.setattr(updates.sharepoint_feed, "configuration_available", lambda: True)
    monkeypatch.setattr(updates.sharepoint_feed, "source_identity", lambda: "TAL")
    def denied():
        raise ValueError("Access was denied.")
    monkeypatch.setattr(updates.sharepoint_feed, "read_catalog", denied)
    client.post("/api/updates/source", json={"source":"sharepoint"})
    response = client.post("/api/updates/check", json={})
    assert response.status_code == 400
    assert "Could not check for updates" in response.json["error"]
    assert "Access was denied" in response.json["error"]
    assert updates.__version__ in response.json["error"]
