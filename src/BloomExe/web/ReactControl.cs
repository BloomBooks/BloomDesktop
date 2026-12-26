using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Drawing;
using System.Net.Http;
using System.Windows.Forms;
using Bloom.Utils;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Windows.Forms.Extensions;

namespace Bloom.web
{
    public class ReactControlAdditionalHtml
    {
        public string HeadHtml;
        public string BodyEndHtml;
        public string ViteDevHeadHtml;
        public string ViteDevBodyEndHtml;

        public string GetHeadHtml(bool useViteDev)
        {
            if (useViteDev && !string.IsNullOrEmpty(ViteDevHeadHtml))
                return ViteDevHeadHtml;
            return HeadHtml;
        }

        public string GetBodyEndHtml(bool useViteDev)
        {
            if (useViteDev && !string.IsNullOrEmpty(ViteDevBodyEndHtml))
                return ViteDevBodyEndHtml;
            return BodyEndHtml;
        }
    }

    /// <summary>
    /// Hosts a Web Browser rooted by the named React component
    /// </summary>
    // Possible future enhancement: wouldn't be hard to add the ability to pass
    // an object as the props for the control. This would be helpful in
    // cases where supplying the props from the parent c# would mean we didn't
    // have to create an API for this component. However, since we eventually
    // want to get rid of WinForms entirely, it's not yet clear to me if we
    // would eventually have to create that api anyways? (Could be cases where
    // the eventual JS/TS parent control would have the values needed for the props
    // without an API existing for that same data. As I say, unclear).

    public partial class ReactControl : UserControl
    {
        private const int kDefaultViteDevPort = 5173;
        private const string kDefaultViteDevOrigin = "http://localhost:5173";
        private string _javascriptBundleName;

        // props to provide to the react component
        public object Props;

        public static ReactControl Create(string _javascriptBundleName)
        {
            return new ReactControl() { JavascriptBundleName = _javascriptBundleName };
        }

        /* Ideally this would be private but I don't know how to do that without messing up winform Designer code that uses it */
        internal ReactControl()
        {
            InitializeComponent();
            BackColor = Color.White; // we use a different color in design mode
        }

        [Browsable(true), Category("Setup")]
        public string JavascriptBundleName
        {
            get { return _javascriptBundleName; }
            set { _javascriptBundleName = value; }
        }

        public bool UseEditContextMenu;
        public bool HideVerticalOverflow;
        public event EventHandler OnBrowserClick;
        public event EventHandler BrowserCreated;

        public Browser Browser => _browser;

        public ReactControlAdditionalHtml AdditionalHtml;

        public Action ReplaceContextMenu { get; set; }

        private Browser _browser;

        private void SyncBrowserBounds()
        {
            if (_browser == null || _browser.IsDisposed)
                return;

            var desiredBounds = ClientRectangle;
            if (desiredBounds.Width <= 0 || desiredBounds.Height <= 0)
                return;

            if (_browser.Bounds == desiredBounds)
                return;

            // The browser may be attached after this control has already been laid out,
            // so DockStyle.Fill alone is not enough to guarantee it catches up.
            _browser.Bounds = desiredBounds;
        }

        protected override void OnBackColorChanged(EventArgs e)
        {
            base.OnBackColorChanged(e);
            var htmlColor = MiscUtils.ColorToHtmlCode(BackColor);
            _browser?.RunJavascriptFireAndForget(
                $"document.body.style.backgroundColor = '{htmlColor}';"
            );
        }

