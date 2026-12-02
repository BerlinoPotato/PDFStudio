import io
import math
import fitz
import pytest
from pdfstudio.app import create_app


@pytest.fixture
def studio(tmp_path):
    app = create_app(tmp_path / 'settings', testing=True)
    workspace = app.extensions['workspace']
    source = tmp_path / 'source.pdf'
    with fitz.open() as pdf:
        p = pdf.new_page(width=500, height=700)
        p.insert_text((50, 70), 'Read comments across words and lines')
        p.add_text_annot((350, 200), 'Unrelated original note')
        p.set_cropbox(fitz.Rect(10, 20, 490, 680))
        p.set_rotation(90)
        pdf.new_page().insert_text((40, 60), 'Second page')
        pdf.save(source)
    raw = source.read_bytes()
    doc = workspace.import_pdf(source, source.name, reference=True)
    yield app, workspace, app.test_client(), {'X-Studio-Token': app.config['STUDIO_TOKEN']}, doc, source, raw
    workspace.close()


def note(id='n1', page=1):
    return dict(id=id, page=page, kind='text', quote='selected words', text='Question: check this', rects=[dict(x=.1, y=.2, w=.3, h=.04), dict(x=.1, y=.25, w=.2, h=.04)])


def test_comment_roundtrip_and_clean_reader_preserve_source(studio):
    app, ws, client, headers, doc, source, raw = studio
    url = f'/api/documents/{doc.id}/comments'
    assert client.get(url, headers=headers).json == {'notes': [], 'canUndo': False, 'canRedo': False}
    expected = [note(), dict(note('n2', 2), kind='area', quote='', rects=[dict(x=.2, y=.3, w=.4, h=.02)])]
    assert client.put(url, headers=headers, json={'notes': expected}).status_code == 200
    assert client.get(url, headers=headers).json['notes'] == expected
    result = client.post('/api/export/original', headers=headers, json={'id': doc.id})
    assert result.status_code == 200
    saved = ws.artifacts[result.json['id']][0].read_bytes()
    with fitz.open(stream=saved, filetype='pdf') as pdf:
        assert len(list(pdf[0].annots())) == 2
        assert 'Read comments' in pdf[0].get_text()
        assert [a.info['content'] for a in pdf[0].annots()][0] == 'Unrelated original note'
    reopened = ws.import_bytes(saved, 'annotated.pdf')
    actual = client.get(f'/api/documents/{reopened.id}/comments', headers=headers).json['notes']
    assert len(actual) == 2
    for a, b in zip(actual, expected):
        assert {k:v for k,v in a.items() if k != 'rects'} == {k:v for k,v in b.items() if k != 'rects'}
        for r1, r2 in zip(a['rects'], b['rects']):
            for k in r1:
                assert r1[k] == pytest.approx(r2[k], abs=.00001)
    clean = client.get(f'/api/documents/{reopened.id}/read-file', headers=headers)
    assert clean.status_code == 200
    with fitz.open(stream=clean.data, filetype='pdf') as pdf:
        assert len(list(pdf[0].annots())) == 1
        assert pdf[0].first_annot.info['content'] == 'Unrelated original note'
        assert list(pdf[1].annots()) == []
    assert source.read_bytes() == raw
    # Repeated exports replace only owned comments, never duplicate them.
    again = client.post('/api/export/original', headers=headers, json={'id': reopened.id}).json
    with fitz.open(ws.artifacts[again['id']][0]) as pdf:
        assert len(list(pdf[0].annots())) == 2
    assert doc.path == source  # No lazy working copy was needed just to comment.


@pytest.mark.parametrize('change', [dict(page=0), dict(page=3), dict(text=''), dict(kind='bad'), dict(kind=[]), dict(kind={}), dict(rects=[dict(x=-1,y=0,w=.2,h=.1)]), dict(rects=[dict(x=.9,y=0,w=.2,h=.1)]), dict(rects=[]), dict(id='../bad'), dict(text='x'*10001)])
def test_invalid_comments_are_atomic(studio, change):
    _, ws, client, headers, doc, source, raw = studio
    url = f'/api/documents/{doc.id}/comments'
    assert client.put(url, headers=headers, json={'notes':[note()]}).status_code == 200
    assert client.put(url, headers=headers, json={'notes':[dict(note(), **change)]}).status_code == 400
    assert client.get(url, headers=headers).json['notes'] == [note()]
    assert source.read_bytes() == raw


def test_comment_access_is_session_scoped_and_csrf_protected(studio, tmp_path):
    _, ws, client, headers, doc, _, _ = studio
    url = f'/api/documents/{doc.id}/comments'
    assert client.put(url, json={'notes':[note()]}).status_code == 403
    other = create_app(tmp_path / 'other', testing=True)
    try:
        c = other.test_client()
        h = {'X-Studio-Token': other.config['STUDIO_TOKEN']}
        assert c.get(url, headers=h).status_code == 400
    finally:
        other.extensions['workspace'].close()


