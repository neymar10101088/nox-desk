using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace NoxDesk.Setup
{
    internal static class Program
    {
        private const string Title = "黑喵工作台 · Nox Desk";
        private const string UpdateEvent = @"Local\NoxDesk-Setup";

        [STAThread]
        private static int Main(string[] args)
        {
            bool update = args.Length > 0 && args[0] == "--apply-update";
            bool quiet = update || Array.IndexOf(args, "--quiet") >= 0;
            bool closed = false;
            string exe = null;
            Application.EnableVisualStyles();
            try
            {
                var assembly = Assembly.GetExecutingAssembly();
                var version = assembly.GetName().Version;
                var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (string.IsNullOrWhiteSpace(local)) throw new IOException("未找到本机应用目录。Missing Local AppData.");
                var root = Path.Combine(local, "Programs", "NoxDesk");
                exe = Path.Combine(root, "NoxDesk.exe");
                int changed;
                using (var pending = new EventWaitHandle(false, EventResetMode.ManualReset, UpdateEvent, out bool first))
                {
                    if (!first) throw new IOException("另一个安装程序正在运行。Setup is already running.");
                    if (update)
                    {
                        if (args.Length != 3 || !int.TryParse(args[1], out int pid) || pid < 1 ||
                            !Guid.TryParseExact(args[2], "N", out _) || Running(pid)) return 2;
                        using (var parent = Process.GetProcessById(pid))
                        using (var ready = EventWaitHandle.OpenExisting(@"Local\NoxDesk-Ready-" + args[2]))
                        {
                            if (!string.Equals(parent.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase) ||
                                new Version(FileVersionInfo.GetVersionInfo(exe).FileVersion) >= version) return 2;
                            ready.Set();
                            if (!parent.WaitForExit(30000)) return 2;
                            closed = true;
                        }
                    }
                    while (Running())
                    {
                        if (update) throw new IOException("Another instance is running.");
                        if (quiet || MessageBox.Show(
                            "请先保存工作并关闭黑喵工作台，再点「重试」。\n当前对话不会被强制打断。\n\nClose Nox Desk, then click Retry.",
                            Title, MessageBoxButtons.RetryCancel, MessageBoxIcon.Information) != DialogResult.Retry)
                            return 2;
                    }
                    using (var payload = assembly.GetManifestResourceStream("NoxDesk.payload.zip"))
                        changed = Install.Apply(root, version, payload);
                    using (var links = Process.Start(new ProcessStartInfo(exe, "--shortcuts --quiet")
                        { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true }))
                    {
                        links.WaitForExit();
                        if (links.ExitCode != 0)
                            throw new IOException("程序已安装，未能更新快捷方式。请从以下位置启动。\nShortcut creation failed.\n" + exe);
                    }
                }
                if (update) Restart(exe, "--updated", args[2]);
                else if (!quiet)
                {
                    string status = changed == 0 ? "已是最新版本" : "安装完成";
                    if (MessageBox.Show(status + " · v" + version.ToString(3) +
                        "\n聊天记录和设置保持不变。\n\n现在打开黑喵工作台吗？\nOpen Nox Desk now?",
                        Title, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                        Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = root });
                }
                return 0;
            }
            catch (Exception error)
            {
                if (update && closed && File.Exists(exe))
                {
                    try { Restart(exe, "--update-failed", args[2]); }
                    catch (Exception) { MessageBox.Show("请从桌面重新打开工作台。\nPlease reopen Nox Desk.", Title); }
                }
                if (!quiet) MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
        }

        private static void Restart(string exe, string result, string token)
        {
            using (Process.Start(new ProcessStartInfo(exe, result + " " + token)
                { WorkingDirectory = Path.GetDirectoryName(exe), UseShellExecute = false })) { }
        }

        private static bool Running(int except = 0)
        {
            var processes = Process.GetProcessesByName("NoxDesk");
            try
            {
                foreach (var process in processes)
                    if (process.Id != except && !process.HasExited) return true;
                return false;
            }
            finally { foreach (var process in processes) process.Dispose(); }
        }
    }
}
