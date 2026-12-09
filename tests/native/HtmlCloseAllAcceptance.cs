using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

internal static class HtmlCloseAllAcceptance
{
    const BindingFlags Instance = BindingFlags.Instance | BindingFlags.NonPublic;
    static object Property(object item,string name) { return item.GetType().GetProperty(name).GetValue(item,null); }

    internal static int Run(Assembly assembly,Form editor,WebView2 web,string entry,string workingPath)
    {
        var host=new Form { Text="Bulk close acceptance",ClientSize=new Size(900,650) };
        var native=assembly.GetType("HtmlWorkspace");
        object reply=null;
        Action<object> receive=message=>{
            if((string)Property(message,"type")=="html-workspace-close-all-result") reply=message;
        };
        var panel=(Panel)Activator.CreateInstance(native,Instance,null,new object[]{host,receive},null);
        host.Controls.Add(panel);
        var docType=native.GetNestedType("Document",BindingFlags.NonPublic);
        var doc=Activator.CreateInstance(docType,true);
        docType.GetField("Path",Instance).SetValue(doc,entry);
        var id=(string)docType.GetField("Id",Instance).GetValue(doc);
        var docs=(IList)native.GetField("documents",Instance).GetValue(panel);
        docs.Add(doc);
        var command=native.GetMethod("Command",Instance);
        Func<string,string[],Task> send=(action,approved)=>{
            reply=null;
            return (Task)command.Invoke(panel,new object[]{new Dictionary<string,object>{
                {"type","html-workspace-close-all-"+action},{"requestId","check"},{"ids",new[]{id}},{"approved",approved}}});
        };
        var original=File.ReadAllText(entry);
        var working=File.ReadAllText(workingPath);
        int result=1;
        host.Shown+=async delegate{
            try{
                native.GetField("slot",Instance).SetValue(panel,new Rectangle(0,0,900,650));
                native.GetMethod("Attach",Instance).Invoke(panel,new[]{doc,editor});
                bool ready=false;
                for(int n=0;n<200;n++){
                    if(web.CoreWebView2!=null && await web.ExecuteScriptAsync("typeof model!=='undefined' && !!model")== "true"){ready=true;break;}
                    await Task.Delay(100);
                }
                if(!ready)throw new Exception("The native editor did not initialize.");
                Console.Error.WriteLine("Checking native editor state");
                await send("inspect",new string[0]);
                if(reply==null || ((IList)Property(reply,"dirty")).Count!=0 || docs.Count!=1)throw new Exception("Clean inspection failed.");
                await web.ExecuteScriptAsync("$('words').value='Unsaved test';$('words').oninput()");
                Console.Error.WriteLine("Checking native editor state");
                await send("inspect",new string[0]);
                var dirty=(IList)Property(reply,"dirty");
                if(dirty.Count!=1 || (string)Property(dirty[0],"name")!=Path.GetFileName(entry))throw new Exception("Missing unsaved editor name.");
                string key=(string)Property(dirty[0],"key");
                if(await web.ExecuteScriptAsync("$('words').value==='Unsaved test' && Boolean(dirty())")!="true" || docs.Count!=1 || !editor.Enabled)
                    throw new Exception("Inspection changed or closed the unsaved edit.");
                Console.Error.WriteLine("Checking rejection for unapproved edits");
                await send("commit",new string[0]);
                if(Property(reply,"error")==null || docs.Count!=1)throw new Exception("Unsaved unconfirmed edit was discarded.");
                Console.Error.WriteLine("Checking approved close");
                await send("commit",new[]{key});
                if(Property(reply,"error")!=null || docs.Count!=0 || !editor.IsDisposed)throw new Exception("Approved discard did not close the editor.");
                Console.Error.WriteLine("Checking approved close");
                await send("commit",new[]{key});
                if(Property(reply,"error")!=null || ((IList)Property(reply,"closed")).Count!=1)throw new Exception("Repeated close failed.");
                if(File.ReadAllText(entry)!=original || File.ReadAllText(workingPath)!=working)throw new Exception("Original or saved working copy changed.");
                Console.WriteLine("PASS native clean/dirty inspection, cancel preservation, unapproved edit refusal, confirmed discard and idempotent retry.");
                result=0;
            }catch(Exception ex){Console.Error.WriteLine(ex);}
            finally{Application.ExitThread();}
        };
        Application.Run(host);
        return result;
    }
}
