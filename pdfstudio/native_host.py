"""Pipe adapter for the small Windows host; no Python/.NET bridge on startup."""
from __future__ import annotations

import json
import os
import sys
import atexit
import queue
import shutil
import subprocess
import tempfile
import threading
import uuid
from pathlib import Path
from types import SimpleNamespace

def app_root():
    return Path(getattr(sys, '_MEIPASS', Path(__file__).resolve().parent.parent))


class ParentTransport:
    """The native executable owns the window and starts this engine over pipes."""
    def __init__(self):
        self.pid = int(os.environ['PDFSTUDIO_NATIVE_PARENT'])
        self.stdin = sys.stdout
        self.stdout = sys.stdin
        # Keep application logs off the command pipe, including concurrent HTTP
        # and startup messages. The native parent relays stderr separately.
        sys.stdout = sys.stderr
        self.returncode = None

    def poll(self):
        return self.returncode

    def wait(self, timeout=None):
        # EOF is sent when the last native window closes; the engine must then
        # finish its own cleanup before the parent executable exits.
        return self.returncode

    def terminate(self):
        pass


class Event:
    def __init__(self):
        self.callbacks = []
        self.ready = threading.Event()

    def __iadd__(self, callback):
        self.callbacks.append(callback)
        return self

    def is_set(self):
        return self.ready.is_set()

    def fire(self):
        self.ready.set()
        for callback in tuple(self.callbacks):
            threading.Thread(target=callback, name='pdfstudio-native-event').start()


class NativeWindow:
    def __init__(self, runtime, title, url, **options):
        self.runtime = runtime
        self.id = uuid.uuid4().hex
        self.url = url
        self.options = options
        self.events = SimpleNamespace(**{name: Event() for name in ('closing', 'last_window_close', 'closed', 'loaded', 'shown', 'first_page', 'parked', 'suspended', 'resumed', 'resumed_frame', 'minimized', 'maximized', 'restored')})

    @property
    def native_pid(self):
        return self.runtime.process.pid

    def evaluate_js(self, script):
        return self.runtime.call(self.id, 'evaluate', script=script)

    def create_confirmation_dialog(self, title, message):
        return self.runtime.call(self.id, 'confirm', title=title, message=message, timeout=None)

    def choose_files(self):
        return self.runtime.call(self.id, 'choose-files', timeout=None)

    def choose_folder(self, folder):
        return self.runtime.call(self.id, 'choose-folder', folder=folder, timeout=None)

    def choose_save(self, name, folder):
        return self.runtime.call(self.id, 'choose-save', name=name, folder=folder, timeout=None)

    def destroy(self):
        return self.runtime.call(self.id, 'destroy', timeout=None)

    def show(self):
        return self.runtime.call(self.id, 'show')

    def close(self):
        return self.runtime.call(self.id, 'close')

    def park_if_last(self):
        return self.runtime.call(self.id, 'park-if-last')

    def request_exit(self):
        return self.runtime.call(self.id, 'request-exit')

    def restore(self):
        return self.runtime.call(self.id, 'restore')

    def is_cursor_outside(self):
        return self.runtime.call(self.id, 'outside')


