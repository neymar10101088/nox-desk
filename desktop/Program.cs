using System;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Web.Script.Serialization;

namespace NoxDesk
{
    internal static class Program
    {
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

        public static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
        public static readonly string Data = Path.GetFullPath(Environment.GetEnvironmentVariable("LITESQUAD_DATA_DIR")
            ?? Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".litesquad"));
        public static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        [STAThread]
        private static void Main(string[] args)
        {
            SetCurrentProcessExplicitAppUserModelID("Nox.Desk");
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try
            {
                if (Array.IndexOf(args, "--shortcuts") >= 0)
                {
                    AddShortcuts();
                    if(Array.IndexOf(args,"--quiet")<0)
                        MessageBox.Show("已添加到桌面和开始菜单。\nDesktop and Start menu shortcuts created.",
                            "黑喵工作台 · Nox Desk", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                if (EventWaitHandle.TryOpenExisting(@"Local\NoxDesk-Setup", out var installer))
                {
                    installer.Dispose();
                    if (Array.IndexOf(args, "--quiet") < 0)
                        MessageBox.Show("请在更新完成后打开工作台。\nOpen Nox Desk after the update finishes.",
                            "黑喵工作台 · Nox Desk", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
                Directory.CreateDirectory(Data);
                if (args.Length == 2 && (args[0] == "--updated" || args[0] == "--update-failed"))
                    _ = UpdateController.Cleanup(args[1]);
                // Scope the activation event to one local Windows session and one data folder.
                var channel = @"Local\NoxDesk-" + Data.TrimEnd('\\').ToUpperInvariant().GetHashCode().ToString("X8");
                using (var wake = new EventWaitHandle(false, EventResetMode.AutoReset, channel, out bool first))
                {
                    if (!first) { wake.Set(); return; }
                    using (var window = new DeskWindow())
                    {
                        var handle = window.Handle;
                        var listener = ThreadPool.RegisterWaitForSingleObject(wake, (state, elapsed) =>
                        {
                            try { window.BeginInvoke((Action)window.BringBack); }
                            catch (InvalidOperationException) { }
                        }, null, Timeout.Infinite, false);
                        try { Application.Run(window); }
                        finally { listener.Unregister(null); }
                    }
                }
            }
            catch (Exception e)
            {
                Environment.ExitCode = 1;
                if(Array.IndexOf(args,"--quiet")>=0)return;
                MessageBox.Show(e.Message, "黑喵工作台 · Nox Desk", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private static void AddShortcuts()
        {
            dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
            foreach (var folder in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
            {
                string root = Environment.GetFolderPath(folder, Environment.SpecialFolderOption.Create);
                if (string.IsNullOrEmpty(root)) throw new IOException("未找到 Windows 快捷方式目录。");
                string path = Path.Combine(root, "黑喵工作台 · Nox Desk.lnk");
                dynamic shortcut = shell.CreateShortcut(path);
                if (File.Exists(path) && !string.Equals((string)shortcut.TargetPath, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase))
                    throw new IOException("已有同名快捷方式，已保留原文件。\nShortcut name already in use.\n" + path);
                if (File.Exists(path) &&
                    string.Equals((string)shortcut.WorkingDirectory, Root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase) &&
                    string.Equals((string)shortcut.IconLocation, Application.ExecutablePath + ",0", StringComparison.OrdinalIgnoreCase) &&
                    (string)shortcut.Description == "黑喵工作台 · Nox Desk") continue;
                shortcut.TargetPath = Application.ExecutablePath;
                shortcut.WorkingDirectory = Root.TrimEnd('\\');
                shortcut.IconLocation = Application.ExecutablePath + ",0";
                shortcut.Description = "黑喵工作台 · Nox Desk";
                shortcut.Save();
            }
        }
    }

    internal sealed class WindowState
    {
        public bool English { get; set; }
        public string UpdateUrl { get; set; }
        public bool Dark { get; set; }
        public bool Maximized { get; set; }
        public int X { get; set; }
        public int Y { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        private static string FilePath => Path.Combine(Program.Data, "window.json");
        public static WindowState Read()
        {
            try
            {
                if (File.Exists(FilePath))
                    return Program.Json.Deserialize<WindowState>(File.ReadAllText(FilePath)) ?? new WindowState();
            }
            catch (Exception) { /* A deleted or invalid window setting must never block the app. */ }
            return new WindowState();
        }

        public bool Save()
        {
            string temp = FilePath + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllText(temp, Program.Json.Serialize(this));
                if (File.Exists(FilePath)) File.Replace(temp, FilePath, null);
                else File.Move(temp, FilePath);
                return true;
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
            finally
            {
                try { if (File.Exists(temp)) File.Delete(temp); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
    }
}
