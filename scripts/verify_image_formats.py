"""Exercise the frozen app's image codecs, batch imports, assets and PNG export."""
import argparse
import http.cookiejar
import io
import json
import time
import uuid
from urllib.request import build_opener, HTTPCookieProcessor, Request

from PIL import Image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    args = parser.parse_args()
    base = args.url.rstrip('/')
    client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    token = ''

    def request(path, data=None, content_type=None):
        headers = {'X-Studio-Token': token} if token else {}
        if content_type:
            headers['Content-Type'] = content_type
        with client.open(Request(base + path, data=data, headers=headers), timeout=120) as response:
            raw = response.read()
            return json.loads(raw) if response.headers.get_content_type() == 'application/json' else raw

    def upload(path, files, field='files'):
        boundary = uuid.uuid4().hex
        data = b''
        for name, raw in files:
            data += (f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{name}"\r\n'
                     'Content-Type: application/octet-stream\r\n\r\n').encode() + raw + b'\r\n'
        return request(path, data + f'--{boundary}--\r\n'.encode(), 'multipart/form-data; boundary=' + boundary)

    request('/')
    config = request('/api/config')
    token = config['token']
    samples = []
    for format, ext in [('PNG','png'), ('JPEG','jpg'), ('WEBP','webp'), ('AVIF','avif'),
                        ('GIF','gif'), ('BMP','bmp'), ('TIFF','tiff'), ('ICO','ico'),
                        ('JPEG2000','jp2'), ('TGA','tga'), ('PCX','pcx'), ('PPM','ppm'),
                        ('QOI','qoi'), ('DDS','dds')]:
        assert '.' + ext in config['imageAccept']
        raw = io.BytesIO()
        Image.new('RGB', (32, 24), (25, 70, 130)).save(raw, format=format)
        samples.append(('sample.' + ext, raw.getvalue()))
    job = upload('/api/import-jobs', samples)
    deadline = time.monotonic() + 120
    while True:
        state = request('/api/import-jobs/' + job['id'])
        if state['done']:
            break
        assert time.monotonic() < deadline
        time.sleep(.1)
    assert not state['errors'], state['errors']
    assert len(state['documents']) == len(samples)
    for doc in state['documents']:
        assert doc['kind'] == 'image' and len(doc['pages']) == 1
        artifact = request('/api/export/image', json.dumps({'id': doc['id']}).encode(), 'application/json')
        raw = request(artifact['url'])
        with Image.open(io.BytesIO(raw)) as image:
            assert image.format == 'PNG'
            image.load()
    for sample in samples:
        asset = upload('/api/assets', [sample], 'file')
        with Image.open(io.BytesIO(request(asset['url']))) as image:
            assert image.format == 'PNG'
            image.load()
    print('PASS: 14 frozen image codecs, batch imports, editor assets, and PNG exports', flush=True)


if __name__ == '__main__':
    main()
