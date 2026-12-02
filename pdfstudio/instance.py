"""Lightweight, authenticated handoff to this user's running desktop session.

Keep this module free of PDF/GUI imports: a second Explorer launch exits before
loading either stack. Session records live in the same per-user data directory.
"""
import json
import hashlib
import os
from pathlib import Path
import uuid
import time
from urllib.request import Request, build_opener, ProxyHandler


def session_path(data_dir=None):
    root = Path(data_dir) if data_dir else Path(os.environ.get('LOCALAPPDATA', Path.home() / '.local/share')) / 'PDFStudio'
    return root / 'desktop-session.json'


def forward_files(files, data_dir=None):
    try:
        record = json.loads(session_path(data_dir).read_text(encoding='utf-8'))
        port, token = record['port'], record['token']
        if not isinstance(port, int) or not 0 < port < 65536 or not isinstance(token, str):
            return False
        # Only loopback, never a proxy or an address read from the record.
        request = Request(f'http://127.0.0.1:{port}/api/open-files',
                          data=json.dumps({'files': files, 'requestId': uuid.uuid4().hex}).encode(),
                          headers={'Content-Type': 'application/json', 'X-Studio-Token': token})
        client = build_opener(ProxyHandler({}))
        if os.name == 'nt':
            import ctypes
            from ctypes import wintypes
            allow = ctypes.WinDLL('user32').AllowSetForegroundWindow
            allow.argtypes = [wintypes.DWORD]
            allow.restype = wintypes.BOOL
            allow(int(record.get('pid', 0)))
        with client.open(request, timeout=2) as response:
            return json.load(response).get('accepted') is True
    except (OSError, ValueError, KeyError, TypeError):
        return False


def _replace_record(temporary, path):
    # Windows scanners can briefly hold the previous record without delete sharing.
    for attempt in range(6):
        try:
            os.replace(temporary, path)
            return
        except PermissionError:
            if attempt == 5:
                raise
            time.sleep(.025 * (attempt + 1))


def publish_session(port, token, data_dir=None, *, pid=None):
    path = session_path(data_dir)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name('desktop-session-' + uuid.uuid4().hex + '.tmp')
    payload = json.dumps({'port': port, 'token': token, 'pid': pid or os.getpid()})
    temporary.write_text(payload, encoding='utf-8')
    _replace_record(temporary, path)
    sessions = path.parent / 'desktop-sessions'
    sessions.mkdir(exist_ok=True)
    record = sessions / (hashlib.sha256(token.encode()).hexdigest() + '.json')
    record.write_text(payload, encoding='utf-8')


def clear_session(token, data_dir=None):
    path = session_path(data_dir)
    try:
        sessions = path.parent / 'desktop-sessions'
        record = sessions / (hashlib.sha256(token.encode()).hexdigest() + '.json')
        record.unlink(missing_ok=True)
        if json.loads(path.read_text(encoding='utf-8')).get('token') == token:
            remaining = sorted(sessions.glob('*.json'), key=lambda item: item.stat().st_mtime, reverse=True)
            if remaining:
                temporary = path.with_name('desktop-session-' + uuid.uuid4().hex + '.tmp')
                temporary.write_bytes(remaining[0].read_bytes())
                _replace_record(temporary, path)
            else:
                path.unlink(missing_ok=True)
    except (OSError, ValueError):
        pass
