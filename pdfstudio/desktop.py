"""Dedicated Windows host for the existing, local PDF Studio interface."""
from __future__ import annotations

import threading
import webbrowser

from .storage import app_root


class DesktopHost:
    def __init__(self, app, url, webview):
        self.app, self.webview = app, webview
        self.approved = threading.Event()
        self.close_pending = threading.Lock()
        self.minimized = False
        webview.settings["ALLOW_DOWNLOADS"] = True
        webview.settings["ALLOW_FILE_URLS"] = False
        self.window = webview.create_window(
            "PDF Studio", url, width=1280, height=850, min_size=(900, 600),
            text_select=True, zoomable=True, background_color="#eef1f5",
        )
        self.window.events.closing += self.closing
        if self.window.events.closing.is_set():
            self.closing()
        if hasattr(self.window.events, 'last_window_close'):
            self.window.events.last_window_close += self.last_window_close
            if self.window.events.last_window_close.is_set():
                self.last_window_close()
        if hasattr(self.window.events, 'minimized'):
            self.window.events.minimized += lambda: setattr(self, 'minimized', True)
            self.window.events.restored += lambda: setattr(self, 'minimized', False)
            self.window.events.maximized += lambda: setattr(self, 'minimized', False)

    def drag_outside(self):
        if hasattr(self.window, 'is_cursor_outside'):
            return self.window.is_cursor_outside()
        # Physical screen coordinates avoid browser zoom / mixed-DPI ambiguity.
        import ctypes
        from ctypes import wintypes
        point, rect = wintypes.POINT(), wintypes.RECT()
        user32 = ctypes.WinDLL('user32', use_last_error=True)
        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
        handle = self.window.native.Handle.ToInt64()
        if not user32.GetCursorPos(ctypes.byref(point)) or not user32.GetWindowRect(handle, ctypes.byref(rect)):
            return False
        return not (rect.left <= point.x < rect.right and rect.top <= point.y < rect.bottom)

    def activate(self):
        try:
            if self.minimized:
                self.window.restore()
            self.window.show()
            self.window.evaluate_js("window.dispatchEvent(new Event('pdfstudio:open-files'))")
        except Exception:
            # The queued paths remain available to the interface's next poll.
            pass

    def last_window_close(self):
        preferences = self.app.extensions['preferences'].read()
        if preferences['keepReadyInTray']:
            self.window.park_if_last()
        else:
            self.closing()

    def closing(self):
        if self.approved.is_set():
            return True
        # The native closing event runs on the UI thread. Evaluate JavaScript
        # from a worker after cancelling this attempt, so neither loop blocks.
        if self.close_pending.acquire(blocking=False):
            threading.Thread(target=self.request_close, daemon=True).start()
        return False

    def request_close(self):
        try:
            preferences = getattr(self.app, "extensions", {}).get("preferences")
            handled = self.window.evaluate_js(
                "Boolean(window.__pdfStudioReady && "
                "window.dispatchEvent(new Event('pdfstudio:close-request')))"
            )
            if handled:
                return
            if (preferences and not preferences.read()["confirmQuit"]) or self.window.create_confirmation_dialog(
                "Quit PDF Studio",
                "Save any results you want to keep before quitting. "
                "Temporary documents and unsaved edits will be cleared. Quit PDF Studio?",
            ):
                self.quit()
        except Exception:
            # A renderer failure must still allow an explicit, confirmed exit.
            if self.window.create_confirmation_dialog(
                "Quit PDF Studio", "The interface is unavailable. Quit and clear this temporary session?"
            ):
                self.quit()
        finally:
            self.close_pending.release()

    def quit(self):
        self.approved.set()
        try:
            if self.window.destroy() is False:
                self.approved.clear()
        except Exception:
            self.approved.clear()
            raise

    def start(self):
        self.webview.start(
            gui="edgechromium", private_mode=True,
            icon=str(app_root() / "web/dist/branding/pdfstudio.ico"),
        )


class DesktopWindows:
    """Share the loaded GUI runtime, with a separate server/workspace per window."""
    def __init__(self, webview):
        self.webview = webview
        self.sessions = []
        self.lock = threading.Lock()

    def add(self, app, url, server):
        from .instance import publish_session
        from urllib.parse import urlsplit
        holder = {}
        app.extensions['activate'] = lambda: holder['host'].activate()
        app.extensions['new_window'] = lambda key: self.open_transfer(app.extensions['workspace'].data_dir, key)
        worker = threading.Thread(target=server.serve_forever, name='pdfstudio-window-server')
        worker.start()
        try:
            host = DesktopHost(app, url, self.webview)
        except Exception:
            server.shutdown()
            worker.join()
            server.server_close()
            raise
        holder['host'] = host
        app.extensions['drag_outside'] = host.drag_outside
        app.extensions['shutdown'] = host.quit
        app.extensions['choose_files'] = (host.window.choose_files if hasattr(host.window, 'choose_files')
                                          else lambda: host.window.create_file_dialog(self.webview.OPEN_DIALOG, allow_multiple=True))
        if hasattr(host.window, 'choose_folder'):
            app.extensions['choose_folder'] = host.window.choose_folder
        if hasattr(host.window, 'choose_save'):
            app.extensions['choose_save'] = host.window.choose_save
        session = dict(app=app, host=host, server=server, worker=worker, closed=False, finished=threading.Event())
        with self.lock:
            self.sessions.append(session)
        def publish():
            publish_session(urlsplit(url).port, app.config['STUDIO_TOKEN'], app.extensions['workspace'].data_dir, pid=getattr(host.window, 'native_pid', None))
        host.window.events.loaded += publish
        if host.window.events.loaded.is_set():
            publish()
        host.window.events.closed += lambda: threading.Thread(target=self.close, args=(session,), name='pdfstudio-window-cleanup').start()
        return host

    def open_transfer(self, data_dir, key):
        from werkzeug.serving import make_server
        from .app import create_app
        app = create_app(data_dir)
        app.extensions['window_transfer'] = key
        server = make_server('127.0.0.1', 0, app, threaded=True)
        server.daemon_threads = False
        try:
            return self.add(app, f'http://127.0.0.1:{server.server_port}', server)
        except Exception:
            app.extensions['workspace'].close()
            raise

    def close(self, session):
        from .instance import clear_session
        with self.lock:
            already_closing = session['closed']
            session['closed'] = True
        if already_closing:
            session['finished'].wait()
            return
        app = session['app']
        try:
            clear_session(app.config['STUDIO_TOKEN'], app.extensions['workspace'].data_dir)
            session['server'].shutdown()
            session['worker'].join()
            session['server'].server_close()
            if app.extensions.get('launch_worker'):
                app.extensions['launch_worker'].join()
            app.extensions['imports'].close()
            app.extensions['sources'].close()
            app.extensions['workspace'].close()
        finally:
            session['finished'].set()

    def close_all(self):
        with self.lock:
            sessions = list(self.sessions)
        for session in sessions:
            self.close(session)


def run_desktop(app, url, server):
    if app.extensions.get('native_runtime'):
        webview = app.extensions['native_runtime']
    elif (app_root() / 'vendor/native-host/PDFStudioHost.exe').is_file():
        from .native_host import NativeRuntime
        webview = NativeRuntime()
    else:
        import webview
    windows = DesktopWindows(webview)
    host = windows.add(app, url, server)
    try:
        host.start()
    except Exception:
        app.extensions['shutdown'] = server.shutdown
        webbrowser.open(url)
        windows.sessions[0]['worker'].join()
    finally:
        windows.close_all()
