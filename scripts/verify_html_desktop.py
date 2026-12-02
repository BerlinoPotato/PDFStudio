"""Exercise a real, isolated Windows desktop session using synthetic local files."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import time
from urllib.parse import unquote, urlsplit
from urllib.request import build_opener, ProxyHandler, Request
import wave

import fitz
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HTTP = build_opener(ProxyHandler({}))


def wait(label, predicate, child, timeout=55):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if child.poll() is not None:
            raise AssertionError(f"Desktop process exited during {label} ({child.returncode})")
        value = predicate()
        if value:
            return value
        time.sleep(.15)
    raise AssertionError(f"Timed out during {label}")


def fixture(base, distribution):
    project = base / "lesson"
    assets = project / "assets"
    assets.mkdir(parents=True)
    (assets / "htmx.min.js").write_bytes(distribution.read_bytes())
    (assets / "lesson.js").write_text("document.body.dataset.lesson = 'ready'")
    (assets / "answer.html").write_text('<strong id="answer">Local fragment loaded</strong>')
    (assets / "lesson.css").write_text("h1 { color: rgb(12, 34, 56) }")
    (base / "shared").mkdir()
    (base / "shared" / "lesson.txt").write_text("Granted shared resource")
    with wave.open(str(assets / "sample.wav"), "wb") as audio:
        audio.setparams((1, 2, 8000, 0, "NONE", ""))
        audio.writeframes(bytes(2 * 8000 * 8))
    entry = project / "Training Brief.htm"
    entry.write_text("""<!doctype html><meta charset="utf-8"><title>Training Brief</title>
<link rel="stylesheet" href="assets/lesson.css"><script src="assets/htmx.min.js"></script>
<h1>Training brief</h1><p>Day one</p><button hx-get="assets/answer.html" hx-target="#result">Show answer</button>
<div id="result"></div><audio id="media" src="assets/sample.wav" controls></audio>
<button onclick="document.querySelector('audio').play()">Play sample</button><script src="assets/lesson.js"></script>""")
    pdf = base / "Mixed drop.pdf"
    with fitz.open() as document:
        document.new_page().insert_text((40, 60), "Offline mixed drop verification")
        document.save(pdf)
    return entry, pdf


def debugger(temp, pattern, child, pw, exclude=()):
    def locate():
        for path in temp.glob(pattern + "/**/DevToolsActivePort"):
            if path in exclude:
                continue
            try:
                port, resource = path.read_text().splitlines()[:2]
                if port.isdigit() and 0 < int(port) <= 65535 and resource.startswith("/devtools/browser/"):
                    return "ws://127.0.0.1:" + port + resource
            except (OSError, ValueError):
                pass
        return None
    endpoint = wait(pattern + " debug profile", locate, child)
    return pw.chromium.connect_over_cdp(endpoint,timeout=20000)


def find_page(browser, label, matches, child):
    session = browser.new_browser_cdp_session()
    seen = set()
    def current():
        session.send("Target.getTargets")
        pages = [page for context in browser.contexts for page in context.pages]
        for page in pages:
            host = urlsplit(page.url).hostname
            marker = host if host in ("127.0.0.1",None) else "other"
            if marker not in seen:
                print(f"{label} observed target host: {marker}",flush=True)
                seen.add(marker)
            if matches(host):
                return page
    try:
        return wait(label,current,child)
    finally:
        session.detach()


def native_button(pid, title, button):
    import win32gui
    import win32process

    deadline = time.monotonic() + 15
    hwnd = None
    while time.monotonic() < deadline and hwnd is None:
        owned = {}
        def collect(handle, _):
            if win32process.GetWindowThreadProcessId(handle)[1] == pid and win32gui.IsWindowVisible(handle):
                owned[win32gui.GetWindowText(handle)] = handle
        win32gui.EnumWindows(collect,None)
        hwnd = owned.get(title)
        if hwnd is None:
            time.sleep(.1)
    if hwnd is None:
        raise AssertionError(f"Missing test window {title}. Visible test windows: {list(owned)}")
    import win32con
    import win32api
    native = []
    def find_button(handle, _):
        if (win32process.GetWindowThreadProcessId(handle)[1] == pid and win32gui.GetClassName(handle) == "Button"
                and win32gui.GetWindowText(handle).replace("&","") == button
                and win32gui.IsWindowEnabled(handle) and win32gui.IsWindowVisible(handle)):
            native.append(handle)
    win32gui.EnumChildWindows(hwnd,find_button,None)
    if len(native) == 1:
        win32gui.PostMessage(native[0],win32con.BM_CLICK,0,0)
        return
    if title.endswith("PDF Studio"):
        candidates = []
        def toolbar(handle, _):
            if win32gui.IsWindowVisible(handle) and "combobox" in win32gui.GetClassName(handle).lower():
                parent = win32gui.GetParent(handle)
                left,top,right,bottom = win32gui.GetWindowRect(parent)
                if right-left > 300 and 10 < bottom-top < 80 and parent not in candidates:
                    candidates.append(parent)
        win32gui.EnumChildWindows(hwnd,toolbar,None)
        if len(candidates) == 1:
            hwnd = candidates[0]
    script = r"""
