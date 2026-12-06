using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;

internal static class Program
{
    private static Process child;

    [STAThread]
    private static int Main(string[] args)
    {
        string exe = Path.GetFileNameWithoutExtension(Environment.GetCommandLineArgs()[0]);
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string script = Path.Combine(dir, exe + ".mjs");
        if (!File.Exists(script))
        {
            Console.Error.WriteLine("missing script: " + script);
            return 2;
        }

        string node = FindNode(dir);
        var psi = new ProcessStartInfo();
        psi.FileName = node;
        psi.Arguments = Quote(script) + (args.Length > 0 ? " " + string.Join(" ", Array.ConvertAll(args, Quote)) : "");
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = false;

        try
        {
            child = Process.Start(psi);
            if (child == null) return 3;
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e) { KillTree(); };
            AppDomain.CurrentDomain.ProcessExit += delegate { KillTree(); };
            child.WaitForExit();
            return child.ExitCode;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine("failed to start node: " + e.Message);
            return 4;
        }
    }

    private static string FindNode(string dir)
    {
        string local = Path.Combine(dir, "node.exe");
        if (File.Exists(local)) return local;
        return "node.exe";
    }

    private static string Quote(string s)
    {
        if (string.IsNullOrEmpty(s)) return "\"\"";
        return "\"" + s.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"";
    }

    private static void KillTree()
    {
        try
        {
            if (child == null || child.HasExited) return;
            var p = Process.Start(new ProcessStartInfo("taskkill", "/PID " + child.Id + " /T /F")
            {
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (p != null) p.WaitForExit(3000);
        }
        catch { }
    }
}
