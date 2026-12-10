"""Check an explicitly selected offline stable release and stage its verified installer."""
import base64
import binascii
import ctypes
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path



from . import __version__, sharepoint_feed
from .release_public_key import PUBLIC_KEY

CATALOG = "stable-release.json"


def powershell_json(script, values):
    """Use the inbox Windows .NET crypto provider, without interpolating input as code."""
    shell = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    command = "$ErrorActionPreference='Stop';$inputData=[Console]::In.ReadToEnd()|ConvertFrom-Json;" + script
    process = subprocess.run([str(shell), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command],
                             input=json.dumps(values), capture_output=True, text=True, timeout=25,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if process.returncode:
        raise ValueError("The Windows release-signature operation failed.")
    return json.loads(process.stdout)


def version_numbers(version):
    if not isinstance(version, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})\.[0-9]{3}", version):
        raise ValueError("The release version is invalid.")
    return tuple(map(int, version.split(".")))


def folder_path(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Choose a release folder first.")
    value = value.strip().replace("/", os.sep)
    if value.startswith(("\\\\?\\", "\\\\.\\", "\\??\\")) or not Path(value).is_absolute():
        raise ValueError("Choose an absolute local or shared folder path.")
    return Path(value)


def read_release(folder, public_key):
    if not folder.is_dir():
        raise ValueError("Release folder unavailable. Reconnect it or change the folder.")
    try:
        with (folder / CATALOG).open("rb") as source:
            content = source.read(16385)
        return parse_release(content, public_key, folder)
    except FileNotFoundError as exc:
        raise ValueError("No signed stable release was found in this folder.") from exc
    except (OSError, ValueError, KeyError, TypeError, binascii.Error, subprocess.SubprocessError) as exc:
        raise ValueError("The stable release manifest could not be verified.") from exc


def parse_release(content, public_key, identity):
    try:
        if len(content) > 16384:
            raise ValueError
        envelope = json.loads(content)
        raw = base64.b64decode(envelope["payload"], validate=True)
        signature = base64.b64decode(envelope["signature"], validate=True)
        valid = powershell_json("""
$r=[Security.Cryptography.RSA]::Create()
$r.FromXmlString($inputData.publicKey)
$ok=$r.VerifyData([Convert]::FromBase64String($inputData.payload),[Convert]::FromBase64String($inputData.signature),
                  [Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
$ok | ConvertTo-Json -Compress
""", {"publicKey":public_key, "payload":envelope["payload"], "signature":base64.b64encode(signature).decode()})
        if valid is not True:
            raise ValueError
        release = json.loads(raw)
        version_numbers(release["version"])
        if (release["product"] != "PDF Studio" or release["channel"] != "stable" or
                release["installer"] != f"PDFStudio-Setup-{release['version']}.exe" or
                not re.fullmatch("[a-f0-9]{64}", release["sha256"])):
            raise ValueError
        return release, hashlib.sha256(content + os.fsencode(identity)).hexdigest()
    except (ValueError, KeyError, TypeError, binascii.Error, OSError, subprocess.SubprocessError) as exc:
        raise ValueError("The stable release manifest could not be verified.") from exc


def verify_installer(folder, release, destination=None):
    try:
        with (folder / release["installer"]).open("rb") as source:
            if destination is None:
                digest = hashlib.file_digest(source, "sha256").hexdigest()
            else:
                with destination.open("xb") as target:
                    shutil.copyfileobj(source, target, 1024 * 1024)
                with destination.open("rb") as target:
                    digest = hashlib.file_digest(target, "sha256").hexdigest()
    except OSError as exc:
        raise ValueError("The release installer could not be read or staged.") from exc
    if digest != release["sha256"]:
        raise ValueError("The installer checksum does not match the signed release.")


def default_folder():
    override = os.environ.get("PDFSTUDIO_RELEASE_FOLDER")
    if override:
        return override
    if os.name == "nt":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\PDFStudio") as key:
                return winreg.QueryValueEx(key, "ReleaseFolder")[0]
        except OSError:
            pass
    return ""


def confirm_install(version):
    message = f"Install PDF Studio {version}?\n\nYour current window stays open. After setup finishes, the next launch uses the new version."
    return ctypes.windll.user32.MessageBoxW(None, message, "PDF Studio update", 0x4 | 0x20 | 0x100 | 0x10000) == 6


def start_installer(path):
    # Keep setup's working directory and DLL search away from the shared source folder.
    process = subprocess.Popen([str(path)], cwd=path.parent)
    def cleanup():
        process.wait()
        shutil.rmtree(path.parent, ignore_errors=True)
    threading.Thread(target=cleanup, daemon=True).start()


def register_updates(app, data_dir):
    from flask import jsonify, request
    settings = data_dir / "release-folder.json"
    installing = threading.Lock()

    def preferences():
        try:
            saved = json.loads(settings.read_text(encoding="utf-8"))
            if isinstance(saved, str):
                return "local", str(folder_path(saved))
            if isinstance(saved, dict) and saved.get("source") in ("local", "sharepoint"):
                return saved["source"], str(folder_path(saved["folder"])) if saved.get("folder") else default_folder()
        except (OSError, ValueError, TypeError):
            pass
        use_sharepoint = not os.environ.get("PDFSTUDIO_RELEASE_FOLDER") and sharepoint_feed.configuration_available()
        return ("sharepoint" if use_sharepoint else "local"), default_folder()

    def save_preferences(source, folder):
        with tempfile.NamedTemporaryFile(dir=data_dir, delete=False, mode="w", encoding="utf-8") as out:
            json.dump({"source":source, "folder":folder}, out)
        temporary = Path(out.name)
        try:
            os.replace(temporary, settings)
        finally:
            temporary.unlink(missing_ok=True)

    def state():
        source, folder = preferences()
        return dict(folder=folder, source=source, sharepointConfigured=sharepoint_feed.configuration_available(),
                    currentVersion=__version__, nativeChooser=bool(app.extensions.get("choose_folder")))

    def selected_release():
        source, path = preferences()
        if source == "local":
            folder = folder_path(path)
            return (*read_release(folder, PUBLIC_KEY), folder)
        if not sharepoint_feed.configuration_available():
            raise ValueError("SharePoint updates need setup by TAL IT. You can keep using this version or choose a local release folder.")
        identity = "sharepoint:" + sharepoint_feed.source_identity()
        try:
            release, offer = parse_release(sharepoint_feed.read_catalog(), PUBLIC_KEY, identity)
        except ValueError as exc:
            raise ValueError(f"Could not check for updates. {exc} You can keep using PDF Studio {__version__}.") from exc
        return release, offer, None

    @app.post("/api/updates/source")
    def update_source():
        source = (request.get_json() or {}).get("source")
        if source not in ("local", "sharepoint"):
            raise ValueError("Choose SharePoint or a local release folder.")
        _, folder = preferences()
        save_preferences(source, folder)
        return jsonify(state())

    @app.get("/api/updates")
    def update_settings():
        return jsonify(state())

    @app.post("/api/updates/folder")
    def update_folder():
        body = request.get_json() or {}
        value = body.get("folder")
        if value is None:
            choose = app.extensions.get("choose_folder")
            if not choose:
                raise ValueError("Enter the full release folder path.")
            value = choose(preferences()[1])
            if not value:
                return jsonify(state())
        path = folder_path(value)
        if not path.is_dir():
            raise ValueError("The chosen release folder is unavailable.")
        save_preferences("local", str(path))
        return jsonify(state())

    @app.post("/api/updates/check")
    def check_update():
        release, offer, folder = selected_release()
        if folder is not None:
            verify_installer(folder, release)
        if version_numbers(release["version"]) <= version_numbers(__version__):
            return jsonify(status="current")
        return jsonify(status="available", version=release["version"], offer=offer)

    @app.post("/api/updates/install")
    def install_update():
        if not installing.acquire(blocking=False):
            raise ValueError("An update confirmation is already open.")
        staging = None
        try:
            release, offer, folder = selected_release()
            if ((request.get_json() or {}).get("offer") != offer or
                    version_numbers(release["version"]) <= version_numbers(__version__)):
                raise ValueError("The selected release changed. Check for updates again.")
            staging = Path(tempfile.mkdtemp(prefix="pdfstudio-update-"))
            installer = staging / release["installer"]
            if folder is None:
                sharepoint_feed.download_installer(release["installer"], installer)
                verify_installer(staging, release)
            else:
                verify_installer(folder, release, installer)
            if not confirm_install(release["version"]):
                return jsonify(status="canceled")
            start_installer(installer)
            staging = None
            return jsonify(status="started")
        except OSError as exc:
            raise ValueError("Windows could not open the update installer.") from exc
        finally:
            if staging is not None:
                shutil.rmtree(staging, ignore_errors=True)
            installing.release()