def test_remove_comment_does_not_restore_it_from_original(studio):
    _, ws, client, headers, doc, _, _ = studio
    url = f'/api/documents/{doc.id}/comments'
    client.put(url, headers=headers, json={'notes':[note()]})
    result = client.post('/api/export/original', headers=headers, json={'id':doc.id}).json
    reopened = ws.import_bytes(ws.artifacts[result['id']][0].read_bytes(), 'notes.pdf')
    assert client.put(f'/api/documents/{reopened.id}/comments', headers=headers, json={'notes':[]}).status_code == 200
    result = client.post('/api/export/original', headers=headers, json={'id':reopened.id}).json
    with fitz.open(ws.artifacts[result['id']][0]) as pdf:
        assert len(list(pdf[0].annots())) == 1


def test_source_reflow_is_blocked_until_commented_copy_is_kept(studio, monkeypatch):
    from pdfstudio.source_formats import read_source
    _, ws, client, headers, doc, _, raw = studio
    doc.source = read_source(b'Original text', 'notes.txt')
    client.put(f'/api/documents/{doc.id}/comments', headers=headers, json={'notes':[note()]})
    monkeypatch.setattr('pdfstudio.source_jobs.render_pdf', lambda *a, **k: raw)
    response = client.post(f'/api/documents/{doc.id}/prepare', headers=headers, json={})
    client.application.extensions['sources'].close()
    assert response.status_code == 400
    assert 'comment' in response.json['error'].lower()


def test_source_commit_cannot_replace_layout_under_new_comments(studio):
    from pdfstudio.source_formats import read_source
    _, ws, client, headers, doc, _, raw = studio
    jobs = client.application.extensions['sources']
    doc.source = read_source(b'Original text', 'notes.txt')
    path = ws.root / 'prepared.pdf'
    path.write_bytes(raw)
    jobs.jobs['prepared'] = {'_result': (doc.id, doc.revision, path, doc.pages, doc.source, 'new')}
    previous = doc.path
    client.put(f'/api/documents/{doc.id}/comments', headers=headers, json={'notes':[note()]})
    response = client.post('/api/source-jobs/prepared/commit', headers=headers, json={})
    assert response.status_code == 400
    assert doc.path != path
    assert doc.path.read_bytes() == previous.read_bytes()
    assert client.get(f'/api/documents/{doc.id}/comments', headers=headers).json['notes'] == [note()]


def test_independent_window_carries_comments_without_sharing_drafts(studio, tmp_path):
    from pdfstudio.window_transfer import create_transfer, receive_transfer
    from pdfstudio.storage import Workspace
    from pdfstudio.read_comments import get_comments, set_comments
    _, ws, _, _, doc, _, _ = studio
    set_comments(ws, doc.id, [note()])
    transfer = create_transfer(ws, doc.id, {})
    other = Workspace(ws.data_dir)
    try:
        received = receive_transfer(other, transfer)['documents'][0]
        assert get_comments(other, received['id'])[0]['text'] == note()['text']
        set_comments(other, received['id'], [dict(note(), text='Independent change')])
        assert get_comments(ws, doc.id)[0]['text'] == note()['text']
    finally:
        other.close()


def test_unsaved_comments_participate_in_close_protection(studio):
    _, ws, client, headers, doc, _, _ = studio
    assert doc.public().get('readCommentsDirty', False) is False
    url = f'/api/documents/{doc.id}/comments'
    client.put(url, headers=headers, json={'notes':[note()]})
    assert doc.public().get('readCommentsDirty') is True
    config = client.get('/api/config', headers=headers).json
    assert config['documents'][0]['readCommentsDirty'] is True


def test_highlight_colors_roundtrip_as_native_annotations(studio):
    _, ws, client, headers, doc, source, raw = studio
    expected = dict(note(), color='#72cf9b')
    url = f'/api/documents/{doc.id}/comments'
    assert client.put(url, headers=headers, json={'notes':[expected]}).json['notes'] == [expected]
    artifact = client.post('/api/export/original', headers=headers, json={'id':doc.id}).json
    data = ws.artifacts[artifact['id']][0].read_bytes()
    with fitz.open(stream=data, filetype='pdf') as pdf:
        annotation = list(pdf[0].annots())[-1]
        assert annotation.colors['stroke'] == pytest.approx((114/255,207/255,155/255), abs=.0001)
    reopened = ws.import_bytes(data, 'colored.pdf')
    notes = client.get(f'/api/documents/{reopened.id}/comments', headers=headers).json['notes']
    assert notes[0]['color'] == '#72cf9b'
    assert source.read_bytes() == raw


