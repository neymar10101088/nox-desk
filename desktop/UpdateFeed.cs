using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace NoxDesk
{
    // A release describes bytes, never a command, an installation path or a download URL.
    public sealed class UpdateRelease
    {
        public string product { get; set; }
        public string version { get; set; }
        public int bytes { get; set; }
        public string sha256 { get; set; }
        public string zh { get; set; }
        public string en { get; set; }

        public bool IsNewerThan(Version installed) => new Version(version) >
            new Version(installed.Major, installed.Minor, installed.Build);
    }

    public sealed class UpdateFeed
    {
        private const string ManifestName = "NoxDesk-update.json";
        private const string SetupName = "NoxDesk-Setup.exe";
        private const int MaxManifest = 32 * 1024;
        private const int MaxSetup = 64 * 1024 * 1024;
        private readonly Uri manifest;
        public string Address => manifest.IsFile ? "" : manifest.AbsoluteUri;

        private UpdateFeed(Uri uri) { manifest = uri; }

        public static UpdateFeed Online(string text)
        {
            if (string.IsNullOrWhiteSpace(text) || text.Length > 2048 ||
                !Uri.TryCreate(text.Trim(), UriKind.Absolute, out var uri) || !Secure(uri) ||
                uri.Query != "" || uri.Fragment != "" || !uri.IsWellFormedOriginalString())
                throw new ArgumentException("invalid-url");
            if (!uri.AbsolutePath.EndsWith(".json", StringComparison.OrdinalIgnoreCase))
                uri = new Uri(uri.AbsoluteUri.TrimEnd('/') + "/" + ManifestName);
            return new UpdateFeed(uri);
        }

        // The developer's local feed is registered by install:win. Never accept a path from the web view.
        public static UpdateFeed Local(string folder)
        {
            if (string.IsNullOrWhiteSpace(folder) || !Regex.IsMatch(folder, @"\A[A-Za-z]:[\\/]"))
                throw new ArgumentException("invalid-local");
            return new UpdateFeed(new Uri(Path.Combine(Path.GetFullPath(folder), ManifestName)));
        }

        private static bool Secure(Uri uri) => uri != null && uri.IsAbsoluteUri && uri.Scheme == Uri.UriSchemeHttps &&
            uri.UserInfo.Length == 0 && uri.Host.Length > 0 && !uri.IsUnc;

        private sealed class Envelope
        {
            public string payload { get; set; }
            public string signature { get; set; }
        }

        public static UpdateRelease VerifyManifest(byte[] bytes)
        {
            if (bytes == null || bytes.Length == 0 || bytes.Length > MaxManifest) throw new InvalidDataException();
            var json = new JavaScriptSerializer { MaxJsonLength = MaxManifest, RecursionLimit = 6 };
            try
            {
                var packet = json.Deserialize<Envelope>(Encoding.UTF8.GetString(bytes).TrimStart('\uFEFF'));
                if (packet == null) throw new InvalidDataException();
                byte[] data = Convert.FromBase64String(packet.payload);
                byte[] signature = Convert.FromBase64String(packet.signature);
                using (var resource = typeof(UpdateFeed).Assembly.GetManifestResourceStream("NoxDesk.update-public"))
                using (var buffer = new MemoryStream())
                {
                    resource.CopyTo(buffer);
                    using (var key = CngKey.Import(buffer.ToArray(), CngKeyBlobFormat.EccPublicBlob))
                    using (var verifier = new ECDsaCng(key) { HashAlgorithm = CngAlgorithm.Sha256 })
                        if (!verifier.VerifyData(data, signature)) throw new InvalidDataException();
                }
                var release = json.Deserialize<UpdateRelease>(Encoding.UTF8.GetString(data));
                if (release == null || release.product != "NOX.NoxDesk.windows-x64.v1" ||
                    !Version.TryParse(release.version, out var version) || version.Build < 0 ||
                    version.ToString(3) != release.version || release.bytes <= 0 || release.bytes > MaxSetup ||
                    !Regex.IsMatch(release.sha256 ?? "", @"\A[a-f0-9]{64}\z") ||
                    (release.zh?.Length ?? 0) > 800 || (release.en?.Length ?? 0) > 1600)
                    throw new InvalidDataException();
                return release;
            }
            catch (Exception error) when (error is ArgumentException || error is FormatException ||
                error is InvalidOperationException || error is CryptographicException || error is OverflowException)
            {
                throw new InvalidDataException("invalid-manifest", error);
            }
        }

        public static void VerifyInstaller(string file, UpdateRelease release)
        {
            using (var input = File.Open(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            using (var sha = SHA256.Create())
            {
                if (input.Length != release.bytes ||
                    BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant() != release.sha256)
                    throw new InvalidDataException();
                var info = FileVersionInfo.GetVersionInfo(file);
                if (info.OriginalFilename != SetupName || info.CompanyName != "NOX" || info.ProductName != "Nox Desk" ||
                    info.ProductVersion != release.version) throw new InvalidDataException();
            }
        }

        public async Task<UpdateRelease> CheckAsync(CancellationToken cancel)
        {
            using (var bytes = new MemoryStream())
            {
                await ReadAsync(manifest, bytes, MaxManifest, null, cancel).ConfigureAwait(false);
                return VerifyManifest(bytes.ToArray());
            }
        }

        public async Task DownloadAsync(UpdateRelease release, string path, IProgress<int> progress, CancellationToken cancel)
        {
            var package = new Uri(manifest, SetupName);
            using (var output = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true))
            {
                await ReadAsync(package, output, release.bytes, progress, cancel).ConfigureAwait(false);
                if (output.Length != release.bytes) throw new InvalidDataException();
            }
            cancel.ThrowIfCancellationRequested();
            VerifyInstaller(path, release);
        }

        private static async Task ReadAsync(Uri uri, Stream output, int max, IProgress<int> progress, CancellationToken cancel)
        {
            if (uri.IsFile)
            {
                using (var source = new FileStream(uri.LocalPath, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, true))
                    await CopyAsync(source, output, max, progress, cancel).ConfigureAwait(false);
                return;
            }

            using (var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }))
            {
                client.Timeout = Timeout.InfiniteTimeSpan;
                client.DefaultRequestHeaders.UserAgent.ParseAdd("NoxDesk-Updater/1.0");
                client.DefaultRequestHeaders.CacheControl = new CacheControlHeaderValue { NoCache = true, NoStore = true };
                for (int hops = 0; hops <= 5; ++hops)
                {
                    if (!Secure(uri)) throw new InvalidDataException();
                    using (var response = await client.GetAsync(uri, HttpCompletionOption.ResponseHeadersRead, cancel)
                        .ConfigureAwait(false))
                    {
                        int status = (int)response.StatusCode;
                        if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308)
                        {
                            if (response.Headers.Location == null) throw new InvalidDataException();
                            uri = new Uri(uri, response.Headers.Location);
                            continue;
                        }
                        if (status != 200) throw new HttpRequestException("update-http-" + status);
                        if (response.Content.Headers.ContentLength > max) throw new InvalidDataException();
                        using (cancel.Register(response.Dispose))
                        using (var input = await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
                            await CopyAsync(input, output, max, progress, cancel).ConfigureAwait(false);
                        return;
                    }
                }
                throw new HttpRequestException("redirect-limit");
            }
        }

        private static async Task CopyAsync(Stream source, Stream destination, int max, IProgress<int> progress, CancellationToken cancel)
        {
            byte[] buffer = new byte[65536];
            int total = 0, last = -1;
            while (true)
            {
                int count = await source.ReadAsync(buffer, 0, buffer.Length, cancel).ConfigureAwait(false);
                if (count == 0) break;
                total += count;
                if (total > max) throw new InvalidDataException();
                await destination.WriteAsync(buffer, 0, count, cancel).ConfigureAwait(false);
                int percent = (int)(100L * total / max);
                if (percent != last) progress?.Report(percent);
                last = percent;
            }
            cancel.ThrowIfCancellationRequested();
        }
    }
}