        private void ReactControl_Load(object sender, System.EventArgs e)
        {
            if (this.DesignModeAtAll())
            {
                _settingsDisplay.Visible = true;
                _settingsDisplay.Text =
                    $"ReactControl{Environment.NewLine}{Environment.NewLine}Javascript Bundle: {_javascriptBundleName}{Environment.NewLine}{Environment.NewLine}Remember to call WireUpForWinforms() from the bundle.";
                return;
            }

            _settingsDisplay.Visible = false;

            var tempFile = MakeTempFile();

            // The Size setting is needed on Linux to keep the browser from coming up as a small
            // rectangle in the upper left corner...
            //_browser = new GeckoFxBrowser
            _browser = BrowserMaker.MakeBrowser();
            _browser.BrowserDied += (unused, details) => ReportDeadBrowserAndQuit(details);
            BrowserCreated?.Invoke(this, EventArgs.Empty);
            if (ReplaceContextMenu != null)
                _browser.ReplaceContextMenu = ReplaceContextMenu;
            var browserControl = _browser;

            browserControl.Dock = DockStyle.Fill;
            browserControl.Location = new Point(0, 0);
            browserControl.Size = new Size(Width, Height);

            // These three lines eliminate a border that was showing up in the Copy/Paste control in the Edit Tab toolbar, BL-15024
            browserControl.BackColor = this.BackColor;
            browserControl.Margin = new Padding(0);
            browserControl.Padding = new Padding(0);

            // currently this is used only in ReactDialog. E.g., "Report a problem".
            if (UseEditContextMenu)
                _browser.ContextMenuProvider = (adder) =>
                {
                    adder.Add(
                        L10NSharp.LocalizationManager.GetString("Common.Copy", "Copy"),
                        (s1, e1) =>
                        {
                            _browser.CopySelection();
                        }
                    );
                    adder.Add(
                        L10NSharp.LocalizationManager.GetString("Common.SelectAll", "Select all"),
                        (s1, e1) =>
                        {
                            _browser.SelectAll();
                        }
                    );
                    return true;
                };

            _browser.EnsureHandleCreated();

            _browser.OnBrowserClick += (s, args) =>
            {
                OnBrowserClick?.Invoke(this, args);
            };

            // If the control gets added before it has navigated somewhere,
            // it shows as solid black, despite setting the BackColor to white.
            // So just don't show it at all until it contains what we want to see.
            // Note, this means any alerts that come up in the initialization code will freeze things,
            // since the user can't see them to respond. Don't use alerts in the initialization code!
            _browser.DocumentCompleted += (unused, args) =>
            {
                if (IsDisposed)
                    return;
                Controls.Add(_browser);
                SyncBrowserBounds();

                // This allows us to bring up a react control/dialog with focus already set to a specific element.
                // For example, for BloomMessageBox, we set the Cancel button to have focus so the user
                // can hit the Enter key to close the dialog.
                // The first attempt to allow this behavior called root.click() in WireUpWinform.tsx
                // which then caused Browser.OnBrowser_DomClick to fire which called
                // WebBrowserFocus.Activate(). But that was causing the Shell to lose focus.
                // The problem was that Browser didn't have a Parent at that point.
                // By making the Activate call here, we seem to solve both issues. See BL-11092.
                _browser.ActivateFocussed();
            };
            _browser.NavigateToTempFileThenRemoveIt(tempFile.Path);
        }

        // Set once a dead browser has been reported, since browsers can share the process that died.
        private static bool _reportedDeadBrowser;

        /// <summary>
        /// Report that the browser has died, as a fatal problem, and quit. Nothing in this control can
        /// work again, although Bloom's window still answers Windows and looks healthy, and most
        /// dialogs made of this control have no other way to be closed. When no person is using this
        /// Bloom, a dialog would only come up over the work of whoever is at the screen, so say it to
        /// the script instead: a line on standard error, and an exit code that is not zero.
        /// </summary>
        private void ReportDeadBrowserAndQuit(string details)
        {
            // When Windows shuts down, it closes the browser's processes and Bloom together.
            var isClosing =
                Disposing || IsDisposed || FindForm() is Shell { AppIsShuttingDown: true };
            if (isClosing || _reportedDeadBrowser)
                return;
            _reportedDeadBrowser = true;
            // Later, because the dialog must not open inside the browser's own event.
            BeginInvoke(
                new Action(() =>
                {
                    if (Program.IsUsedByNoPerson)
                        Console.Error.WriteLine("BLOOM_BROWSER_DIED " + details);
                    else
                        Application.OnThreadException(
                            new ApplicationException(
                                "The part of Bloom that shows its pages has stopped working. "
                                    + details
                            )
                        );
                    // Closing the usual way saves the last snapshot of the page being edited.
                    // (FatalExceptionHandler does not quit before a collection is open.)
                    ProgramExit.Exit(1);
                })
            );
        }

