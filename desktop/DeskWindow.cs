using System;
using System.Drawing;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace NoxDesk
{
    internal sealed class DeskWindow : Form
    {
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int length);

        private readonly WindowState state = NoxDesk.WindowState.Read();
        private readonly LocalService service = new LocalService();
        private readonly UpdateController updates;
        private readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
        private readonly PictureBox logo = new PictureBox { SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.Transparent };
        private bool closing, canClose, ready, failed;
        private string preferenceScript;
        private bool English => state.English;
        private string Brand => English ? "Nox Desk" : "黑喵工作台 · Nox Desk";

        internal DeskWindow()
        {
            updates = new UpdateController(service, state, message => {
                var core = browser.CoreWebView2;
                if (!closing && core != null && IsDesk(core.Source)) core.PostWebMessageAsJson(message);
            }, () => {
                closing = true;
                canClose = true;
                Close();
            });
            Text = Brand;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            AutoScaleMode = AutoScaleMode.Dpi;
            AutoScaleDimensions = new SizeF(96,96);
            MinimumSize = new Size(730, 530);
            BackColor = Surface();
            var work = Screen.FromPoint(Cursor.Position).WorkingArea;
            var last = new Rectangle(state.X, state.Y, state.Width, state.Height);
            bool valid = last.Width >= 640 && last.Height >= 450 && last.Width < 15000 && last.Height < 10000
                && Screen.AllScreens.Any(s => {
                    var overlap = Rectangle.Intersect(last, s.WorkingArea);
                    return overlap.Width > 180 && overlap.Height > 160 && last.Top >= s.WorkingArea.Top - 8;
                });
            StartPosition = FormStartPosition.Manual;
            if (valid) Bounds = last;
            else
            {
                float scale;
                using (var surface = Graphics.FromHwnd(IntPtr.Zero)) scale = surface.DpiX / 96f;
                int width = Math.Min((int)(1440*scale), (int)(work.Width * 0.9));
                int height = Math.Min((int)(950*scale), (int)(work.Height * 0.92));
                Bounds = new Rectangle(work.Left + (work.Width - width) / 2, work.Top + (work.Height - height) / 2, width, height);
            }
            if (state.Maximized) WindowState = FormWindowState.Maximized;
            string file = Path.Combine(Program.Root, "dist","web","nox.png");
            if (File.Exists(file)) logo.Image = Image.FromFile(file);
            logo.Size = new Size(88,88);
            CenterLogo();
            browser.DefaultBackgroundColor = BackColor;
            browser.Visible = false;
            Controls.Add(browser);
            Controls.Add(logo);
            SizeChanged += (_, __) => CenterLogo();
            service.UnexpectedExit += () => {
                if (!IsDisposed && IsHandleCreated && !closing)
                    BeginInvoke((Action)(() => ShowError(English ? "The local service stopped. Reopen Nox Desk." :
                        "本地服务已退出，请重新打开黑喵工作台。")));
            };
        }

        private void CenterLogo() => logo.Location = new Point((ClientSize.Width - logo.Width)/2, (ClientSize.Height-logo.Height)/2);
        private Color Surface() => state.Dark ? Color.FromArgb(27,26,34) : Color.White;
        private void ApplyFrame()
        {
            Text = Brand;
            BackColor = Surface();
            browser.DefaultBackgroundColor = BackColor;
            int dark = state.Dark ? 1 : 0;
            DwmSetWindowAttribute(Handle,20,ref dark,4);
            int caption = ColorTranslator.ToWin32(BackColor);
            DwmSetWindowAttribute(Handle,35,ref caption,4);
        }
        public void BringBack()
        {
            if (WindowState == FormWindowState.Minimized) WindowState = state.Maximized ? FormWindowState.Maximized : FormWindowState.Normal;
            Show();
            Activate();
            BringToFront();
            if (ready) browser.Focus();
        }

        protected override async void OnShown(EventArgs args)
        {
            base.OnShown(args);
            ApplyFrame();
            try
            {
                var start = service.Start(English);
                var web = PrepareBrowser();
                await Task.WhenAll(start, web);
                if (closing || IsDisposed) return;
                var origin = await start;
                // A fallback loopback port has its own Web Storage. Restore just the two
                // display preferences before React renders its first frame on a new origin.
                preferenceScript = await browser.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if(window===top && location.origin===" + Program.Json.Serialize(origin.GetLeftPart(UriPartial.Authority)) + "){" +
                    "localStorage.setItem('nox:language','" + (state.English ? "en" : "zh") + "');" +
                    "localStorage.setItem('ls:theme','" + (state.Dark ? "dark" : "light") + "');}");
                if (!closing && !IsDisposed) browser.Source = origin;
            }
            catch (Exception ex)
            {
                if (closing || IsDisposed) return;
                if (ex is WebView2RuntimeNotFoundException)
                    ShowError(English ? "Microsoft Edge WebView2 Runtime is missing. Install it and try again." :
                        "系统缺少 Microsoft Edge WebView2 运行时。请安装后重新打开。");
                else ShowError(ex.Message);
            }
        }

        private bool IsDesk(string source)
        {
            var host = service.Origin;
            return host != null && Uri.TryCreate(source,UriKind.Absolute,out var url)
                && url.Scheme == host.Scheme && url.Host == host.Host && url.Port == host.Port
                && url.UserInfo == "" && url.AbsolutePath == "/";
        }

        private async Task PrepareBrowser()
        {
            var profile = Path.Combine(Program.Data, "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            if (closing || IsDisposed) return;
            await browser.EnsureCoreWebView2Async(environment);
            if (closing || IsDisposed) return;
            var core = browser.CoreWebView2;
            var s = core.Settings;
            s.AreHostObjectsAllowed = false;
            s.IsStatusBarEnabled = false;
            s.AreDevToolsEnabled = false;
            s.IsPasswordAutosaveEnabled = false;
            s.IsGeneralAutofillEnabled = false;
            s.IsZoomControlEnabled = true;
            s.IsSwipeNavigationEnabled = false;
            core.NavigationStarting += (_, e) => {
                if (!IsDesk(e.Uri)) e.Cancel = true;
            };
            core.FrameNavigationStarting += (_, e) => e.Cancel = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.NewWindowRequested += (_, e) => {
                e.Handled = true;
                if (!e.IsUserInitiated || !IsDesk(core.Source) || !Uri.TryCreate(e.Uri, UriKind.Absolute, out Uri uri)) return;
                if (uri.Scheme != "https" && uri.Scheme != "http") return;
                try { Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true }); }
                catch (Exception) { /* A system browser may be unavailable. */ }
            };
            core.WebMessageReceived += Receive;
            core.NavigationCompleted += async (_, e) => {
                if (closing || IsDisposed || e.WebErrorStatus == CoreWebView2WebErrorStatus.OperationCanceled) return;
                if (preferenceScript != null)
                {
                    core.RemoveScriptToExecuteOnDocumentCreated(preferenceScript);
                    preferenceScript = null;
                }
                if (!e.IsSuccess) ShowError(English ? "Could not load the workspace. Reopen Nox Desk." : "工作台加载失败，请重新打开。");
                else
                {
                    await Task.Delay(1800);
                    if (!closing && !IsDisposed && !ready) Reveal();
                }
            };
            core.ProcessFailed += (_, e) => {
                if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && !closing)
                    core.Reload();
            };
        }
        private void Receive(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (closing || !IsDesk(e.Source)) return;
            string message;
            try { message = e.TryGetWebMessageAsString(); } catch (ArgumentException) { return; }
            if (message != null && message.StartsWith("update:", StringComparison.Ordinal))
            {
                updates.Receive(message);
                return;
            }
            switch (message)
            {
                case "ready": Reveal(); updates.NotifyLaunch(); return;
                case "choose-folder":
                    // Defer native UI until after this WebView2 callback has returned.
                    BeginInvoke((Action)ChooseFolder);
                    return;
                case "preferences:zh:light": case "preferences:zh:dark":
                case "preferences:en:light": case "preferences:en:dark":
                    state.English = message.Contains(":en:");
                    state.Dark = message.EndsWith(":dark", StringComparison.Ordinal);
                    ApplyFrame();
                    state.Save();
                    return;
            }
        }

        private void ChooseFolder()
        {
            if (closing || !IsDesk(browser.CoreWebView2.Source)) return;
            using (var picker = new FolderBrowserDialog {
                Description = English ? "Choose a project folder for this room" : "选择本群要使用的项目文件夹",
                ShowNewFolderButton = true
            })
            {
                var path = picker.ShowDialog(this) == DialogResult.OK ? picker.SelectedPath : "";
                if (!closing && IsDesk(browser.CoreWebView2.Source))
                    browser.CoreWebView2.PostWebMessageAsJson(Program.Json.Serialize(new { folder = path }));
            }
        }
        private void Reveal()
        {
            if (closing || ready || failed) return;
            ready = true;
            logo.Hide();
            browser.Visible = true;
            browser.Focus();
        }

        private void ShowError(string message)
        {
            if (closing || failed || IsDisposed) return;
            failed = true;
            MessageBox.Show(this, message, Brand, MessageBoxButtons.OK, MessageBoxIcon.Warning);
            canClose = true;
            Close();
        }

        protected override async void OnFormClosing(FormClosingEventArgs e)
        {
            // Windows sends a direct WM_CLOSE for some shell and taskbar close actions.
            // WinForms classifies these as TaskManagerClosing even when the user requested it.
            bool request = e.CloseReason == CloseReason.UserClosing || e.CloseReason == CloseReason.TaskManagerClosing;
            if (!canClose && !failed && request)
            {
                e.Cancel = true;
                if (closing || updates.Applying) return;
                closing = true;
                await updates.CancelPending();
                await Task.Yield();
                if (await service.IsBusy())
                {
                    var result = MessageBox.Show(this, English ?
                        "Bots are still working. Stop all active turns and close the app? Partial replies will be saved." :
                        "还有成员正在工作。要打断所有进行中的任务并退出吗？已收到的内容会保留。",
                        Brand, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2);
                    if (result != DialogResult.Yes) { closing = false; return; }
                }
                canClose = true;
                Close();
                return;
            }
            closing = true;
            var rect = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            state.X = rect.X; state.Y = rect.Y; state.Width = rect.Width; state.Height = rect.Height;
            if (WindowState != FormWindowState.Minimized) state.Maximized = WindowState == FormWindowState.Maximized;
            state.Save();
            base.OnFormClosing(e);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && !IsDisposed)
            {
                closing = true;
                updates.Dispose();
                browser.Dispose();
                logo.Image?.Dispose();
                service.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}
