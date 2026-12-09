using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.WinForms;

class HtmlEditorAcceptance
{
    const BindingFlags Static = BindingFlags.NonPublic | BindingFlags.Static;
    const BindingFlags Instance = BindingFlags.NonPublic | BindingFlags.Instance;
    static async Task Wait(WebView2 web,string expression) {
        for(int i=0;i<200;i++) {
            if(web.CoreWebView2!=null && await web.ExecuteScriptAsync(expression)=="true")return;
            await Task.Delay(100);
        }
        throw new Exception("Timed out waiting for "+expression);
    }
    static async Task<int[]> Point(WebView2 web,string selector) {
        string value=await web.ExecuteScriptAsync("(()=>{const b=frame.contentDocument.querySelector('"+selector+"').getBoundingClientRect(), f=frame.getBoundingClientRect();return [Math.floor(b.left+f.left+b.width/2),Math.floor(b.top+f.top+b.height/2)]})()");
        return value.Trim('[',']').Split(',').Select(Int32.Parse).ToArray();
    }
    static async Task Pointer(WebView2 web,string kind,int[] p,int buttons) {
        await web.CoreWebView2.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent",String.Format(System.Globalization.CultureInfo.InvariantCulture,
            "{{\"type\":\"{0}\",\"x\":{1},\"y\":{2},\"button\":\"left\",\"buttons\":{3},\"clickCount\":1}}",kind,p[0],p[1],buttons));
    }
    static async Task Drag(WebView2 web,int[] start,int[] end) {
        await Pointer(web,"mousePressed",start,1);
        await Pointer(web,"mouseMoved",end,1);
        await Pointer(web,"mouseReleased",end,0);
    }
    static async Task Atlas(Form editor,WebView2 trusted,string dest){
        await Wait(trusted,"typeof model!=='undefined' && !!model && live && model.records.length===75");
        Form viewer=null;
        for(int i=0;i<200 && viewer==null;i++){
            viewer=(Form)editor.GetType().GetField("visual",Instance).GetValue(editor);
            if(viewer==null)await Task.Delay(100);
        }
        if(viewer==null)throw new Exception("Interactive preview did not open.");
        var canvas=(WebView2)viewer.GetType().GetField("browser",Instance).GetValue(viewer);
        await Wait(canvas,"document.querySelectorAll('button.tile').length===75");
        string mid=await canvas.ExecuteScriptAsync("(()=>{let card=document.querySelector('button.tile[onclick=\"openDetail(1)\"]');card.scrollIntoView({block:'center'});const b=card.getBoundingClientRect();return [Math.floor(b.x+b.width/2),Math.floor(b.y+b.height/2)]})()");
        int[] point=mid.Trim('[',']').Split(',').Select(Int32.Parse).ToArray();
        await Pointer(canvas,"mousePressed",point,1);await Pointer(canvas,"mouseReleased",point,0);
        await Wait(trusted,"recordIndex===1 && $('recordList').value==='1'");
        await trusted.ExecuteScriptAsync("(()=>{const box=$('recordFields').querySelector('[data-key=d]');box.value='Disposable Atlas acceptance';box.oninput();$('save').click()})()");
        await Wait(trusted,"!pending && !dirty() && model.records[1].d.value==='Disposable Atlas acceptance'");
        await Wait(canvas,"typeof data!=='undefined' && data.length===75 && data[1].d==='Disposable Atlas acceptance' && document.querySelectorAll('button.tile').length===75");
        if(!File.ReadAllText(Path.Combine(dest,"atlas.html")).Contains("Disposable Atlas acceptance"))
            throw new Exception("Working copy did not persist the selected edit.");
        Console.WriteLine("PASS 75 rendered cards, pointer selection, trusted inspector, persisted copy and live reload.");
    }
    [STAThread] static int Main(string[] args) {
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        var assembly=Assembly.LoadFrom(Path.GetFullPath(args[0]));
        string path=Path.GetFullPath(args[1]), root=Path.Combine(path,"source"), dest=Path.Combine(path,"edited");
        Directory.CreateDirectory(root);
        string entry=Path.Combine(root,"Training Brief.htm"), answer=Path.Combine(root,"content/parts/answer.html");
        Directory.CreateDirectory(Path.GetDirectoryName(answer));
        const string original="<base href='content/'><link rel='stylesheet' href='theme.css'><style>.slide{position:relative;width:250px;height:180px}.badge{position:absolute;left:15px;top:10px}</style><h2>Workshop</h2><p>Before</p><p>After</p><div class=slide><span class=badge>Slide object</span></div><button hx-get='parts/answer.html'>Show answer</button><img src='picture.png'><!--keep--><script>document.body.innerHTML='Script ran'</script>";
        File.WriteAllText(entry,original);const string answerSource="<p>Answer here</p><button hx-get='choice.html'>Go</button>";
        File.WriteAllText(answer,answerSource);
        Directory.CreateDirectory(Path.Combine(root,"parts"));
        File.WriteAllText(Path.Combine(root,"parts/answer.html"),"Wrong fragment");
        File.WriteAllText(Path.Combine(root,"content/choice.html"),"<p>Right nested fragment</p>");
        File.WriteAllText(Path.Combine(root,"content/parts/choice.html"),"Wrong nested fragment");
        File.WriteAllText(Path.Combine(root,"content/theme.css"),".badge { color: rgb(12, 34, 56) }");
        File.WriteAllBytes(Path.Combine(root,"content/picture.png"),Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6r8AAAAAASUVORK5CYII="));
        bool atlas=args.Length>2 && args[2]=="atlas";
        if(atlas)entry=Path.Combine(root,"atlas.html");
        var wc=assembly.GetType("HtmlWorkingCopy");
        var plan=wc.GetMethod("Inspect",Static).Invoke(null,new object[]{entry,root});
        var copy=plan.GetType().GetMethod("CopyTo",Instance).Invoke(plan,new object[]{dest,CancellationToken.None});
        var form=(Form)Activator.CreateInstance(assembly.GetType("HtmlProjectEditor"),Instance,null,new[]{copy},null);
        var web=(WebView2)form.GetType().GetField("web",Instance).GetValue(form);
        if(args.Length>2 && args[2]=="bulk-close") return HtmlCloseAllAcceptance.Run(assembly,form,web,entry,Path.Combine(dest,Path.GetFileName(entry)));
        int result=1;
        form.Shown+=async delegate {
          try {
            if(atlas){await Atlas(form,web,dest);result=0;return;}
            await Wait(web,"typeof model!=='undefined' && !!model");
            if(await web.ExecuteScriptAsync("Boolean(document.querySelector('header #version'))")=="true")
                throw new Exception("Embedded HTML editor duplicates the workspace version.");
            await web.ExecuteScriptAsync("$('layout').value='static';$('layout').onchange()");
            await Wait(web,"!!activeElement");
            await web.ExecuteScriptAsync("window.qaPointer=[];for(const type of ['pointerdown','pointerup','pointermove'])frame.contentDocument.addEventListener(type,e=>qaPointer.push([type,e.target.tagName,e.pointerType,e.clientX,e.clientY]),true)");
            await Wait(web,"frame.contentDocument.querySelector('img').naturalWidth===1 && frame.contentWindow.getComputedStyle(frame.contentDocument.querySelector('.badge')).color==='rgb(12, 34, 56)'");
            await web.ExecuteScriptAsync(@"(()=>{const a=[...model.nodes].find(([,n])=>n.tagName==='p')[0];select(a);
              const next=[...$('element').options].find(o=>o.text.endsWith('After'));$('words').value='A longer first paragraph';$('words').oninput();$('element').value=next.value;$('element').onchange();})()");
            await Wait(web,"$('words').value==='After'");
            await web.ExecuteScriptAsync("$('undo').click()");
            var slide=await Point(web,".badge");await Drag(web,slide,new[]{slide[0]+17,slide[1]+12});
            Console.WriteLine("Pointer trace "+await web.ExecuteScriptAsync("JSON.stringify({events:qaPointer,style:frame.contentDocument.querySelector('.badge').style.cssText,attached:typeof wiredDocument!=='undefined' && wiredDocument===frame.contentDocument})"));
            await Wait(web,"model.source.includes('left: 32px') && model.source.includes('top: 22px')");
            await web.ExecuteScriptAsync("$('undo').click()");
            await Drag(web,await Point(web,"p:first-of-type"),await Point(web,"p:last-of-type"));
            await Wait(web,"model.source.indexOf('After')<model.source.indexOf('Before')");
            await web.ExecuteScriptAsync("$('undo').click()");
            await web.ExecuteScriptAsync("select([...model.nodes].find(([,n])=>n.tagName==='p')[0]);$('words').setSelectionRange(0,2);$('bold').click()");
            await Wait(web,"model.source.includes('<span style=\"font-weight: bold;\">Be</span>fore')");
            await web.ExecuteScriptAsync("$('undo').click()");
            string single = await web.ExecuteScriptAsync(@"(()=>{
              const selectText=t=>{const option=[...$('element').options].find(o=>o.text.endsWith(t));$('element').value=option.value;$('element').onchange()};
              const click=id=>$(id).click();selectText('Workshop');click('bold');click('bold');click('italic');
              $('size').value='24';$('size').onchange();$('property').value='background-color';$('property').onchange();
              $('hex').value='#13579a';$('hex').onchange();$('property').value='color';$('property').onchange();$('preset').value='#602855';$('preset').onchange();
              click('pill');$('words').value='Training';$('words').oninput();click('apply');
              selectText('Before');click('down');selectText('Slide object');click('right');const after=model.source;click('undo');const before=model.source;click('redo');
              if(after!==model.source || after===before || !after.includes('left: 23px') || after.indexOf('After')>after.indexOf('Before') || !after.includes('Training</span>') || !after.includes('#602855') || !after.includes('#13579a') || !after.includes('24px') || !after.includes('italic') || !after.includes('bold'))throw Error(after);
              if(frame.contentDocument.scripts.length || !frame.contentDocument.body.innerText.includes('Workshop'))throw Error('Script-disabled projection failed.');
              click('save');return true})()");
            if(single!="true")throw new Exception("Edit or layout assertion failed. "+await web.ExecuteScriptAsync("model.source"));
            await Wait(web,"!pending && !dirty()");
            await web.ExecuteScriptAsync("$('src').value=[...$('src').options].find(o=>o.value.endsWith('/parts/answer.html')).value;$('open').click()");
            await Wait(web,"file.endsWith('answer.html') && $('words').value==='Answer here' && !pending");
            await web.ExecuteScriptAsync("$('words').value='North gate';$('words').oninput();$('save').click()");
            await Wait(web,"!pending && !dirty()");
            await web.ExecuteScriptAsync("$('src').value=[...$('src').options].find(o=>o.value.endsWith('/choice.html')).value;$('open').click()");
            await Wait(web,"$('words').value==='Right nested fragment' && !pending");
            await web.ExecuteScriptAsync("$('src').value='entry';$('open').click()");
            await Wait(web,"entry && !pending");
            if(!File.ReadAllText(Path.Combine(dest,"Training Brief.htm")).Contains("Training</span>") ||
               File.ReadAllText(Path.Combine(dest,"content/parts/answer.html"))!=answerSource.Replace("Answer here","North gate") || File.ReadAllText(Path.Combine(dest,"parts/answer.html"))!="Wrong fragment" ||
               File.ReadAllText(entry)!=original || File.ReadAllText(answer)!=answerSource)throw new Exception("Source or working revision mismatch.");
            Console.WriteLine("PASS pointer dragging, selected words, styles, pill, flow and positioned movement, undo/redo, fragment switch, save/reopen, original preservation and inert source.");
            result=0;
          }catch(Exception ex){Console.Error.WriteLine(ex);}
          finally{Application.ExitThread();}
        };
        Application.Run(form);return result;
    }
}