$ErrorActionPreference = "Stop"
if ($env:QA_TOOLBAR -eq 'True') {
    $helper = @"
using System;
using System.Runtime.InteropServices;
using Accessibility;
public class ToolbarItem {
    [DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h,uint id,ref Guid iid,[MarshalAs(UnmanagedType.Interface)]out IAccessible value);
    public static string Locate(long handle,string label){
        var iid=new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); IAccessible root;
        if(AccessibleObjectFromWindow(new IntPtr(handle),0xfffffffc,ref iid,out root)!=0)return null;
        return Walk(root,label,0);
    }
    static string Walk(IAccessible node,string label,int depth) {
        if(node==null || depth>5)return null;
        for(int i=0;i<=node.accChildCount;i++){
            try{
                if(node.get_accName(i)==label) {
                    int x,y,w,h;node.accLocation(out x,out y,out w,out h,i);
                    if(w>0 && h>0)return "CLICK "+(x+w/2)+" "+(y+h/2);
                }
                if(i>0){
                    var child=node.get_accChild(i) as IAccessible;
                    string result=Walk(child,label,depth+1);
                    if(result!=null)return result;
                }
            }catch(COMException){}catch(ArgumentException){}
        }
        return null;
    }
}
"@
    Add-Type -TypeDefinition $helper -ReferencedAssemblies Accessibility
    $point = [ToolbarItem]::Locate([long]$env:QA_HWND,$env:QA_BUTTON)
    if ($point) {Write-Output $point; exit 0}
}
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName UIAutomationClient
$element = [System.Windows.Automation.AutomationElement]
$name = New-Object System.Windows.Automation.PropertyCondition($element::NameProperty,$env:QA_BUTTON)
$w = $element::FromHandle([IntPtr]([long]$env:QA_HWND))
if ($w.Current.ProcessId -ne [int]$env:QA_HOST) { throw "Test window ownership changed." }
$until = [DateTime]::UtcNow.AddSeconds(8)
while ([DateTime]::UtcNow -lt $until) {
    $item = $w.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$name)
    if ($null -ne $item -and $item.Current.IsEnabled) {
        $rect=$item.Current.BoundingRectangle
        Write-Output ("CLICK " + [int]($rect.X+$rect.Width/2) + " " + [int]($rect.Y+$rect.Height/2))
        exit 0
    }
    Start-Sleep -Milliseconds 120
}
$elements = $w.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
$labels = @($elements | Where-Object { $_.Current.Name } | Select-Object -First 30 | ForEach-Object {$_.Current.Name + "=" + $_.Current.IsEnabled})
throw ("Expected control unavailable: " + $env:QA_BUTTON + ". Control labels: " + ($labels -join ", "))
"""
    call = subprocess.Popen(["powershell","-NoProfile","-NonInteractive","-Command",script],
                            env=dict(os.environ,QA_HOST=str(pid),QA_HWND=str(hwnd),QA_BUTTON=button,QA_TOOLBAR=str(title.endswith("PDF Studio"))),
                            creationflags=subprocess.CREATE_NO_WINDOW,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    try:
        output, _ = call.communicate(timeout=40)
    finally:
        if call.poll() is None:
            call.kill()
            call.wait()
    text = output.decode(errors="replace").strip()
    if call.returncode or not text.startswith("CLICK "):
        raise AssertionError(f"Unable to locate {button} in test dialog {title}: {text[:1200]}")
    x, y = map(int,text.split()[1:])
    target = hwnd
    while True:
        local = win32gui.ScreenToClient(target,(x,y))
        _, _, width, height = win32gui.GetClientRect(target)
        if not (0 <= local[0] < width and 0 <= local[1] < height):
            raise AssertionError("Native control point outside its test window")
        child = win32gui.ChildWindowFromPointEx(target,local,win32con.CWP_SKIPINVISIBLE | win32con.CWP_SKIPDISABLED)
        if not child or child == target:
            break
        if win32process.GetWindowThreadProcessId(child)[1] != pid:
            raise AssertionError("Native control belongs to another process")
        target = child
    local = win32gui.ScreenToClient(target,(x,y))
    position = win32api.MAKELONG(*local)
    win32gui.PostMessage(target,win32con.WM_LBUTTONDOWN,win32con.MK_LBUTTON,position)
    win32gui.PostMessage(target,win32con.WM_LBUTTONUP,0,position)


def invoke_dialog(child, actions):
    for title, button in actions:
        native_button(child.pid,title,button)


def studio_window(pid):
    import win32gui
    import win32process

    windows = []
    def collect(hwnd, _):
        if win32process.GetWindowThreadProcessId(hwnd)[1] == pid and win32gui.IsWindowVisible(hwnd):
            windows.append((hwnd, win32gui.GetWindowText(hwnd)))
    win32gui.EnumWindows(collect, None)
    assert len(windows) == 1, f"Expected one visible application window, saw {windows}"
    return windows[0]


def verify_document(viewer, click_selector, result_selector, image_selector=None):
    """Check the supplied document through the reader's real rendering and event path."""
    session = viewer.context.new_cdp_session(viewer)
    errors = set()

    def record(event):
        entry = event["entry"]
        if entry["level"] == "error":
            # Report the failure class without logging document contents or URLs.
            message = entry["text"].lower()
            if "content security policy" in message:
                kind = "blob script" if "blob:" in message and "script" in message else "resource"
                errors.add(f"Content Security Policy blocked {kind}")
            elif entry["source"] == "network":
                name = Path(unquote(urlsplit(entry.get("url", "")).path)).name
                if name == "favicon.ico":
                    resource = "favicon"
                elif "{{" in name:
                    resource = "unexpanded template reference"
                else:
                    suffix = Path(name).suffix.lower()
                    resource = suffix if re.fullmatch(r"\.[a-z0-9]{1,6}", suffix) else "extensionless resource"
                reason = re.search(r"net::err_[a-z_]+|status of [0-9]{3}", message)
                errors.add(f"{resource} network error ({reason.group(0) if reason else 'unspecified'})")
            else:
                errors.add(entry["source"] + " error")

    session.on("Log.entryAdded", record)
    session.send("Log.enable")
    def visible_content():
        return viewer.evaluate("""() => {
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const bounds = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (!node.textContent.trim()) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const rect of range.getClientRects()) {
                    const x = (rect.left + rect.right) / 2, y = (rect.top + rect.bottom) / 2;
                    if (rect.width > 1 && rect.height > 1 && x >= 0 && x < innerWidth && y >= 0 && y < innerHeight
                        && node.parentElement.checkVisibility({opacityProperty: true, visibilityProperty: true})) {
                        bounds.push(rect);
                    }
                }
            }
            const images = [...document.images].filter(img => {
                const rect = img.getBoundingClientRect();
                return rect.right > 0 && rect.left < innerWidth && rect.bottom > 0 && rect.top < innerHeight
                    && rect.width > 0 && rect.height > 0 && img.checkVisibility({opacityProperty: true, visibilityProperty: true});
            });
            return {
                viewport: [innerWidth, innerHeight],
                visibleTextRects: bounds.length,
                visibleImageDimensions: images.map(img => {
                    const rect = img.getBoundingClientRect();
                    return [Math.round(rect.width), Math.round(rect.height), img.naturalWidth, img.naturalHeight];
                }),
                textBounds: bounds.length ? [
                    Math.floor(Math.min(...bounds.map(r => r.left))),
                    Math.floor(Math.min(...bounds.map(r => r.top))),
                    Math.ceil(Math.max(...bounds.map(r => r.right))),
                    Math.ceil(Math.max(...bounds.map(r => r.bottom)))
                ] : []
            };
        }""")

    try:
        control = viewer.locator(click_selector)
        control.wait_for(state="visible", timeout=25000)
        if image_selector:
            viewer.locator(image_selector).wait_for(state="visible", timeout=10000)
            viewer.wait_for_function("""selector => {
                const image = document.querySelector(selector);
                return image && image.complete && image.naturalWidth > 0 && image.naturalHeight > 0;
            }""", arg=image_selector, timeout=10000)
        result = viewer.locator(result_selector)
        assert not result.is_visible(), "Post-click state already visible"
        print("Initial visible content:", visible_content(), flush=True)
        control.click(timeout=10000)
        result.wait_for(state="visible", timeout=10000)
        print("Post-click visible content:", visible_content(), flush=True)
        print("PASS  Document rendered its navigation control and responded to a click", flush=True)
    finally:
        session.detach()
        for error in sorted(errors):
            print("Reader diagnostic: " + error, flush=True)