@pytest.mark.parametrize('color',['red', '#xyzxyz', '#1234', 123, [], None])
def test_bad_colors_do_not_replace_comments_or_history(studio, color):
    _, _, client, headers, doc, _, _ = studio
    url = f'/api/documents/{doc.id}/comments'
    client.put(url, headers=headers, json={'notes':[note()]})
    assert client.put(url, headers=headers, json={'notes':[dict(note(), color=color)]}).status_code == 400
    assert client.get(url, headers=headers).json['notes'] == [note()]
    assert client.post(url+'/undo', headers=headers, json={}).json['notes'] == []


def test_comment_history_survives_reload_and_is_document_scoped(studio):
    _, ws, client, headers, doc, _, raw = studio
    other = ws.import_bytes(raw, 'other.pdf')
    url = f'/api/documents/{doc.id}/comments'
    original = [note()]
    edited = [dict(note(), text='Edited', color='#aabbcc')]
    assert client.put(url, headers=headers, json={'notes':original}).status_code == 200
    assert client.put(url, headers=headers, json={'notes':edited}).status_code == 200
    assert client.put(url, headers=headers, json={'notes':[]}).status_code == 200
    assert client.get(url, headers=headers).json['canUndo'] is True
    assert client.post(url+'/undo', headers=headers, json={}).json['notes'] == edited
    assert client.post(url+'/undo', headers=headers, json={}).json['notes'] == original
    assert client.post(url+'/redo', headers=headers, json={}).json['notes'] == edited
    assert client.post(url+'/redo', headers=headers, json={}).json['notes'] == []
    assert client.post(url+'/undo', headers={}).status_code == 403
    other_state = client.get(f'/api/documents/{other.id}/comments', headers=headers).json
    assert other_state['notes'] == [] and not other_state['canUndo']
    assert client.post(url+'/undo', headers=headers, json={}).status_code == 200
    client.put(url, headers=headers, json={'notes':[dict(note(), text='Branch')]})
    assert client.get(url, headers=headers).json['canRedo'] is False


def test_source_reflow_clears_history_of_removed_comment_positions(studio):
    from pdfstudio.source_formats import read_source
    _, ws, client, headers, doc, _, raw = studio
    jobs = client.application.extensions['sources']
    doc.source = read_source(b'New layout', 'notes.txt')
    url = f'/api/documents/{doc.id}/comments'
    client.put(url, headers=headers, json={'notes':[note()]})
    client.put(url, headers=headers, json={'notes':[]})
    assert client.get(url, headers=headers).json['canUndo']
    path = ws.root / 'new-layout.pdf'
    path.write_bytes(raw)
    jobs.jobs['new-layout'] = {'_result':(doc.id,doc.revision,path,doc.pages,doc.source,'new-layout')}
    assert client.post('/api/source-jobs/new-layout/commit', headers=headers, json={}).status_code == 200
    assert client.get(url, headers=headers).json['canUndo'] is False
    assert client.post(url+'/undo', headers=headers, json={}).status_code == 400

def test_comment_image_roundtrip(studio):
    import base64
    from PIL import Image
    _, ws, client, headers, doc, source, raw = studio
    image = io.BytesIO()
    Image.new('RGB', (16, 8), 'blue').save(image, 'JPEG')
    payload = base64.b64encode(image.getvalue()).decode()
    url = f'/api/documents/{doc.id}/comments'
    saved = client.put(url, headers=headers, json={'notes': [dict(note(), image=payload)]})
    assert saved.json['notes'][0]['images'] == [payload]
    result = client.post('/api/export/original', headers=headers, json={'id': doc.id})
    reopened = ws.import_bytes(ws.artifacts[result.json['id']][0].read_bytes(), 'image-comment.pdf')
    assert client.get(f'/api/documents/{reopened.id}/comments', headers=headers).json['notes'][0]['images'] == [payload]
    images = []
    for color in ('black', 'white', 'red', 'green', 'blue'):
        buffer = io.BytesIO()
        Image.new('RGB', (16, 8), color).save(buffer, 'JPEG')
        images.append(base64.b64encode(buffer.getvalue()).decode())
    assert client.put(url, headers=headers, json={'notes': [dict(note(), images=images)]}).status_code == 200
    result = client.post('/api/export/original', headers=headers, json={'id': doc.id})
    reopened = ws.import_bytes(ws.artifacts[result.json['id']][0].read_bytes(), 'five-images.pdf')
    assert client.get(f'/api/documents/{reopened.id}/comments', headers=headers).json['notes'][0]['images'] == images
    assert client.put(url, headers=headers, json={'notes': [dict(note(), images=images + [payload])]}).status_code == 400
    assert client.get(url, headers=headers).json['notes'][0]['images'] == images
    assert client.put(url, headers=headers, json={'notes': [dict(note(), image='invalid')]}).status_code == 400
    assert source.read_bytes() == raw
