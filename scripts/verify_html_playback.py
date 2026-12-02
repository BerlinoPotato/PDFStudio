"""Exercise the compiled read-only HTML viewer in its own WebView2 session."""
import argparse
import os
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("native_folder", type=Path, help="folder containing PDFStudio.exe and its WebView2 runtime DLLs")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="pdfstudio-playback-check-") as temp:
        stage = Path(temp)
        for name in ("PDFStudio.exe", "Microsoft.Web.WebView2.Core.dll", "Microsoft.Web.WebView2.WinForms.dll", "WebView2Loader.dll"):
            shutil.copy2(args.native_folder / name, stage / name)
        course = stage / "Course"
        assets = course / "assets"
        assets.mkdir(parents=True)
        (assets / "script.js").write_text("window.localScript = true", encoding="utf-8")
        (assets / "later.htm").write_text("<p>Delayed fragment</p>", encoding="utf-8")
        with wave.open(str(assets / "clip.wav"), "wb") as stream:
            stream.setparams((1, 1, 8000, 0, "NONE", ""))
            stream.writeframes(b"\x80" * 32000)
        entry = course / "Training Brief.htm"
        entry.write_text("""<!doctype html><script src="assets/script.js"></script>
<audio id="audio" preload="auto" controls src="assets/clip.wav"></audio>
<button onclick="fetch('assets/later.htm').then(r=>r.text()).then(t=>result.innerHTML=t)">More</button><div id="result"></div>
<script>fetch('missing.htm').then(r=>window.missingStatus=r.status);
fetch('assets/clip.wav',{headers:{Range:'bytes=2-4'}}).then(async r=>window.rangeResult=[r.status,(await r.arrayBuffer()).byteLength].join('/'));
fetch('assets/later.htm',{method:'POST'}).then(r=>window.writeStatus=r.status);</script>""", encoding="utf-8")
        source = stage / "Probe.cs"
        source.write_text(r"""
using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
class Probe {
  [STAThread] static int Main(string[] args) {
    Application.EnableVisualStyles();
    var owner = new Form(); int result = 1;
    owner.Shown += async (s,e) => {
      try {
        var type = Assembly.LoadFrom(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"PDFStudio.exe")).GetType("HtmlViewer",true);
        type.GetMethod("Open",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{args[0],owner,null,null});
        var form = owner.OwnedForms.Single();
        var browser = form.Controls.OfType<WebView2>().Single();
        await Wait(browser,"localScript && audio.readyState>=1 && missingStatus===404 && writeStatus===403 && rangeResult==='206/3'");
        await browser.ExecuteScriptAsync("document.querySelector('button').click(); audio.currentTime=2;");
        await Wait(browser,"result.textContent==='Delayed fragment' && audio.currentTime>=2 && !audio.seeking");
        if (browser.CoreWebView2.Settings.IsWebMessageEnabled || browser.CoreWebView2.Settings.AreHostObjectsAllowed)
          throw new Exception("Native bridge is enabled.");
        if (await browser.ExecuteScriptAsync("[window.showOpenFilePicker,window.showSaveFilePicker,window.showDirectoryPicker].every(x=>x===undefined)") != "true") throw new Exception("Untrusted content has access to native file picker APIs.");
        Console.WriteLine("PASS nested script, delayed GET, missing resource, denied POST, byte range, seek and native bridge isolation");
        result=0;
      } catch(Exception error) { Console.Error.WriteLine(error); }
      finally { owner.Close(); }
    };
    Application.Run(owner); return result;
  }
  static async Task Wait(WebView2 browser,string condition) {
    var end = DateTime.UtcNow.AddSeconds(30);
    while (DateTime.UtcNow < end) {
      if (browser.CoreWebView2 != null && (await browser.ExecuteScriptAsync("Boolean("+condition+")"))=="true") return;
      await Task.Delay(200);
    }
    throw new Exception("Timed out: "+condition+"; diagnostics: "+ (browser.CoreWebView2==null ? "no core" : await browser.ExecuteScriptAsync(
      "[location.href, document.title, document.body.innerText,window.localScript, window.missingStatus, window.writeStatus, window.rangeResult, document.querySelector('audio')?.readyState, document.querySelector('audio')?.error?.message]")));
  }
}
""", encoding="utf-8")
        compiler = Path(os.environ["WINDIR"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
        subprocess.run([str(compiler), "/nologo", "/platform:x64", "/r:System.Windows.Forms.dll",
                        "/r:Microsoft.Web.WebView2.Core.dll", "/r:Microsoft.Web.WebView2.WinForms.dll",
                        "/out:Probe.exe", "Probe.cs"], cwd=stage, check=True)
        subprocess.run([str(stage / "Probe.exe"), str(entry)], cwd=stage, check=True, timeout=80)


if __name__ == "__main__":
    main()
