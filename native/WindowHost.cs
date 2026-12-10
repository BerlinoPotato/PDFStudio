using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Diagnostics;
using System.Linq;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Web.WebView2.Core;

// Small native GUI process. Document processing remains in the local Python engine.
internal static class WindowHost
{
    static JavaScriptSerializer Json;
    static readonly object OutputLock = new object();
    static Dictionary<string, StudioForm> Windows;
    static Control Dispatcher;
    static ApplicationContext Context;
    static string Cache;
    static Process Engine;
    static TextWriter Output;
    static TextReader Input;
    static NotifyIcon Tray;
    static bool TrayTipShown;
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr handle);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int processId);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("shell32.dll", CharSet=CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);

    static void Send(object value)
    {
        lock (OutputLock) {
            try { Output.WriteLine(Json.Serialize(value)); Output.Flush(); }
            catch (IOException) { if (Engine == null) throw; }
            catch (ObjectDisposedException) { if (Engine == null) throw; }
        }
    }
    static string Text(Dictionary<string, object> data, string key)
    { return data.ContainsKey(key) ? Convert.ToString(data[key]) : ""; }
    static int Number(Dictionary<string, object> data, string key, int fallback)
    { return data.ContainsKey(key) ? Convert.ToInt32(data[key]) : fallback; }
    static void Event(string id, string name)
    { Send(new { window = id, name = name }); }

    [STAThread]
    static void Main(string[] args)
    {
        Json = new JavaScriptSerializer { MaxJsonLength = 16777216 };
        string enginePath = Environment.GetEnvironmentVariable("PDFSTUDIO_ENGINE_OVERRIDE") ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PDFStudioEngine.exe");
        if (File.Exists(enginePath) && TryForward(args)) return;
        RunHost(args);
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static void RunHost(string[] args)
    {
        Windows = new Dictionary<string, StudioForm>();
        Json = new JavaScriptSerializer { MaxJsonLength = 16777216 };
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(), new System.Text.UTF8Encoding(false)) { AutoFlush = true });
        Console.SetError(new StreamWriter(Console.OpenStandardError(), new System.Text.UTF8Encoding(false)) { AutoFlush = true });
        Output = Console.Out;
        Input = new StreamReader(Console.OpenStandardInput(), System.Text.Encoding.UTF8);
        string enginePath = Environment.GetEnvironmentVariable("PDFSTUDIO_ENGINE_OVERRIDE") ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "PDFStudioEngine.exe");
        string initialId = null;
        if (File.Exists(enginePath)) {
            bool headless = args.Any(arg => new[] { "--browser", "--no-browser", "--dialog", "--source-worker", "--register-windows" }.Contains(arg));
            string script = Environment.GetEnvironmentVariable("PDFSTUDIO_ENGINE_SCRIPT");
            var start = new ProcessStartInfo(enginePath, (script == null ? "" : Quote(script) + " ") + String.Join(" ", args.Select(Quote))) { UseShellExecute = false, CreateNoWindow = true };
            if (headless) { using (var child = Process.Start(start)) { child.WaitForExit(); Environment.Exit(child.ExitCode); } return; }
            initialId = Guid.NewGuid().ToString("N");
            Cache = Path.Combine(Path.GetTempPath(), "pdfstudio-webview-" + Guid.NewGuid().ToString("N"));
            start.RedirectStandardInput = start.RedirectStandardOutput = start.RedirectStandardError = true;
            start.StandardOutputEncoding = start.StandardErrorEncoding = System.Text.Encoding.UTF8;
            start.EnvironmentVariables["PDFSTUDIO_NATIVE_PARENT"] = Process.GetCurrentProcess().Id.ToString();
            start.EnvironmentVariables["PDFSTUDIO_NATIVE_WINDOW"] = initialId;
            start.EnvironmentVariables["PYTHONIOENCODING"] = "utf-8";
            Engine = Process.Start(start);
            Input = Engine.StandardOutput;
            Output = Engine.StandardInput;
            new Thread(() => { string line; while ((line = Engine.StandardError.ReadLine()) != null) Console.Error.WriteLine(line); }) { IsBackground = true }.Start();
        } else Cache = args[0];
        SetCurrentProcessExplicitAppUserModelID("PDFStudio.Desktop");
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Context = new ApplicationContext();
        Dispatcher = new Control();
        IntPtr handle = Dispatcher.Handle;
        var input = new Thread(() => {
            try {
                string line;
                while ((line = Input.ReadLine()) != null) {
                    if (Engine != null && !line.StartsWith("{\"request\":")) { Console.WriteLine(line); continue; }
                    var command = new JavaScriptSerializer { MaxJsonLength = 16777216 }.Deserialize<Dictionary<string, object>>(line);
                    Dispatcher.BeginInvoke(new Action(() => Execute(command)));
                }
            } catch (Exception error) { if (Engine == null) Send(new { fatal = error.Message }); }
            try { Dispatcher.BeginInvoke(new Action(() => { foreach (var window in Windows.Values) window.Approved = true; Application.Exit(); })); } catch { }
        });
        input.IsBackground = true;
        input.Start();
        Send(new { ready = true });
        if (initialId != null) {
            var form = new StudioForm(initialId, new Dictionary<string, object> { { "icon", Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "_internal/web/dist/branding/pdfstudio.ico") } });
            Windows.Add(initialId, form);
            // Initialize the browser in parallel with the engine. A successful
            // existing-window handoff exits without flashing another window.
            var ignored = form.Handle;
            form.Initialize("");
        }
        Application.Run(Context);
        if (Tray != null) { var icon = Tray.Icon; Tray.Dispose(); icon.Dispose(); }
        if (Engine != null) {
            Engine.StandardInput.Close();
            Engine.WaitForExit(15000);
            try { Directory.Delete(Cache, true); } catch { }
        }
    }

    static string Quote(string value)
    {
        var result = new System.Text.StringBuilder("\"");
        int slashes = 0;
        foreach (char c in value) {
            if (c == '\\') { slashes++; continue; }
            result.Append('\\', c == '"' ? slashes * 2 + 1 : slashes);
            result.Append(c);
            slashes = 0;
        }
        result.Append('\\', slashes * 2);
        return result.Append('"').ToString();
    }

    static bool TryForward(string[] args)
    {
        try {
            string folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PDFStudio");
            var files = new List<string>();
            for (int i = 0; i < args.Length; i++) {
                if (args[i] == "--data-dir" && i + 1 < args.Length) folder = args[++i];
                else if (args[i].StartsWith("--data-dir=")) folder = args[i].Substring(11);
                else if (args[i] == "--port" && i + 1 < args.Length) i++;
                else if (args[i].StartsWith("--port=")) { }
                else if (args[i] == "--") { files.AddRange(args.Skip(i + 1)); break; }
                else if (args[i].StartsWith("-")) return false;
                else files.Add(args[i]);
            }
            var record = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(Path.Combine(folder, "desktop-session.json")));
            int port = Convert.ToInt32(record["port"]), pid = Convert.ToInt32(record["pid"]);
            string token = Convert.ToString(record["token"]);
            if (port < 1 || port > 65535 || pid < 1 || String.IsNullOrEmpty(token)) return false;
            using (var previous = Process.GetProcessById(pid)) { if (previous.HasExited) return false; }
            var request = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + "/api/open-files");
            request.Proxy = null;
            request.Method = "POST";
            request.Timeout = request.ReadWriteTimeout = 1500;
            request.KeepAlive = false;
            request.ServicePoint.Expect100Continue = false;
            request.ContentType = "application/json";
            request.Headers["X-Studio-Token"] = token;
            byte[] body = System.Text.Encoding.UTF8.GetBytes(Json.Serialize(new { files = files, requestId = Guid.NewGuid().ToString("N") }));
            request.ContentLength = body.Length;
            AllowSetForegroundWindow(pid);
            using (var stream = request.GetRequestStream()) stream.Write(body, 0, body.Length);
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream())) {
                var result = Json.Deserialize<Dictionary<string, object>>(reader.ReadToEnd());
                return result.ContainsKey("accepted") && Convert.ToBoolean(result["accepted"]);
            }
        } catch { return false; }
    }

    static bool IsHtml(string path)
    {
        var ext=Path.GetExtension(path);
        return String.Equals(ext,".html",StringComparison.OrdinalIgnoreCase) || String.Equals(ext,".htm",StringComparison.OrdinalIgnoreCase);
    }

    static StudioForm TrayWindow()
    { return Windows.Values.FirstOrDefault(window => window.Parked) ?? Windows.Values.FirstOrDefault(); }

    static void UpdateTray(StudioForm owner)
    {
        if (Tray == null) {
            var menu = new ContextMenuStrip();
            menu.Items.Add("Open PDF Studio", null, (sender, args) => { var window = TrayWindow(); if (window != null) window.Reveal(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Exit PDF Studio", null, (sender, args) => { var window = TrayWindow(); if (window != null) window.RequestExit(); });
            Tray = new NotifyIcon { Icon = (Icon)(owner.Icon ?? SystemIcons.Application).Clone(), Text = "PDF Studio - ready to open", ContextMenuStrip = menu };
            Tray.DoubleClick += (sender, args) => { var window = TrayWindow(); if (window != null) window.Reveal(); };
        }
        Tray.Visible = Windows.Values.Any(window => window.Parked);
    }


    static async void Execute(Dictionary<string, object> command)
    {
        string request = Text(command, "request"), id = Text(command, "window");
        try {
            string action = Text(command, "action");
            object result = null;
            if (action == "create") {
                StudioForm form;
                bool existing = Windows.TryGetValue(id, out form);
                if (!existing) { form = new StudioForm(id, command); Windows.Add(id, form); }
                form.Show();
                form.Activate();
                if (existing) form.Navigate(Text(command, "url"));
                else form.Initialize(Text(command, "url"));
            } else {
                StudioForm form;
                if (!Windows.TryGetValue(id, out form)) throw new InvalidOperationException("Window is closed.");
                if (action == "destroy") result = await form.DestroyAfterConfirmation();
                else if (action == "show") { form.Reveal(); }
                else if (action == "close") { form.Close(); }
                else if (action == "park-if-last") { form.ParkIfLast(); }
                else if (action == "request-exit") { form.RequestExit(); }
                else if (action == "navigate") { form.Navigate(WindowHost.Text(command, "url")); }
                else if (action == "restore") { form.WindowState = FormWindowState.Normal; }
                else if (action == "outside") { result = !form.Bounds.Contains(Cursor.Position); }
                else if (action == "evaluate") {
                    if (form.Browser.CoreWebView2 == null) throw new InvalidOperationException("The document view is still starting.");
                    string value = await form.Browser.ExecuteScriptAsync(Text(command, "script"));
                    result = Json.DeserializeObject(value);
                } else if (action == "choose-files") {
                    using (var dialog = new OpenFileDialog()) {
                        dialog.Title = "PDF Studio - Add files";
                        dialog.Multiselect = true;
                        dialog.CheckFileExists = true;
                        dialog.Filter = "All files|*.*|Supported documents|*.pdf;*.png;*.jpg;*.jpeg;*.tif;*.tiff;*.webp;*.bmp;*.gif;*.doc;*.docx;*.ppt;*.pptx;*.txt;*.md;*.html;*.htm;*.markdown;*.text;*.env;*.vtt;*.csv;*.xml;*.json;*.sql";
                        var selected = dialog.ShowDialog(form) == DialogResult.OK ? dialog.FileNames : new string[0];
                        var other = new List<string>();
                        var order = new List<object>();
                        foreach (var file in selected) {
                            if (IsHtml(file)) {
                                HtmlViewer.Open(file, form);
                                order.Add(new { html = HtmlWorkspace.Find(form).IdForPath(file) });
                            } else {
                                order.Add(new { file = other.Count });
                                other.Add(file);
                            }
                        }
                        result = new { paths = other.ToArray(), order = order.ToArray() };
                    }
                } else if (action == "choose-folder") {
                    using (var dialog = new FolderBrowserDialog()) {
                        dialog.Description = "Choose a folder for PDF Studio";
                        dialog.SelectedPath = Text(command, "folder");
                        form.Reveal();
                        result = dialog.ShowDialog(form) == DialogResult.OK ? dialog.SelectedPath : null;
                    }
                } else if (action == "choose-save") {
                    using (var dialog = new SaveFileDialog()) {
                        string name = Path.GetFileName(Text(command, "name"));
                        string extension = Path.GetExtension(name).TrimStart('.');
                        if (extension == "") extension = "pdf";
                        dialog.Title = "PDF Studio - Save As";
                        dialog.FileName = name;
                        dialog.DefaultExt = extension;
                        dialog.AddExtension = true;
                        dialog.Filter = extension.ToUpperInvariant() + " files|*." + extension + "|All files|*.*";
                        dialog.InitialDirectory = Text(command, "folder");
                        dialog.RestoreDirectory = true;
                        // The backend creates exclusively and suffixes existing names.
                        dialog.OverwritePrompt = false;
                        form.Reveal();
                        result = dialog.ShowDialog(form) == DialogResult.OK ? dialog.FileName : null;
                    }
                } else if (action == "confirm") {
                    result = MessageBox.Show(form, Text(command, "message"), Text(command, "title"), MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes;
                }
            }
            if (request != "") Send(new { request = request, result = result });
        } catch (Exception error) {
            if (request != "") Send(new { request = request, error = error.Message });
            else Send(new { window = id, error = error.Message });
        }
    }

    sealed class StudioForm : Form
    {
        public readonly WebView2 Browser;
        public bool Approved;
        public bool Parked;
        bool ExplicitExit;
        bool ParkPending;
        DateTime quitApprovalUntil;
        readonly System.Windows.Forms.Timer quitApprovalTimer = new System.Windows.Forms.Timer { Interval=8000 };
        readonly HtmlWorkspace workspace;
        readonly string Id;
        readonly Label Loading;
        string PendingUrl;
        public StudioForm(string id, Dictionary<string, object> options)
        {
            Id = id;
            Text = "PDF Studio";
            float scale;
            using (var graphics = Graphics.FromHwnd(IntPtr.Zero)) scale = graphics.DpiX / 96f;
            AutoScaleMode = AutoScaleMode.None;
            Size = new Size((int)(Number(options, "width", 1280) * scale), (int)(Number(options, "height", 850) * scale));
            MinimumSize = new Size((int)(900 * scale), (int)(600 * scale));
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(238, 241, 245);
            string icon = WindowHost.Text(options, "icon");
            if (File.Exists(icon)) Icon = new Icon(icon);
            Browser = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = BackColor };
            Browser.CreationProperties = new CoreWebView2CreationProperties { UserDataFolder = Cache, IsInPrivateModeEnabled = true, AdditionalBrowserArguments = "--disable-features=ElasticOverscroll" };
            Controls.Add(Browser);
            workspace = new HtmlWorkspace(this, state => {
                if (Browser.CoreWebView2 != null && IsStudioPage(Browser.CoreWebView2.Source))
                    Browser.CoreWebView2.PostWebMessageAsJson(Json.Serialize(state));
            });
            Controls.Add(workspace);
            // Isolated document WebViews reject external drops. Windows then looks
            // up the HWND ancestry for the first registered drop target (this form).
            AllowDrop = true;
            DragEnter += (sender,args) => {
                args.Effect = CanDrop(args) ? DragDropEffects.Copy : DragDropEffects.None;
            };
            DragDrop += ReceiveShellDrop;
            quitApprovalTimer.Tick += (s,e) => {
                quitApprovalTimer.Stop();
                quitApprovalUntil=DateTime.MinValue;
                workspace.Enabled=true;
            };
            Loading = new Label { Text = "Opening PDF Studio…", Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, ForeColor = Color.FromArgb(32, 54, 91), Font = new Font("Segoe UI", 12) };
            Controls.Add(Loading);
            Loading.BringToFront();
            Shown += (sender, args) => Event(Id, "shown");
            Resize += (sender, args) => Event(Id, WindowState == FormWindowState.Minimized ? "minimized" : WindowState == FormWindowState.Maximized ? "maximized" : "restored");
            FormClosing += (sender, args) => {
                if (Approved) return;
                args.Cancel = true;
                ParkPending = !ExplicitExit && args.CloseReason == CloseReason.UserClosing && Windows.Count == 1;
                if (ParkPending) Event(Id, "last-window-close");
                else Event(Id, "closing");
            };
            FormClosed += (sender, args) => {
                quitApprovalTimer.Dispose();
                Browser.Dispose();
                Windows.Remove(Id);
                if (Tray != null) Tray.Visible = Windows.Values.Any(window => window.Parked);
                Event(Id, "closed");
                if (Windows.Count == 0) Context.ExitThread();
            };
        }
        bool CanDrop(DragEventArgs args)
        {
            return Enabled && !Parked && workspace.Enabled && Browser.CoreWebView2 != null &&
                IsStudioPage(Browser.CoreWebView2.Source) && (args.AllowedEffect & DragDropEffects.Copy) != 0 &&
                args.Data != null && args.Data.GetDataPresent(DataFormats.FileDrop, false);
        }

        void ReceiveShellDrop(object sender, DragEventArgs args)
        {
            if (!CanDrop(args)) return;
            var core = Browser.CoreWebView2;
            try {
                var paths = args.Data.GetData(DataFormats.FileDrop, false) as string[];
                if (paths == null || paths.Length == 0) return;
                if (paths.Length > 100) throw new IOException("Drop up to 100 files at a time.");
                var handles = new List<object>();
                foreach (string path in paths) {
                    if (!File.Exists(path)) throw new IOException("Choose existing files to open.");
                    handles.Add(core.Environment.CreateWebFileSystemFileHandle(path, CoreWebView2FileSystemHandlePermission.ReadOnly));
                }
                core.PostWebMessageAsJson(Json.Serialize(new { type="studio-file-drop" }), handles);
            } catch (Exception error) {
                if (IsStudioPage(core.Source))
                    core.PostWebMessageAsJson(Json.Serialize(new { type="studio-file-drop", error=error.Message }));
            }
        }

        public async Task<bool> DestroyAfterConfirmation()
        {
            if (DateTime.UtcNow > quitApprovalUntil && !await workspace.ConfirmHostClose()) return false;
            Approved=true;
            Close();
            return true;
        }

        public void ParkIfLast()
        {
            if (!ParkPending) return;
            ParkPending = false;
            if (Windows.Count == 1) Park();
            else Event(Id, "closing");
        }

        async void Park()
        {
            workspace.Park();
            Parked = true;
            Browser.Visible = false;
            Hide();
            UpdateTray(this);
            if (!TrayTipShown) {
                TrayTipShown = true;
                Tray.ShowBalloonTip(2500, "PDF Studio is ready in the tray", "Your open documents are kept here. Choose Open PDF Studio to return, or Exit PDF Studio to fully close it.", ToolTipIcon.Info);
            }
            Event(Id, "parked");
            try {
                await Task.Delay(50);
                if (Parked && Browser.CoreWebView2 != null) {
                    if (await Browser.CoreWebView2.TrySuspendAsync()) Event(Id, "suspended");
                    if (!Parked) Browser.CoreWebView2.Resume();
                }
            } catch { }
        }
        public void Reveal()
        {
            ParkPending = false;
            Parked = false;
            if (Browser.CoreWebView2 != null) Browser.CoreWebView2.Resume();
            Browser.Visible = true;
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Show();
            Activate();
            SetForegroundWindow(Handle);
            if (Tray != null) UpdateTray(this);
            Event(Id, "resumed");
            if (Browser.CoreWebView2 != null) Browser.ExecuteScriptAsync("requestAnimationFrame(()=>requestAnimationFrame(()=>window.chrome.webview.postMessage('pdfstudio:resumed-frame')));");
        }
        public void RequestExit()
        {
            Reveal();
            ExplicitExit = true;
            try { Close(); }
            finally { ExplicitExit = false; }
        }
        public void Navigate(string url)
        {
            PendingUrl = url;
            if (Browser.CoreWebView2 != null && !String.IsNullOrEmpty(url)) Browser.Source = new Uri(url);
        }
        bool IsStudioPage(string source)
        {
            Uri expected, actual;
            return Uri.TryCreate(PendingUrl, UriKind.Absolute, out expected) &&
                Uri.TryCreate(source, UriKind.Absolute, out actual) &&
                expected.Scheme == "http" && expected.Host == "127.0.0.1" &&
                actual.GetLeftPart(UriPartial.Path) == expected.GetLeftPart(UriPartial.Path);
        }
        public async void Initialize(string url)
        {
            PendingUrl = url;
            try {
                await Browser.EnsureCoreWebView2Async(null);
                await Browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync("if(window === top && location.protocol === 'http:' && location.hostname === '127.0.0.1') window.pdfStudioTrayAvailable = true; window.addEventListener('pdfstudio:first-page',()=>window.chrome.webview.postMessage('pdfstudio:first-page')); ");
                Browser.WebMessageReceived += async (sender, args) => {
                    try {
                        if (!IsStudioPage(args.Source) || !IsStudioPage(Browser.CoreWebView2.Source)) return;
                        string message = args.TryGetWebMessageAsString();
                        if (message.StartsWith("{", StringComparison.Ordinal)) {
                            var data=Json.Deserialize<Dictionary<string,object>>(message);
                            if (WindowHost.Text(data,"type")=="studio-frame-drop") {
                                object active;
                                Browser.AllowExternalDrop = !(data.TryGetValue("active",out active) && active is bool && (bool)active);
                            } else if (WindowHost.Text(data,"type")=="html-workspace-confirm-quit") {
                                bool confirmed=false;
                                try { confirmed=await workspace.ConfirmHostClose(); }
                                finally {
                                    if (confirmed) {
                                        // Freeze the approved copy until the backend destroy arrives.
                                        workspace.Enabled=false;
                                        quitApprovalUntil=DateTime.UtcNow.AddSeconds(8);
                                        quitApprovalTimer.Start();
                                    }
                                    if(!Browser.IsDisposed && IsStudioPage(Browser.CoreWebView2.Source))
                                        Browser.CoreWebView2.PostWebMessageAsJson(Json.Serialize(new {
                                            type="html-workspace-quit-result",requestId=WindowHost.Text(data,"requestId"),approved=confirmed
                                        }));
                                }
                            } else await workspace.Command(data);
                        } else if (message == "pdfstudio:html-drop" || message.StartsWith("pdfstudio:html-drop:", StringComparison.Ordinal)) {
                            var ids = new List<string>();
                            try {
                                foreach (CoreWebView2File dropped in args.AdditionalObjects.OfType<CoreWebView2File>()) {
                                    if (!IsHtml(dropped.Path)) { ids.Add(null); continue; }
                                    HtmlViewer.Open(dropped.Path, this);
                                    ids.Add(workspace.IdForPath(dropped.Path));
                                }
                            } finally {
                                if (message.Length > "pdfstudio:html-drop".Length && IsStudioPage(Browser.CoreWebView2.Source))
                                    Browser.CoreWebView2.PostWebMessageAsJson(Json.Serialize(new {
                                        type="html-workspace-drop-result", requestId=message.Substring("pdfstudio:html-drop:".Length), ids=ids.ToArray()
                                    }));
                            }
                        } else if (message == "pdfstudio:first-page") Event(Id, "first-page");
                        else if (message == "pdfstudio:resumed-frame") Event(Id, "resumed-frame");
                    } catch { }
                };
                Browser.CoreWebView2.Settings.AreDefaultContextMenusEnabled = false;
                Browser.CoreWebView2.Settings.IsStatusBarEnabled = false;
                Browser.NavigationCompleted += (sender, args) => {
                    if (args.IsSuccess && IsStudioPage(Browser.CoreWebView2.Source)) {
                        string page = Json.Serialize(new Uri(PendingUrl).GetLeftPart(UriPartial.Path));
                        Browser.ExecuteScriptAsync("if (window === top && location.origin + location.pathname === " +
                            page + ") window.pdfStudioHtmlDrop = true;");
                    }
                    if (args.IsSuccess) { Loading.Visible = false; Browser.Focus(); Event(Id, "loaded"); }
                    else Loading.Text = "The document view could not load. Close this window and try again.";
                };
                Event(Id, "core-ready");
                if (!String.IsNullOrEmpty(PendingUrl)) Browser.Source = new Uri(PendingUrl);
            } catch (Exception error) { Loading.Text = "The document view could not start: " + error.Message; Send(new { window = Id, error = error.Message }); }
        }
    }
}
