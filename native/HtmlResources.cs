using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

internal sealed class HtmlResources
{
    readonly string root, parent;
    readonly Uri origin;
    readonly List<string> grants = new List<string>();
    readonly Dictionary<string,string> mapped = new Dictionary<string,string>(StringComparer.Ordinal);
    internal Uri Entry { get; private set; }
    internal string EntryPath { get; private set; }
    internal IEnumerable<string> Grants { get { return grants.ToArray(); } }

    public HtmlResources(string entry)
    {
        entry = EntryPath = SelectedFile(entry);
        root = Path.GetDirectoryName(entry);
        parent = Path.GetDirectoryName(root) ?? root;
        CheckLocal(entry);
        origin = new Uri("https://" + Guid.NewGuid().ToString("N") + ".invalid/");
        Entry = new Uri(origin, "~project/" + Uri.EscapeDataString(Path.GetFileName(root)) + "/" + Uri.EscapeDataString(Path.GetFileName(entry)));
    }

    internal bool Owns(Uri uri)
    {
        return uri != null && uri.IsAbsoluteUri && uri.Scheme == origin.Scheme &&
            uri.Host == origin.Host && uri.Port == origin.Port && uri.UserInfo.Length == 0;
    }

    static bool Inside(string path, string directory)
    {
        return path.StartsWith(directory.TrimEnd('\\') + "\\", StringComparison.Ordinal);
    }

    internal string Candidate(Uri uri)
    {
        if (!Owns(uri)) throw new UnauthorizedAccessException();
        string path;
        if (mapped.TryGetValue(uri.AbsolutePath, out path)) return path;
        var parts = uri.AbsolutePath.TrimStart('/').Split('/').Select(Uri.UnescapeDataString).ToArray();
        bool relative = parts[0] == "~project";
        foreach (var part in parts.Skip(relative ? 1 : 0)) {
            if (part.Length == 0 || part.EndsWith(".") || part.EndsWith(" ") ||
                part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                System.Text.RegularExpressions.Regex.IsMatch(part, @"^(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[1-9¹²³])(?:\.|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase))
                throw new UnauthorizedAccessException();
        }
        path = Path.Combine(relative ? parent : root, String.Join("\\", parts.Skip(relative ? 1 : 0)));
        return Path.GetFullPath(path);
    }

    internal string GrantableFolder(Uri uri)
    {
        string candidate = Candidate(uri);
        string folder = Path.GetDirectoryName(candidate);
        if (!Inside(folder, parent) || Inside(candidate, root) || grants.Any(g => Inside(candidate, g))) return null;
        CheckLocal(folder);
        return Directory.Exists(folder) ? folder : null;
    }

    internal void Grant(string folder)
    {
        folder = Path.GetFullPath(folder);
        CheckLocal(folder);
        if (!Inside(folder, parent) || !Directory.Exists(folder)) throw new UnauthorizedAccessException();
        grants.Add(folder);
    }

    internal void Locate(Uri uri, string file)
    {
        if (!Owns(uri)) throw new UnauthorizedAccessException();
        file = SelectedFile(file);
        mapped[uri.AbsolutePath] = file;
    }

    static void CheckLocal(string path)
    {
        if (path.StartsWith(@"\\") || new DriveInfo(Path.GetPathRoot(path)).DriveType == DriveType.Network)
            throw new UnauthorizedAccessException("Choose a file on a local drive.");
        var parts = new Stack<string>();
        for (string p = path; p != null; p = Path.GetDirectoryName(p)) parts.Push(p);
        foreach (var p in parts) {
            var attributes = File.GetAttributes(p);
            if ((attributes & FileAttributes.Offline) != 0)
                throw new IOException("Make the file available offline before opening it.");
            if ((attributes & FileAttributes.ReparsePoint) == 0) continue;
            using (var handle = CreateFile(p, 0, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {
                AttributeTag tag;
                if (handle.IsInvalid || !GetFileInformationByHandleEx(handle, 9, out tag, 8) ||
                    (tag.Tag & 0xffff0fffU) != 0x9000001aU)
                    throw new UnauthorizedAccessException("Locate the actual file for this link.");
            }
        }
    }

    [StructLayout(LayoutKind.Sequential)] struct AttributeTag { public uint Attributes, Tag; }
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string name,uint access,uint share,IntPtr security,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool GetFileInformationByHandleEx(SafeFileHandle handle,int type,out AttributeTag tag,uint size);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder name, uint size, uint flags);
    static string FinalName(FileStream stream)
    {
        var final = new StringBuilder(32768);
        uint length = GetFinalPathNameByHandle(stream.SafeFileHandle,final,(uint)final.Capacity,0);
        if (length == 0 || length >= final.Capacity || !final.ToString().StartsWith(@"\\?\",StringComparison.Ordinal) ||
            final.Length < 7 || final[5] != ':') throw new UnauthorizedAccessException("A local file is required.");
        return final.ToString(4,(int)length-4);
    }

    internal static string SelectedFile(string selected)
    {
        string path = Path.GetFullPath(selected);
        if (path.StartsWith(@"\\") || new DriveInfo(Path.GetPathRoot(path)).DriveType == DriveType.Network)
            throw new UnauthorizedAccessException("Choose a file on a local drive.");
        using (var stream = File.Open(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite | FileShare.Delete)) {
            string final = FinalName(stream);
            CheckLocal(final);
            return final;
        }
    }

    internal FileStream Open(Uri uri)
    {
        string path = Candidate(uri);
        if (!mapped.ContainsKey(uri.AbsolutePath) && !Inside(path, root) && !grants.Any(g => Inside(path,g)))
            throw new UnauthorizedAccessException();
        CheckLocal(path);
        var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read | FileShare.Delete);
        try {
            if (!String.Equals(FinalName(stream), path, StringComparison.OrdinalIgnoreCase))
                throw new UnauthorizedAccessException();
            return stream;
        } catch { stream.Dispose(); throw; }
    }

    internal bool CanRead(Uri uri)
    {
        try { using (Open(uri)) return true; } catch { return false; }
    }

    internal static bool Range(string header, long length, out long start, out long count)
    {
        start = 0; count = length;
        if (String.IsNullOrEmpty(header)) return true;
        var match = System.Text.RegularExpressions.Regex.Match(header, @"^bytes=([0-9]*)-([0-9]*)$");
        if (!match.Success || length == 0) return false;
        long end;
        if (match.Groups[1].Length == 0) {
            if (!Int64.TryParse(match.Groups[2].Value, out count) || count == 0) return false;
            count = Math.Min(count, length); start = length - count; return true;
        }
        if (!Int64.TryParse(match.Groups[1].Value, out start) || start >= length) return false;
        end = length - 1;
        if (match.Groups[2].Length > 0 && !Int64.TryParse(match.Groups[2].Value, out end)) return false;
        count = Math.Min(length - 1, end) - start + 1;
        return count > 0;
    }
}
