from threading import Event, Thread
from urllib.parse import parse_qs, urlsplit
from unittest.mock import Mock

import pytest


TENANT = "11111111-1111-4111-8111-111111111111"
CLIENT = "22222222-2222-4222-8222-222222222222"


@pytest.fixture
def auth(monkeypatch):
    from pdfstudio import sharepoint_auth
    monkeypatch.setenv("PDFSTUDIO_ENTRA_TENANT_ID", TENANT)
    monkeypatch.setenv("PDFSTUDIO_ENTRA_CLIENT_ID", CLIENT)
    return sharepoint_auth


@pytest.mark.parametrize("invalid", ["", "common", "organizations", "https://example.org", "0" * 32])
def test_unusable_registration_never_starts_sign_in(auth, monkeypatch, invalid):
    monkeypatch.setenv("PDFSTUDIO_ENTRA_TENANT_ID", invalid)
    assert not auth.configuration_available()
    with pytest.raises(ValueError, match="registration"):
        auth.get_access_token()


def test_interactive_request_uses_single_tenant_and_delegated_file_read(auth, monkeypatch):
    factory = Mock()
    factory.return_value.acquire_token_interactive.return_value = {"access_token": "sample"}
    monkeypatch.setattr("msal.PublicClientApplication", factory)
    assert auth.configuration_available()
    assert auth.get_access_token() == "sample"
    assert factory.call_args.kwargs["authority"] == "https://login.microsoftonline.com/" + TENANT
    assert "offline_access" in factory.call_args.kwargs["exclude_scopes"]
    request = factory.return_value.acquire_token_interactive.call_args.kwargs
    assert request["scopes"] == ["https://graph.microsoft.com/Files.Read"]
    assert 0 < request["timeout"] <= 180


@pytest.mark.parametrize("response,phrase", [
    ({"error": "access_denied", "error_description": "private provider diagnostic"}, "denied"),
    ({"error": "abort"}, "canceled"),
    ({"error": "interaction_required"}, "sign-in"),
    (TimeoutError("private provider diagnostic"), "timed out"),
    (ConnectionError("private provider diagnostic"), "sign-in"),
])
def test_failed_sign_in_exposes_only_actionable_public_error(auth, monkeypatch, response, phrase):
    factory = Mock()
    interactive = factory.return_value.acquire_token_interactive
    if isinstance(response, Exception):
        interactive.side_effect = response
    else:
        interactive.return_value = response
    monkeypatch.setattr("msal.PublicClientApplication", factory)
    with pytest.raises(ValueError, match=phrase) as error:
        auth.get_access_token()
    assert "private provider diagnostic" not in str(error.value)



def test_session_reuses_valid_token_and_rejects_only_matching_token(auth, monkeypatch):
    factory = Mock()
    interactive = factory.return_value.acquire_token_interactive
    interactive.side_effect = [
        {"access_token": token, "expires_in": 240}
        for token in ("first", "second", "third", "fourth")
    ]
    monkeypatch.setattr("msal.PublicClientApplication", factory)
    clock = Mock(return_value=100.0)
    monkeypatch.setattr(auth, "monotonic", clock, raising=False)
    assert auth.get_access_token() == "first"
    assert auth.get_access_token() == "first"
    clock.return_value = 281.0
    assert auth.get_access_token() == "second"
    auth.invalidate_access_token("first")
    assert auth.get_access_token() == "second"
    auth.invalidate_access_token("second")
    assert auth.get_access_token() == "third"
    monkeypatch.setenv("PDFSTUDIO_ENTRA_CLIENT_ID", TENANT)
    assert auth.get_access_token() == "fourth"
    auth.invalidate_access_token("fourth")


def test_concurrent_sign_in_opens_one_browser(auth, monkeypatch):
    started, finish = Event(), Event()
    factory = Mock()
    def prompt(**kwargs):
        started.set()
        assert finish.wait(4)
        return {"access_token": "thread", "expires_in": 1800}
    factory.return_value.acquire_token_interactive.side_effect = prompt
    monkeypatch.setattr("msal.PublicClientApplication", factory)
    tokens = []
    first = Thread(target=lambda: tokens.append(auth.get_access_token()))
    second = Thread(target=lambda: tokens.append(auth.get_access_token()))
    first.start()
    try:
        assert started.wait(4)
        second.start()
    finally:
        finish.set()
        first.join(5)
    second.join(5)
    assert tokens == ["thread", "thread"]
    assert factory.return_value.acquire_token_interactive.call_count == 1
    auth.invalidate_access_token("thread")


def test_msal_builds_pkce_and_handles_a_denied_callback_offline(auth, monkeypatch):
    authority = "https://login.microsoftonline.com/" + TENANT
    def discovery(url, http):
        assert url.startswith(authority + "/")
        return {
            "authorization_endpoint": authority + "/oauth2/v2.0/authorize",
            "token_endpoint": authority + "/oauth2/v2.0/token",
            "issuer": authority + "/v2.0",
        }
    monkeypatch.setattr("msal.authority.tenant_discovery", discovery)
    def deny(receiver, **request):
        query = parse_qs(urlsplit(request["auth_uri"]).query)
        assert query["code_challenge_method"] == ["S256"]
        assert query["code_challenge"] and query["state"] == [request["state"]]
        assert urlsplit(query["redirect_uri"][0]).hostname == "localhost"
        return {"error": "access_denied", "state": request["state"]}
    monkeypatch.setattr("msal.oauth2cli.authcode.AuthCodeReceiver.get_auth_response", deny)
    with pytest.raises(ValueError, match="denied"):
        auth.get_access_token()