def run(exe, source, htmx, dialogs, expected_version=None, document=None, click_selector=None, result_selector=None,
        asset_directory=None, image_selector=None):
    with tempfile.TemporaryDirectory(prefix="pdfstudio-desktop-qa-",ignore_cleanup_errors=True) as directory:
        base = Path(directory)
        temp, data = base / "temp", base / "data"
        temp.mkdir()
        entry, pdf = fixture(base, htmx)
        if document:
            original_digest = hashlib.sha256(document.read_bytes()).digest()
            entry = base / "source" / document.name
            entry.parent.mkdir()
            shutil.copyfile(document, entry)
            if asset_directory:
                assets = document.resolve().parent / asset_directory
                if assets.resolve().parent != document.resolve().parent or assets.name != asset_directory:
                    raise ValueError("Expected a sibling asset directory name")
                shutil.copytree(assets, entry.parent / assets.name)
        originals = {p: hashlib.sha256(p.read_bytes()).digest() for p in base.rglob("*") if p.is_file()}
        env = dict(os.environ, TEMP=str(temp), TMP=str(temp),
                   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-address=127.0.0.1 --remote-debugging-port=0")
        if source:
            env.update(PDFSTUDIO_ENGINE_OVERRIDE=str(ROOT / "build/desktop-venv/Scripts/python.exe"),
                       PDFSTUDIO_ENGINE_SCRIPT=str(ROOT / "run.py"))
        child = subprocess.Popen([str(exe), "--data-dir", str(data)],env=env,stdout=subprocess.DEVNULL,
                                 stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
        try:
            with sync_playwright() as pw:
                studio_browser = debugger(temp,"pdfstudio-webview-*",child,pw)
                context = studio_browser.contexts[0]
                studio = find_page(studio_browser,"Studio startup",lambda host: host == "127.0.0.1",child)
                wait("native drop bridge", lambda: studio.evaluate(
                    "Boolean(window.pdfStudioHtmlDrop === true && document.querySelector('.studio'))"), child)
                if expected_version:
                    wait("backend version displayed in workspace",lambda:
                         studio.locator(".app-version").inner_text().endswith("v"+expected_version),child)
                    print(f"PASS  Workspace displays v{expected_version}",flush=True)
                box = studio.locator(".studio").bounding_box()
                cdp = context.new_cdp_session(studio)
                for event in ("dragEnter","dragOver","drop"):
                    cdp.send("Input.dispatchDragEvent",dict(type=event,x=box["width"]/2,y=box["height"]/2,
                             data=dict(items=[],files=[str(entry),str(pdf)],dragOperationsMask=1)))
                studio.locator(".source-select").filter(has_text=pdf.name).wait_for(timeout=30000)
                html_row = studio.locator(".source-select").filter(has_text=entry.name)
                html_row.wait_for(timeout=15000)
                assert studio.locator(".source-select").count() == 2
                html_row.click()
                print("PASS  Mixed file drop added the HTML and PDF to the workspace",flush=True)
                viewer_browser = debugger(temp,"pdfstudio-html-*",child,pw)
                viewer = find_page(viewer_browser,"Interactive HTML navigation",
                                   lambda host: (host or "").endswith(".invalid"),child)
                if document:
                    verify_document(viewer, click_selector, result_selector, image_selector)
                    return
                wait("local lesson",lambda: viewer.evaluate("Boolean(document.body.dataset.lesson === 'ready' && window.htmx)"),child)
                assert viewer.evaluate("getComputedStyle(document.querySelector('h1')).color") == "rgb(12, 34, 56)"
                assert viewer.locator("#answer").count() == 0
                viewer.get_by_text("Show answer").click()
                viewer.locator("#answer").wait_for(timeout=8000)
                assert viewer.locator("#answer").inner_text() == "Local fragment loaded"
                print("PASS  Original HTML, nested CSS and JavaScript, and an on-demand htmx fragment",flush=True)
                viewer.get_by_text("Play sample").click()
                wait("audio playback",lambda: viewer.evaluate("media.currentTime > 0 && !media.paused"),child)
                viewer.evaluate("media.currentTime = 5")
                wait("audio seek",lambda: viewer.evaluate("!media.seeking && media.currentTime >= 5"),child)
                hwnd, title = studio_window(child.pid)
                studio.locator(".source-select").filter(has_text=pdf.name).click()
                wait("inactive media paused", lambda: viewer.evaluate("media.paused"), child)
                html_row.click()
                assert viewer.locator("#answer").inner_text() == "Local fragment loaded"
                assert viewer.evaluate("media.currentTime >= 5")
                assert studio_window(child.pid)[0] == hwnd
                print("PASS  Switching files preserved fragment and media position in one window",flush=True)
                response = viewer.evaluate("""async () => {
                    const r = await fetch('assets/sample.wav',{headers:{Range:'bytes=44-55'}});
                    return [r.status,r.headers.get('Content-Range'),(await r.arrayBuffer()).byteLength]}""")
                assert response == [206,"bytes 44-55/128044",12], response
                assert viewer.evaluate("fetch('../shared/lesson.txt').then(r=>!r.ok)")
                if dialogs:
                    with viewer.expect_navigation(wait_until="load",timeout=15000):
                        invoke_dialog(child,[(title,"Allow folder"),("Allow folder","Yes")])
                    wait("granted sibling", lambda: viewer.evaluate(
                        "fetch('../shared/lesson.txt').then(r=>r.text())") == "Granted shared resource",child)
                    print("PASS  Trusted native confirmation grants the selected sibling",flush=True)
                assert viewer.evaluate("fetch('assets/absent.txt').then(r=>!r.ok)")
                print("PASS  Media playback, seek, byte ranges, missing asset, and unapproved sibling",flush=True)
                if dialogs:
                    edit = (title,"Edit a copy")
                    invoke_dialog(child,[edit,("Create an editable working copy","Cancel")])
                    copy = entry.with_name("Training Brief - edited.htm")
                    assert not copy.exists()
                    reader_profiles = set(temp.glob("pdfstudio-html-*/**/DevToolsActivePort"))
                    invoke_dialog(child,[edit,("Create an editable working copy","No"),
                                         ("Create a new HTML working copy","Save")])
                    editor_browser = debugger(temp,"pdfstudio-edit-*",child,pw)
                    editor = find_page(editor_browser,"Copy editor",lambda host: host == "editor.pdfstudio.invalid",child)
                    live_browser = debugger(temp,"pdfstudio-html-*",child,pw,reader_profiles)
                    live = find_page(live_browser,"Live working copy",lambda host: (host or "").endswith(".invalid"),child)
                    live.get_by_text("Day one",exact=True).wait_for(timeout=20000)
                    editor.locator("#layout").select_option("static")
                    editor.frame_locator("#canvas").get_by_text("Day one",exact=True).click()
                    editor.locator("#words").fill("Day two")
                    editor.locator("#apply").click()
                    prior = set(temp.glob("pdfstudio-html-*/**/DevToolsActivePort"))
                    editor.locator("#preview").click()
                    preview_browser = debugger(temp,"pdfstudio-html-*",child,pw,prior)
                    preview = find_page(preview_browser,"Unsaved preview",lambda host: (host or "").endswith(".invalid"),child)
                    preview.get_by_text("Day two",exact=True).wait_for(timeout=20000)
                    assert "Day one" in copy.read_text()
                    assert studio_window(child.pid)[0] == hwnd
                    native_button(child.pid,title,"Back to editor")
                    editor.locator("#save").click()
                    wait("working-copy save",lambda: editor.evaluate("!pending && !dirty()"),child)
                    assert "Day two" in copy.read_text()
                    prior = set(temp.glob("pdfstudio-html-*/**/DevToolsActivePort"))
                    for event in ("dragEnter","dragOver","drop"):
                        cdp.send("Input.dispatchDragEvent",dict(type=event,x=box["width"]/2,y=box["height"]/2,
                                 data=dict(items=[],files=[str(copy)],dragOperationsMask=1)))
                    reopened_browser = debugger(temp,"pdfstudio-html-*",child,pw,prior)
                    reopened = find_page(reopened_browser,"Reopened copy",lambda host: (host or "").endswith(".invalid"),child)
                    reopened.get_by_text("Day two",exact=True).wait_for(timeout=8000)
                    assert "Day one" in entry.read_text()
                    print("PASS  Native edit cancellation, standalone copy, source-backed change, unsaved preview, save and reopen",flush=True)
                    html_row.click()
                    editor.frame_locator("#canvas").get_by_text("Day two",exact=True).click()
                    editor.locator("#words").fill("Pending change")
                    studio.get_by_role("button",name="Settings",exact=True).click()
                    studio.get_by_role("button",name="Quit PDF Studio",exact=True).click()
                    studio.get_by_role("dialog").get_by_role("button",name="Quit PDF Studio",exact=True).click()
                    native_button(child.pid,"Unsaved HTML edits","Cancel")
                    wait("canceled quit", lambda: not studio.get_by_role("dialog").count(),child)
                    assert editor.locator("#words").input_value() == "Pending change"
                    assert "Pending change" not in copy.read_text()
                    editor.locator("#save").click()
                    wait("save after canceled quit",lambda: editor.evaluate("!pending && !dirty()"),child)
                    assert "Pending change" in copy.read_text()
                    print("PASS  Canceling Settings exit preserved the pending edit and allowed saving",flush=True)
                assert all(hashlib.sha256(p.read_bytes()).digest() == digest for p,digest in originals.items())
                print("PASS  All source files remain byte-identical",flush=True)
        finally:
            try:
                record = json.loads((data / "desktop-session.json").read_text())
                if record["pid"] == child.pid:
                    request = Request(f"http://127.0.0.1:{int(record['port'])}/api/quit",data=b"{}",
                                      headers={"Content-Type":"application/json","X-Studio-Token":record["token"]})
                    HTTP.open(request,timeout=3).close()
            except (OSError, ValueError, KeyError):
                pass
            try:
                child.wait(timeout=8)
            except subprocess.TimeoutExpired:
                subprocess.run(["taskkill","/T","/F","/PID",str(child.pid)],stdout=subprocess.DEVNULL,
                               stderr=subprocess.DEVNULL,check=False)
                child.wait(timeout=10)
            if document:
                assert all(hashlib.sha256(path.read_bytes()).digest() == original_digest for path in (document, entry))
                print("PASS  Source document and disposable copy retained their original SHA-256", flush=True)


if __name__ == "__main__":
    import ctypes
    ctypes.windll.user32.SetProcessDPIAware()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe",type=Path)
    parser.add_argument("--source",action="store_true")
    parser.add_argument("--htmx",type=Path,default=ROOT / "tests/fixtures/htmx-2.0.11/htmx.min.js")
    parser.add_argument("--dialogs",action="store_true",help="Exercise native permission and copy dialogs through UI Automation")
    parser.add_argument("--expected-version",help="Check the installed backend version displayed in the workspace")
    parser.add_argument("--document",type=Path,help="Exercise a disposable copy of a self-contained HTML document")
    parser.add_argument("--click-selector",help="CSS selector for a visible document control")
    parser.add_argument("--result-selector",help="CSS selector for a state that becomes visible after clicking")
    parser.add_argument("--asset-directory",help="Copy this sibling directory alongside the disposable document")
    parser.add_argument("--image-selector",help="Require this initial image to be visible and decoded")
    args = parser.parse_args()
    if any((args.document,args.click_selector,args.result_selector)) and not all((args.document,args.click_selector,args.result_selector)):
        parser.error("--document, --click-selector and --result-selector must be supplied together")
    run(args.exe.resolve(),args.source,args.htmx,args.dialogs,args.expected_version,
        args.document,args.click_selector,args.result_selector,args.asset_directory,args.image_selector)