        protected override void OnClientSizeChanged(EventArgs e)
        {
            base.OnClientSizeChanged(e);
            SyncBrowserBounds();
        }

        // If given the localization changed event, the control will automatically reload
        // when the event is raised.
        public void SetLocalizationChangedEvent(LocalizationChangedEvent localizationChangedEvent)
        {
            localizationChangedEvent.Subscribe(unused =>
            {
                Reload();
            });
        }

        public void Reload()
        {
            if (_browser == null)
                return;
            var tempFile = MakeTempFile();
            _browser.NavigateToTempFileThenRemoveIt(tempFile.Path);
        }

        private TempFile MakeTempFile()
        {
            return MakeTempFileForReactBundle(
                _javascriptBundleName,
                Props,
                BackColor,
                HideVerticalOverflow,
                detach: true,
                additionalHtml: AdditionalHtml
            );
        }

        internal static TempFile MakeTempFileForReactBundle(
            string javascriptBundleName,
            object propsObject,
            Color backColor,
            bool hideVerticalOverflow,
            bool detach,
            ReactControlAdditionalHtml additionalHtml = null
        )
        {
            var tempFile = TempFile.WithExtension("htm");
            if (detach)
                tempFile.Detach(); // caller is responsible for cleanup when detached

            var html = GetHtmlForReactBundle(
                javascriptBundleName,
                propsObject,
                backColor,
                hideVerticalOverflow,
                additionalHtml
            );
            RobustFile.WriteAllText(tempFile.Path, html);
            return tempFile;
        }

