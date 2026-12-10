from __future__ import annotations

import json
import io
import hashlib
import os
import re
import shutil
import tempfile
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path

from . import pdf_backend as fitz
from .images import IMAGE_EXTENSIONS, decode_images

MAX_OPEN_DOCUMENTS = 100
# MuPDF must be serialized across all independent windows in this process.
PDF_LOCK = threading.RLock()

def app_root() -> Path:
    import sys
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))


def user_data() -> Path:
    return Path(os.environ.get("LOCALAPPDATA", Path.home() / ".local" / "share")) / "PDFStudio"


def safe_name(value: str, default: str = "document") -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", str(value)).strip(" .")[:180]
    if not name or name.split(".")[0].upper() in {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}:
        return default
    return name


def import_display_name(value: str) -> str:
    name = safe_name(value)
    if re.fullmatch(r"\.[\w-]+(?:\.[\w-]+)*", value):
        return "." + name[:179]
    return name


@dataclass
class Document:
    id: str
    name: str
    path: Path
    pages: list[dict] = field(default_factory=list)
    kind: str = "pdf"
    fingerprint: str = ""
    source_path: Path | None = None
    source: object | None = None
    revision: int = 0
    warnings: list[str] = field(default_factory=list)
    original_path: Path | None = None
    size: int = 0
    original_owned: bool = True
    original_stamp: tuple = ()
    read_comments: list | None = None
    read_has_annotations: bool = False
    read_comments_dirty: bool = False
    read_comments_past: list = field(default_factory=list)
    read_comments_future: list = field(default_factory=list)

    def public(self):
        return {"id": self.id, "name": self.name, "pages": self.pages, "kind": self.kind, "size": self.path.stat().st_size if self.path.is_file() else self.size, "fingerprint": self.fingerprint,
                "pdfReady": bool(self.pages), "sourceKind": self.source.kind if self.source else "", "revision": self.revision, "readCommentsDirty": self.read_comments_dirty,
                "textFallback": self.source.fallback if self.source else False, "warnings": list(self.source.warnings) if self.source else list(self.warnings),
                "url": f"/api/documents/{self.id}/file?revision={self.revision}" if self.pages else ""}


