import os
from pathlib import Path
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(os.name != "nt", reason="uses the Windows native viewer")
def test_native_resource_session(tmp_path):
    project = tmp_path / "Unit A"
    project.mkdir()
    entry = project / "Training Brief.htm"
    entry.write_bytes(b"entry")
    shared = tmp_path / "media"
    shared.mkdir()
    (shared / "clip.mp4").write_bytes(b"0123456789")
    harness = tmp_path / "Check.cs"
    harness.write_text(r"""
using System;
using System.IO;
class Check {
  static string Read(HtmlResources p, Uri u) {
    using (var f = p.Open(u))
    using (var r = new StreamReader(f)) return r.ReadToEnd();
  }
  static int Main(string[] args) {
    var p = new HtmlResources(args[0]);
    if (Read(p, p.Entry) != "entry") return 1;
    var asset = new Uri(p.Entry, "../media/clip.mp4");
    if (p.CanRead(asset)) return 2;
    p.Grant(Path.GetDirectoryName(args[1]));
    if (Read(p, asset) != "0123456789") return 3;
    if (new HtmlResources(args[0]).CanRead(asset)) return 4;
    if (p.CanRead(new Uri("http://127.0.0.1/"))) return 5;
    if (p.CanRead(new Uri(p.Entry, "through/clip.mp4"))) return 6;
    var missing = new Uri(p.Entry, "lost.mp4");
    p.Locate(missing, args[1]);
    if (Read(p, missing) != "0123456789") return 7;
    if (Read(p, new Uri(p.Entry,"/Training%20Brief.htm")) != "entry") return 8;
    long start, count;
    if (!HtmlResources.Range("bytes=3-6",10,out start,out count) || start!=3 || count!=4) return 9;
    if (HtmlResources.Range("bytes=99-",10,out start,out count)) return 10;
    var aliased = new HtmlResources(Path.Combine(args[2],"Training Brief.htm"));
    if (Read(aliased,aliased.Entry) != "entry") return 11;
    if (p.CanRead(new Uri(p.Entry,"../unit%20a/Training%20Brief.htm"))) return 12;
    return 0;
  }
}
""", encoding="utf-8")
    subprocess.run(["cmd", "/c", "mklink", "/J", str(project / "through"), str(shared)], check=True)
    alias = tmp_path / "selected alias"
    subprocess.run(["cmd", "/c", "mklink", "/J", str(alias), str(project)], check=True)
    source = ROOT / "native/HtmlResources.cs"
    assert source.exists(), "native local resource sessions are missing"
    exe = tmp_path / "Check.exe"
    compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    subprocess.run([str(compiler), "/nologo", "/out:" + str(exe), str(source), str(harness)], check=True)
    subprocess.run([str(exe), str(entry), str(shared / "clip.mp4"), str(alias)], check=True)
