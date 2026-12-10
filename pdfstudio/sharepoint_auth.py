"""Browser sign-in for the optional TAL SharePoint update source."""

from dataclasses import dataclass
import os
from threading import Lock
from time import monotonic
from uuid import UUID


def deployment_setting(environment_name: str, registry_name: str) -> str:
    value = os.environ.get(environment_name)
    if value is None:
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\PDFStudio") as key:
                value, kind = winreg.QueryValueEx(key, registry_name)
                if kind != winreg.REG_SZ:
                    return ""
        except (ImportError, OSError):
            return ""
    return value.strip() if isinstance(value, str) else ""


def _registration() -> tuple[str, str]:
    tenant = deployment_setting("PDFSTUDIO_ENTRA_TENANT_ID", "EntraTenantId")
    client = deployment_setting("PDFSTUDIO_ENTRA_CLIENT_ID", "EntraClientId")
    for value in (tenant, client):
        try:
            identifier = UUID(value)
            if identifier.int and str(identifier) == value.lower():
                continue
        except ValueError:
            pass
        raise ValueError("Ask TAL IT to configure the PDF Studio Microsoft app registration.")
    return tenant.lower(), client.lower()


def configuration_available() -> bool:
    try:
        _registration()
        return True
    except ValueError:
        return False


@dataclass(repr=False)
class _SessionToken:
    registration: tuple[str, str]
    value: str
    usable_until: float


_session: _SessionToken | None = None
_session_lock = Lock()


def invalidate_access_token(rejected_token: str) -> None:
    global _session
    with _session_lock:
        if _session and _session.value == rejected_token:
            _session = None


def get_access_token() -> str:
    global _session
    with _session_lock:
        registration = _registration()
        if _session and _session.registration == registration and monotonic() < _session.usable_until:
            return _session.value
        _session = None
        token, lifetime = _sign_in(*registration)
        if lifetime > 60:
            _session = _SessionToken(registration, token, monotonic() + lifetime - 60)
        return token


def _sign_in(tenant: str, client: str) -> tuple[str, int]:
    try:
        import msal
        from msal.oauth2cli.oauth2 import BrowserInteractionTimeoutError
    except ImportError:
        raise ValueError("Microsoft sign-in is unavailable in this installation.") from None

    try:
        # The default cache lives only in this client instance. Microsoft owns
        # the browser prompt, PKCE challenge, state, and loopback callback.
        app = msal.PublicClientApplication(
            client,
            authority=f"https://login.microsoftonline.com/{tenant}",
            instance_discovery=False,
            exclude_scopes=["offline_access"],
            timeout=15,
        )
        result = app.acquire_token_interactive(
            scopes=["https://graph.microsoft.com/Files.Read"],
            timeout=120,
        )
    except (BrowserInteractionTimeoutError, TimeoutError):
        raise ValueError("Microsoft sign-in timed out. Try checking again.") from None
    except Exception:
        # SDK diagnostics may include account details or callback parameters.
        raise ValueError("Microsoft sign-in could not be completed. Try checking again.") from None

    if result.get("error") == "access_denied":
        raise ValueError("Microsoft sign-in was canceled or access was denied.")
    if result.get("error") in {"abort", "user_cancelled"}:
        raise ValueError("Microsoft sign-in was canceled.")
    token = result.get("access_token")
    if not isinstance(token, str) or not token:
        raise ValueError("Microsoft sign-in could not be completed. Try checking again.")
    try:
        lifetime = int(result.get("expires_in", 0))
    except (ValueError, TypeError, OverflowError):
        lifetime = 0
    return token, lifetime