class Workspace:
    """Each application process owns an isolated temporary workspace."""

    def __init__(self, data_dir: Path | None = None):
        self.data_dir = Path(data_dir or user_data())
        self.profile_dir = self.data_dir / "profiles"
        self.profile_dir.mkdir(parents=True, exist_ok=True)
        sessions = self.data_dir / "Sessions"
        sessions.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix="session-", dir=sessions)
        self.root = Path(self.temp.name)
        self.documents: dict[str, Document] = {}
        self.assets: dict[str, Path] = {}
        self.artifacts: dict[str, tuple[Path, str]] = {}
        self.lock = PDF_LOCK
        self.reserved_imports = 0

    def check_capacity(self, count=1):
        if len(self.documents) + self.reserved_imports + count > MAX_OPEN_DOCUMENTS:
            raise ValueError(f"PDF Studio can open up to {MAX_OPEN_DOCUMENTS} files. Close files before adding this entire batch; no files in this batch were opened.")

    def close(self):
        self.temp.cleanup()

    def ensure_root(self):
        self.root.mkdir(parents=True, exist_ok=True)

    def document(self, key: str, *, pdf=True, working=True, check=True) -> Document:
        try:
            document = self.documents[str(key)]
        except KeyError:
            raise ValueError("This document is no longer open. Add the file again.") from None
        if pdf and not document.pages:
            raise ValueError("Choose Prepare PDF for this document before using PDF tools.")
        if check:
            if document.path == document.original_path and document.path.is_file() and document.original_stamp:
                stat = document.path.stat()
                if (stat.st_size, stat.st_mtime_ns) != document.original_stamp:
                    raise ValueError("The original file has changed since it was opened. Add it again to use the new version. Your original file has not been changed by PDF Studio.")
            if document.original_path and (working or not document.path.is_file()):
                self.prepare_working_copy(document, create=working)
            if not document.path.is_file():
                raise ValueError("This document's local file is missing. It may have been moved or cleared. Add the original file again to continue. Your original file has not been changed.")
        return document

    def prepare_working_copy(self, document, *, create=True):
        original = document.original_path
        if document.path != original and document.path.is_file():
            return
        if not original or not original.is_file():
            raise ValueError("The original file is no longer available. It may have been moved or deleted. Add the original file again to continue.")
        raw = original.read_bytes()
        if hashlib.sha256(raw).hexdigest() != document.fingerprint:
            raise ValueError("The original file has changed since it was opened. Add it again to use the new version. Existing edits have not been applied to the changed file.")
        if create or document.path != original:
            self.ensure_root()
            destination = self.root / (document.id + "-working.pdf")
            destination.write_bytes(raw)
            document.path = destination

    def close_document(self, key):
        with self.lock:
            self.document(key, pdf=False, working=False, check=False)
            self.close_documents([key])

    def close_documents(self, keys):
        """Release a window-local snapshot; a repeated request is harmless."""
        with self.lock:
            if (not isinstance(keys, list) or len(keys) > MAX_OPEN_DOCUMENTS or
                    any(not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{32}", key) for key in keys)):
                raise ValueError("Choose valid open files from this window.")

            closing = {key: self.documents[key] for key in keys if key in self.documents}
            cleanup = set()
            protected = set()
            for key, doc in self.documents.items():
                paths = {doc.path, doc.source_path, doc.original_path}
                if key in closing:
                    cleanup.update(paths)
                    cleanup.add(self.root / (key + "-read-layer.pdf"))
                else:
                    protected.update(paths)
                if doc.original_path and not doc.original_owned:
                    protected.add(doc.original_path)

            for key in closing:
                del self.documents[key]
            for path in cleanup - protected:
                if path and path.is_relative_to(self.root):
                    try:
                        path.unlink(missing_ok=True)
                    except OSError:
                        # A webview download can still hold a Windows file handle.
                        # The session temporary directory owns its later cleanup.
                        pass
            return list(closing)

    def import_source(self, data, name, source):
        with self.lock:
            self.ensure_root()
            self.check_capacity()
            key = uuid.uuid4().hex
            path = self.root / (key + ".source")
            path.write_bytes(data)
            document = Document(key, import_display_name(name), path, kind=source.kind,
                                fingerprint=hashlib.sha256(data).hexdigest(), source_path=path, source=source)
            self.documents[key] = document
            return document

    def import_pdf(self, path: Path, name: str, kind="pdf", password="", *, reference=False) -> Document:
        with self.lock:
            self.ensure_root()
            self.check_capacity()
            return self._import_pdf(path, name, kind, password, reference=reference)

    def _import_pdf(self, path: Path, name: str, kind="pdf", password="", *, reference=False) -> Document:
        raw = path.read_bytes()
        # Opening from memory also releases malformed files reliably on Windows.
        try:
            opened = fitz.open(stream=raw, filetype="pdf")
        except (fitz.FileDataError, fitz.EmptyFileError):
            raise ValueError("This file is damaged or is not a valid PDF.") from None
        with opened as pdf:
            encrypted = pdf.is_encrypted
            repaired = pdf.is_repaired
            if pdf.needs_pass and not pdf.authenticate(password):
                raise ValueError("This PDF needs a password. Enter its password and add it again.")
            if not pdf.is_pdf or not len(pdf):
                raise ValueError("The file does not contain a readable PDF page.")
            if len(pdf) > 10000:
                raise ValueError("This file exceeds the 10,000-page limit.")
            key = uuid.uuid4().hex
            dest = self.root / f"{key}.pdf"
            if encrypted or pdf.is_repaired:
                pdf.save(dest, encryption=fitz.PDF_ENCRYPT_NONE)
            elif reference:
                dest = path.resolve()
            else:
                # Reading must not recompress every stream before showing page 1.
                # Keep an isolated byte-for-byte working copy; exports do their
                # own rewriting and the user's source remains untouched.
                dest.write_bytes(raw)
            pages = [{"number": i + 1, "width": p.rect.width, "height": p.rect.height, "rotation": p.rotation} for i, p in enumerate(pdf)]
        item = Document(key, safe_name(name, "document.pdf"), dest, pages, kind, hashlib.sha256(raw).hexdigest())
        item.size = dest.stat().st_size
        # Uploaded PDFs have one managed source; desktop PDFs reference the user file.
        # Decrypted/repaired PDFs must retain their normalized representation.
        if not encrypted and not repaired:
            item.original_path = dest
            item.original_owned = not reference
            stat = dest.stat()
            item.original_stamp = (stat.st_size, stat.st_mtime_ns)
        with self.lock:
            self.documents[key] = item
        return item

    def import_bytes(self, data: bytes, name: str, password="", *, force_text=False, encoding="", assets=None) -> Document:
        self.ensure_root()
        suffix = Path(name).suffix.lower()
        from .source_formats import OFFICE_EXTENSIONS, read_source
        if suffix not in OFFICE_EXTENSIONS | IMAGE_EXTENSIONS | {".pdf"}:
            if data.startswith(b"%PDF-"):
                suffix = ".pdf"
            else:
                source = read_source(data, name, force=force_text, encoding=encoding, assets=assets)
                return self.import_source(data, name, source)
        path = self.root / f"upload-{uuid.uuid4().hex}{suffix}"
        path.write_bytes(data)
        try:
            if suffix in IMAGE_EXTENSIONS:
                frames, notices = decode_images(data, all_tiff_pages=True)
                with fitz.open() as pdf:
                    for frame in frames:
                        with fitz.open(stream=frame, filetype='png') as image:
                            with fitz.open(stream=image.convert_to_pdf(), filetype='pdf') as page:
                                pdf.insert_pdf(page)
                    pdf_bytes = pdf.tobytes(deflate=True)
                path.unlink()
                path = path.with_suffix(".pdf")
                path.write_bytes(pdf_bytes)
                document = self.import_pdf(path, name, "image")
                original = self.root / (document.id + ".original")
                original.write_bytes(data)
                document.source_path = original
                document.warnings = notices
                return document
            if suffix in OFFICE_EXTENSIONS:
                from .utilities import office_to_pdf
                output = office_to_pdf(path, self.root / f"office-{uuid.uuid4().hex}")
                return self.import_pdf(output, Path(name).stem + ".pdf", "office")
            if suffix != ".pdf":
                raise ValueError("Choose a PDF, supported image, Word, or PowerPoint file.")
            return self.import_pdf(path, name, password=password)
        finally:
            path.unlink(missing_ok=True)

    def add_asset(self, data: bytes, name: str) -> dict:
        self.ensure_root()
        frames, notices = decode_images(data)
        key = uuid.uuid4().hex
        path = self.root / f"asset-{key}.png"
        path.write_bytes(frames[0])
        self.assets[key] = path
        return {"id": key, "name": safe_name(name), "url": f"/api/assets/{key}", "warnings": notices}

    def artifact(self, data: bytes, name: str) -> dict:
        self.ensure_root()
        key = uuid.uuid4().hex
        name = safe_name(name)
        path = self.root / f"out-{key}{Path(name).suffix}"
        path.write_bytes(data)
        self.artifacts[key] = (path, name)
        return {"id": key, "name": name, "size": len(data), "url": f"/api/artifacts/{key}"}

    def image_png(self, *, document_id=None, asset_id=None, name="image") -> tuple[bytes, str]:
        """Save source pixels, not the PDF preview or editor transformations."""
        if bool(document_id) == bool(asset_id):
            raise ValueError("Choose one image to save.")
        if document_id:
            document = self.document(document_id)
            if document.kind != "image" or not document.source_path:
                raise ValueError("This document has no original image to save. Paste or open the image again.")
            path, name = document.source_path, document.name
        else:
            path = self.assets.get(str(asset_id))
            if path is None:
                raise ValueError("This image is no longer available.")
        data = path.read_bytes()
        data = decode_images(data)[0][0]
        return data, Path(safe_name(name)).stem + ".png"

    def export_image(self, *, document_id=None, asset_id=None, name="image") -> dict:
        return self.artifact(*self.image_png(document_id=document_id, asset_id=asset_id, name=name))

    def profile_list(self):
        result = []
        for p in self.profile_dir.glob("*/profile.json"):
            try:
                record = json.loads(p.read_text(encoding="utf-8"))
                result.append({"id": p.parent.name, "name": record["name"], "fieldCount": len(record.get("objects", []))})
            except (ValueError, KeyError, OSError):
                continue
        return sorted(result, key=lambda x: x["name"].casefold())

    def save_profile(self, record: dict, document: Document) -> dict:
        key = record.get("id", "")
        if not re.fullmatch(r"[a-f0-9]{32}", key):
            key = uuid.uuid4().hex
        folder = self.profile_dir / key
        folder.mkdir(exist_ok=True)
        record = dict(record, id=key, schema="pdfstudio.profile/v1", coordinates="normalized-visible-page", name=safe_name(record.get("name", "Untitled profile")))
        for item in record.get("objects", []):
            if item.get("assetId"):
                source = self.assets.get(item["assetId"])
                if source:
                    shutil.copyfile(source, folder / ("asset-" + item["assetId"] + source.suffix))
        shutil.copyfile(document.path, folder / "template.pdf")
        draft = folder / "profile.tmp"
        draft.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
        draft.replace(folder / "profile.json")
        return record

    def load_profile(self, key: str):
        if not re.fullmatch(r"[a-f0-9]{32}", key):
            raise ValueError("Invalid profile identifier.")
        folder = self.profile_dir / key
        record = json.loads((folder / "profile.json").read_text(encoding="utf-8"))
        doc = self.import_pdf(folder / "template.pdf", record["name"] + ".pdf")
        for path in folder.glob("asset-*"):
            asset_id = path.stem.removeprefix("asset-")
            self.assets[asset_id] = path
        return record, doc
