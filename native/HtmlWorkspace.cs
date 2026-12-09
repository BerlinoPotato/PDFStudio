using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

// Each file retains its reader and optional working-copy editor/preview stack.
internal sealed class HtmlWorkspace : Panel
{
    sealed class Document
    {
        internal readonly string Id = Guid.NewGuid().ToString("N");
        internal string Path;
        internal readonly List<Form> Views = new List<Form>();
        internal Form Current { get { return Views.Last(); } }
    }

    readonly Form host;
    readonly Action<object> publish;
    readonly List<Document> documents = new List<Document>();
    readonly Button exit = new Button { Text = "Exit presentation (Esc)", AutoSize = true };
    readonly Timer pointer = new Timer { Interval = 130 };
    Document active;
    Rectangle slot, normalBounds;
    FormWindowState previousState;
    FormBorderStyle previousBorder;
    bool presenting, closing;

    internal HtmlWorkspace(Form owner, Action<object> state)
    {
        host = owner;
        publish = state;
        Visible = false;
        Controls.Add(exit);
        exit.Hide();
        exit.Click += (s,e) => EndPresentation();
        pointer.Tick += (s,e) => {
            var point = PointToClient(Cursor.Position);
            exit.Visible = point.Y >= 0 && point.Y <= Math.Max(28,exit.Bottom + 5) && ClientRectangle.Contains(point) && host.ContainsFocus;
            if (exit.Visible) exit.BringToFront();
        };
        Disposed += (s,e) => pointer.Dispose();
    }

    internal static HtmlWorkspace Find(IWin32Window owner)
    {
        for (var control = owner as Control; control != null; control = control.Parent) {
            var here = control as HtmlWorkspace;
            if (here != null) return here;
            var child = control.Controls.OfType<HtmlWorkspace>().FirstOrDefault();
            if (child != null) return child;
        }
        throw new InvalidOperationException("The HTML workspace is unavailable.");
    }

    internal static void DockChild(IWin32Window owner, Form view)
    {
        var workspace = Find(owner);
        var document = workspace.documents.First(d => d.Views.Contains(owner as Form));
        workspace.Attach(document, view);
    }

    internal void Open(string path, Func<HtmlViewer> create)
    {
        var document = documents.FirstOrDefault(d => String.Equals(d.Path,path,StringComparison.OrdinalIgnoreCase));
        if (document == null) {
            var viewer = create();
            document = new Document { Path = path };
            documents.Add(document);
            Attach(document, viewer);
        } else Select(document);
    }

    void Attach(Document document, Form view)
    {
        if (document.Views.Count != 0) Pause(document.Current);
        view.TopLevel = false;
        view.FormBorderStyle = FormBorderStyle.None;
        view.MinimumSize = Size.Empty;
        view.Dock = DockStyle.Fill;
        document.Views.Add(view);
        Controls.Add(view);
        view.FormClosed += (s,e) => {
            if (presenting && active==document && document.Current==view) EndPresentation();
            document.Views.Remove(view);
            if (document.Views.Count == 0) {
                documents.Remove(document);
                if (active == document) active = documents.LastOrDefault();
            }
            RefreshView();
            Publish();
        };
        Select(document);
    }

    internal string IdForPath(string path)
    {
        var document = documents.FirstOrDefault(d => String.Equals(d.Path,Path.GetFullPath(path),StringComparison.OrdinalIgnoreCase));
        return document == null ? null : document.Id;
    }

    internal void Publish()
    {
        publish(new {type="html-workspace-state",activeId=active == null ? null : active.Id,
            documents=documents.Select(d=>new {id=d.Id,name=Path.GetFileName(d.Path),path=d.Path}).ToArray()});
    }

    void Select(Document document)
    {
        EndPresentation();
        if (active != null && active != document) Pause(active.Current);
        active = document;
        RefreshView();
        Publish();
    }

    internal void Park()
    {
        EndPresentation();
        if (active != null) Pause(active.Current);
    }

    static void Pause(Form view)
    {
        foreach (var reader in Readers(view)) reader.PauseMedia();
    }
    static IEnumerable<HtmlViewer> Readers(Control control)
    {
        if (control is HtmlViewer) yield return (HtmlViewer)control;
        foreach (Control child in control.Controls)
            foreach (var viewer in Readers(child)) yield return viewer;
    }

    void RefreshView()
    {
        foreach (var d in documents)
            foreach (var v in d.Views)
                v.Visible = active == d && v == d.Current;
        if (!presenting) Bounds = slot;
        Visible = active != null && (presenting || !slot.IsEmpty);
        if (Visible) {
            BringToFront();
            active.Current.BringToFront();
        }
    }

    internal async Task Command(Dictionary<string,object> data)
    {
        var type = Convert.ToString(data["type"]);
        object value;
        var id = data.TryGetValue("id", out value) ? Convert.ToString(value) : null;
        var document = documents.FirstOrDefault(d => d.Id == id);
        switch(type) {
            case "html-workspace-sync": Publish(); break;
            case "html-workspace-select": if(document != null) Select(document); break;
            case "html-workspace-hide": Select(null); break;
            case "html-workspace-close-all-inspect":
            case "html-workspace-close-all-commit":
                await CloseBatch(data,type.EndsWith("-commit",StringComparison.Ordinal)); break;
            case "html-workspace-close": if(document != null) await CloseDocument(document); break;
            case "html-workspace-present": TogglePresentation(); break;
            case "html-workspace-layout":
                var w = Convert.ToDouble(data["viewportWidth"]);
                var h = Convert.ToDouble(data["viewportHeight"]);
                if (w <= 0 || h <= 0) return;
                double sx = host.ClientSize.Width/w, sy = host.ClientSize.Height/h;
                var bounds = Rectangle.FromLTRB(
                    (int)Math.Round(Convert.ToDouble(data["x"])*sx), (int)Math.Round(Convert.ToDouble(data["y"])*sy),
                    (int)Math.Round((Convert.ToDouble(data["x"])+Convert.ToDouble(data["width"]))*sx),
                    (int)Math.Round((Convert.ToDouble(data["y"])+Convert.ToDouble(data["height"]))*sy));
                slot = Rectangle.Intersect(host.ClientRectangle,bounds);
                if(slot.Width <= 0 || slot.Height <= 0) slot=Rectangle.Empty;
                if (!presenting) RefreshView();
                break;
        }
    }

