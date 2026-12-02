using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class HtmlViewer : Form
{
    readonly string entry;
    readonly string overridePath;
    readonly byte[] overrideHtml;
    readonly HtmlResources files;
    readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill, AllowExternalDrop = false };
    readonly ToolStripComboBox missing = new ToolStripComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 270 };
    readonly ToolStripButton grant, locate;
    readonly HashSet<string> errors = new HashSet<string>();
    readonly string profile = Path.Combine(Path.GetTempPath(), "pdfstudio-html-" + Guid.NewGuid().ToString("N"));

    internal static void Open(string entryPath, IWin32Window owner, string overridePath = null, byte[] utf8Html = null)
    {
        try { new HtmlViewer(entryPath, overridePath, utf8Html).Show(owner); }
        catch (Exception error) { MessageBox.Show(owner,error.Message,"Open interactive HTML"); }
    }

    HtmlViewer(string path, string previewPath, byte[] previewHtml)
    {
        files = new HtmlResources(path);
        entry = files.EntryPath;
        overridePath = previewPath == null ? null : HtmlResources.SelectedFile(previewPath);
        overrideHtml = previewHtml;
        Text = Path.GetFileName(entry) + " — PDF Studio";
        Width = 1050; Height = 760;
        StartPosition = FormStartPosition.CenterParent;
        var bar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden };
        bar.Items.Add(new ToolStripLabel("Read-only"));
        bar.Items.Add("Edit a copy", null, (s,e) => HtmlProjectEditor.Open(entry,this,files.Grants));
        bar.Items.Add("Reload", null, (s,e) => { if (browser.CoreWebView2 != null) browser.Reload(); });
        bar.Items.Add(new ToolStripSeparator());
        bar.Items.Add(new ToolStripLabel("Unavailable resources"));
        bar.Items.Add(missing);
        grant = new ToolStripButton("Allow folder", null, (s,e) => Resolve(true));
        locate = new ToolStripButton("Locate file", null, (s,e) => Resolve(false));
        grant.Enabled = locate.Enabled = false;
        bar.Items.Add(grant); bar.Items.Add(locate);
        var version = new ToolStripLabel("v" + Application.ProductVersion) { Alignment = ToolStripItemAlignment.Right };
        bar.Items.Add(version);
        missing.SelectedIndexChanged += (s,e) => {
            locate.Enabled = missing.SelectedIndex >= 0;
            try { grant.Enabled = locate.Enabled && files.GrantableFolder(Selected()) != null; }
            catch { grant.Enabled = false; }
        };
        Controls.Add(browser); Controls.Add(bar);
        Shown += (s,e) => StartViewer();
    }

    Uri Selected() { return new Uri(files.Entry, (string)missing.SelectedItem); }

    void Resolve(bool folder)
    {
        try {
            Uri uri = Selected();
            if (folder) {
                string dir = files.GrantableFolder(uri);
                if (dir == null || MessageBox.Show(this, "Allow this document to read files in this folder until you close it?\n\n" +
                    dir + "\n\nRequested asset: " + files.Candidate(uri), "Allow folder", MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                files.Grant(dir);
            } else {
                using (var picker = new OpenFileDialog { Title = "Locate " + Path.GetFileName(uri.AbsolutePath), CheckFileExists = true }) {
                    if (picker.ShowDialog(this) != DialogResult.OK) return;
                    files.Locate(uri,picker.FileName);
                }
            }
            missing.Items.Clear(); errors.Clear();
            browser.Reload();
        } catch (Exception error) { MessageBox.Show(this,error.Message,"Resolve local resource"); }
    }

    async void StartViewer()
    {
        try {
            browser.CreationProperties = new CoreWebView2CreationProperties {
                UserDataFolder = profile, IsInPrivateModeEnabled = true,
                AdditionalBrowserArguments = "--proxy-server=pdfstudio-offline.invalid:9 --proxy-bypass-list=<-loopback> " +
                    "--host-resolver-rules=\"MAP * ~NOTFOUND\" --disable-background-networking " +
                    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=FileSystemAccessLocal,FileSystemAccessOriginPrivate,WebRTC,WebTransport"
            };
            await browser.EnsureCoreWebView2Async(null);
            if (IsDisposed) return;
            var core = browser.CoreWebView2;
            core.Environment.BrowserProcessExited += (s,e) => {
                try { Directory.Delete(profile,true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            };
            var settings = core.Settings;
            settings.AreHostObjectsAllowed = settings.IsWebMessageEnabled = false;
            settings.AreDefaultContextMenusEnabled = settings.AreDevToolsEnabled = settings.AreBrowserAcceleratorKeysEnabled = false;
            settings.IsPasswordAutosaveEnabled = settings.IsGeneralAutofillEnabled = settings.AreDefaultScriptDialogsEnabled = false;
            settings.IsReputationCheckingRequired = settings.IsStatusBarEnabled = false;
            core.PermissionRequested += (s,e) => e.State = CoreWebView2PermissionState.Deny;
            core.ScreenCaptureStarting += (s,e) => e.Cancel = true;
            core.LaunchingExternalUriScheme += (s,e) => e.Cancel = true;
            core.NewWindowRequested += (s,e) => e.Handled = true;
            core.DownloadStarting += (s,e) => e.Cancel = true;
            core.SaveAsUIShowing += (s,e) => e.Cancel = true;
            core.NavigationStarting += (s,e) => {
                Uri uri;
                if (!Uri.TryCreate(e.Uri,UriKind.Absolute,out uri) || !files.Owns(uri)) e.Cancel = true;
            };
            core.FrameNavigationStarting += (s,e) => e.Cancel = true;
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += Respond;
            await core.CallDevToolsProtocolMethodAsync("Page.enable","{}");
            await core.CallDevToolsProtocolMethodAsync("Page.setInterceptFileChooserDialog","{\"enabled\":true}");
            if (!IsDisposed) core.Navigate(files.Entry.AbsoluteUri);
        } catch (Exception error) {
            if (!IsDisposed) { MessageBox.Show(this,error.Message,"Interactive HTML could not start"); Close(); }
        }
    }

    const string Headers = "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n" +
        "Content-Security-Policy: sandbox allow-scripts allow-same-origin; default-src 'none'; script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; font-src 'self' data:; connect-src 'self'; " +
        "form-action 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'self'\r\n";

    void Respond(object sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var env = browser.CoreWebView2.Environment;
        Uri uri;
        if (!Uri.TryCreate(e.Request.Uri,UriKind.Absolute,out uri) || !files.Owns(uri) ||
            (e.Request.Method != "GET" && e.Request.Method != "HEAD")) {
            e.Response = env.CreateWebResourceResponse(null,403,"Forbidden",Headers); return;
        }
        Stream file = null;
        try {
            file = files.Open(uri);
            bool preview = overrideHtml != null && String.Equals(files.Candidate(uri), overridePath, StringComparison.OrdinalIgnoreCase);
            if (preview) { file.Dispose(); file = new MemoryStream(overrideHtml, false); }
            long start, count, length = file.Length;
            string range = e.Request.Headers.Contains("Range") ? e.Request.Headers.GetHeader("Range") : null;
            if (!HtmlResources.Range(range,length,out start,out count)) {
                e.Response = env.CreateWebResourceResponse(null,416,"Range Not Satisfiable",Headers + "Content-Range: bytes */" + length); return;
            }
            string mime = System.Web.MimeMapping.GetMimeMapping(files.Candidate(uri));
            switch (Path.GetExtension(files.Candidate(uri)).ToLowerInvariant()) {
                case ".js": case ".mjs": mime = "text/javascript"; break;
                case ".htm": case ".html": mime = "text/html"; break;
                case ".webm": mime = "video/webm"; break;
                case ".mp4": mime = "video/mp4"; break;
                case ".svg": mime = "image/svg+xml"; break;
            }
            if (preview) mime = "text/html; charset=utf-8";
            string headers = Headers + "Content-Type: " + mime + "\r\nAccept-Ranges: bytes\r\nContent-Length: " + count;
            if (range != null) headers += "\r\nContent-Range: bytes " + start + "-" + (start+count-1) + "/" + length;
            Stream body = e.Request.Method == "HEAD" ? null : new SectionStream(file,start,count);
            e.Response = env.CreateWebResourceResponse(body,range == null ? 200 : 206,range == null ? "OK" : "Partial Content",headers);
            if (body != null) file = null;
        } catch (Exception) {
            e.Response = env.CreateWebResourceResponse(null,404,"Unavailable",Headers);
            if (uri.AbsolutePath != "/favicon.ico" && errors.Count < 100 && errors.Add(uri.AbsolutePath)) {
                missing.Items.Add(uri.AbsolutePath);
                if (missing.SelectedIndex < 0) missing.SelectedIndex = 0;
            }
        } finally { if (file != null) file.Dispose(); }
    }

    sealed class SectionStream : Stream
    {
        readonly Stream file;
        readonly long first, size;
        public SectionStream(Stream stream, long offset, long count)
        { file = stream; first = offset; size = count; file.Position = first; }
        public override long Length { get { return size; } }
        public override long Position { get { return file.Position - first; } set { Seek(value,SeekOrigin.Begin); } }
        public override bool CanSeek { get { return true; } }
        public override bool CanRead { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override int Read(byte[] buffer,int offset,int count)
        { return file.Read(buffer,offset,(int)Math.Min(count,Math.Max(0,size-Position))); }
        public override long Seek(long value,SeekOrigin origin)
        {
            long pos = checked(value + (origin == SeekOrigin.End ? size : origin == SeekOrigin.Current ? Position : 0));
            if (pos < 0) throw new IOException();
            file.Position = checked(first+pos); return pos;
        }
        protected override void Dispose(bool disposing) { if (disposing) file.Dispose(); base.Dispose(disposing); }
        public override void Flush() {}
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer,int offset,int count) { throw new NotSupportedException(); }
    }
}
