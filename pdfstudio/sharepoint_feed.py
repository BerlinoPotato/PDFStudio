"""Read the signed release and installer from the deployment's pinned SharePoint folder."""
import hashlib
import io
import re
import time
from http.client import HTTPException
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .sharepoint_auth import configuration_available as auth_available
from .sharepoint_auth import deployment_setting, get_access_token, invalidate_access_token

INSTALLER_LIMIT = 1024 * 1024 * 1024
_CHUNK = 256 * 1024
_REDIRECTS = {301, 302, 303, 307, 308}


def _folder():
    drive = deployment_setting("PDFSTUDIO_SHAREPOINT_DRIVE_ID", "SharePointDriveId")
    folder = deployment_setting("PDFSTUDIO_SHAREPOINT_FOLDER_ID", "SharePointFolderId")
    if not all(re.fullmatch(r"[A-Za-z0-9!_-]{1,256}", value) for value in (drive, folder)):
        raise ValueError("Ask IT to configure the SharePoint release folder.")
    return drive, folder


def configuration_available():
    try:
        _folder()
    except ValueError:
        return False
    return auth_available()


def source_identity():
    tenant = deployment_setting("PDFSTUDIO_ENTRA_TENANT_ID", "EntraTenantId")
    return hashlib.sha256("\n".join((tenant.lower(), *_folder())).encode()).hexdigest()


class _ManualRedirect(HTTPRedirectHandler):
    # Inspect each redirect before sending another request. Discard its response
    # body and headers, including the initial Graph bearer credential.
    def http_error_302(self, req, fp, code, msg, headers):
        return fp

    http_error_301 = http_error_303 = http_error_307 = http_error_308 = http_error_302


def _redirect(current, location):
    if not location or any(ord(c) < 32 for c in location) or "\\" in location:
        raise ValueError("SharePoint returned an unsafe download address.")
    try:
        url = urljoin(current, location)
        parsed = urlsplit(url)
        host = parsed.hostname or ""
        allowed = host in ("graph.microsoft.com", "talapparel.sharepoint.com") or host.endswith(".files.1drv.com")
        if (parsed.scheme == "https" and parsed.port in (None, 443) and allowed
                and parsed.username is None and parsed.password is None):
            return url
    except ValueError:
        pass
    raise ValueError("SharePoint returned an unsafe download address.")


def _download(name, target, limit):
    drive, folder = _folder()
    url = f"https://graph.microsoft.com/v1.0/drives/{quote(drive, safe='!')}/items/{folder}:/{name}:/content"
    request = Request(url)
    token = get_access_token()
    request.add_unredirected_header("Authorization", "Bearer " + token)
    opener = build_opener(_ManualRedirect())
    deadline = time.monotonic() + (30 if limit == 16384 else 1800)
    try:
        for _ in range(6):
            if time.monotonic() >= deadline:
                raise TimeoutError()
            with opener.open(request, timeout=20) as response:
                if response.status in _REDIRECTS:
                    url = _redirect(request.full_url, response.headers.get("Location"))
                    request = Request(url)
                    continue
                if response.status != 200:
                    raise ValueError("SharePoint did not return a complete release file.")
                length = response.headers.get("Content-Length")
                if length is not None:
                    if not re.fullmatch("[0-9]{1,20}", length) or int(length) > limit:
                        raise ValueError("The SharePoint release file exceeds the size limit or has an invalid size.")
                    length = int(length)
                size = 0
                while True:
                    if time.monotonic() >= deadline:
                        raise TimeoutError()
                    chunk = response.read1(min(_CHUNK, limit - size + 1))
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > limit:
                        raise ValueError("The SharePoint release file exceeds the size limit.")
                    target.write(chunk)
                if length is not None and size != length:
                    raise ValueError("The SharePoint release download was incomplete.")
                return
        raise ValueError("SharePoint returned too many download redirects.")
    except HTTPError as exc:
        exc.close()
        if exc.code == 401 and request.has_header("Authorization"):
            invalidate_access_token(token)
        message = {401: "Please sign in to SharePoint again.", 403: "Your account needs access to the SharePoint release folder.",
                   404: "The release file was not found in the SharePoint folder."}.get(exc.code)
        raise ValueError(message or "SharePoint could not serve the release file. Try again later.") from None
    except (OSError, HTTPException):
        raise ValueError("Could not reach SharePoint or finish the download. Check the connection and try again.") from None


def read_catalog() -> bytes:
    from .updates import CATALOG
    target = io.BytesIO()
    _download(CATALOG, target, 16384)
    return target.getvalue()


def download_installer(name, destination) -> None:
    if not isinstance(name, str) or not re.fullmatch(r"PDFStudio-Setup-[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{3}\.exe", name):
        raise ValueError("The release installer name is invalid.")
    destination = Path(destination)
    try:
        target = destination.open("xb")
    except OSError:
        raise ValueError("Could not create the local staging file.") from None
    complete = False
    try:
        with target:
            _download(name, target, INSTALLER_LIMIT)
        complete = True
    finally:
        if not complete:
            destination.unlink(missing_ok=True)

