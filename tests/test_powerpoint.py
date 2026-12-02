"""Fast export, fallback, and cancellation without affecting Office sessions."""
import subprocess
import threading
from pathlib import Path

import pytest

from pdfstudio import powerpoint, utilities
from pdfstudio.processes import ConversionCancelled


@pytest.mark.parametrize('extension', ['.pptx', '.PPT', '.docx'])
def test_powerpoint_preferred_only_for_presentations(tmp_path, monkeypatch, extension):
    source, destination = tmp_path / ('deck' + extension), tmp_path / 'result'
    result = destination / 'deck.pdf'
    calls = []
    def fast(*args, **kwargs):
        calls.append('powerpoint')
        return result
    def fallback(*args, **kwargs):
        calls.append('libreoffice')
        return result
    monkeypatch.setattr(powerpoint, 'powerpoint_to_pdf', fast)
    monkeypatch.setattr(utilities, 'libreoffice_to_pdf', fallback)
    assert utilities.office_to_pdf(source, destination) == result
    assert calls == (['libreoffice'] if extension == '.docx' else ['powerpoint'])


def test_missing_or_failed_powerpoint_falls_back(tmp_path, monkeypatch):
    calls = []
    cancel = threading.Event()
    monkeypatch.setattr(powerpoint, 'powerpoint_to_pdf', lambda *a, **kw: None)
    monkeypatch.setattr(utilities, 'libreoffice_to_pdf', lambda *a, **kw: calls.append(kw) or 'pdf')
    assert utilities.office_to_pdf(tmp_path / 'deck.pptx', tmp_path, cancel=cancel) == 'pdf'
    assert calls == [{'cancel': cancel}]


def test_cancel_does_not_start_fallback(tmp_path, monkeypatch):
    cancel = threading.Event()
    cancel.set()
    monkeypatch.setattr(utilities, 'libreoffice_to_pdf', lambda *a, **kw: pytest.fail('Cancelled job fell back'))
    with pytest.raises(ConversionCancelled):
        utilities.office_to_pdf(tmp_path / 'deck.pptx', tmp_path, cancel=cancel)


@pytest.mark.parametrize('outcome', ['success', 'failed', 'invalid', 'cancel', 'timeout'])
def test_helper_uses_private_copy_and_retains_it_until_cleanup(tmp_path, monkeypatch, outcome):
    source = tmp_path / 'original.pptx'
    source.write_bytes(b'original presentation')
    finished, reaped = threading.Event(), threading.Event()
    state = {}
    cancel = threading.Event()
    class Process:
        def __init__(self, args, **options):
            state['folder'] = Path(args[1]).parent
            state['cancel'] = Path(args[3])
            assert Path(args[1]).read_bytes() == source.read_bytes()
            assert Path(args[1]) != source
            Path(args[2]).write_bytes(b'bad' if outcome == 'invalid' else b'%PDF-test')
            self.returncode = 1 if outcome == 'failed' else 0
            self.pending = outcome in {'cancel', 'timeout'}
            if outcome == 'cancel': cancel.set()
        def poll(self):
            return None if self.pending else self.returncode
        def wait(self):
            assert finished.wait(5)
            return 0
    def cleanup(process, temporary):
        try: powerpoint._finish_original(process, temporary)
        finally: reaped.set()
    monkeypatch.setattr(powerpoint, 'converter_binary', lambda: Path('helper.exe'))
    monkeypatch.setattr(subprocess, 'Popen', Process)
    monkeypatch.setattr(powerpoint, '_finish_original', powerpoint._finish, raising=False)
    monkeypatch.setattr(powerpoint, '_finish', cleanup)
    try:
        if outcome == 'cancel':
            with pytest.raises(ConversionCancelled):
                powerpoint.powerpoint_to_pdf(source, tmp_path / 'out', cancel=cancel)
        else:
            result = powerpoint.powerpoint_to_pdf(source, tmp_path / 'out', timeout=0)
            if outcome == 'success': assert result.read_bytes() == b'%PDF-test'
            else: assert result is None
        assert source.read_bytes() == b'original presentation'
        if outcome in {'cancel', 'timeout'}:
            assert state['cancel'].exists() and state['folder'].exists()
        else:
            assert not state['folder'].exists()
    finally:
        finished.set()
        if outcome in {'cancel', 'timeout'}:
            assert reaped.wait(5)
            assert not state['folder'].exists()
