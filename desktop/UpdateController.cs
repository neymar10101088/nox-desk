using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace NoxDesk
{
    internal sealed class UpdateController : IDisposable
    {
        private static readonly string Storage = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NOX", "NoxDesk");
        private static readonly string LocalConfig = Path.Combine(Storage, "local-release.txt");
        private static readonly Version Installed = typeof(UpdateController).Assembly.GetName().Version;
        private readonly LocalService service;
        private readonly WindowState settings;
        private readonly Action<string> post;
        private readonly Action finish;
        private UpdateFeed feed;
        private UpdateRelease offer;
        private CancellationTokenSource operation;
        private Task active = Task.CompletedTask;
        private bool cancelled, disposed;
        private string status = "idle", problem = "";
        private int percent;
        public bool Applying => status == "applying";

        internal UpdateController(LocalService service, WindowState settings, Action<string> post, Action finish)
        {
            this.service = service;
            this.settings = settings;
            this.post = post;
            this.finish = finish;
        }

        private void Publish(string next, string code = "")
        {
            if (disposed) return;
            status = next;
            problem = code;
            post(Program.Json.Serialize(new { update = new {
                status, error = code, percent, url = settings.UpdateUrl ?? "", local = File.Exists(LocalConfig),
                version = offer?.version, bytes = offer?.bytes, zh = offer?.zh, en = offer?.en
            } }));
        }

        internal void NotifyLaunch()
        {
            var args = Environment.GetCommandLineArgs();
            if (args.Length == 3 && Guid.TryParseExact(args[2], "N", out _) &&
                (args[1] == "--updated" || args[1] == "--update-failed"))
                post(Program.Json.Serialize(new { updateResult = args[1] == "--updated" ? Installed.ToString(3) : "failed" }));
        }

        internal void Receive(string message)
        {
            if (disposed) return;
            if (message == "update:status") { Publish(status, problem); return; }
            if (message == "update:cancel" && !Applying)
            {
                cancelled = true;
                operation?.Cancel();
                return;
            }
            if (operation != null || Applying) return;
            if (message.StartsWith("update:source:", StringComparison.Ordinal))
            {
                string previous = settings.UpdateUrl;
                try
                {
                    var value = message.Substring("update:source:".Length).Trim();
                    settings.UpdateUrl = value.Length == 0 ? "" : UpdateFeed.Online(value).Address;
                    if (!settings.Save()) { settings.UpdateUrl = previous; Publish("error", "save"); return; }
                    feed = null;
                    offer = null;
                    Publish("saved");
                    active = Run(false);
                }
                catch (ArgumentException) { Publish("error", "url"); }
                return;
            }
            if (message == "update:check") active = Run(false);
            if (message == "update:install" && feed != null && offer != null && status == "available") active = Run(true);
        }

        internal Task CancelPending()
        {
            Receive("update:cancel");
            return active;
        }

        private async Task Run(bool install)
        {
            cancelled = false;
            percent = 0;
            using (var task = new CancellationTokenSource(TimeSpan.FromSeconds(install ? 120 : 15)))
            {
                operation = task;
                try
                {
                    if (!install)
                    {
                        offer = null;
                        Publish("checking");
                        if (!string.IsNullOrEmpty(settings.UpdateUrl)) feed = UpdateFeed.Online(settings.UpdateUrl);
                        else if (File.Exists(LocalConfig)) feed = UpdateFeed.Local(File.ReadAllText(LocalConfig).Trim());
                        else { Publish("error", "missing"); return; }
                        var release = await feed.CheckAsync(task.Token);
                        task.Token.ThrowIfCancellationRequested();
                        offer = release.IsNewerThan(Installed) ? release : null;
                        Publish(offer == null ? "current" : "available");
                        return;
                    }
                    await InstallUpdate(task.Token);
                }
                catch (Exception e)
                {
                    if (cancelled) Publish(offer != null ? "available" : "idle");
                    else if (task.IsCancellationRequested) Publish("error", "timeout");
                    else if (e is InvalidDataException) Publish("error", "verify");
                    else if (e is HttpRequestException || e is IOException) Publish("error", "read");
                    else if (e is ArgumentException) Publish("error", "url");
                    else Publish("error", "failed");
                }
                finally { operation = null; }
            }
        }

        private static string Pending(string token) => Path.Combine(Storage, "pending-" + token + ".exe");

        private async Task InstallUpdate(CancellationToken cancel)
        {
            if (!service.OwnsService) { Publish("error", "shared"); return; }
            var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "NoxDesk");
            if (!string.Equals(root, Program.Root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            { Publish("error", "portable"); return; }
            Publish("downloading");
            if (await service.IsBusy()) { Publish("error", "busy"); return; }
            cancel.ThrowIfCancellationRequested();
            EnsureStorage();
            var token = Guid.NewGuid().ToString("N");
            string path = Pending(token);
            bool handedOff = false, holding = false;
            try
            {
                var progress = new Progress<int>(value => {
                    if (status != "downloading" || cancel.IsCancellationRequested) return;
                    percent = value;
                    Publish("downloading");
                });
                await feed.DownloadAsync(offer, path, progress, cancel);
                cancel.ThrowIfCancellationRequested();
                Publish("applying");
                holding = true;
                if (!await service.HoldForUpdate()) { Publish("error", "busy"); return; }
                cancel.ThrowIfCancellationRequested();
                // The file cannot be replaced between verification and process creation.
                using (var locked = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
                using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, @"Local\NoxDesk-Ready-" + token))
                {
                    UpdateFeed.VerifyInstaller(path, offer);
                    var start = new ProcessStartInfo(path, "--apply-update " + Process.GetCurrentProcess().Id + " " + token)
                    { WorkingDirectory = Storage, UseShellExecute = false, CreateNoWindow = true };
                    start.EnvironmentVariables["LITESQUAD_DATA_DIR"] = Program.Data;
                    using (var setup = Process.Start(start))
                    {
                        // Exit only once the verified installer has acquired the update lock.
                        for (int i = 0; i < 150; i++)
                        {
                            if (ready.WaitOne(0)) { handedOff = true; break; }
                            if (setup.HasExited) break;
                            await Task.Delay(100);
                        }
                    }
                }
                if (!handedOff) { Publish("error", "locked"); return; }
                finish();
            }
            finally
            {
                if (!handedOff)
                {
                    if (holding) service.ReleaseUpdate();
                    _ = Cleanup(token);
                }
            }
        }

        private static void EnsureStorage()
        {
            var folder = Directory.CreateDirectory(Storage);
            if (((folder.Attributes | folder.Parent.Attributes) & FileAttributes.ReparsePoint) != 0)
                throw new IOException("Linked update folder.");
        }

        // A restarted client removes only its own one-use installer. Never use a caller-supplied path.
        internal static async Task Cleanup(string token)
        {
            if (!Guid.TryParseExact(token, "N", out _)) return;
            string path = Pending(token);
            for (int attempt = 0; attempt < 30; attempt++)
            {
                try
                {
                    if (!File.Exists(path)) return;
                    EnsureStorage();
                    if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0) return;
                    File.Delete(path);
                    return;
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                await Task.Delay(300).ConfigureAwait(false);
            }
        }

        public void Dispose()
        {
            disposed = true;
            operation?.Cancel();
        }
    }
}
