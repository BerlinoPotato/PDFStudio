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
fetch('assets/later.htm',{method:'POST'}).then(r=>window.writeStatus=r.status);
try { new Function('return 1')(); } catch (error) { window.evalDenied = error.name === 'EvalError'; }
const blobScript = document.createElement('script');
blobScript.src = URL.createObjectURL(new Blob(['window.blobLoaded = true'], {type:'text/javascript'}));
blobScript.onerror = () => { window.blobDenied = true; };
document.body.append(blobScript);</script>""", encoding="utf-8")
        (course / "Bundle.htm").write_text("""<!doctype html><meta charset="utf-8"><body><output></output>
<script type="__bundler/manifest">{}</script>
<script type="__bundler/template">"return 6 * 7"</script>
<script>
const template = JSON.parse(document.querySelector('script[type="__bundler/template"]').textContent);
const code = "document.querySelector('output').textContent = new Function(" + JSON.stringify(template) + ")()";
const script = document.createElement('script');
script.src = URL.createObjectURL(new Blob([code], {type:'text/javascript'}));
document.body.append(script);
</script>""", encoding="utf-8")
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
    var owner = new Form { Text="PDF Studio playback verification" }; int result = 1;
    owner.Shown += async (s,e) => {
      try {
        var assembly = Assembly.LoadFrom(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"PDFStudio.exe"));
        var workspace = assembly.GetType("HtmlWorkspace");
        if(workspace==null) throw new Exception("Host has no in-window HTML workspace.");
        var dock=(Control)Activator.CreateInstance(workspace, BindingFlags.Instance|BindingFlags.Public|BindingFlags.NonPublic, null, new object[]{owner,(Action<object>)(m=>{})},null);
        owner.Controls.Add(dock);
        var command=workspace.GetMethod("Command",BindingFlags.Instance|BindingFlags.NonPublic);
        var layout=new System.Collections.Generic.Dictionary<string,object>{
          {"type","html-workspace-layout"},{"x",10},{"y",20},{"width",240},{"height",180},
          {"viewportWidth",owner.ClientSize.Width},{"viewportHeight",owner.ClientSize.Height}
        };
        await (Task)command.Invoke(dock,new object[]{layout});
        var type = assembly.GetType("HtmlViewer",true);
        Console.WriteLine("Opening reader");
        type.GetMethod("Open",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{args[0],owner,null,null});
        var form = Descendants(owner).OfType<Form>().Single();
        if(form.TopLevel || owner.OwnedForms.Length != 0) throw new Exception("Viewer opened in a separate window.");
        if(form.Controls.OfType<ToolStrip>().SelectMany(bar=>bar.Items.Cast<ToolStripItem>())
              .Any(item=>item.Text=="v"+Application.ProductVersion))
          throw new Exception("Reader duplicates the main workspace version label.");
        var browser = form.Controls.OfType<WebView2>().Single();
        Console.WriteLine("Awaiting document");
        await Wait(browser,"localScript && audio.readyState>=1 && missingStatus===404 && writeStatus===403 && rangeResult==='206/3'");
        await Wait(browser,"window.evalDenied && window.blobDenied && !window.blobLoaded");
        await browser.ExecuteScriptAsync("document.querySelector('button').click(); audio.currentTime=2;");
        Console.WriteLine("Testing presentation shortcuts");
        browser.Focus();
        if(await browser.ExecuteScriptAsync("typeof window.pdfStudioInput") != "\"undefined\"") throw new Exception("Untrusted page can access isolated input binding.");
        await browser.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown',{key:'F11',bubbles:true}))");
        await Task.Delay(100);
        if(owner.FormBorderStyle==FormBorderStyle.None) throw new Exception("Synthetic page event started presentation.");
        await Key(browser,"F11",122);
        await Task.Delay(500);
        if(owner.FormBorderStyle!=FormBorderStyle.None || !form.Visible) throw new Exception("Presentation did not fill the host.");
        await Key(browser,"Escape",27);
        await Task.Delay(500);
        if(owner.FormBorderStyle==FormBorderStyle.None || !Object.ReferenceEquals(browser,form.Controls.OfType<WebView2>().Single())) throw new Exception("Presentation lost the original viewer.");
        await Wait(browser,"result.textContent==='Delayed fragment' && audio.currentTime>=2 && !audio.seeking");
        if (browser.CoreWebView2.Settings.IsWebMessageEnabled || browser.CoreWebView2.Settings.AreHostObjectsAllowed)
          throw new Exception("Native bridge is enabled.");
        if (await browser.ExecuteScriptAsync("[window.showOpenFilePicker,window.showSaveFilePicker,window.showDirectoryPicker].every(x=>x===undefined)") != "true") throw new Exception("Untrusted content has access to native file picker APIs.");
        var secondPath=Path.Combine(Path.GetDirectoryName(args[0]),"Bundle.htm");
        type.GetMethod("Open",BindingFlags.Static|BindingFlags.NonPublic).Invoke(null,new object[]{secondPath,owner,null,null});
        var second=Descendants(owner).OfType<Form>().Single(f=>f!=form);
        var otherBrowser=second.Controls.OfType<WebView2>().Single();
        await Wait(otherBrowser,"document.querySelector('output')?.textContent==='42'");
        await Key(otherBrowser,"F11",122);
        await Task.Delay(300);
        if(owner.FormBorderStyle!=FormBorderStyle.None) throw new Exception("Second reader did not present.");
        second.Close();
        if(owner.FormBorderStyle==FormBorderStyle.None || !form.Visible) throw new Exception("Closing the presented reader did not restore the window and remaining file.");
        Console.WriteLine("PASS embedded reader, F11/Escape, retained page state, close while presenting, remaining-file selection, nested script, delayed GET, missing resource, denied POST, byte range, seek and native bridge isolation");
        Console.WriteLine("PASS bundle blob script and template compilation, ordinary-page script restrictions");
        result=0;
      } catch(Exception error) { Console.Error.WriteLine(error); }
      finally { owner.Close(); }
    };
    Application.Run(owner); return result;
  }
  static async Task Key(WebView2 browser,string key,int vk) {
    foreach(var kind in new[]{"rawKeyDown","keyUp"})
      await browser.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchKeyEvent",
        "{\"type\":\""+kind+"\",\"key\":\""+key+"\",\"code\":\""+key+"\",\"windowsVirtualKeyCode\":"+vk+"}");
  }
  static System.Collections.Generic.IEnumerable<Control> Descendants(Control parent) {
    foreach(Control child in parent.Controls) {yield return child;foreach(var nested in Descendants(child)) yield return nested;}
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
        subprocess.run([str(compiler), "/nologo", "/platform:x64", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll",
                        "/r:Microsoft.Web.WebView2.Core.dll", "/r:Microsoft.Web.WebView2.WinForms.dll",
                        "/out:Probe.exe", "Probe.cs"], cwd=stage, check=True)
        subprocess.run([str(stage / "Probe.exe"), str(entry)], cwd=stage, check=True, timeout=80)


if __name__ == "__main__":
    main()
