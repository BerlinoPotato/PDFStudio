from __future__ import annotations

import codecs
import io
import json
import secrets
import shutil
import traceback
import zipfile
import threading
from pathlib import Path
from urllib.parse import urlsplit

from . import pdf_backend as fitz
from flask import Flask, abort, g, jsonify, request, send_file, send_from_directory
from werkzeug.exceptions import HTTPException

from .source_pages import source_page
from .images import IMAGE_EXTENSIONS
from . import __version__
from . import engine, templates, utilities
from .storage import MAX_OPEN_DOCUMENTS, Workspace, app_root, safe_name
from .imports import ImportJobs
from .source_jobs import SourceJobs
from .source_formats import reader_html, formatted_html, ENCODINGS, MAX_TEXT_BYTES
from .preferences import Preferences
from .feedback import Feedback


def create_app(data_dir: Path | None = None, *, testing=False):
    app = Flask(__name__, static_folder=None)
    app.config.update(MAX_CONTENT_LENGTH=512 * 1024 * 1024, TESTING=testing)
    workspace = Workspace(data_dir)
    from .paste_folder import register_paste_folder
    paste_folder_state = register_paste_folder(app, workspace)
    preferences = app.extensions["preferences"] = Preferences(workspace.data_dir)
    feedback = app.extensions["feedback"] = Feedback(workspace.data_dir, app_root() / "web/dist/feedback-form.json")
    from .updates import register_updates
    register_updates(app, workspace.data_dir)
    token = secrets.token_urlsafe(32)
    cookie = "pdfstudio_" + secrets.token_hex(6)
    app.extensions["workspace"] = workspace
    imports = app.extensions["imports"] = ImportJobs(workspace)
    sources = app.extensions["sources"] = SourceJobs(workspace)
    app.config["STUDIO_TOKEN"] = token
    app.config["STUDIO_COOKIE"] = cookie
    launch_lock = threading.Lock()
    external_lock = threading.Lock()
    external_queue = []
    external_seen = set()
    external_processing = threading.Lock()
    dist = app_root() / "web" / "dist"
    documents_folder = Path.home() / "Documents"
    save_folder = documents_folder if documents_folder.is_dir() else Path.home()

    @app.before_request
    def local_only():
        if request.host.split(":")[0] not in {"localhost", "127.0.0.1"}:
            abort(403, "PDF Studio only accepts connections from this device.")
        origin = request.headers.get("Origin")
        if origin and urlsplit(origin).netloc != request.host:
            abort(403, "Cross-origin requests are not allowed.")
        if request.path.startswith("/api/") and request.path != "/api/health":
            supplied = request.headers.get("X-Studio-Token", "")
            authenticated = secrets.compare_digest(request.cookies.get(cookie, ""), token) or secrets.compare_digest(supplied, token)
            if not authenticated or (request.method not in {"GET", "HEAD"} and not secrets.compare_digest(supplied, token)):
                abort(403, "Open PDF Studio in its browser window, then try again.")
            # MuPDF operations are serialized; independent HTTP file transfers
            # still use their own streams. MuPDF itself is not thread-safe.
            source_operation = request.endpoint in {"prepare_source", "source_content"}
            if not request.path.startswith(("/api/paste-folder", "/api/import-jobs", "/api/source-jobs", "/api/updates", "/api/feedback", "/api/open-files")) and request.path not in {"/api/quit", "/api/save", "/api/text-drafts/save", "/api/text-drafts/markdown", "/api/preferences", "/api/launch", "/api/choose-files", "/api/import-paths"} and not source_operation:
                workspace.lock.acquire()
                g.studio_locked = True

    @app.teardown_request
    def release_job_lock(_error):
        if getattr(g, "studio_locked", False):
            g.studio_locked = False
            workspace.lock.release()

    @app.after_request
    def private_headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store" if request.path == '/' or request.path.startswith("/api/") else "no-cache"
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; frame-src 'self' https://forms.office.com https://forms.cloud.microsoft https://forms.microsoft.com; object-src 'none'; frame-ancestors 'none'; base-uri 'self'"
        return response

    @app.errorhandler(Exception)
    def error(exc):
        if isinstance(exc, HTTPException):
            return jsonify(error=exc.description), exc.code
        if isinstance(exc, FileNotFoundError):
            workspace.ensure_root()
            return jsonify(error="A local file or working folder is missing. It may have been moved or cleared. Try again; if the document still cannot open, add the original file again. Your original files have not been changed."), 400
        if isinstance(exc, (ValueError, KeyError, FileNotFoundError, fitz.FileDataError, zipfile.BadZipFile)):
            return jsonify(error=str(exc)), 400
        if testing:
            raise exc
        # Do not log document text, names, payloads, or user paths.
        app.logger.error("Document operation failed: %s", type(exc).__name__)
        return jsonify(error="The operation could not finish. Check the document and try a smaller job."), 500

    @app.get("/api/health")
    def health():
        return jsonify(ok=True, version=__version__)

    def config_data():
        return dict(pasteFolder=paste_folder_state(), reuseWindow=bool(app.extensions.get('activate')), newWindow=bool(app.extensions.get("activate")), launchPending=bool(app.extensions.get("launch_files") or app.extensions.get("window_transfer")), imageAccept=",".join(sorted(IMAGE_EXTENSIONS)), token=token, version=__version__, preferences=preferences.read(), feedback=feedback.read(), maxOpenDocuments=MAX_OPEN_DOCUMENTS, local=True, office=bool(utilities.office_binary()), ocr=(dist / "vendor/ocr/lang/eng.traineddata.gz").exists(), profiles=workspace.profile_list(), documents=[doc.public() for doc in workspace.documents.values()], launchedWithFiles=app.extensions.get("launched_with_files", False), launchErrors=app.extensions.get("launch_errors", []))

    @app.get("/api/config")
    def config():
        return jsonify(config_data())

    def prepare_launch():
        from .launch import open_launch_files
        # Only paths provided by the OS at process launch are accepted. Requests
        # cannot name arbitrary local files. Repeated requests are idempotent.
        with launch_lock:
            transfer = app.extensions.get("window_transfer")
            if transfer:
                from .window_transfer import receive_transfer
                app.extensions["launch_result"] = receive_transfer(workspace, transfer)
                app.extensions["window_transfer"] = None
            filenames = app.extensions.get("launch_files", ())
            if filenames:
                documents, errors = open_launch_files(app, filenames)
                app.extensions["launch_result"] = dict(documents=documents, errors=errors)
                app.extensions["launch_files"] = ()
            return app.extensions.get("launch_result", dict(documents=[], errors=[]))

    app.extensions['prepare_launch'] = prepare_launch

    @app.post("/api/launch")
    def launch_files():
        return jsonify(prepare_launch())

    @app.post("/api/windows/new")
    def new_window():
        from .window_transfer import create_transfer, launch_transfer
        if not app.extensions.get('activate'):
            raise ValueError('Open the desktop app to use separate windows.')
        data = request.get_json()
        if data.get('drag') and not app.extensions['drag_outside']():
            return jsonify(opened=False)
        key = create_transfer(workspace, data['id'], data.get('state', {}))
        open_window = app.extensions.get('new_window')
        if open_window:
            try:
                open_window(key)
            except Exception:
                from .window_transfer import transfer_path
                transfer_path(workspace, key).unlink(missing_ok=True)
                raise
        else:
            launch_transfer(workspace, key)
        return jsonify(opened=True)

    @app.get("/api/preferences")
    def current_preferences():
        return jsonify(preferences.read())

    @app.post("/api/preferences")
    def save_preferences():
        return jsonify(preferences.update(request.get_json()))

    @app.route("/api/open-files", methods=["GET", "POST"])
    def external_open():
        if request.method == 'GET':
            with external_lock:
                return jsonify(pending=bool(external_queue))
        data = request.get_json()
        if not isinstance(data, dict):
            raise ValueError('Choose local files to open.')
        files, request_id = data.get('files'), data.get('requestId')
        if not isinstance(files, list) or len(files) > MAX_OPEN_DOCUMENTS or not all(isinstance(name, str) for name in files) or not isinstance(request_id, str) or len(request_id) > 100:
            raise ValueError('Choose up to 100 local files.')
        with external_lock:
            if request_id not in external_seen:
                if sum(len(batch) for batch in external_queue) + len(files) > MAX_OPEN_DOCUMENTS:
                    raise ValueError('Wait for the queued files to finish opening.')
                external_seen.add(request_id)
                if files:
                    external_queue.append(files)
        activate = app.extensions.get('activate')
        if activate:
            threading.Thread(target=activate, daemon=True).start()
        return jsonify(accepted=True)

    @app.post("/api/open-files/take")
    def external_take():
        from .launch import open_launch_files
        with external_processing:
            with external_lock:
                files = external_queue.pop(0) if external_queue else []
            documents, errors = open_launch_files(app, files) if files else ([], [])
            return jsonify(documents=documents, errors=errors)

    @app.route("/api/feedback/settings", methods=["GET", "POST"])
    def feedback_settings():
        return jsonify(feedback.update(request.get_json()) if request.method == "POST" else feedback.read())

    @app.post("/api/feedback/open")
    def open_feedback():
        import webbrowser
        url = feedback.read()["url"]
        if not url:
            raise ValueError("Connect your Microsoft Form in Settings first.")
        if not webbrowser.open(url, new=2):
            raise ValueError("The browser could not open. Copy the form link from Settings and open it in your browser.")
        return jsonify(opened=True)

    @app.post("/api/quit")
    def quit_app():
        import threading
        shutdown = app.extensions.get("shutdown")
        if shutdown:
            threading.Timer(.25, shutdown).start()
        return jsonify(ok=True)

    @app.get("/")
    def index():
        if not (dist / "index.html").exists():
            return "PDF Studio's interface has not been built. Run the development setup in README.md.", 503
        # Include the same authenticated configuration with the initial page,
        # avoiding another request before React can choose the opened document.
        # Never delay the shell for an import that currently holds the PDF lock.
        if workspace.lock.acquire(blocking=False):
            try:
                initial = config_data()
                payload = json.dumps(initial).replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
                html = (dist / 'index.html').read_text(encoding='utf-8')
                preload = ''
                if initial['launchPending'] or any(doc['pdfReady'] for doc in initial['documents']):
                    reader = next((dist / 'assets').glob('Reader-*.js'), None)
                    if reader:
                        preload = '<link rel="modulepreload" crossorigin href="/assets/' + reader.name + '">'
                html = html.replace('</head>', preload + '<script id="pdfstudio-bootstrap" type="application/json">' + payload + '</script></head>')
                response = app.response_class(html, mimetype='text/html')
            finally:
                workspace.lock.release()
        else:
            response = send_from_directory(dist, "index.html")
        response.headers['Cache-Control'] = 'no-store'
        response.set_cookie(cookie, token, httponly=True, samesite="Strict")
        return response

    @app.get("/<path:path>")
    def static(path):
        return send_from_directory(dist, path)

    @app.post("/api/documents")
    def upload():
        files = request.files.getlist("files")
        if not files:
            raise ValueError("Choose at least one file.")
        workspace.check_capacity(len(files))
        documents, errors = [], []
        for file in files:
            try:
                documents.append(workspace.import_bytes(file.read(), file.filename or "document.pdf", request.form.get("password", "")).public())
            except (ValueError, fitz.FileDataError, RuntimeError) as exc:
                errors.append({"name": file.filename, "error": str(exc)})
        return jsonify(documents=documents, errors=errors)

    @app.post("/api/import-jobs")
    def start_import():
        defaults = json.loads(request.form.get("textDefaults", "{}"))
        if not isinstance(defaults, dict) or len(defaults) > 100 or any(not isinstance(key, str) or len(key) > 24 or not isinstance(value, str) or value not in ENCODINGS for key, value in defaults.items()):
            raise ValueError("Text format preferences are invalid.")
        return jsonify(id=imports.start(request.files.getlist("files"), request.form.get("password", ""), request.form.get("forceText") == "1", request.form.get("encoding", ""), defaults))

    @app.post("/api/choose-files")
    def choose_files():
        choose = app.extensions.get('choose_files')
        if not choose:
            return jsonify(native=False, files=[])
        picked = choose() or []
        # The native viewer opens HTML itself; retain its positions among ordinary files.
        order = picked.get("order") if isinstance(picked, dict) else None
        paths = [Path(value).resolve() for value in (picked["paths"] if isinstance(picked, dict) else picked)]
        allowed = app.extensions.setdefault('selected_paths', {})
        files = []
        for path in paths:
            key = secrets.token_urlsafe(24)
            allowed[key] = path
            files.append(dict(key=key, name=path.name))
        return jsonify(native=True, files=files, order=order)

    @app.post("/api/import-paths")
    def import_paths():
        data = request.get_json()
        allowed = app.extensions.get('selected_paths', {})
        try:
            paths = [allowed[key] for key in data.get('keys', [])]
        except KeyError:
            raise ValueError('Choose the files again using Add files.') from None
        return jsonify(id=imports.start(paths, data.get('password', ''), data.get('forceText', False), data.get('encoding', ''), data.get('textDefaults', {})))

    @app.get("/api/import-jobs/<key>")
    def import_status(key):
        return jsonify(imports.status(key, request.args.get("after", 0, type=int)))

    @app.post("/api/import-jobs/<key>/cancel")
    def cancel_import(key):
        imports.cancel(key)
        return jsonify(ok=True)

    @app.get("/api/documents/<key>/file")
    def document_file(key):
        return send_file(workspace.document(key, working=False).path, mimetype="application/pdf", conditional=True)

    @app.get("/api/documents/<key>/comments")
    def read_comments_get(key):
        from .read_comments import comment_state
        return jsonify(comment_state(workspace, key))

    @app.put("/api/documents/<key>/comments")
    def read_comments_set(key):
        from .read_comments import set_comments, comment_state
        data = request.get_json()
        if not isinstance(data, dict) or 'notes' not in data:
            raise ValueError("Invalid comments request.")
        set_comments(workspace, key, data['notes'])
        return jsonify(comment_state(workspace, key))

    @app.post("/api/documents/<key>/comments/undo")
    def read_comments_undo(key):
        from .read_comments import move_history
        return jsonify(move_history(workspace, key))

    @app.post("/api/documents/<key>/comments/redo")
    def read_comments_redo(key):
        from .read_comments import move_history
        return jsonify(move_history(workspace, key, redo=True))

    @app.get("/api/documents/<key>/read-file")
    def read_comments_file(key):
        from .read_comments import reader_pdf
        return send_file(reader_pdf(workspace, key), mimetype="application/pdf", conditional=True)

    @app.post("/api/documents/<key>/working-copy")
    def document_working_copy(key):
        return jsonify(workspace.document(key).public())

    @app.get("/api/documents/<key>/availability")
    def document_availability(key):
        workspace.document(key, working=False)
        return jsonify(ok=True)

    @app.post("/api/documents/close-all")
    def close_all_documents():
        data = request.get_json()
        if not isinstance(data, dict):
            raise ValueError("Choose the files to close in this window.")
        if workspace.reserved_imports:
            abort(409, "Wait for the current import to finish before closing all files.")
        return jsonify(closed=workspace.close_documents(data.get("ids")))

    @app.delete("/api/documents/<key>")
    def document_close(key):
        workspace.close_document(key)
        return jsonify(ok=True)

    @app.get("/api/documents/<key>/source")
    def source_content(key):
        with workspace.lock:
            doc = workspace.document(key, pdf=False)
            source = doc.source
        if not source:
            raise ValueError("This document has no text or HTML source view.")
        page = source_page(source, doc.name, request.args)
        return jsonify(**page, html=reader_html(source.html, markdown=source.kind == "markdown") if source.html else "",
                       encoding=source.encoding, kind=source.kind, layout=source.layout, warnings=source.warnings)

    @app.post("/api/documents/<key>/prepare")
    def prepare_source(key):
        data = request.get_json() or {}
        return jsonify(id=sources.start(key, data.get("content"), data.get("options")))

    @app.get("/api/source-jobs/<key>")
    def source_status(key):
        return jsonify(sources.status(key))

    @app.post("/api/source-jobs/<key>/cancel")
    def cancel_source(key):
        sources.cancel(key)
        return jsonify(ok=True)

    @app.post("/api/source-jobs/<key>/commit")
    def commit_source(key):
        return jsonify(sources.commit(key))

    @app.post("/api/export/separate")
    def export_separate():
        data = request.get_json()
        documents = [workspace.document(key) for key in data.get("ids", [])]
        if not documents:
            raise ValueError("Choose at least one prepared PDF.")
        output = io.BytesIO()
        names = set()
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
            for doc in documents:
                stem, count = Path(doc.name).stem, 1
                name = safe_name(stem) + ".pdf"
                while name.casefold() in names:
                    count += 1
                    name = safe_name(stem) + f"_{count}.pdf"
                names.add(name.casefold())
                archive.writestr(name, doc.path.read_bytes())
        return jsonify(workspace.artifact(output.getvalue(), engine.timestamp("converted", "zip")))

    @app.get("/api/documents/<key>/render/<int:number>")
    def render_page(key, number):
        doc = workspace.document(key, working=False)
        if not 1 <= number <= len(doc.pages):
            abort(404)
        scale = min(3, max(.1, float(request.args.get("scale", "1"))))
        with fitz.open(doc.path) as pdf:
            page = pdf[number - 1]
            if page.rect.width * page.rect.height * scale ** 2 > 32_000_000:
                scale = (32_000_000 / (page.rect.width * page.rect.height)) ** .5
            image = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
            return send_file(io.BytesIO(image.tobytes("png")), mimetype="image/png")

    @app.get("/api/documents/<key>/text")
    def document_text(key):
        with fitz.open(workspace.document(key, working=False).path) as pdf:
            selected = engine.page_range(request.args.get("pages", "all"), len(pdf))
            return jsonify(pages=[{"page": i + 1, "text": pdf[i].get_text(sort=True)} for i in selected])

    @app.post("/api/assets")
    def asset_upload():
        file = request.files["file"]
        return jsonify(workspace.add_asset(file.read(), file.filename or "image.png"))

    @app.get("/api/assets/<key>")
    def asset_file(key):
        if key not in workspace.assets:
            abort(404)
        return send_file(workspace.assets[key])

    @app.post("/api/export/combine")
    def export_combine():
        data = request.get_json()
        result = engine.combine(workspace, data.get("items", []), data.get("pattern", ""))
        return jsonify(workspace.artifact(result, engine.timestamp()))

    @app.post("/api/export/split")
    def export_split():
        data = request.get_json()
        return jsonify(workspace.artifact(engine.split(workspace, data["id"], data["groups"]), engine.timestamp("split", "zip")))

    @app.post("/api/export/edit")
    def export_edit():
        data = request.get_json()
        result = engine.edit(workspace, data["id"], data.get("objects", []))
        prefix = "redact" if any(o.get("type") == "redact" for o in data.get("objects", [])) else "edited"
        return jsonify(workspace.artifact(result, engine.timestamp(prefix)))

    @app.post("/api/export/original")
    def export_original():
        from .read_comments import export_comments
        key = request.get_json()["id"]
        doc = workspace.document(key, working=False)
        return jsonify(workspace.artifact(export_comments(workspace, key), Path(doc.name).stem + ".pdf"))

    @app.post("/api/export/image")
    def export_image():
        data = request.get_json()
        return jsonify(workspace.export_image(document_id=data.get("id"), asset_id=data.get("assetId"), name=data.get("name") or "image"))

    @app.get("/api/artifacts/<key>")
    def artifact_download(key):
        path, name = workspace.artifacts[key]
        return send_file(path, as_attachment=True, download_name=name, conditional=True)

    def choose_copy(name, open_source):
        nonlocal save_folder
        from .dialogs import choose_save
        chooser = app.extensions.get("choose_save", choose_save)
        path = chooser(safe_name(name), str(save_folder))
        if not path:
            return None
        requested = destination = Path(path)
        index = 1
        with open_source() as input_:
            while True:
                try:
                    stream = destination.open("xb")
                except FileExistsError:
                    index += 1
                    destination = requested.with_name(f"{requested.stem}_{index}{requested.suffix}")
                    continue
                try:
                    with stream:
                        shutil.copyfileobj(input_, stream)
                except OSError:
                    destination.unlink(missing_ok=True)
                    raise
                break
        save_folder = destination.parent
        return destination

    @app.post("/api/save")
    def save():
        data = request.get_json()
        source, name = workspace.artifacts[data["id"]]
        destination = choose_copy(data.get("name", name), lambda: source.open("rb"))
        if destination is None:
            return jsonify(cancelled=True)
        return jsonify(cancelled=False, name=destination.name, path=str(destination))

    def draft_payload():
        data = request.get_json()
        text = data.get("text") if isinstance(data, dict) else None
        if not isinstance(text, str) or len(text.encode("utf-8")) > MAX_TEXT_BYTES:
            raise ValueError("Enter text within the 64 MiB draft limit.")
        return data, text

    @app.post("/api/text-drafts/markdown")
    def preview_draft_markdown():
        data, text = draft_payload()
        assets = {}
        if data.get("documentId"):
            with workspace.lock:
                source = workspace.document(data["documentId"], pdf=False).source
                if not source or source.kind != "markdown":
                    raise ValueError("Select a Markdown source document.")
                assets = dict(source.assets)
        content, _ = formatted_html(text, "markdown", assets, preserve_lines=not data.get("documentId"))
        return jsonify(html=reader_html(content, markdown=True))

    @app.post("/api/text-drafts/save")
    def save_draft():
        if request.mimetype == "text/plain":
            if request.content_length is not None and request.content_length > MAX_TEXT_BYTES:
                raise ValueError("Enter text within the 64 MiB draft limit.")
            request.max_content_length = MAX_TEXT_BYTES + 1
            raw = request.get_data(cache=False)
            if len(raw) > MAX_TEXT_BYTES:
                raise ValueError("Enter text within the 64 MiB draft limit.")
            # Decode bounded pieces so one astral character does not expand
            # the entire draft into a second, four-byte-per-character string.
            decoder = codecs.getincrementaldecoder("utf-8")()
            blocks = memoryview(raw)
            for offset in range(0, len(raw), 1024 * 1024):
                decoder.decode(blocks[offset:offset + 1024 * 1024])
            decoder.decode(b"", final=True)
            name = request.args.get("name")
        else:
            data, text = draft_payload()
            raw = text.encode("utf-8")
            name = data.get("name")
        destination = choose_copy(name or "Pasted text.txt", lambda: io.BytesIO(raw))
        if destination is None:
            return jsonify(saved=False)
        return jsonify(saved=True, name=destination.name)

    @app.post("/api/spreadsheet")
    def spreadsheet():
        file = request.files["file"]
        return jsonify(templates.spreadsheet(file.read(), file.filename or "data.xlsx", request.form.get("sheet")))

    @app.get("/api/profiles")
    def profiles():
        return jsonify(profiles=workspace.profile_list())

    @app.post("/api/profiles")
    def profile_save():
        data = request.get_json()
        return jsonify(workspace.save_profile(data["profile"], workspace.document(data["documentId"])))

    @app.get("/api/profiles/<key>")
    def profile_load(key):
        profile, doc = workspace.load_profile(key)
        return jsonify(profile=profile, document=doc.public())

    @app.post("/api/profiles/<key>/export")
    def profile_export(key):
        if key not in {p["id"] for p in workspace.profile_list()}:
            raise ValueError("This profile was not found.")
        folder = workspace.profile_dir / key
        profile = json.loads((folder / "profile.json").read_text(encoding="utf-8"))
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
            for file in folder.iterdir():
                if file.is_file() and file.name != "profile.tmp":
                    archive.write(file, file.name)
        return jsonify(workspace.artifact(buffer.getvalue(), safe_name(profile["name"]) + ".pdfstudio.zip"))

    @app.post("/api/profiles/import")
    def profile_import():
        file = request.files["file"]
        with zipfile.ZipFile(io.BytesIO(file.read())) as archive:
            if sum(f.file_size for f in archive.infolist()) > 100_000_000:
                raise ValueError("The profile package exceeds 100 MB.")
            record = json.loads(archive.read("profile.json").decode("utf-8"))
            if record.get("schema") != "pdfstudio.profile/v1":
                raise ValueError("This is not a PDF Studio profile package.")
            doc = workspace.import_bytes(archive.read("template.pdf"), safe_name(record.get("name", "Template")) + ".pdf")
            import re
            for name in archive.namelist():
                if re.fullmatch(r"asset-[a-f0-9]{32}\.(png|jpg|jpeg)", name):
                    data = archive.read(name)
                    target = workspace.root / name
                    target.write_bytes(data)
                    workspace.assets[Path(name).stem.removeprefix("asset-")] = target
            record.pop("id", None)
            record = workspace.save_profile(record, doc)
            return jsonify(profile=record, document=doc.public())

    @app.post("/api/templates/migrate")
    def migrate():
        data = request.get_json()
        return jsonify(templates.migrate_legacy(workspace, data["id"], data["mapping"], data.get("coordinateMode", "")))

    @app.post("/api/templates/generate")
    def generate():
        data = request.get_json()
        result, name = templates.generate(workspace, data["id"], data["objects"], data["rows"], combined=data.get("combined", False), filename_pattern=data.get("filenamePattern", "row_{row}"), preview=data.get("preview", False))
        return jsonify(workspace.artifact(result, name))

    @app.post("/api/tools/tables")
    def tables():
        data = request.get_json()
        result = utilities.extract_tables(workspace, data["id"], data.get("pages", "all"), data.get("strategy", "lines"))
        if data.get("preview", True):
            return jsonify(tables=result)
        format_ = data.get("format", "xlsx")
        return jsonify(workspace.artifact(utilities.tables_export(result, format_), engine.timestamp("tables", "xlsx" if format_ == "xlsx" else "zip")))

    @app.post("/api/tools/markdown")
    def markdown():
        data = request.get_json()
        text = utilities.markdown(workspace, data["id"], data.get("pages", "all"))
        return jsonify(text=text, artifact=workspace.artifact(text.encode("utf-8"), Path(workspace.document(data["id"]).name).stem + ".md"))

    @app.post("/api/tools/rename")
    def rename():
        data = request.get_json()
        result = utilities.rename_preview(workspace, data["ids"], data.get("pattern", "{Date}_{ReferenceID}_{OriginalName}"))
        if data.get("preview", True):
            return jsonify(files=result)
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
            for item in result:
                archive.write(workspace.document(item["id"]).path, item["name"])
        return jsonify(workspace.artifact(output.getvalue(), engine.timestamp("payments", "zip")))

    @app.post("/api/tools/ocr")
    def ocr():
        data = request.get_json()
        original = workspace.document(data["id"])
        pdf = engine.searchable(workspace, original.id, data["pages"])
        document = workspace.import_bytes(pdf, Path(original.name).stem + "_searchable.pdf")
        return jsonify(document=document.public(), artifact=workspace.artifact(pdf, engine.timestamp("searchable")))

    return app
