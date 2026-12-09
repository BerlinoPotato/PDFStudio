"""Exercise the HTML editor in the specified built desktop host using real WebView2."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("host", type=Path)
parser.add_argument("--atlas", type=Path, help="Exercise a disposable copy of this 75-record HTML document")
parser.add_argument("--bulk-close", action="store_true", help="Check live HTML editor inspection and confirmed bulk discard")
args = parser.parse_args()
host = args.host.resolve()
runtime = next(folder for folder in (host.parent, host.parent / "_internal", root / "vendor/native-host")
               if (folder / "Microsoft.Web.WebView2.WinForms.dll").exists())
compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
with tempfile.TemporaryDirectory(prefix="html-editor-") as temp:
    qa = Path(temp)
    for name in ("Microsoft.Web.WebView2.WinForms.dll", "Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll"):
        shutil.copyfile(runtime / name, qa / name)
    exe = qa / "HtmlEditorAcceptance.exe"
    subprocess.run([str(compiler), "/nologo", "/platform:x64", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
                    *["/r:" + str(dll) for dll in qa.glob("Microsoft.*.dll")], "/out:" + str(exe),
                    str(root / "tests/native/HtmlEditorAcceptance.cs"), str(root / "tests/native/HtmlCloseAllAcceptance.cs")], check=True)
    extra = ["bulk-close"] if args.bulk_close else []
    if args.atlas:
        before = hashlib.sha256(args.atlas.read_bytes()).digest()
        source = qa / "source"
        source.mkdir()
        shutil.copy2(args.atlas, source / "atlas.html")
        extra = ["atlas"]
    try:
        result = subprocess.run([str(exe), str(host), str(qa), *extra], check=True,
                                stdout=subprocess.PIPE, text=True, timeout=120)
        print(result.stdout, end="")
        if args.atlas and "PASS 75 rendered cards" not in result.stdout:
            raise RuntimeError("The Atlas acceptance case did not run")
    finally:
        if args.atlas and hashlib.sha256(args.atlas.read_bytes()).digest() != before:
            raise RuntimeError("Atlas source changed during acceptance")
