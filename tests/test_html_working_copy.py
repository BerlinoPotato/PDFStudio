import os
from pathlib import Path
import subprocess

import pytest


@pytest.mark.skipif(os.name != "nt", reason="Native Windows filesystem integration")
def test_working_copy(tmp_path):
    root = Path(__file__).resolve().parents[1]
    source = root / "native" / "HtmlWorkingCopy.cs"
    assert source.exists(), "Native working-copy support is missing"
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    exe = tmp_path / "WorkingCopyTests.exe"
    subprocess.run([str(compiler), "/nologo", "/r:System.Windows.Forms.dll",
                    "/out:" + str(exe), str(source),
                    str(root / "tests/native/HtmlWorkingCopyTests.cs")], check=True)
    import _winapi

    project = tmp_path / "linked project"
    project.mkdir()
    outside = tmp_path / "shared assets"
    outside.mkdir()
    (project / "entry.htm").write_text("source")
    _winapi.CreateJunction(str(outside), str(project / "linked assets"))
    zone_source = tmp_path / "downloaded.htm"
    zone_source.write_text("Downloaded document")
    zone = b"[ZoneTransfer]\r\nZoneId=3\r\n"
    Path(str(zone_source) + ":Zone.Identifier").write_bytes(zone)
    subprocess.run([str(exe), str(tmp_path)], check=True)
    for name in ("copied download.htm", "saved download.htm", "downloaded.htm"):
        assert Path(str(tmp_path / name) + ":Zone.Identifier").read_bytes() == zone