        internal static string GetHtmlForReactBundle(
            string javascriptBundleName,
            object propsObject,
            Color backColor,
            bool hideVerticalOverflow,
            ReactControlAdditionalHtml additionalHtml = null
        )
        {
            var props = propsObject == null ? "{}" : JsonConvert.SerializeObject(propsObject);

            if (javascriptBundleName == null)
            {
                throw new ArgumentNullException("React Control needs a _javascriptBundleName");
            }

            var bundleNameWithExtension = javascriptBundleName;
            if (!bundleNameWithExtension.EndsWith(".js", StringComparison.Ordinal))
            {
                bundleNameWithExtension += ".js";
            }

            // We insert this as the initial background color of the HTML element
            // to prevent a flash of white while the React is rendering.
            var backColorCode = MiscUtils.ColorToHtmlCode(backColor);

            var overflowY = hideVerticalOverflow ? " overflow-y: hidden;" : "";

            var bundleToViteModulePathMap = new Dictionary<string, string>
            {
                {
                    "autoUpdateSoftwareDlgBundle",
                    "/react_components/AutoUpdateSoftwareDialog.entry.tsx"
                },
                {
                    "copyrightAndLicenseBundle",
                    "/bookEdit/copyrightAndLicense/CopyrightAndLicenseDialog.entry.tsx"
                },
                {
                    "joinTeamCollectionDialogBundle",
                    "/teamCollection/JoinTeamCollectionDialog.entry.tsx"
                },
                { "messageBoxBundle", "/utils/BloomMessageBox.entry.tsx" },
                {
                    "newCollectionLanguageChooserBundle",
                    "/collection/NewCollectionLanguageChooser.entry.tsx"
                },
                { "problemReportBundle", "/problemDialog/ProblemDialog.entry.tsx" },
                { "progressDialogBundle", "/react_components/Progress/ProgressDialog.entry.tsx" },
                {
                    "registrationDialogBundle",
                    "/react_components/registration/registrationDialog.entry.tsx"
                },
                {
                    "accessibilityCheckBundle",
                    "/publish/accessibilityCheck/accessibilityCheckScreen.entry.tsx"
                },
                { "appBundle", "/app/App.entry.tsx" },
                { "collectionChooserBundle", "/collection/CollectionChooserDialog.entry.tsx" },
                {
                    "printInstructionsBundle",
                    "/publish/PDFPrintPublish/PrintInstructionsWindow.entry.tsx"
                },
            };
            string viteModulePath = null;
            var useViteDev = ShouldUseViteDev(() =>
                bundleToViteModulePathMap.TryGetValue(javascriptBundleName, out viteModulePath)
                && viteModulePath != null
            );
            var additionalHeadHtml = additionalHtml?.GetHeadHtml(useViteDev) ?? string.Empty;
            var additionalBodyEndHtml = additionalHtml?.GetBodyEndHtml(useViteDev) ?? string.Empty;

            var body =
                $@"
                <body style='margin:0; height:100%; display: flex; flex: 1; flex-direction: column; background-color:{backColorCode};{overflowY}'>
                    <div id='reactRoot' style='height:100%'>
                    <div class='spinner-container' style='position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);'>
                        <svg class='spinner' width='40' height='40' viewBox='0 0 40 40' style='animation: spin 1s linear infinite;'>
                            <circle cx='20' cy='20' r='16' fill='none' stroke='#808080' stroke-width='4' stroke-dasharray='75.4 25.13' stroke-linecap='round'/>
                        </svg>
                    </div>
                    <style>
                        @keyframes spin {{
                            to {{ transform: rotate(360deg); }}
                        }}
                    </style>
                    </div>
                </body>";

            if (useViteDev)
            {
                return ReplaceViteDevOrigin(
                    $@"<!DOCTYPE html>
                <html style='height:100%'>
                <head>
                    <title>ReactControl (Vite {javascriptBundleName})</title>
                    <meta charset='UTF-8' />
                    <script type='module'>
                        import RefreshRuntime from ""http://localhost:5173/@react-refresh"";
                        RefreshRuntime.injectIntoGlobalHook(window);
                        // Provide no-op React Fast Refresh globals so dev transforms don't crash in WebView.
                        window.$RefreshSig$ = window.$RefreshSig$ || (function () {{ return function (type) {{ return type; }}; }});
                        window.$RefreshReg$ = window.$RefreshReg$ || function () {{}};
                        window.__vite_plugin_react_preamble_installed__ = true;
                        window.__reactControlProps__ = {props};
                        // Shim Node-style globals for browser-only environment
                        if (typeof window.global === 'undefined') window.global = window;
                        if (typeof window.globalThis === 'undefined') window.globalThis = window;
                    </script>
                    <script type='importmap'>
                    {{
                      ""imports"": {{
                        ""jquery"": ""http://localhost:5173/@id/jquery"",
                        ""xregexp"": ""http://localhost:5173/@id/xregexp"",
                        ""underscore"": ""http://localhost:5173/@id/underscore""
                      }}
                    }}
                    </script>

                    <!-- Vite HMR client -->
                    <script type='module' src='http://localhost:5173/@vite/client'></script>

                    <!-- Wait for Vite to finish optimizing deps, then import and expose globals, then load the entry. -->
                    <script type='module'>



                        async function main() {{
                            try {{
                                async function loadScriptWithCacheBust(url, label) {{
                                    await new Promise((resolve, reject) => {{
                                        const script = document.createElement('script');
                                        script.src = url + '?t=' + Date.now().toString();
                                        script.async = true;
                                        script.onload = resolve;
                                        script.onerror = () => reject(new Error(label + ' script fallback failed to load: ' + script.src));
                                        document.head.appendChild(script);
                                    }});
                                }}

                                async function importWithFallback(primaryUrl, label, directFallbackUrl, globalNameForScriptFallback) {{
                                    try {{
                                        return await import(primaryUrl);
                                    }} catch (primaryError) {{
                                        console.warn(label + ' primary import failed, retrying with cache-busted /@id URL', primaryError);

                                        if (primaryUrl.indexOf('/@id/') !== -1) {{
                                            try {{
                                                const retryUrl = primaryUrl + '?t=' + Date.now().toString();
                                                return await import(retryUrl);
                                            }} catch (retryError) {{
                                                console.warn(label + ' cache-busted /@id retry failed', retryError);
                                            }}
                                        }}

                                        if (directFallbackUrl) {{
                                            if (globalNameForScriptFallback) {{
                                                await loadScriptWithCacheBust(directFallbackUrl, label);
                                                const globalValue = window[globalNameForScriptFallback];
                                                if (!globalValue) {{
                                                    throw new Error(label + ' script fallback loaded but did not set window.' + globalNameForScriptFallback);
                                                }}
                                                return {{ default: globalValue }};
                                            }}

                                            const directUrl = directFallbackUrl + '?t=' + Date.now().toString();
                                            return await import(directUrl);
                                        }}

                                        throw primaryError;
                                    }}
                                }}

                                // Import via bare specifiers (resolved by import map) and assign globals expected by legacy libs.
                                const jQueryModule = await importWithFallback(
                                    'http://localhost:5173/@id/jquery',
                                    'jQuery',
                                    'http://localhost:5173/node_modules/jquery/dist/jquery.min.js',
                                    'jQuery'
                                );
                                const jQuery = jQueryModule && jQueryModule.default ? jQueryModule.default : jQueryModule;
                                let jq = jQuery && jQuery.fn ? jQuery : (jQuery && jQuery.default ? jQuery.default : jQuery);

                                if (!jq) {{
                                    jq = window.jQuery || window.$;
                                }}

                                if (!jq) {{
                                    throw new Error('Unable to initialize jQuery for Vite dev ReactControl');
                                }}

                                window.$ = jq;
                                window.jQuery = jq;

                                const xRegExpModule = await importWithFallback(
                                    'http://localhost:5173/@id/xregexp',
                                    'XRegExp',
                                    'http://localhost:5173/node_modules/xregexp/xregexp-all.js',
                                    'XRegExp'
                                );
                                const XRegExp = xRegExpModule && xRegExpModule.default ? xRegExpModule.default : xRegExpModule;
                                window.XRegExp = XRegExp.default || XRegExp;
                                console.log('XRegExp ready via Vite prebundle');

                                const _mod = await importWithFallback(
                                    'http://localhost:5173/@id/underscore',
                                    'Underscore',
                                    'http://localhost:5173/node_modules/underscore/underscore-esm.js'
                                );
                                window._ = _mod.default || _mod;
                                console.log('Underscore ready via Vite prebundle');

                                // Finally, load the app entry.
                                await import('http://localhost:5173{viteModulePath}');
                            }} catch (e) {{
                                console.error('Failed to initialize Vite dev page:', e);
                            }}
                        }}

                        main();
                    </script>
                    {additionalHeadHtml}
                </head>
                {body}
                {additionalBodyEndHtml}
                </html>"
                );
            }
            else
            {
                // The 'body' height: auto rule keeps a winforms tab that only contains a ReactControl
                // from unnecessary scrolling.
                return $@"<!DOCTYPE html>
				<html style='height:100%'>
				<head>
                    <title>ReactControl ({javascriptBundleName})</title>
					<meta charset = 'UTF-8' />
                    {additionalHeadHtml}
                    <script src = '/{bundleNameWithExtension}'  type='module'></script>
					<script>
						window.onload = () => {{
							const rootDiv = document.getElementById('reactRoot');
							window.wireUpRootComponentFromWinforms(rootDiv, {props});
						}};
					</script>
				</head>
				{body}
                {additionalBodyEndHtml}
                </html>";
            }
        }

