import subprocess
import sys
from pathlib import Path

from pdfstudio import utilities


def test_empty_app_does_not_load_spreadsheet_stack(tmp_path):
    result = subprocess.run([sys.executable, '-c',
        'import sys; from pathlib import Path; from pdfstudio.app import create_app; '
        'app=create_app(Path(sys.argv[1]), testing=True); '
        'assert "openpyxl" not in sys.modules; assert "numpy" not in sys.modules; '
        'assert "pymupdf" not in sys.modules; assert "fitz" not in sys.modules; '
        'app.extensions["workspace"].close()', str(tmp_path)], capture_output=True, text=True)
    assert result.returncode == 0, result.stderr


def test_known_office_binary_does_not_scan_runtime(tmp_path, monkeypatch):
    binary = tmp_path / 'vendor/libreoffice/program/soffice.com'
    binary.parent.mkdir(parents=True)
    binary.touch()
    monkeypatch.delenv('PDFSTUDIO_SOFFICE', raising=False)
    monkeypatch.setattr(utilities, 'app_root', lambda: tmp_path)
    def no_scan(*args, **kwargs):
        raise AssertionError('Known runtime must not trigger a recursive scan')
    monkeypatch.setattr(Path, 'glob', no_scan)
    assert utilities.office_binary() == binary
