from pdfstudio.app import create_app


def test_reminders_persist_across_launches_with_independent_defaults(tmp_path):
    data = tmp_path / "data"
    app = create_app(data, testing=True)
    headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
    client = app.test_client()
    assert all(client.get("/api/config", headers=headers).json["preferences"].values())
    saved = client.post("/api/preferences", headers=headers, json={"confirmQuit": False}).json
    assert not saved["confirmQuit"] and saved["confirmCloseDocument"] and saved["confirmRefreshPdf"]
    assert client.post("/api/preferences", headers=headers, json={"confirmQuit": "false"}).status_code == 400
    assert client.post("/api/preferences", headers=headers, json={"everything": False}).status_code == 400
    app.extensions["workspace"].close()
    another = create_app(data, testing=True)
    try:
        headers = {"X-Studio-Token": another.config["STUDIO_TOKEN"]}
        client = another.test_client()
        assert client.get("/api/config", headers=headers).json["preferences"] == saved
        assert client.post("/api/preferences", headers=headers, json=dict.fromkeys(saved, True)).json == dict.fromkeys(saved, True)
    finally:
        another.extensions["workspace"].close()


def test_invalid_preference_file_falls_back_to_reminders_enabled(tmp_path):
    from pdfstudio.preferences import Preferences
    preferences = Preferences(tmp_path)
    preferences.path.write_text("not valid JSON", encoding="utf-8")
    assert all(preferences.read().values())


def test_legacy_profile_defaults_to_tray_and_exposes_current_setting_to_each_window(tmp_path):
    (tmp_path / "preferences.json").write_text('{"confirmQuit":false}', encoding="utf-8")
    app = create_app(tmp_path, testing=True)
    second = create_app(tmp_path, testing=True)
    try:
        first_client, second_client = app.test_client(), second.test_client()
        headers = {"X-Studio-Token": app.config["STUDIO_TOKEN"]}
        other_headers = {"X-Studio-Token": second.config["STUDIO_TOKEN"]}
        prefs = first_client.get("/api/config", headers=headers).json["preferences"]
        assert prefs.get("keepReadyInTray") is True and prefs["confirmQuit"] is False
        saved = first_client.post("/api/preferences", headers=headers, json={"keepReadyInTray": False})
        assert saved.status_code == 200 and saved.json["confirmQuit"] is False
        assert second_client.get("/api/preferences", headers=other_headers).json["keepReadyInTray"] is False
        assert second_client.post("/api/preferences", headers=other_headers, json={"keepReadyInTray": True}).status_code == 200
        assert first_client.get("/api/preferences", headers=headers).json["keepReadyInTray"] is True
    finally:
        for instance in (app, second):
            instance.extensions["workspace"].close()


def test_overlapping_independent_window_writes_preserve_both_changes(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from time import sleep
    from pdfstudio.preferences import Preferences

    first, second = Preferences(tmp_path), Preferences(tmp_path)
    both_ready = Barrier(2)
    original_read = Preferences._read

    def slow_read(store):
        snapshot = original_read(store)
        sleep(0.08)
        return snapshot

    monkeypatch.setattr(Preferences, "_read", slow_read)

    def change(store, key):
        both_ready.wait(timeout=3)
        return store.update({key: False})

    with ThreadPoolExecutor(2) as executor:
        changes = [executor.submit(change, store, key) for store, key in
                   ((first, "confirmQuit"), (second, "confirmCloseDocument"))]
        for pending in changes:
            pending.result()
    current = first.read()
    assert current["confirmQuit"] is False and current["confirmCloseDocument"] is False


def test_reading_profile_with_unavailable_write_lock_preserves_saved_settings(tmp_path):
    from pdfstudio.preferences import Preferences
    (tmp_path / "preferences.json").write_text('{"keepReadyInTray":false}', encoding="utf-8")
    (tmp_path / "preferences.lock").mkdir()
    assert Preferences(tmp_path).read()["keepReadyInTray"] is False
