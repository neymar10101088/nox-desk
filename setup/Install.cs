using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace NoxDesk.Setup
{
    // All paths are program files relative to the one Windows installation.
    // This class never enumerates the user's home directory or opens the chat database.
    public static class Install
    {
        private const string Manifest = "dist/installed.sha256";
        private static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;
        private static readonly Regex ProgramFile = new Regex(
            @"\A(?:NoxDesk\.exe(?:\.config)?|Microsoft\.Web\.WebView2\.(?:Core|WinForms)\.dll|WebView2Loader\.dll|" +
            @"Create shortcuts\.cmd|README\.md|licenses/[\w-]+\.txt|dist/(?:package\.json|(?:shared|server)/[\w-]+\.js|" +
            @"web/(?:assets/[\w-]+\.(?:js|css|woff2)|index\.html|licenses\.md|(?:nox|noxtiny|portrait)\.png)))\z");

        private static string Hash(byte[] bytes)
        {
            using (var sha = SHA256.Create())
                return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
        }

        private static Dictionary<string, string> ReadManifest(string text)
        {
            var result = new Dictionary<string, string>(Names);
            foreach (string line in text.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                var match = Regex.Match(line, @"\A([a-f0-9]{64})  (.+?)\r?\z");
                string name = match.Groups[2].Value;
                if (!match.Success || !ProgramFile.IsMatch(name) || result.ContainsKey(name))
                    throw new InvalidDataException("程序文件清单无效。Invalid file list.");
                result.Add(name, match.Groups[1].Value);
            }
            return result;
        }

        private static Dictionary<string, byte[]> ReadPayload(Stream stream)
        {
            var files = new Dictionary<string, byte[]>(Names);
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read, true))
                foreach (var file in zip.Entries)
                {
                    string name = file.FullName;
                    if (name != Manifest && !ProgramFile.IsMatch(name))
                        throw new InvalidDataException("安装包包含未知路径。Invalid file path.");
                    using (var input = file.Open())
                    using (var bytes = new MemoryStream())
                    {
                        input.CopyTo(bytes);
                        files.Add(name, bytes.ToArray());
                    }
                }
            var hashes = ReadManifest(Encoding.UTF8.GetString(files[Manifest]));
            if (files.Count != hashes.Count + 1 || !files.ContainsKey("NoxDesk.exe") ||
                !files.ContainsKey("dist/server/index.js") || !files.ContainsKey("dist/web/index.html") ||
                hashes.Any(pair => !files.ContainsKey(pair.Key) || Hash(files[pair.Key]) != pair.Value))
                throw new InvalidDataException("安装包不完整，请重新获取。Package verification failed.");
            return files;
        }

        private static void CheckPath(string path)
        {
            // Refuse junctions and symlinks even when an earlier install has been modified.
            try
            {
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("无法更新链接目录或文件。Link found at " + path);
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }

        private static string Target(string root, string relative)
        {
            string path = root;
            foreach (string part in relative.Split('/'))
            {
                path = Path.Combine(path, part);
                CheckPath(path);
            }
            return path;
        }

        private static void Replace(string path, byte[] bytes)
        {
            if (bytes == null) { File.Delete(path); return; }
            string folder = Path.GetDirectoryName(path);
            Directory.CreateDirectory(folder);
            string temp = Path.Combine(folder, ".nox-" + Guid.NewGuid().ToString("N") + ".tmp");
            using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            {
                try { output.Write(bytes, 0, bytes.Length); output.Flush(true); }
                catch { output.Dispose(); File.Delete(temp); throw; }
            }
            try
            {
                if (File.Exists(path)) File.Replace(temp, path, null);
                else File.Move(temp, path);
            }
            finally { if (File.Exists(temp)) File.Delete(temp); }
        }

        public static int Apply(string root, Version version, Stream stream)
        {
            var files = ReadPayload(stream);
            root = Path.GetFullPath(root);
            CheckPath(Path.GetDirectoryName(root));
            CheckPath(root);
            string exe = Target(root, "NoxDesk.exe");
            if (File.Exists(exe))
            {
                var info = FileVersionInfo.GetVersionInfo(exe);
                if (info.ProductName != "Nox Desk" || info.OriginalFilename != "NoxDesk.exe")
                    throw new IOException("同名程序已保留。Unrecognized executable.");
                if (new Version(info.FileVersion) > version)
                    throw new InvalidOperationException("已安装更新的版本，已取消降级。A newer version is installed.");
            }

            // An old bundle can be retired only if this installer owned it and its bytes are unchanged.
            string manifestPath = Target(root, Manifest);
            var previous = new Dictionary<string, string>(Names);
            if (File.Exists(manifestPath)) previous = ReadManifest(File.ReadAllText(manifestPath));
            else if (File.Exists(exe))
            {
                // Builds that predate the installer have no manifest. Only retire byte-identical, known bundles.
                using (var reader = new StreamReader(typeof(Install).Assembly.GetManifestResourceStream("NoxDesk.legacy")))
                    previous = ReadManifest(reader.ReadToEnd());
            }
            var paths = files.Keys.Concat(previous.Keys).Distinct(Names).ToDictionary(n => n, n => Target(root, n), Names);
            var undo = new Stack<KeyValuePair<string, byte[]>>();
            try
            {
                foreach (var item in paths.OrderBy(p => p.Key == Manifest ? 2 : p.Key == "NoxDesk.exe" ? 1 : 0))
                {
                    byte[] before = File.Exists(item.Value) ? File.ReadAllBytes(item.Value) : null;
                    if (!files.TryGetValue(item.Key, out var after))
                    {
                        if (before == null || Hash(before) != previous[item.Key]) continue;
                    }
                    else if (before != null && before.SequenceEqual(after)) continue;
                    Replace(item.Value, after);
                    undo.Push(new KeyValuePair<string, byte[]>(item.Value, before));
                }
                return undo.Count;
            }
            catch (Exception error)
            {
                var errors = new List<Exception> { error };
                foreach (var change in undo)
                {
                    try { Replace(change.Key, change.Value); }
                    catch (Exception failed) { errors.Add(failed); }
                }
                if (errors.Count > 1)
                    throw new AggregateException("部分程序文件被占用，请关窗后重新运行安装程序。Please run Setup again.", errors);
                throw;
            }
        }
    }
}
