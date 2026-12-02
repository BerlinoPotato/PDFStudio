using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Threading;

class HtmlWorkingCopyTests
{
    static void Check(bool result, string label)
    {
        if (!result) throw new Exception(label);
    }
    static void Refused(Action op) {
        try { op(); }
        catch (IOException) { return; }
        throw new Exception("Expected operation to be refused");
    }
    static void Main(string[] args)
    {
        string root = args[0], src = Path.Combine(root,"training"), assets = Path.Combine(src,"assets");
        Directory.CreateDirectory(assets);
        // Save's final commit sees a different replacement despite the earlier digest check.
        string raced = Path.Combine(root,"race.htm"), staged = Path.Combine(root,"race.tmp");
        File.WriteAllText(raced,"External atomic save");
        File.WriteAllText(staged,"My changes");
        using (var sha = SHA256.Create()) {
            try {
                HtmlWorkingCopy.ReplaceRevision(staged,raced,sha.ComputeHash(Encoding.UTF8.GetBytes("Expected previous file")));
                throw new Exception("Commit missed a concurrent replacement");
            } catch (IOException ex) {
                var recovered = Directory.GetFiles(root,"*.recovered-*.htm");
                Check(recovered.Length == 1 && ex.Message.Contains(recovered[0]), "provide conflict recovery location");
                Check(File.ReadAllText(recovered[0]) == "External atomic save", "preserve displaced conflict");
                Check(File.ReadAllText(raced) == "My changes", "preserve editor revision at requested path");
            }
        }
        string downloaded = Path.Combine(root,"downloaded.htm");
        string copiedDownload = Path.Combine(root,"copied download.htm"), savedDownload = Path.Combine(root,"saved download.htm");
        HtmlWorkingCopy.CopyFile(downloaded,copiedDownload);
        var marked = HtmlWorkingCopy.CopyFile(downloaded,savedDownload);
        marked.ReadText(savedDownload);
        marked.SaveText(savedDownload,"Updated download");
        string casePath = Path.Combine(root,"Member.htm"), differentCase = Path.Combine(root,"member.htm");
        var caseCopy = HtmlWorkingCopy.CopyFile(downloaded,casePath);
        Check(caseCopy.ReadText(differentCase) == "Downloaded document","case-insensitive path spelling");
        File.Move(casePath,Path.Combine(root,"rename.htm"));
        File.Move(Path.Combine(root,"rename.htm"),differentCase);
        Refused(delegate {caseCopy.ReadText(differentCase);});
        string linked = Path.Combine(root,"linked project");
        Refused(delegate { HtmlWorkingCopy.Inspect(Path.Combine(linked,"entry.htm"),linked); });
        string entry = Path.Combine(src,"Training Brief.htm");
        File.WriteAllText(entry,"<p>original</p>", new UnicodeEncoding(false,true));
        File.WriteAllText(Path.Combine(assets,"part.html"),"quiz");
        string dest = Path.Combine(root,"edited.htm");
        HtmlWorkingCopy single = HtmlWorkingCopy.CopyFile(entry, dest);
        Check(single.ReadText(dest) == "<p>original</p>", "read entry");
        single.SaveText(dest,"<p>edit</p>");
        Check(File.ReadAllBytes(dest)[0] == 0xff && File.ReadAllText(dest) == "<p>edit</p>", "save encoding");
        Check(File.ReadAllText(entry) == "<p>original</p>", "preserve original");
        File.WriteAllText(dest, "external");
        Refused(delegate {single.SaveText(dest,"clobber");});
        Check(File.ReadAllText(dest) == "external","protect conflict");
        Refused(delegate {single.ReadText(entry);});
        Refused(delegate {HtmlWorkingCopy.CopyFile(entry, dest);});
        string project = Path.Combine(root,"copied");
        var plan = HtmlWorkingCopy.Inspect(entry,src);
        Check(plan.Files.Count == 2 && plan.Bytes == new FileInfo(entry).Length + 4, "project size");
        Refused(delegate {plan.CopyTo(Path.Combine(src,"inside"),CancellationToken.None);});
        try { plan.CopyTo(project,new CancellationToken(true)); throw new Exception("ignored cancellation"); }
        catch (OperationCanceledException) {}
        Check(!Directory.Exists(project),"cancellation published project");
        HtmlWorkingCopy copy = plan.CopyTo(project,CancellationToken.None);
        string part = copy.ResolveLocal(copy.EntryPath,"assets/part.html?fragment=1");
        Check(copy.ReadText(part) == "quiz","late asset");
        Refused(delegate {copy.ResolveLocal(copy.EntryPath,"../training/Training%20Brief.htm");});
        Refused(delegate {copy.ResolveLocal(copy.EntryPath,"https://external.test/a");});
        using (File.Open(part,FileMode.Open,FileAccess.Read,FileShare.Read)) {
            Refused(delegate { copy.SaveText(part,"new"); });
        }
        Check(File.ReadAllText(part) == "quiz", "failed save corrupted file");
        copy.SaveText(part,"new");
        Check(File.ReadAllText(part) == "new" && File.ReadAllText(Path.Combine(assets,"part.html")) == "quiz","fragment save");
        Refused(delegate {plan.CopyTo(project,CancellationToken.None);});
        File.Delete(Path.Combine(assets,"part.html"));
        string incomplete = Path.Combine(root,"interrupted");
        Refused(delegate {plan.CopyTo(incomplete,CancellationToken.None);});
        Check(!Directory.Exists(incomplete) && Directory.GetFileSystemEntries(root,".pdfstudio-*.tmp").Length == 0,"partial copy cleanup");

        string legacy = Path.Combine(src,"legacy.htm"), edited = Path.Combine(root,"legacy copy.htm");
        var latin = Encoding.GetEncoding(1252);
        string markup = "<meta charset=windows-1252><p>caf\u00e9</p>";
        File.WriteAllBytes(legacy,latin.GetBytes(markup));
        var legacyCopy = HtmlWorkingCopy.CopyFile(legacy,edited);
        Check(legacyCopy.ReadText(edited) == markup,"declared HTML encoding");
        legacyCopy.SaveText(edited,markup.Replace("caf\u00e9","\u20ac"));
        Check(latin.GetString(File.ReadAllBytes(edited)).Contains("\u20ac"),"legacy save encoding");
        Refused(delegate {legacyCopy.SaveText(edited,markup + "\u6c34");});
        Check(latin.GetString(File.ReadAllBytes(edited)).Contains("\u20ac"),"lossy save rejected");
    }
}





