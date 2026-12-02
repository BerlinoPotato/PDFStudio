"""Exercise the HTML editor in the specified built desktop host using real WebView2."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("host", type=Path)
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
    subprocess.run([str(compiler), "/nologo", "/platform:x64", "/r:System.Windows.Forms.dll",
                    *["/r:" + str(dll) for dll in qa.glob("Microsoft.*.dll")], "/out:" + str(exe),
                    str(root / "tests/native/HtmlEditorAcceptance.cs")], check=True)
    subprocess.run([str(exe), str(host), str(qa)], check=True, timeout=90)
