using System;
using System.Collections.Generic;
using System.Collections.ObjectModel;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32.SafeHandles;

internal sealed class HtmlWorkingCopy
{
    static readonly StringComparer Names = StringComparer.Ordinal;
    readonly HashSet<string> files;
    readonly Dictionary<string, Revision> revisions = new Dictionary<string, Revision>(Names);
    internal string RootPath { get; private set; }
    internal string EntryPath { get; private set; }

    HtmlWorkingCopy(string root, string entry, IEnumerable<string> members)
    {
        RootPath = root;
        EntryPath = entry;
        files = new HashSet<string>(members, Names);
    }

    // Expand the selected directory's actual path, including junction and 8.3 aliases.
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string path, uint access, uint sharing, IntPtr attributes,
        uint creation, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder buffer, uint size, uint flags);

    static string Actual(string path)
    {
        path = Path.GetFullPath(path);
        if (path.StartsWith(@"\\") || path.IndexOf(':',2) >= 0)
            throw new IOException("Choose a file or folder on a local drive.");
        using (var handle = CreateFile(path,0,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero)) {
            if (handle.IsInvalid) throw new IOException("Cannot open " + path, Marshal.GetLastWin32Error());
            return Actual(handle,path);
        }
    }

    static string Actual(SafeFileHandle handle,string path)
    {
        var buffer = new StringBuilder(32768);
        uint count = GetFinalPathNameByHandle(handle,buffer,(uint)buffer.Capacity,0);
        if (count == 0 || count >= buffer.Capacity) throw new IOException("Cannot resolve " + path);
        string name = buffer.ToString();
        if (!name.StartsWith(@"\\?\") || name.Length < 7 || name[5] != ':')
            throw new IOException("Choose a file or folder on a local drive.");
        return name.Substring(4);
    }

    static FileStream OpenChecked(string path,FileShare share)
    {
        var stream = File.Open(path,FileMode.Open,FileAccess.Read,share);
        try {
            if (!Names.Equals(Actual(stream.SafeFileHandle,path),path))
                throw new IOException("The file location changed. Select it again.");
            return stream;
        } catch { stream.Dispose(); throw; }
    }

    static string Prefix(string folder) { return folder.TrimEnd('\\') + "\\"; }
    static bool Within(string path, string folder) {
        return Names.Equals(path,folder) || path.StartsWith(Prefix(folder),StringComparison.Ordinal);
    }

    static string NewDestination(string path)
    {
        string full = Path.GetFullPath(path);
        string leaf = Path.GetFileName(full);
        if (String.IsNullOrEmpty(leaf) || leaf.TrimEnd(' ','.') != leaf || leaf.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            throw new IOException("Choose a valid new destination name.");
        string target = Path.Combine(Actual(Path.GetDirectoryName(full)),leaf);
        if (Directory.Exists(target) || File.Exists(target)) throw new IOException("The destination already exists. Choose a new name.");
        return target;
    }

    static string Temporary(string parent) {
        return Path.Combine(parent, ".pdfstudio-" + Guid.NewGuid().ToString("N") + ".tmp");
    }

    static void CopyZone(string source,string destination)
    {
        const string stream = ":Zone.Identifier";
        using (var read = CreateFile(source+stream,0x80000000,7,IntPtr.Zero,3,0,IntPtr.Zero)) {
            if (read.IsInvalid) {
                int error = Marshal.GetLastWin32Error();
                // On a filesystem without named streams a zone cannot be present.
                if (error==2 || error==38 || error==123) return;
                throw new IOException("Cannot inspect download security metadata for " + source,error);
            }
            using (var write = CreateFile(destination+stream,0x40000000,0,IntPtr.Zero,2,0,IntPtr.Zero)) {
                if (write.IsInvalid) throw new IOException("Cannot preserve download security metadata at " + destination,Marshal.GetLastWin32Error());
                using (var input = new FileStream(read,FileAccess.Read))
                using (var output = new FileStream(write,FileAccess.Write)) {
                    input.CopyTo(output);
                    output.Flush(true);
                }
            }
        }
    }

    static void CopyBytes(string source, string destination, CancellationToken cancel)
    {
        using (var input = OpenChecked(source,FileShare.Read))
        using (var output = new FileStream(destination,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
            byte[] buffer = new byte[81920];
            int count;
            while ((count = input.Read(buffer,0,buffer.Length)) > 0) {
                cancel.ThrowIfCancellationRequested();
                output.Write(buffer,0,count);
            }
            output.Flush(true);
        }
        CopyZone(source,destination);
    }

    internal static HtmlWorkingCopy CopyFile(string entry, string destination)
    {
        entry = Actual(entry);
        string dest = NewDestination(destination), parent = Path.GetDirectoryName(dest);
        string temp = Temporary(parent);
        try {
            CopyBytes(entry,temp,CancellationToken.None);
            File.Move(temp,dest);
        } finally { if (File.Exists(temp)) File.Delete(temp); }
        return new HtmlWorkingCopy(parent,dest,new[]{dest});
    }

    internal sealed class ProjectPlan
    {
        internal string Source { get; private set; }
        internal ReadOnlyCollection<string> Files { get; private set; }
        internal long Bytes { get; private set; }
        readonly List<string> folders = new List<string>();
        readonly string relativeEntry;

        internal ProjectPlan(string entry,string root)
        {
            Source = Actual(root);
            string entryPath = Actual(entry);
            if (!Within(entryPath,Source)) throw new IOException("The project boundary must contain the entry file.");
            relativeEntry = entryPath.Substring(Prefix(Source).Length);
            var members = new List<string>();
            var pending = new Stack<string>();
            pending.Push(Source);
            while (pending.Count > 0) {
                string directory = pending.Pop();
                foreach (string path in Directory.EnumerateFileSystemEntries(directory)) {
                    string relative = path.Substring(Prefix(Source).Length);
                    if (!Names.Equals(Actual(path),path))
                        throw new IOException("A project link points to another location: " + path);
                    if ((File.GetAttributes(path) & FileAttributes.Directory) != 0) {
                        folders.Add(relative);
                        pending.Push(path);
                    } else {
                        members.Add(relative);
                        Bytes = checked(Bytes + new FileInfo(path).Length);
                    }
                }
            }
            if (!members.Contains(relativeEntry,Names)) throw new IOException("The entry file is missing from the selected project.");
            Files = members.AsReadOnly();
        }

        internal HtmlWorkingCopy CopyTo(string destination,CancellationToken cancel)
        {
            string dest = NewDestination(destination);
            if (Within(dest,Source) || Within(Source,dest)) throw new IOException("Choose a destination outside the source tree.");
            cancel.ThrowIfCancellationRequested();
            string temp = Temporary(Path.GetDirectoryName(dest));
            Directory.CreateDirectory(temp);
            try {
                foreach (string folder in folders) {
                    cancel.ThrowIfCancellationRequested();
                    Directory.CreateDirectory(Path.Combine(temp,folder));
                }
                foreach (string relative in Files) {
                    cancel.ThrowIfCancellationRequested();
                    string source = Path.Combine(Source,relative);
                    if (!Names.Equals(source,Actual(source))) throw new IOException("A source location changed. Select the project again.");
                    CopyBytes(source,Path.Combine(temp,relative),cancel);
                }
                cancel.ThrowIfCancellationRequested();
                Directory.Move(temp,dest);
            } finally { if (Directory.Exists(temp)) Directory.Delete(temp,true); }
            return new HtmlWorkingCopy(dest,Path.Combine(dest,relativeEntry),Files.Select(f => Path.Combine(dest,f)));
        }
    }
    internal static ProjectPlan Inspect(string entry,string root) { return new ProjectPlan(entry,root); }

    string Approved(string path)
    {
        string normalized = Path.GetFullPath(path);
        string actual = Actual(normalized);
        if (!files.Contains(actual) || !String.Equals(normalized,actual,StringComparison.OrdinalIgnoreCase))
            throw new IOException("The selected resource is outside this working copy.");
        return actual;
    }

    internal Stream OpenAsset(string approvedPath)
    {
        return OpenChecked(Approved(approvedPath),FileShare.Read);
    }

    internal string ResolveLocal(string sourceAbsolutePath,string href)
    {
        string source = Approved(sourceAbsolutePath);
        string raw = Uri.UnescapeDataString((href ?? "").Split('?','#')[0]);
        if (raw.Contains(":") || raw.Contains("\\") || raw.StartsWith("//"))
            throw new IOException("Choose a local project resource.");
        string path = raw.StartsWith("/")
            ? Path.Combine(Path.GetDirectoryName(EntryPath),raw.TrimStart('/'))
            : Path.Combine(Path.GetDirectoryName(source),raw);
        return Approved(path);
    }

    sealed class Revision
    {
        internal Encoding Encoding;
        internal byte[] Preamble;
        internal byte[] Hash;
    }
    static byte[] Hash(Stream bytes) { using (var sha = SHA256.Create()) return sha.ComputeHash(bytes); }

    internal string ReadText(string absolutePath)
    {
        string path = Approved(absolutePath);
        byte[] bytes;
        using (var input = OpenChecked(path,FileShare.Read))
        using (var memory = new MemoryStream()) {
            input.CopyTo(memory);
            bytes = memory.ToArray();
        }
        Encoding encoding = new UTF8Encoding(false,true);
        byte[] preamble = new byte[0];
        foreach (Encoding candidate in new Encoding[] {
            new UTF32Encoding(false,true,true),new UTF32Encoding(true,true,true),
            new UnicodeEncoding(false,true,true),new UnicodeEncoding(true,true,true),new UTF8Encoding(true,true)
        }) {
            byte[] marker = candidate.GetPreamble();
            if (bytes.Take(marker.Length).SequenceEqual(marker)) {
                encoding = candidate; preamble = marker; break;
            }
        }
        if (preamble.Length == 0) {
            string head = Encoding.ASCII.GetString(bytes,0,Math.Min(1024,bytes.Length));
            const string charsetPattern = @"<meta\s+[^>]*?\bcharset\s*=\s*['""]?\s*([\w.-]+)";
            var declaration = Regex.Match(Regex.Replace(head,@"<!--.*?(?:-->|$)","",RegexOptions.Singleline),
                charsetPattern,RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            if (declaration.Success) {
                string charset = declaration.Groups[1].Value;
                if (String.Equals(charset,"iso-8859-1",StringComparison.OrdinalIgnoreCase)) charset = "windows-1252";
                try { encoding = Encoding.GetEncoding(charset,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback); }
                catch (ArgumentException ex) { throw new IOException("Unsupported source encoding: " + charset,ex); }
            }
        }
        string text;
        try { text = encoding.GetString(bytes,preamble.Length,bytes.Length-preamble.Length); }
        catch (DecoderFallbackException ex) { throw new IOException("This source encoding cannot be edited losslessly.",ex); }
        if (!encoding.GetBytes(text).SequenceEqual(bytes.Skip(preamble.Length)))
            throw new IOException("This source encoding cannot be edited losslessly.");
        using (var input = new MemoryStream(bytes))
            revisions[path] = new Revision {Encoding=encoding,Preamble=preamble,Hash=Hash(input)};
        return text;
    }

    internal static void ReplaceRevision(string staged,string destination,byte[] expected)
    {
        string backup = Path.Combine(Path.GetDirectoryName(destination),
            Path.GetFileNameWithoutExtension(destination) + ".recovered-" + Guid.NewGuid().ToString("N") + Path.GetExtension(destination));
        try {
            File.Replace(staged,destination,backup);
        } catch (Exception error) {
            if (File.Exists(backup))
                throw new IOException("The replacement was interrupted. The previous file is at " + backup,error);
            throw;
        }

        bool matched;
        try {
            using (var previous = OpenChecked(backup,FileShare.Read))
                matched = Hash(previous).SequenceEqual(expected);
            if (matched) File.Delete(backup);
        } catch (Exception error) {
            throw new IOException("The edited file was saved. Its previous revision was retained at " + backup,error);
        }
        if (!matched)
            throw new IOException("Another program replaced this file during the save. Your edited file is at " + destination +
                ". The displaced revision was preserved at " + backup + ". Reopen the files to resolve the conflict.");
    }

    internal void SaveText(string absolutePath,string updatedText)
    {
        string path = Approved(absolutePath);
        Revision previous;
        if (!revisions.TryGetValue(path,out previous)) throw new IOException("Open the source before saving.");
        string parent = Path.GetDirectoryName(path), temp = Temporary(parent);
        byte[] body;
        try { body = previous.Encoding.GetBytes(updatedText); }
        catch (EncoderFallbackException ex) { throw new IOException("The file encoding cannot represent the edited text.",ex); }
        try {
            byte[] newHash;
            using (var output = new FileStream(temp,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None)) {
                output.Write(previous.Preamble,0,previous.Preamble.Length);
                output.Write(body,0,body.Length);
                output.Flush(true);
                output.Position = 0;
                newHash = Hash(output);
            }
            using (var current = OpenChecked(path,FileShare.Read | FileShare.Delete)) {
                if (!Hash(current).SequenceEqual(previous.Hash)) throw new IOException("This file changed outside the editor. Reopen it before saving.");
                CopyZone(path,temp);
                ReplaceRevision(temp,path,previous.Hash);
            }
            previous.Hash = newHash;
        } finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    internal static HtmlWorkingCopy Prompt(IWin32Window owner,string entry) {
        return Prompt(owner,entry,new string[0]);
    }

    internal static HtmlWorkingCopy Prompt(IWin32Window owner,string entry,IEnumerable<string> approvedRoots)
    {
        string folder = Path.GetDirectoryName(entry);
        var mode = MessageBox.Show(owner,"Copy the project folder with its assets?\n\nYes — choose the folder boundary and destination.\nNo — copy only " +
            Path.GetFileName(entry) + ".","Create an editable working copy",MessageBoxButtons.YesNoCancel,MessageBoxIcon.Question);
        if (mode == DialogResult.Cancel) return null;
        if (mode == DialogResult.No) {
            using (var dialog = new SaveFileDialog {Title="Create a new HTML working copy", Filter="HTML documents|*.html;*.htm",
                FileName=Path.GetFileNameWithoutExtension(entry)+" - edited"+Path.GetExtension(entry),InitialDirectory=folder,
                OverwritePrompt=false}) {
                return dialog.ShowDialog(owner) == DialogResult.OK ? CopyFile(entry,dialog.FileName) : null;
            }
        }
        string root, parent;
        string[] grants = (approvedRoots ?? new string[0]).Select(Actual).Distinct(Names).ToArray();
        string description = "Choose the project boundary containing the entry and its assets.";
        if (grants.Length > 0) description += "\nFolders approved for this session:\n" + String.Join("\n",grants);
        using (var dialog = new FolderBrowserDialog {Description=description,
            SelectedPath=folder,ShowNewFolderButton=false}) {
            if (dialog.ShowDialog(owner) != DialogResult.OK) return null;
            root = dialog.SelectedPath;
        }
        var plan = Inspect(entry,root);
        using (var dialog = new FolderBrowserDialog {Description="Choose a destination parent outside the source project.",
            SelectedPath=Path.GetDirectoryName(root)}) {
            if (dialog.ShowDialog(owner) != DialogResult.OK) return null;
            parent = dialog.SelectedPath;
        }
        string dest = Path.Combine(parent,new DirectoryInfo(root).Name+" - edited");
        string outside = String.Join("\n",grants.Where(r => !Within(r,plan.Source)));
        string summary = "Copy the entire folder?\n\n" + plan.Source + "\n" + plan.Files.Count + " files · " +
            plan.Bytes.ToString("N0") + " bytes\n\nDestination\n" + dest;
        if (outside.Length > 0) summary += "\n\nApproved folders outside the selected boundary will be omitted:\n" + outside;
        if (MessageBox.Show(owner,summary,"Confirm project copy",MessageBoxButtons.OKCancel,MessageBoxIcon.Question) != DialogResult.OK)
            return null;
        return CopyWithProgress(owner,plan,dest);
    }

    static HtmlWorkingCopy CopyWithProgress(IWin32Window owner,ProjectPlan plan,string dest)
    {
        using (var cancel = new CancellationTokenSource())
        using (var dialog = new Form {Text="Copying project files",Width=340,Height=115,StartPosition=FormStartPosition.CenterParent,
            MaximizeBox=false,MinimizeBox=false,FormBorderStyle=FormBorderStyle.FixedDialog})
        using (var button = new Button {Text="Cancel copy",Dock=DockStyle.Fill}) {
            dialog.Controls.Add(button);
            HtmlWorkingCopy copy = null;
            Exception failure = null;
            bool finished = false;
            button.Click += delegate {cancel.Cancel(); button.Enabled=false;};
            dialog.FormClosing += delegate(object sender,FormClosingEventArgs e) {
                if (!finished) { cancel.Cancel(); e.Cancel=true; }
            };
            dialog.Shown += async delegate {
                try { copy = await Task.Run(() => plan.CopyTo(dest,cancel.Token)); }
                catch (OperationCanceledException) {}
                catch (Exception ex) { failure=ex; }
                finally { finished=true; dialog.Close(); }
            };
            dialog.ShowDialog(owner);
            if (failure != null) throw new IOException("Could not create the working copy. " + failure.Message,failure);
            return copy;
        }
    }
}







