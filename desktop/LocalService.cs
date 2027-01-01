using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;

namespace NoxDesk
{
    // Use a private stdin pipe for ownership. No local HTTP endpoint can stop the service.
    internal sealed class LocalService : IDisposable
    {
        private Process child;
        private bool closing, shared;
        private string lastError;
        public Uri Origin { get; private set; }
        public bool OwnsService => !shared && child != null && !child.HasExited;
        public event Action UnexpectedExit;

        private static string NodePath()
        {
            var paths = new List<string> {
                Path.Combine(Program.Root, "runtime"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs"),
            };
            paths.AddRange((Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'));
            foreach (var entry in paths)
            {
                var folder = entry.Trim().Trim('"');
                if (folder.Length < 3 || folder[1] != ':' || (folder[2]!='\\' && folder[2]!='/')) continue;
                try
                {
                    var path = Path.Combine(folder, "node.exe");
                    if (File.Exists(path) && FileVersionInfo.GetVersionInfo(path).FileMajorPart >= 24) return path;
                }
                catch (Exception) { /* Skip a PATH item that cannot be read. */ }
            }
            return null;
        }

        public async Task<Uri> Start(bool english)
        {
            string node = NodePath();
            if (node == null) throw new InvalidOperationException(english ?
                "Install Node.js 24 or later, then open Nox Desk again." :
                "请先安装 Node.js 24 或更高版本，再打开黑喵工作台。");
            if (!File.Exists(Path.Combine(Program.Root, @"dist\server\index.js")) ||
                !File.Exists(Path.Combine(Program.Root, @"dist\web\index.html")))
                throw new FileNotFoundException(english ? "Extract the entire app folder before opening Nox Desk." :
                    "应用文件不完整。请解压整个文件夹，再打开黑喵工作台。");
            var info = new ProcessStartInfo(node, @"--disable-warning=ExperimentalWarning dist\server\index.js --desktop")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardError = true,
                RedirectStandardOutput = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
                WorkingDirectory = Program.Root
            };
            info.EnvironmentVariables["LITESQUAD_DATA_DIR"] = Program.Data;
            info.EnvironmentVariables["NOX_LANGUAGE"] = english ? "en" : "zh";
            info.EnvironmentVariables.Remove("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS");
            child = new Process { StartInfo = info };
            child.ErrorDataReceived += (_, e) => {
                if (!string.IsNullOrWhiteSpace(e.Data) && e.Data.Length <= 240) lastError = e.Data;
            };
            child.Start();
            child.BeginErrorReadLine();
            var read = child.StandardOutput.ReadLineAsync();
            if (await Task.WhenAny(read, Task.Delay(15000)) != read)
                throw new TimeoutException(english ? "The local service did not start in time." : "本地服务启动超时，请重试。");
            var line = await read;
            if (string.IsNullOrEmpty(line))
            {
                if (child.WaitForExit(500)) child.WaitForExit();
                throw new InvalidOperationException(lastError ?? (english ? "Could not start the local service." : "无法启动本地服务。"));
            }
            var reply = Program.Json.Deserialize<Dictionary<string,object>>(line);
            var uri = new Uri((string)reply["url"]);
            if (uri.Scheme != "http" || uri.Host != "127.0.0.1" || !string.IsNullOrEmpty(uri.UserInfo) || uri.PathAndQuery != "/")
                throw new InvalidDataException(english ? "Invalid local service address." : "本地服务地址无效。");
            shared = (bool)reply["shared"];
            Origin = uri;
            if (!shared)
            {
                child.Exited += (_, __) => { if (!closing) UnexpectedExit?.Invoke(); };
                child.EnableRaisingEvents = true;
            }
            return uri;
        }

        public async Task<bool> IsBusy()
        {
            if (!OwnsService || Origin == null) return false;
            try
            {
                using (var web = new HttpClient(new HttpClientHandler { UseProxy = false, AllowAutoRedirect = false }))
                {
                    web.Timeout = TimeSpan.FromSeconds(1.2);
                    var response = await web.GetStringAsync(new Uri(Origin,"api/health"));
                    return Program.Json.Deserialize<Dictionary<string,object>>(response)["busy"] is true;
                }
            }
            catch (Exception) { return OwnsService; }
        }

        // Check all rooms and pause new writes in a single Node event loop turn.
        public async Task<bool> HoldForUpdate()
        {
            if (!OwnsService) return false;
            await child.StandardInput.WriteLineAsync("hold-update");
            var reply = child.StandardOutput.ReadLineAsync();
            return await Task.WhenAny(reply, Task.Delay(4000)) == reply && await reply == "idle";
        }

        public void ReleaseUpdate()
        {
            try { if (OwnsService) child.StandardInput.WriteLine("release-update"); }
            catch (IOException) { }
            catch (InvalidOperationException) { }
        }

        public void Dispose()
        {
            closing = true;
            if (child == null) return;
            try
            {
                if (!child.HasExited)
                {
                    child.StandardInput.Close();
                    // A CLI may need a moment to terminate and save partial responses.
                    if (!child.WaitForExit(4500) && !shared) child.Kill();
                }
            }
            catch (InvalidOperationException) { }
            catch (IOException) { }
            finally { child.Dispose(); child = null; }
        }
    }
}
