using System;
using System.Collections.Generic;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class HtmlProjectEditor : Form
{
    const string Origin = "https://editor.pdfstudio.invalid";
    const string Page = Origin + "/index.html";
    readonly HtmlWorkingCopy copy;
    readonly HtmlResources project;
    readonly WebView2 web = new WebView2 {Dock=DockStyle.Fill,AllowExternalDrop=false};
    readonly SplitContainer split = new SplitContainer {Dock=DockStyle.Fill, FixedPanel=FixedPanel.Panel2};
    HtmlViewer visual;
    readonly JavaScriptSerializer json = new JavaScriptSerializer {MaxJsonLength=Int32.MaxValue};
    readonly string profile = Path.Combine(Path.GetTempPath(),"pdfstudio-edit-"+Guid.NewGuid().ToString("N"));
    string activePath;
    bool ready, allowClose, closing;

    internal static void Open(string entryPath, IWin32Window owner) { Open(entryPath,owner,new string[0]); }
    internal static void Open(string entryPath, IWin32Window owner, IEnumerable<string> approvedRoots)
    {
        try {
            var working = HtmlWorkingCopy.Prompt(owner,entryPath,approvedRoots);
            if (working != null) HtmlWorkspace.DockChild(owner,new HtmlProjectEditor(working));
        } catch (Exception ex) { MessageBox.Show(owner,ex.Message,"Edit HTML",MessageBoxButtons.OK,MessageBoxIcon.Warning); }
    }

    internal HtmlProjectEditor(HtmlWorkingCopy working)
    {
        copy=working; activePath=working.EntryPath;project=new HtmlResources(working.EntryPath);
        Text=Path.GetFileName(activePath)+" — PDF Studio HTML editor";
        Size=new Size(1120,780); MinimumSize=new Size(700,460); StartPosition=FormStartPosition.CenterParent;
        Controls.Add(split);
        split.Panel2.Controls.Add(web);
        split.Panel1Collapsed=true;
        web.CreationProperties=new CoreWebView2CreationProperties {UserDataFolder=profile,IsInPrivateModeEnabled=true};
        Shown+=async delegate {
            try { await Start(); }
            catch(Exception ex){MessageBox.Show(this,ex.Message,"Start HTML editor");allowClose=true;Close();}
        };
        FormClosing+=BeforeClose;
        FormClosed+=delegate {
            if (visual != null) visual.Dispose();
            web.Dispose();
            // The runtime releases its profile asynchronously.
            Task.Run(async delegate {
                for(int i=0;i<12;i++) {
                    try {if(Directory.Exists(profile))Directory.Delete(profile,true);return;}
                    catch(IOException) {} catch(UnauthorizedAccessException) {}
                    await Task.Delay(500);
                }
            });
        };
    }

    async Task Start()
    {
        await web.EnsureCoreWebView2Async(null);
        var core=web.CoreWebView2;
        core.Settings.AreDevToolsEnabled=false;
        core.Settings.AreHostObjectsAllowed=false;
        core.Settings.AreDefaultContextMenusEnabled=false;
        core.Settings.AreDefaultScriptDialogsEnabled=false;
        core.Settings.IsStatusBarEnabled=false;
        core.NavigationStarting+=(s,e)=>{if(e.Uri!=Page || ready)e.Cancel=true;};
        core.NewWindowRequested+=(s,e)=>e.Handled=true;
        core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
        core.DownloadStarting+=(s,e)=>e.Cancel=true;
        core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
        core.WebResourceRequested+=Serve;
        core.WebMessageReceived+=Receive;
        core.Navigate(Page);
    }

    static Stream Embedded(string name)
    {
        var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        if(stream==null)throw new IOException("Missing editor component "+name);
        return stream;
    }
    void Serve(object sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        int status=403; string mime="text/plain"; Stream stream=null;
        try {
            var uri=new Uri(e.Request.Uri);
            if(uri.GetLeftPart(UriPartial.Authority)==Origin && e.Request.Method=="GET"){
                if(uri.AbsolutePath=="/index.html"){stream=Embedded("HtmlEditSurface.html");mime="text/html; charset=utf-8";}
                if(uri.AbsolutePath=="/model.js"){stream=Embedded("HtmlEditModel.js");mime="text/javascript; charset=utf-8";}
                if(uri.AbsolutePath=="/image" && e.ResourceContext==CoreWebView2WebResourceContext.Image) {
                    string href=Uri.UnescapeDataString(uri.Query.TrimStart('?'));
                    string path=Resource(href);
                    switch(Path.GetExtension(path).ToLowerInvariant()) {
                        case ".png":mime="image/png"; break;
                        case ".jpg":case ".jpeg":mime="image/jpeg"; break;
                        case ".gif":mime="image/gif"; break;
                        case ".webp":mime="image/webp"; break;
                        default:throw new IOException("Unsupported image type.");
                    }
                    stream=copy.OpenAsset(path);
                }
                if(stream!=null)status=200;
            }
        }catch(IOException){}catch(ArgumentException){}catch(UnauthorizedAccessException){}
        string headers="Content-Type: "+mime+"\r\nX-Content-Type-Options: nosniff\r\nCache-Control: no-store";
        headers+="\r\nContent-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self' about:; img-src 'self'; base-uri 'none'; form-action 'none'";
        e.Response=web.CoreWebView2.Environment.CreateWebResourceResponse(stream,status,status==200?"OK":"Forbidden",headers);
    }

    void Post(object message) {web.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));}
    string Resource(string absoluteUrlPath)
    {
        if(!absoluteUrlPath.StartsWith("/") || absoluteUrlPath.StartsWith("//"))throw new IOException("Choose a local project resource.");
        return project.Candidate(new Uri(project.Entry,absoluteUrlPath));
    }
    void LoadSource(string path, Uri referenceContext)
    {
        string ext=Path.GetExtension(path).ToLowerInvariant();
        if(ext!=".html" && ext!=".htm")throw new IOException("Only local HTML and HTM sources can be edited.");
        string source=copy.ReadText(path);
        activePath=path;
        Post(new {type="load",source=source,documentUrl=referenceContext.AbsoluteUri,name=path.Substring(copy.RootPath.TrimEnd('\\').Length+1),
            entry=String.Equals(path,copy.EntryPath,StringComparison.OrdinalIgnoreCase)});
    }
    bool ConfirmLeave(bool dirty,string source)
    {
        if(!dirty)return true;
        var choice=MessageBox.Show(this,"Save changes to "+Path.GetFileName(activePath)+"?","Unsaved HTML edits",
            MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question,MessageBoxDefaultButton.Button1);
        if(choice==DialogResult.Yes)copy.SaveText(activePath,source);
        return choice!=DialogResult.Cancel;
    }
    void Receive(object sender,CoreWebView2WebMessageReceivedEventArgs e)
    {
        if(e.Source!=Page)return;
        try {
            var m=json.Deserialize<Dictionary<string,object>>(e.WebMessageAsJson);
            string type=(string)m["type"];
            switch(type){
                case "ready": ready=true; LoadSource(activePath,project.Entry);break;
                case "back":Close();break;
                case "dirty":Text=Path.GetFileName(activePath)+((bool)m["value"]?" *":"")+" — PDF Studio HTML editor";break;
                case "save":
                    copy.SaveText(activePath,(string)m["source"]);
                    Post(new{type="saved",source=m["source"]});break;
                case "layout":{
                    bool live=(bool)m["live"];
                    if(live){
                        byte[] bytes=Encoding.UTF8.GetBytes((string)m["source"]);
                        split.Panel1Collapsed=false;
                        split.SplitterDistance=Math.Max(50,split.ClientSize.Width-310);
                        if(visual==null){
                            visual=HtmlViewer.CreateEditingPreview(copy.EntryPath,activePath,bytes,
                                index=>{if(!IsDisposed && ready)Post(new{type="record",index=index});});
                            visual.TopLevel=false;visual.FormBorderStyle=FormBorderStyle.None;visual.Dock=DockStyle.Fill;
                            split.Panel1.Controls.Add(visual);visual.Show();
                        }else visual.UpdateEditingPreview(activePath,bytes);
                    }else split.Panel1Collapsed=true;
                    break;
                }
                case "preview":
                    HtmlViewer.Open(copy.EntryPath,this,activePath,Encoding.UTF8.GetBytes((string)m["source"]));
                    Post(new{type="done"});break;
                case "open":{
                    string target=(string)m["target"];
                    string path=target=="entry"?copy.EntryPath:target.StartsWith("fragment:",StringComparison.Ordinal)?
                        Resource(target.Substring(9)):null;
                    if(path==null)throw new IOException("Choose an HTML source.");
                    Uri context=target=="entry"?project.Entry:new Uri((string)m["baseUrl"]);
                    if(!project.Owns(context))throw new IOException("Choose a source with a local document base.");
                    if(ConfirmLeave((bool)m["dirty"],(string)m["source"]))LoadSource(path,context);
                    else Post(new{type="done"});
                    break;
                }
                case "sheets":{
                    var sheets=new List<string>();
                    foreach(object item in (System.Collections.IEnumerable)m["refs"]){
                        try{
                            string path=Resource((string)item);
                            if(Path.GetExtension(path).Equals(".css",StringComparison.OrdinalIgnoreCase))
                                using(var input=copy.OpenAsset(path))
                                using(var reader=new StreamReader(input))
                                    if(input.Length<=1024*1024)sheets.Add(reader.ReadToEnd());
                        }catch(IOException){}catch(UnauthorizedAccessException){}catch(ArgumentException){}
                    }
                    Post(new{type="sheets",revision=m["revision"],css=sheets});break;
                }
            }
        } catch(Exception ex) { Post(new{type="error",message=ex.Message}); }
    }

    readonly string batchEditorId = Guid.NewGuid().ToString("N");
    internal string BatchCloseKey { get { return batchEditorId + ":" + BatchCloseName; } }
    internal string BatchCloseName { get { return String.IsNullOrEmpty(activePath) ? Path.GetFileName(copy.EntryPath) : activePath.Substring(copy.RootPath.TrimEnd(Path.DirectorySeparatorChar).Length + 1); } }

    internal async Task<bool> HasUnsavedWorkspaceEdit()
    {
        if (allowClose || !ready) return false;
        // Read the editor's live model, including pending fields, without applying them on Cancel.
        string state = await web.ExecuteScriptAsync("Boolean(dirty())");
        if (state == "true") return true;
        if (state == "false") return false;
        throw new InvalidOperationException("Could not verify changes to " + BatchCloseName + ".");
    }

    internal async Task<bool> ConfirmWorkspaceCloseAsync()
    {
        if(allowClose || !ready)return true;
        string state=await web.ExecuteScriptAsync("(()=>{try{applyDraft();return {dirty:Boolean(dirty()),source:model?.source||''}}catch(e){return {error:String(e.message)}}})()");
        var data=json.Deserialize<Dictionary<string,object>>(state);
        if(data!=null && data.ContainsKey("error"))
            return MessageBox.Show(this,(string)data["error"]+"\n\nDiscard unsaved edits and close?",
                "Unapplied edit",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)==DialogResult.Yes;
        if(data==null || !ConfirmLeave((bool)data["dirty"],(string)data["source"]))return false;
        return true;
    }
    internal void CloseAfterConfirmation(){allowClose=true;Close();}
    async void BeforeClose(object sender,FormClosingEventArgs e)
    {
        if(allowClose || !ready)return;
        e.Cancel=true;
        if(closing)return;
        closing=true;
        try {
            if(await ConfirmWorkspaceCloseAsync())BeginInvoke(new Action(CloseAfterConfirmation));
        } catch(Exception ex){MessageBox.Show(this,ex.Message,"Close HTML editor");}
        finally {closing=false;}
    }
}
