import io
import time

import fitz
import pytest
from PIL import Image

from pdfstudio.app import create_app
from pdfstudio.storage import Workspace

FORMATS = [('PNG', 'png'), ('JPEG', 'jfif'), ('WEBP', 'webp'), ('AVIF', 'avif'),
           ('GIF', 'gif'), ('BMP', 'bmp'), ('TIFF', 'tiff'), ('ICO', 'ico'),
           ('JPEG2000', 'jp2'), ('TGA', 'tga'), ('PCX', 'pcx'), ('PPM', 'ppm'),
           ('QOI', 'qoi'), ('DDS', 'dds')]


def sample(format):
    out = io.BytesIO()
    Image.new('RGB', (32, 24), (25, 70, 130)).save(out, format=format)
    return out.getvalue()


@pytest.mark.parametrize('format,extension', FORMATS)
def test_image_document_asset_and_save(tmp_path, format, extension):
    raw = sample(format)
    workspace = Workspace(tmp_path)
    try:
        document = workspace.import_bytes(raw, 'picture.' + extension.upper())
        assert document.kind == 'image' and len(document.pages) == 1
        assert document.source_path.read_bytes() == raw
        with fitz.open(document.path) as pdf:
            assert pdf[0].get_pixmap().width > 0
        asset = workspace.add_asset(raw, 'picture.' + extension)
        with Image.open(workspace.assets[asset['id']]) as image:
            assert image.format == 'PNG'
        artifact = workspace.export_image(document_id=document.id)
        with Image.open(workspace.artifacts[artifact['id']][0]) as image:
            assert image.format == 'PNG' and image.width > 0
    finally:
        workspace.close()


def test_batch_routing_and_damaged_image(tmp_path):
    app = create_app(tmp_path, testing=True)
    client = app.test_client()
    headers = {'X-Studio-Token': app.config['STUDIO_TOKEN']}
    try:
        files = [(io.BytesIO(sample(fmt)), 'picture.' + ext) for fmt, ext in FORMATS]
        files += [(io.BytesIO(b'not an image'), 'broken.webp')]
        result = client.post('/api/import-jobs', headers=headers, data={'files': files})
        deadline = time.monotonic() + 60
        while True:
            state = client.get('/api/import-jobs/' + result.json['id'], headers=headers).json
            if state['done']:
                break
            assert time.monotonic() < deadline
            time.sleep(.02)
        assert len(state['documents']) == len(FORMATS)
        assert all(doc['kind'] == 'image' for doc in state['documents'])
        assert len(state['errors']) == 1 and 'image' in state['errors'][0]['error']
        assert '.webp' in client.get('/api/config', headers=headers).json['imageAccept']
    finally:
        app.extensions['imports'].close()
        app.extensions['workspace'].close()


def test_multipage_animation_orientation_and_limits(tmp_path, monkeypatch):
    workspace = Workspace(tmp_path)
    try:
        red, blue = Image.new('RGB', (20, 10), 'red'), Image.new('RGB', (20, 10), 'blue')
        for format, suffix, pages in [('TIFF', 'tif', 2), ('GIF', 'gif', 1), ('WEBP', 'webp', 1)]:
            out = io.BytesIO()
            red.save(out, format=format, save_all=True, append_images=[blue], duration=100)
            document = workspace.import_bytes(out.getvalue(), 'frames.' + suffix)
            assert len(document.pages) == pages
            assert bool(document.warnings) == (pages == 1)
        out = io.BytesIO()
        exif = Image.Exif(); exif[274] = 6
        red.save(out, format='JPEG', exif=exif)
        document = workspace.import_bytes(out.getvalue(), 'rotated.jpg')
        assert document.pages[0]['height'] > document.pages[0]['width']
        monkeypatch.setattr('pdfstudio.images.MAX_PIXELS', 100)
        with pytest.raises(ValueError, match='megapixels'):
            workspace.import_bytes(out.getvalue(), 'large.jpg')
        with pytest.raises(ValueError, match='HEIC'):
            workspace.import_bytes(b'unsupported', 'phone.heic')
    finally:
        workspace.close()
