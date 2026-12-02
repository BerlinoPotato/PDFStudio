import io
from unittest.mock import Mock

import fitz
import pytest
from PIL import Image

from pdfstudio.app import create_app
from pdfstudio.storage import Workspace
from pdfstudio.window_transfer import create_transfer, receive_transfer, transfer_path, launch_transfer


def document(workspace):
    with fitz.open() as pdf:
        pdf.new_page().insert_text((30, 50), 'Independent PDF')
        return workspace.import_bytes(pdf.tobytes(), 'original.pdf')


def test_transfer_survives_original_close_and_remaps_undo_assets(tmp_path):
    first, second = Workspace(tmp_path), Workspace(tmp_path)
    try:
        doc = document(first)
        image = io.BytesIO()
        Image.new('RGB', (10, 10), 'red').save(image, 'PNG')
        asset = first.add_asset(image.getvalue(), 'red.png')['id']
        obj = {'type': 'image', 'assetId': asset}
        state = {'history': {'past': [[obj]], 'present': [obj], 'future': [[obj]]},
                 'cards': [{'id': doc.id, 'pages': [1], 'rotations': {'1': 90}}], 'page': 1}
        key = create_transfer(first, doc.id, state)
        raw = doc.path.read_bytes()
        first.close()
        result = receive_transfer(second, key)
        imported = second.document(result['documents'][0]['id'])
        assert imported.path.read_bytes() == raw
        history = result['windowState']['history']
        replacement = history['present'][0]['assetId']
        assert replacement != asset and second.assets[replacement].exists()
        assert history['past'][0][0]['assetId'] == history['future'][0][0]['assetId'] == replacement
        assert state['history']['present'][0]['assetId'] == asset
        assert not transfer_path(second, key).exists()
    finally:
        first.close()
        second.close()


def test_transfer_launch_explicitly_bypasses_existing_window(tmp_path, monkeypatch):
    workspace = Workspace(tmp_path)
    launch = Mock()
    monkeypatch.setattr('pdfstudio.window_transfer.subprocess.Popen', launch)
    try:
        key = create_transfer(workspace, document(workspace).id, {})
        launch_transfer(workspace, key)
        command = launch.call_args.args[0]
        assert '--new-window' in command
        assert command[command.index('--window-transfer') + 1] == key
        launch.side_effect = OSError('Cannot launch')
        with pytest.raises(OSError):
            launch_transfer(workspace, key)
        assert not transfer_path(workspace, key).exists()
        with pytest.raises(ValueError):
            transfer_path(workspace, '../outside')
    finally:
        workspace.close()


def test_new_window_api_auth_drag_cancel_and_idempotent_receive(tmp_path, monkeypatch):
    app = create_app(tmp_path, testing=True)
    workspace = app.extensions['workspace']
    app.extensions.update(activate=lambda: None, drag_outside=lambda: False)
    launched = []
    monkeypatch.setattr('pdfstudio.window_transfer.launch_transfer', lambda _workspace, key: launched.append(key))
    client = app.test_client()
    headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
    try:
        doc = document(workspace)
        body = {'id': doc.id, 'state': {'page': 1}, 'drag': True}
        assert client.post('/api/windows/new', json=body).status_code == 403
        assert client.post('/api/windows/new', json=body, headers=headers).json == {'opened': False}
        assert not launched
        body['drag'] = False
        assert client.post('/api/windows/new', json=body, headers=headers).json == {'opened': True}
        assert len(workspace.documents) == 1
        app.extensions['window_transfer'] = launched[0]
        assert client.get('/api/config', headers=headers).json['launchPending']
        result = client.post('/api/launch', json={}, headers=headers).json
        assert result['windowState'] == {'page': 1}
        assert client.post('/api/launch', json={}, headers=headers).json == result
        assert len(workspace.documents) == 2
    finally:
        workspace.close()