        // Determines the basics of whether to load the vite dev versions of various things.
        // True if we're running a dev build and the vite dev port is active.
        // Some callers (including in this file) may impose additional conditions;
        // if extraCheck is passed it must return true for us to use vite.
        public static bool ShouldUseViteDev(Func<bool> extraCheck = null)
        {
            if (extraCheck != null && !extraCheck())
                return false;

            if (Program.StartupVitePort.HasValue)
                return true;

            // Under --e2e, a dev server counts only when the run named it with --vite-port.
            // Otherwise a run's front end depends on what else happens to hold 5173, and the probe
            // below cannot tell Bloom's dev server from any other project's: seen 2026-09-04, where
            // another repository's Vite dev server held the port and every launched Bloom sat on
            // its loading spinner for ever, because the front end it asked that server for does not
            // exist there. See AUTOMATION-DEBT.md, "Which front end the e2e suite tests depends on
            // what else is running".
            if (Program.RunningE2eTests)
                return false;

            // Should we load relevant assets from the Vite Dev server?
            // To save time, only consider it if this is a dev build.
            // This also guards against trying to load assets from the vite server
            // if a developer runs some other version. Though, it could still be a
            // problem if a dev is trying to run dev builds of two versions at once.
            if (!ApplicationUpdateSupport.IsDev)
                return false;
            // If still an option, see if localhost:5173 is running. This is quite slow when it is not.
            // The original version used 400ms, which meant a 1200ms delay; but if it's going to succeed,
            // it typically does so in 2ms. I compromised on 40.
            return IsLocalPortOpen(kDefaultViteDevPort, 40);
        }

