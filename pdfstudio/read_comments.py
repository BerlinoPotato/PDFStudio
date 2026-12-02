"""Editable Read annotations; source PDFs are never modified."""
from __future__ import annotations
import base64
import binascii
import copy
import io
import json
import math
import re
from PIL import Image
from . import pdf_backend as fitz

SUBJECT = 'PDFStudio.Read.v1:'
IMAGE_KEYS = ('PDFStudioCommentImage', *(f'PDFStudioCommentImage{i}' for i in range(2, 6)))
MAX_IMAGE_BYTES = 256 * 1024


def validate_image(value):
    if not isinstance(value, str) or len(value) > 4 * ((MAX_IMAGE_BYTES + 2) // 3):
        raise ValueError('Comment images must be at most 256 KB after resizing.')
    try:
        raw = base64.b64decode(value, validate=True)
        if len(raw) > MAX_IMAGE_BYTES:
            raise ValueError
        with Image.open(io.BytesIO(raw), formats=['JPEG']) as image:
            if max(image.size) > 1200:
                raise ValueError
            image.load()
        return raw
    except (binascii.Error, OSError, ValueError, Image.DecompressionBombError) as error:
        raise ValueError('Attach a valid JPEG image of at most 1200 pixels and 256 KB.') from error



def validate(notes, count):
    if not isinstance(notes, list) or len(notes) > 2000:
        raise ValueError('Use at most 2,000 comments per document.')
    result, ids, total, image_bytes = [], set(), 0, 0
    for note in notes:
        if not isinstance(note, dict):
            raise ValueError('Invalid comment.')
        id, page = note.get('id'), note.get('page')
        text, quote, kind = note.get('text'), note.get('quote', ''), note.get('kind')
        if not isinstance(id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,80}', id) or id in ids:
            raise ValueError('Invalid or duplicate comment identifier.')
        if type(page) is not int or not 1 <= page <= count:
            raise ValueError('Comment page is outside the document.')
        if not isinstance(kind, str) or kind not in {'text', 'area'} or not isinstance(text, str) or not text.strip() or len(text) > 10000 or not isinstance(quote, str) or len(quote) > 20000:
            raise ValueError('Enter a comment of at most 10,000 characters.')
        color = note.get('color')
        if 'color' in note and (not isinstance(color, str) or not re.fullmatch(r'#[0-9a-fA-F]{6}', color)):
            raise ValueError('Choose a highlight color in #RRGGBB format.')
        rects = note.get('rects')
        if not isinstance(rects, list) or not 1 <= len(rects) <= 500:
            raise ValueError('Select text or a horizontal area for the comment.')
        boxes = []
        for rect in rects:
            if not isinstance(rect, dict) or not all(type(rect.get(k)) in (float, int) and math.isfinite(rect[k]) for k in ('x','y','w','h')):
                raise ValueError('Invalid highlight coordinates.')
            x,y,w,h = (rect[k] for k in ('x','y','w','h'))
            if x < 0 or y < 0 or w <= 0 or h <= 0 or x+w > 1.00001 or y+h > 1.00001:
                raise ValueError('Keep highlights inside the page.')
            boxes.append(dict(x=x,y=y,w=w,h=h))
        total += len(boxes)
        if total > 20000:
            raise ValueError('This document has too many highlight segments.')
        ids.add(id)
        clean = dict(id=id,page=page,kind=kind,quote=quote,text=text,rects=boxes)
        if color:
            clean['color'] = color.lower()
        images = note.get('images', [note['image']] if 'image' in note else [])
        if not isinstance(images, list) or len(images) > len(IMAGE_KEYS):
            raise ValueError('Attach at most five pictures per comment.')
        for image in images:
            image_bytes += len(validate_image(image))
            if image_bytes > 16 * 1024 * 1024:
                raise ValueError('Comment images exceed the 16 MB per document limit.')
        if images:
            clean['images'] = images.copy()
        result.append(clean)
    return result


def owned(annotation):
    return annotation.info.get('subject', '').startswith(SUBJECT)


def get_comments(workspace, key):
    doc = workspace.document(key, working=False)
    if doc.read_comments is None:
        notes = []
        with fitz.open(doc.path) as pdf:
            for index, page in enumerate(pdf):
                for annotation in page.annots() or []:
                    if not owned(annotation):
                        continue
                    try:
                        data = json.loads(annotation.info['subject'][len(SUBJECT):])
                        if annotation.type[0] != fitz.PDF_ANNOT_HIGHLIGHT:
                            raise ValueError('Unsupported saved comment annotation.')
                        vertices = annotation.vertices or []
                        rects = []
                        for offset in range(0, len(vertices), 4):
                            points = [fitz.Point(p) * page.rotation_matrix for p in vertices[offset:offset+4]]
                            x0,y0 = min(p.x for p in points),min(p.y for p in points)
                            x1,y1 = max(p.x for p in points),max(p.y for p in points)
                            rects.append(dict(x=max(0,x0/page.rect.width),y=max(0,y0/page.rect.height),w=(x1-x0)/page.rect.width,h=(y1-y0)/page.rect.height))
                        extra = {}
                        if 'color' in data:
                            rgb = annotation.colors.get('stroke') or (1,.87,.35)
                            if len(rgb) != 3:
                                raise ValueError('Unsupported highlight color.')
                            extra['color'] = '#' + ''.join(f'{max(0,min(255,round(c*255))):02x}' for c in rgb)
                        images = []
                        for key_name in IMAGE_KEYS:
                            kind, reference = pdf.xref_get_key(annotation.xref, key_name)
                            if kind != 'xref':
                                continue
                            raw = pdf.xref_stream(int(reference.split()[0]))
                            if raw is None or len(raw) > MAX_IMAGE_BYTES:
                                raise ValueError('Invalid saved comment image.')
                            images.append(base64.b64encode(raw).decode('ascii'))
                        if images:
                            extra['images'] = images
                        notes.append(dict(id=data['id'],page=index+1,kind=data['kind'],quote=data.get('quote',''),text=annotation.info.get('content',''),rects=rects, **extra))
                    except (KeyError, TypeError, ValueError, ZeroDivisionError) as error:
                        raise ValueError('A saved PDF Studio comment is damaged. The original PDF has not been changed.') from error
        doc.read_comments = validate(notes, len(doc.pages))
        doc.read_has_annotations = bool(notes)
    return copy.deepcopy(doc.read_comments)


def set_comments(workspace, key, notes):
    doc = workspace.document(key, working=False)
    validated = validate(notes, len(doc.pages))
    get_comments(workspace, key)  # Initialize original-annotation ownership before replacement.
    if validated != doc.read_comments:
        remember(doc.read_comments_past, doc.read_comments)
        doc.read_comments_future.clear()
    doc.read_comments_dirty = doc.read_comments_dirty or validated != doc.read_comments
    doc.read_comments = validated
    return copy.deepcopy(validated)



def remember(stack, notes):
    stack.append(copy.deepcopy(notes))
    while len(stack) > 50 or sum(len(json.dumps(item, ensure_ascii=True)) for item in stack) > 4_000_000:
        stack.pop(0)


def comment_state(workspace, key):
    notes = get_comments(workspace, key)
    doc = workspace.document(key, working=False)
    return dict(notes=notes, canUndo=bool(doc.read_comments_past), canRedo=bool(doc.read_comments_future))


def move_history(workspace, key, *, redo=False):
    get_comments(workspace, key)
    doc = workspace.document(key, working=False)
    source, destination = (doc.read_comments_future, doc.read_comments_past) if redo else (doc.read_comments_past, doc.read_comments_future)
    if not source:
        raise ValueError('There is no comment change to ' + ('redo.' if redo else 'undo.'))
    remember(destination, doc.read_comments)
    doc.read_comments = source.pop()
    doc.read_comments_dirty = True
    return comment_state(workspace, key)


def strip_owned(pdf):
    for page in pdf:
        for annotation in list(page.annots() or []):
            if owned(annotation):
                page.delete_annot(annotation)


def export_comments(workspace, key):
    doc = workspace.document(key, working=False)
    notes = get_comments(workspace, key)
    if not notes and not doc.read_has_annotations:
        return doc.path.read_bytes()
    with fitz.open(doc.path) as pdf:
        strip_owned(pdf)
        for note in notes:
            page = pdf[note['page']-1]
            quads = []
            for rect in note['rects']:
                x,y,w,h = (rect[k] for k in ('x','y','w','h'))
                box = fitz.Rect(x*page.rect.width,y*page.rect.height,(x+w)*page.rect.width,(y+h)*page.rect.height)
                quads.append(box.quad * page.derotation_matrix)
            annotation = page.add_highlight_annot(quads)
            annotation.set_info(title='PDF Studio', content=note['text'], subject=SUBJECT + json.dumps({k:note[k] for k in ('id','kind','quote','color') if k in note},ensure_ascii=True,separators=(',',':')))
            color = note.get('color', '#ffde59')
            annotation.set_colors(stroke=tuple(int(color[i:i+2],16)/255 for i in (1,3,5)))
            annotation.set_opacity(.4)
            annotation.update()
            for key_name, image in zip(IMAGE_KEYS, note.get('images', [])):
                xref = pdf.get_new_xref()
                pdf.update_object(xref, '<<>>')
                pdf.update_stream(xref, base64.b64decode(image))
                pdf.xref_set_key(annotation.xref, key_name, f'{xref} 0 R')
        return pdf.tobytes(garbage=3, deflate=True)


def reader_pdf(workspace, key):
    doc = workspace.document(key, working=False)
    get_comments(workspace, key)
    if not doc.read_has_annotations:
        return doc.path
    path = workspace.root / (doc.id + '-read-layer.pdf')
    if not path.is_file():
        workspace.ensure_root()
        with fitz.open(doc.path) as pdf:
            strip_owned(pdf)
            pdf.save(path, garbage=3, deflate=True)
    return path