    async Task CloseBatch(Dictionary<string,object> command, bool commit)
    {
        string requestId = Convert.ToString(command["requestId"]);
        var dirty = new List<object>();
        var closed = new List<string>();
        string failure = null;
        bool ownsLock = false;
        var frozen = new List<Form>();
        try {
            if (closing) throw new InvalidOperationException("Wait for the current HTML operation to finish.");
            closing = ownsLock = true;
            var ids = new HashSet<string>(((System.Collections.IEnumerable)command["ids"]).Cast<object>().Select(Convert.ToString));
            var approved = new HashSet<string>(((System.Collections.IEnumerable)command["approved"]).Cast<object>().Select(Convert.ToString));
            var targets = documents.Where(doc=>ids.Contains(doc.Id)).ToArray();
            foreach (var view in targets.SelectMany(doc=>doc.Views).Where(view=>view.Enabled)) {
                frozen.Add(view);
                view.Enabled = false;
            }
            foreach (var doc in targets) {
                foreach (var editor in doc.Views.OfType<HtmlProjectEditor>().ToArray()) {
                    if (!await editor.HasUnsavedWorkspaceEdit()) continue;
                    dirty.Add(new { id=doc.Id, key=editor.BatchCloseKey, name=editor.BatchCloseName });
                    if (commit && !approved.Contains(editor.BatchCloseKey))
                        throw new InvalidOperationException("HTML edits changed. Review the open files before closing them.");
                }
            }
            if (commit) {
                // Dispose WebView controls on a fresh WinForms message, after the script callback returns.
                await Task.Yield();
                if (active != null && ids.Contains(active.Id)) EndPresentation();
                foreach (var doc in targets) {
                    foreach (var view in doc.Views.AsEnumerable().Reverse().ToArray()) {
                        var editor = view as HtmlProjectEditor;
                        if (editor != null) editor.CloseAfterConfirmation();
                        else view.Close();
                    }
                    if (documents.Contains(doc)) throw new InvalidOperationException("The HTML file is still open: " + Path.GetFileName(doc.Path));
                }
                // A repeat after an acknowledgement was lost also succeeds.
                closed.AddRange(ids);
            }
        } catch (Exception ex) {
            failure = ex.Message;
        } finally {
            foreach (var view in frozen) if (!view.IsDisposed) view.Enabled = true;
            if (ownsLock) closing = false;
            Publish();
            publish(new {type="html-workspace-close-all-result", requestId=requestId, dirty=dirty, closed=closed, error=failure});
        }
    }

    async Task CloseDocument(Document document)
    {
        if(closing) return;
        closing=true;
        try {
            foreach(var editor in document.Views.OfType<HtmlProjectEditor>().ToArray())
                if(!await editor.ConfirmWorkspaceCloseAsync()) { Publish(); return; }
            EndPresentation();
            foreach(var view in document.Views.AsEnumerable().Reverse().ToArray()) {
                var editor=view as HtmlProjectEditor;
                if(editor != null) editor.CloseAfterConfirmation();
                else view.Close();
            }
        } finally {closing=false;}
    }

    internal async Task<bool> ConfirmHostClose()
    {
        if (closing) return false;
        closing = true;
        try {
            foreach(var editor in documents.SelectMany(d=>d.Views).OfType<HtmlProjectEditor>().ToArray())
                if (!await editor.ConfirmWorkspaceCloseAsync()) return false;
            return true;
        } finally {closing=false;}
    }

    internal void TogglePresentation()
    {
        if (presenting) { EndPresentation(); return; }
        var reader = active == null ? null : active.Current as HtmlViewer;
        if(reader == null) return;
        var screen = Screen.FromControl(host).Bounds;
        previousState=host.WindowState;
        previousBorder=host.FormBorderStyle;
        normalBounds=previousState==FormWindowState.Normal ? host.Bounds : host.RestoreBounds;
        presenting=true;
        host.WindowState=FormWindowState.Normal;
        host.FormBorderStyle=FormBorderStyle.None;
        host.Bounds=screen;
        Dock=DockStyle.Fill;
        reader.SetPresentation(true);
        RefreshView();
        exit.Location=new Point(Math.Max(4,(Width-exit.PreferredSize.Width)/2),6);
        pointer.Start();
    }

    internal bool EndPresentation()
    {
        if(!presenting) return false;
        presenting=false;
        pointer.Stop();
        exit.Hide();
        var reader=active.Current as HtmlViewer;
        if(reader != null) reader.SetPresentation(false);
        Dock=DockStyle.None;
        host.FormBorderStyle=previousBorder;
        host.Bounds=normalBounds;
        host.WindowState=previousState;
        RefreshView();
        return true;
    }
}