class NativeRuntime:
    def __init__(self):
        self.settings = {}
        self.windows = {}
        self.process = None
        self.pending = {}
        self.lock = threading.Lock()
        self.ready = threading.Event()
        self.error = None
        self.prepared = threading.Event()
        self.preload_thread = None
        self.placeholder = None
        self.cache = None

    def preload(self):
        self.placeholder = NativeWindow(self, 'PDF Studio', '')
        if os.environ.get('PDFSTUDIO_NATIVE_WINDOW'):
            self.placeholder.id = os.environ['PDFSTUDIO_NATIVE_WINDOW']
        self.windows[self.placeholder.id] = self.placeholder
        def initialize():
            try:
                self._launch()
                self._create(self.placeholder)
            except Exception as error:
                self.error = str(error)
            finally:
                self.prepared.set()
        self.preload_thread = threading.Thread(target=initialize, name='pdfstudio-native-startup', daemon=True)
        self.preload_thread.start()
        atexit.register(self.abort)

    def create_window(self, title, url, **options):
        if self.preload_thread:
            if not self.prepared.wait(20) or self.error:
                raise RuntimeError(self.error or 'The native window did not initialize.')
        if self.placeholder:
            window, self.placeholder = self.placeholder, None
            window.url, window.options = url, options
            self.call(window.id, 'navigate', url=url)
            return window
        window = NativeWindow(self, title, url, **options)
        self.windows[window.id] = window
        if self.process:
            self._create(window)
        return window

    def _create(self, window):
        self.call(window.id, 'create', url=window.url,
                  width=window.options.get('width', 1280), height=window.options.get('height', 850),
                  icon=str(app_root() / 'web/dist/branding/pdfstudio.ico'))

    def call(self, window, action, timeout=20, **arguments):
        key = uuid.uuid4().hex
        response = queue.Queue(maxsize=1)
        with self.lock:
            if not self.process or self.process.poll() is not None:
                raise RuntimeError('The desktop window host is unavailable.')
            self.pending[key] = response
            try:
                self.process.stdin.write(json.dumps(dict(request=key, window=window, action=action, **arguments)) + '\n')
                self.process.stdin.flush()
            except (OSError, ValueError):
                self.pending.pop(key, None)
                raise
        try:
            result = response.get(timeout=timeout)
            if 'error' in result:
                raise RuntimeError(result['error'])
            return result.get('result')
        except queue.Empty:
            raise RuntimeError('The desktop window did not respond.') from None
        finally:
            with self.lock:
                self.pending.pop(key, None)

    def _listen(self):
        try:
            for line in self.process.stdout:
                message = json.loads(line.lstrip('\ufeff'))
                if os.environ.get('PDFSTUDIO_TRACE_STARTUP') and (message.get('ready') or message.get('name')):
                    print('Native host: ' + ('ready' if message.get('ready') else message['name']), flush=True)
                if message.get('ready'):
                    self.ready.set()
                elif message.get('request'):
                    with self.lock:
                        response = self.pending.get(message['request'])
                    if response:
                        response.put(message)
                elif message.get('name'):
                    window = self.windows.get(message.get('window'))
                    event = getattr(window.events, message['name'].replace('-', '_'), None) if window else None
                    if event:
                        event.fire()
                elif message.get('fatal') or message.get('error'):
                    self.error = message.get('fatal') or message['error']
                    print('Native window error: ' + self.error, file=sys.stderr, flush=True)
        except (OSError, ValueError) as error:
            self.error = str(error)
        finally:
            if isinstance(self.process, ParentTransport):
                self.process.returncode = 0
            self.ready.set()
            with self.lock:
                for response in self.pending.values():
                    if response.empty():
                        response.put({'error': self.error or 'The desktop window host closed.'})

    def _launch(self):
        if os.environ.get('PDFSTUDIO_NATIVE_PARENT'):
            self.process = ParentTransport()
            self.listener = threading.Thread(target=self._listen, name='pdfstudio-native-pipe', daemon=True)
            self.listener.start()
            if not self.ready.wait(20):
                raise RuntimeError('The native window did not connect to the engine.')
            return
        host = app_root() / 'vendor/native-host/PDFStudioHost.exe'
        self.cache = Path(tempfile.mkdtemp(prefix='pdfstudio-webview-'))
        self.process = subprocess.Popen([str(host), str(self.cache)], stdin=subprocess.PIPE,
                                        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                        text=True, encoding='utf-8', creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.listener = threading.Thread(target=self._listen, name='pdfstudio-native-pipe', daemon=True)
        self.listener.start()
        if not self.ready.wait(20) or self.process.poll() is not None:
            raise RuntimeError(self.error or 'The desktop window host could not start.')

    def abort(self):
        if isinstance(self.process, ParentTransport):
            return
        if self.process and self.process.poll() is None:
            try:
                self.process.stdin.close()
                self.process.wait(timeout=3)
            except (OSError, ValueError, subprocess.TimeoutExpired):
                self.process.terminate()

    def start(self, **_options):
        try:
            if not self.preload_thread:
                self._launch()
                for window in list(self.windows.values()):
                    self._create(window)
            if not isinstance(self.process, ParentTransport):
                self.process.wait()
            self.listener.join()
            if self.error:
                raise RuntimeError(self.error)
        finally:
            for window in list(self.windows.values()):
                if not window.events.closed.is_set():
                    window.events.closed.fire()
            self.abort()
            if self.cache:
                shutil.rmtree(self.cache, ignore_errors=True)
