"""The desktop close lifecycle respects the user's saved reminder preference."""
import threading
from types import SimpleNamespace

from pdfstudio.desktop import DesktopHost


class FakeWindow:
    def __init__(self):
        self.events = SimpleNamespace(closing=Event(), loaded=Event(), closed=Event())
        self.handled = True
        self.confirmed = False
        self.destroyed = False
        self.scripts = []
        self.dialogs = []
        self.evaluated = threading.Event()

    def evaluate_js(self, script):
        self.scripts.append(script)
        self.evaluated.set()
        return self.handled

    def create_confirmation_dialog(self, title, message):
        self.dialogs.append((title, message))
        return self.confirmed

    def destroy(self):
        self.destroyed = True


class Event:
    def is_set(self):
        return False

    def __iadd__(self, callback):
        self.callback = callback
        return self


def host():
    window = FakeWindow()
    view = SimpleNamespace(settings={}, create_window=lambda *_args, **_kwargs: window)
    return DesktopHost(SimpleNamespace(), "http://127.0.0.1:12345", view)


def test_title_bar_close_is_cancelled_and_delegates_off_the_ui_thread():
    desktop = host()
    assert desktop.closing() is False
    assert desktop.window.evaluated.wait(2)
    assert "pdfstudio:close-request" in desktop.window.scripts[0]
    assert not desktop.window.destroyed and not desktop.window.dialogs
    desktop.quit()
    assert desktop.window.destroyed and desktop.closing() is True


def test_renderer_not_ready_requires_confirmation_before_exit():
    desktop = host()
    desktop.window.handled = False
    desktop.close_pending.acquire()
    desktop.request_close()
    assert desktop.window.dialogs and not desktop.window.destroyed
    desktop.window.confirmed = True
    desktop.close_pending.acquire()
    desktop.request_close()
    assert desktop.window.destroyed and desktop.approved.is_set()


def test_failed_renderer_gets_a_confirmed_exit_without_losing_work_silently():
    desktop = host()
    def broken(_script):
        raise RuntimeError("Renderer is unavailable")
    desktop.window.evaluate_js = broken
    desktop.close_pending.acquire()
    desktop.request_close()
    assert not desktop.window.destroyed
    desktop.window.confirmed = True
    desktop.close_pending.acquire()
    desktop.request_close()
    assert desktop.window.destroyed


def test_remembered_quit_choice_also_applies_to_the_title_bar(tmp_path):
    from pdfstudio.preferences import Preferences
    preferences = Preferences(tmp_path)
    preferences.update({"confirmQuit": False})
    desktop = host()
    desktop.app = SimpleNamespace(extensions={"preferences": preferences})
    desktop.close_pending.acquire()
    desktop.request_close()
    assert not desktop.window.destroyed
    assert desktop.window.scripts and not desktop.window.dialogs
    desktop.window.handled = False
    desktop.close_pending.acquire()
    desktop.request_close()
    assert desktop.window.destroyed and not desktop.window.dialogs


def test_external_open_restores_minimized_window_and_signals_interface():
    desktop = host()
    calls = []
    desktop.window.restore = lambda: calls.append('restore')
    desktop.window.show = lambda: calls.append('show')
    desktop.minimized = True
    desktop.activate()
    assert calls == ['restore', 'show']
    assert 'pdfstudio:open-files' in desktop.window.scripts[-1]


def test_additional_window_reuses_gui_and_survives_original_close(tmp_path, monkeypatch):
    import fitz
    from werkzeug.serving import make_server
    from pdfstudio.app import create_app
    from pdfstudio.desktop import DesktopWindows
    from pdfstudio.window_transfer import create_transfer
    monkeypatch.setattr('subprocess.Popen', lambda *args, **kwargs: (_ for _ in ()).throw(AssertionError('Must not start another process')))
    native_windows = []
    def create(*args, **kwargs):
        window = FakeWindow()
        native_windows.append(window)
        return window
    manager = DesktopWindows(SimpleNamespace(settings={}, create_window=create))
    app = create_app(tmp_path, testing=True)
    workspace = app.extensions['workspace']
    server = make_server('127.0.0.1', 0, app, threaded=True)
    try:
        manager.add(app, f'http://127.0.0.1:{server.server_port}', server)
        with fitz.open() as pdf:
            pdf.new_page()
            doc = workspace.import_bytes(pdf.tobytes(), 'native.pdf')
        key = create_transfer(workspace, doc.id, {'page': 1})
        app.extensions['new_window'](key)
        assert len(native_windows) == 2
        second = manager.sessions[1]['app']
        assert second.extensions['workspace'] is not workspace
        assert second.extensions['workspace'].lock is workspace.lock
        manager.close(manager.sessions[0])
        assert not workspace.root.exists()
        client = second.test_client()
        headers = {'X-Studio-Token': second.config['STUDIO_TOKEN']}
        result = client.post('/api/launch', json={}, headers=headers)
        assert result.status_code == 200 and result.json['documents'][0]['name'] == 'native.pdf'
        assert second.extensions['workspace'].root.exists()
    finally:
        manager.close_all()
    assert not second.extensions['workspace'].root.exists()

def test_canceled_native_editor_quit_allows_later_close():
    desktop = host()
    desktop.window.destroy = lambda: False
    desktop.quit()
    assert not desktop.approved.is_set()
    assert desktop.closing() is False
    assert desktop.window.evaluated.wait(2)


def test_native_quit_error_clears_approval():
    import pytest

    desktop = host()

    def failed_destroy():
        raise RuntimeError("Renderer unavailable")

    desktop.window.destroy = failed_destroy
    with pytest.raises(RuntimeError, match="Renderer unavailable"):
        desktop.quit()
    assert not desktop.approved.is_set()

def test_last_window_uses_current_profile_before_parking_or_requesting_quit(tmp_path):
    import json
    from pdfstudio.preferences import Preferences

    preferences = Preferences(tmp_path)
    window = FakeWindow()
    window.events.last_window_close = Event()
    parked = []
    window.park_if_last = lambda: parked.append(True) or True
    view = SimpleNamespace(settings={}, create_window=lambda *_args, **_kwargs: window)
    preferences.path.write_text(json.dumps({"keepReadyInTray": False}))
    DesktopHost(SimpleNamespace(extensions={"preferences": preferences}), "http://127.0.0.1", view)
    assert hasattr(window.events.last_window_close, "callback")
    window.events.last_window_close.callback()
    assert window.evaluated.wait(2) and not parked and not window.destroyed
    preferences.path.write_text(json.dumps({"keepReadyInTray": True}))
    window.events.last_window_close.callback()
    assert parked == [True] and not window.destroyed