        public static int GetViteDevPort()
        {
            return Program.StartupVitePort ?? kDefaultViteDevPort;
        }

        public static bool TryGetActiveViteDevPort(out int vitePort)
        {
            if (Program.StartupVitePort.HasValue)
            {
                vitePort = Program.StartupVitePort.Value;
                return true;
            }

            // Under --e2e, only a dev server the run named counts; see ShouldUseViteDev.
            if (
                !Program.RunningE2eTests
                && ApplicationUpdateSupport.IsDev
                && IsLocalPortOpen(kDefaultViteDevPort, 40)
            )
            {
                vitePort = kDefaultViteDevPort;
                return true;
            }

            vitePort = 0;
            return false;
        }

        public static string GetViteDevOrigin(int? port = null)
        {
            return $"http://localhost:{port ?? GetViteDevPort()}";
        }

        public static string GetViteDevUrl(string path)
        {
            if (string.IsNullOrEmpty(path))
                throw new ArgumentNullException(nameof(path));

            return GetViteDevOrigin()
                + (path.StartsWith("/", StringComparison.Ordinal) ? path : "/" + path);
        }

        public static string ReplaceViteDevOrigin(string html)
        {
            if (string.IsNullOrEmpty(html) || !Program.StartupVitePort.HasValue)
                return html;

            return html.Replace(kDefaultViteDevOrigin, GetViteDevOrigin());
        }

        public static bool IsViteDevServerRunning(int port, int timeoutMs = 400)
        {
            foreach (
                var origin in new[]
                {
                    $"http://127.0.0.1:{port}",
                    $"http://[::1]:{port}",
                    GetViteDevOrigin(port),
                }
            )
            {
                if (TryFetchViteClient(origin, timeoutMs))
                    return true;
            }

            return false;
        }

        private static bool TryFetchViteClient(string origin, int timeoutMs)
        {
            try
            {
                using (var client = new HttpClient())
                {
                    client.Timeout = TimeSpan.FromMilliseconds(timeoutMs);
                    using (
                        var response = client
                            .GetAsync(origin + "/@vite/client")
                            .GetAwaiter()
                            .GetResult()
                    )
                    {
                        if (!response.IsSuccessStatusCode)
                            return false;

                        var mediaType = response.Content.Headers.ContentType?.MediaType;
                        var text = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                        return (
                                mediaType?.Contains(
                                    "javascript",
                                    StringComparison.OrdinalIgnoreCase
                                ) ?? false
                            )
                            && (
                                text.Contains("createHotContext", StringComparison.Ordinal)
                                || text.Contains("__vite", StringComparison.Ordinal)
                            );
                    }
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool IsLocalPortOpen(int port, int timeoutMs = 400)
        {
            try
            {
                // Try IPv6 localhost first (common on Windows), then IPv4.
                if (TryConnect("::1", port, timeoutMs))
                    return true;
                if (TryConnect("127.0.0.1", port, timeoutMs))
                    return true;
                // As a fallback, try host name which may resolve differently.
                if (TryConnect("localhost", port, timeoutMs))
                    return true;
                return false;
            }
            catch
            {
                return false;
            }
        }

        private static bool TryConnect(string host, int port, int timeoutMs)
        {
            try
            {
                using (var client = new System.Net.Sockets.TcpClient())
                {
                    var asyncResult = client.BeginConnect(host, port, null, null);
                    var ok = asyncResult.AsyncWaitHandle.WaitOne(timeoutMs);
                    if (!ok)
                        return false;
                    client.EndConnect(asyncResult);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }
    }
}
