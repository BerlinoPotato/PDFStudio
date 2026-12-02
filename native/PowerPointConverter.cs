// Optional local PowerPoint fast path. No Office interop assemblies are required.
// https://learn.microsoft.com/en-us/office/vba/api/powerpoint.presentations.open
// https://learn.microsoft.com/en-us/office/vba/api/powerpoint.presentation.saveas
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

static class PowerPointConverter
{
    static void Release(object value)
    {
        try {
            if (value != null && Marshal.IsComObject(value)) Marshal.FinalReleaseComObject(value);
        } catch (COMException) { } // PowerPoint may disconnect after Quit.
    }

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length != 3) return 1;
        // Serialize across PDF Studio windows; PowerPoint may share its COM server.
        using (var gate = new Mutex(false, @"Local\PDFStudio.PowerPointConversion")) {
            bool held = false;
            try {
                while (!held) {
                    if (File.Exists(args[2])) return 2;
                    try { held = gate.WaitOne(100); }
                    catch (AbandonedMutexException) { held = true; }
                }
                return Convert(args[0], args[1], args[2]);
            } catch (Exception error) {
                Console.Error.WriteLine(error.GetType().Name + " (0x" + error.HResult.ToString("X8") + ")");
                return 1;
            }
            finally { if (held) gate.ReleaseMutex(); }
        }
    }

    static int Convert(string source, string output, string cancel)
    {
        dynamic application = null, presentations = null, presentation = null;
        bool created = false;
        var existing = Process.GetProcessesByName("POWERPNT");
        bool alreadyRunning = existing.Length != 0;
        foreach (var process in existing) process.Dispose();
        try {
            try { application = Marshal.GetActiveObject("PowerPoint.Application"); }
            catch (COMException) {
                var type = Type.GetTypeFromProgID("PowerPoint.Application");
                if (type == null) return 1;
                application = Activator.CreateInstance(type);
                created = !alreadyRunning;
            }
            if (File.Exists(cancel)) return 2;
            presentations = application.Presentations;
            int security = (int)application.AutomationSecurity;
            try {
                application.AutomationSecurity = 3; // msoAutomationSecurityForceDisable
                // ReadOnly=true, Untitled=true (copy), WithWindow=false.
                presentation = presentations.Open(Path.GetFullPath(source), -1, -1, 0);
            } finally { application.AutomationSecurity = security; }
            if (File.Exists(cancel)) return 2;
            presentation.SaveAs(Path.GetFullPath(output), 32); // ppSaveAsPDF
            return File.Exists(cancel) ? 2 : File.Exists(output) ? 0 : 1;
        } finally {
            // Never quit or terminate a pre-existing PowerPoint session.
            if (presentation != null) {
                try { presentation.Close(); } catch { }
                Release((object)presentation);
            }
            if (created && application != null && presentations != null) {
                try {
                    if ((int)presentations.Count == 0 && (int)application.Visible != -1) application.Quit();
                } catch { }
            }
            Release((object)presentations);
            Release((object)application);
        }
    }
}
