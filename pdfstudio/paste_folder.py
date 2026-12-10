"""PNG copies in a user-selected folder. Enablement belongs to this window."""
import os
from datetime import date
from pathlib import Path
from threading import Lock
from uuid import uuid4

from flask import jsonify, request


def register_paste_folder(app, workspace):
    setting = workspace.data_dir / "paste-folder.txt"
    try:
        folder = setting.read_text(encoding="utf-8")
    except (OSError, UnicodeError):
        folder = ""
    enabled = False
    lock = Lock()

    def state():
        return dict(path=folder, enabled=enabled)

    @app.get("/api/paste-folder")
    def paste_folder():
        with lock:
            return jsonify(state())

    @app.post("/api/paste-folder/choose")
    def choose():
        nonlocal folder, enabled
        from .dialogs import choose_folder
        picker = app.extensions.get("choose_folder", choose_folder)
        selected = picker(folder)
        with lock:
            if selected:
                destination = Path(selected)
                if not destination.is_absolute() or not destination.is_dir():
                    raise ValueError("Select an available folder.")
                temp = setting.with_name("paste-folder-" + uuid4().hex + ".tmp")
                try:
                    temp.write_text(str(destination), encoding="utf-8")
                    temp.replace(setting)
                finally:
                    temp.unlink(missing_ok=True)
                folder = str(destination)
                if request.get_json().get("enable") is True:
                    enabled = True
            return jsonify(state())

    @app.post("/api/paste-folder/enable")
    def enable():
        nonlocal enabled
        value = request.get_json().get("enabled")
        with lock:
            if type(value) is not bool or value and not folder:
                raise ValueError("Choose a paste folder first.")
            enabled = value
            return jsonify(state())

    @app.post("/api/paste-folder/open")
    def open_selected():
        with lock:
            selected = folder
        if not selected or not Path(selected).is_dir():
            raise ValueError(f"Paste folder unavailable: {selected}")
        opener = app.extensions.get("open_folder") or getattr(os, "startfile", None)
        if not opener:
            raise ValueError("Open the paste folder in your file manager.")
        try:
            opener(selected)
        except OSError as exc:
            raise ValueError(f"Could not open paste folder: {selected}") from exc
        return jsonify(opened=True)

    @app.post("/api/paste-folder/capture")
    def save_capture():
        source = request.get_json()
        with lock:
            if not enabled:
                return jsonify(saved=False)
            if source.get("expectedFolder", folder) != folder:
                raise ValueError("The paste folder changed before this image finished opening.")
            destination = Path(folder)
        with workspace.lock:
            pixels, _ = workspace.image_png(document_id=source.get("id"), asset_id=source.get("assetId"))
        prefix = f"Clipboard-{date.today():%Y-%m-%d}-"
        index = 1
        try:
            while True:
                target = destination / f"{prefix}{index:03}.png"
                try:
                    stream = target.open("xb")
                except FileExistsError:
                    index += 1
                    continue
                try:
                    with stream:
                        stream.write(pixels)
                except OSError:
                    target.unlink(missing_ok=True)
                    raise
                return jsonify(saved=True, name=target.name)
        except OSError as exc:
            raise ValueError(f"Could not save PNG to {destination}.") from exc

    return state
