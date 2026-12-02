"""Independent window snapshots, kept outside the originating workspace."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import time
import uuid
import zipfile
from pathlib import Path


def transfer_path(workspace, key):
    if not isinstance(key, str) or not re.fullmatch(r'[0-9a-f]{32}', key):
        raise ValueError('Invalid window transfer.')
    return workspace.data_dir / 'window-transfers' / (key + '.zip')


def create_transfer(workspace, document_id, state):
    doc = workspace.document(document_id)
    if not isinstance(state, dict):
        raise ValueError('Invalid document state.')
    # JSON also provides an independent copy of the editor's undo/redo state.
    state = json.loads(json.dumps(state))
    asset_ids = set()
    def visit(value):
        if isinstance(value, dict):
            if value.get('assetId'):
                asset_ids.add(value['assetId'])
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(state)
    for key in asset_ids:
        if key not in workspace.assets:
            raise ValueError('An image used by this document is no longer available.')
    key = uuid.uuid4().hex
    path = transfer_path(workspace, key)
    path.parent.mkdir(parents=True, exist_ok=True)
    # Recover abandoned transfers after a crash; never touch active recent ones.
    for old in path.parent.glob('*.zip'):
        if re.fullmatch(r'[0-9a-f]{32}\.zip', old.name) and old.stat().st_mtime < time.time() - 86400:
            old.unlink(missing_ok=True)
    try:
        with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_STORED) as archive:
            from .read_comments import export_comments
            archive.writestr('document.pdf', export_comments(workspace, document_id))
            assets = {}
            for index, asset_id in enumerate(sorted(asset_ids)):
                name = f'assets/{index}.png'
                archive.write(workspace.assets[asset_id], name)
                assets[asset_id] = name
            archive.writestr('state.json', json.dumps({'name': doc.name, 'state': state, 'assets': assets}))
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return key


def launch_transfer(workspace, key):
    command = [sys.executable]
    if getattr(sys, 'frozen', False) and Path(sys.executable).with_name('PDFStudio.exe').is_file():
        command = [str(Path(sys.executable).with_name('PDFStudio.exe'))]
    if not getattr(sys, 'frozen', False):
        command.append(str(Path(__file__).resolve().parent.parent / 'run.py'))
    command += ['--new-window', '--window-transfer', key, '--data-dir', str(workspace.data_dir)]
    try:
        return subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except OSError:
        transfer_path(workspace, key).unlink(missing_ok=True)
        raise


def receive_transfer(workspace, key):
    path = transfer_path(workspace, key)
    with workspace.lock, zipfile.ZipFile(path) as archive:
        if sum(info.file_size for info in archive.infolist()) > 512 * 1024 * 1024:
            raise ValueError('This window transfer exceeds 512 MB.')
        info = json.loads(archive.read('state.json'))
        state = info['state']
        replacements = {}
        for old_id, name in info['assets'].items():
            replacements[old_id] = workspace.add_asset(archive.read(name), 'transferred-image.png')['id']
        def remap(value):
            if isinstance(value, dict):
                if value.get('assetId') in replacements:
                    value['assetId'] = replacements[value['assetId']]
                for child in value.values():
                    remap(child)
            elif isinstance(value, list):
                for child in value:
                    remap(child)
        remap(state)
        doc = workspace.import_bytes(archive.read('document.pdf'), Path(info['name']).stem + '.pdf')
    path.unlink(missing_ok=True)
    return {'documents': [doc.public()], 'errors': [], 'windowState': state}
