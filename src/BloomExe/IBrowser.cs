using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.Api;
using Bloom.Book;
using Bloom.ToPalaso;
using Bloom.Utils;
using SIL.IO;
using SIL.Windows.Forms.Miscellaneous;

namespace Bloom
{
    // This is just a temporary thing to centralize switching during progressive coding and testing.
    public class BrowserMaker
    {
        /// <summary>
        /// Create a new WebView2Browser.
        /// <summary>
        /// <param name="offScreen">
        /// Passing offscreen true means that, on Linux, we will use an OffScreenGeckoWebBrowser internally
        /// instead of the usual one.  The only known case where it should be true is when the browser will
        /// be used for GetPreview (and not actually displayed).  It is not necessary when the browser is
        /// used to navigate to a document and make queries about it using Javascript, even if the browser
        /// will never actually appear on the screen.
        /// </parameter>
        /// <remarks>
        /// We can remove the offScreen parameter when we retire Gecko, even if we decide to keep this
        /// static method for creating browsers.
        /// </remarks>
        public static Browser MakeBrowser()
        {
            return new WebView2Browser();
        }
    }

    /// <summary>
    /// This class is a bit of an oddity. The original Browser class was a wrapper for GeckoFxWebBrowser.
    /// It added all kinds of code related to how Bloom uses a browser. Then we needed to be able to use
    /// a different browser class (currently WebView2). So we made the class abstract and all the methods
    /// that depend on exactly which browser we're working with abstract. Then different subclasses can
    /// implement them appropriately. What's left apart from the abstract methods is various stuff
    /// related to how Bloom uses browser components.
    /// </summary>
    public abstract class Browser : UserControl
    {
        internal Point ContextMenuLocation;

        /// <summary>
        /// Allow creator to hook up this event handler if the browser needs to handle Ctrl-N.
        /// Not every browser instance needs this.
        /// Todo: maybe not yet implemented in WebView2?
        /// </summary>
        public ControlKeyEvent ControlKeyEvent { get; set; }
        int VerticalScrollDistance { get; set; }

        public abstract void EnsureHandleCreated();

        public event EventHandler BrowserReady;
        public event EventHandler OnBrowserClick;
        public event EventHandler DocumentCompleted;

        /// <summary>
        /// Raised, with what is known of the failure, when a process behind the browser has died and
        /// nothing in the browser can work again. Whoever made the browser knows what that means for
        /// the user: see ReactControl.
        /// </summary>
        public event EventHandler<string> BrowserDied;

        /// <summary>
        /// Raise BrowserDied. When nobody listens, only record the failure. That suits a browser that
        /// works behind the scenes, since whatever is waiting for it has a time limit of its own, and
        /// one in a WinForms dialog (LicenseDialog, RecordVideoWindow, ConfigurationDialog), which can
        /// still be closed.
        /// </summary>
        protected void OnBrowserDied(string details)
        {
            if (BrowserDied == null)
                NonFatalProblem.Report(ModalIf.None, PassiveIf.None, details);
            else
                BrowserDied(this, details);
        }

        public abstract string Url { get; }

        /// <summary>
        /// Get a bitmap showing the current state of the browser. Caller should dispose.
        /// </summary>
        /// <returns></returns>
        public abstract Task<Bitmap> CapturePreview();

        /// <summary>
        /// If it returns true these are in place of our standard extensions; if false, the
        /// standard ones will follow whatever it adds.
        /// </summary>
        public Func<IMenuItemAdder, bool> ContextMenuProvider { get; set; }

        public Action ReplaceContextMenu { get; set; }

        protected bool WantDebugMenuItems =>
            // Had this for a long time, but it's increasingly in conflict with right-click stuff
            // implemented in JavaScript.
            //ApplicationUpdateSupport.IsDevOrAlpha ||
            ((ModifierKeys & Keys.Control) == Keys.Control);

        public abstract void CopySelection();
        public abstract void SelectAll();

        public abstract void SelectBrowser();

        // Most browser hosts should leave built-in browser zoom enabled.
        // WorkspaceView can disable it when it needs to control zoom itself.
        public virtual void SetBuiltInBrowserZoomEnabled(bool enabled) { }

        protected void RaiseBrowserReady()
        {
            EventHandler handler = BrowserReady;
            if (handler != null)
                handler(this, null);
        }

        protected virtual void RaiseDocumentCompleted(object sender, EventArgs e)
        {
            DocumentCompleted?.Invoke(this, e);
        }

        protected void RaiseBrowserClick(object sender, EventArgs e)
        {
            OnBrowserClick?.Invoke(sender, e);
        }

        public abstract void ActivateFocussed(); // review what should this be called?

        // NB: make sure you assigned HtmlDom.BaseForRelativePaths if the temporary document might
        // contain references to files in the directory of the original HTML file it is derived from,
        // 'cause that provides the information needed
        // to fake out the browser about where the 'file' is so internal references work.();
        public void Navigate(
            HtmlDom htmlDom,
            bool setAsCurrentPageForDebugging = false,
            InMemoryHtmlFileSource source = InMemoryHtmlFileSource.Nav
        )
        {
            if (InvokeRequired)
            {
                Invoke(
                    new Action<HtmlDom, bool, InMemoryHtmlFileSource>(Navigate),
                    htmlDom,
                    setAsCurrentPageForDebugging,
                    source
                );
                return;
            }
            // This must already be called before calling Navigate(), but it doesn't really hurt to call it again.
            EnsureBrowserReadyToNavigate();

            string url = CreateSimulatedFile(htmlDom, setAsCurrentPageForDebugging, source);
            UpdateDisplay(url);
        }

        internal string CreateSimulatedFile(
            HtmlDom htmlDom,
            bool setAsCurrentPageForDebugging,
            InMemoryHtmlFileSource source
        )
        {
            var dom = htmlDom.RawDom;
            XmlHtmlConverter.MakeXmlishTagsSafeForInterpretationAsHtml(dom);
            var fakeTempFile = BloomServer.MakeInMemoryHtmlFileInBookFolder(
                htmlDom,
                setAsCurrentPageForDebugging: setAsCurrentPageForDebugging,
                source: source
            );
            SetNewDependent(fakeTempFile);
            return fakeTempFile.Key;
        }

        // Some views (e.g., EditView) involve more than one simulated file that needs to be disposed
        // when the browser goes away (if not before). No view uses more than one of a given type.
        // (If that changes, this code will get more complicated.)  These simulated (or temporary)
        // files are typically sources of various iframes.
        protected Dictionary<string, IDisposable> _dependentFiles =
            new Dictionary<string, IDisposable>();

        private void SetNewDependent(IDisposable dependent)
        {
            // Many callers pass in a TempFile, but some pass in an InMemoryHtmlFile.
            // For those who do the latter, there may be more than one InMemoryHtmlFile that
            // need to coexist, so we have to distinguish them by their types derived from
            // their keys.
            var dependentType = "TempFile";
            var simulatedFile = dependent as InMemoryHtmlFile;
            if (simulatedFile != null)
            {
                var match = Regex.Match(simulatedFile.Key, @"^.*-memsim-([A-Z-a-z0-9]+)\.html?$");
                if (match.Success)
                    dependentType = match.Groups[1].Value;
                else
                    dependentType = "Unknown";
                if (string.IsNullOrEmpty(dependentType))
                    dependentType = "Unknown";
            }

            var previousDependent = _dependentFiles.TryGetValue(dependentType, out var dep)
                ? dep
                : null;
            if (previousDependent != null)
            {
                try
                {
                    previousDependent.Dispose();
                }
                catch (Exception)
                {
                    //not worth talking to the user about it. Just abandon it in the Temp directory.
#if DEBUG
                    throw;
#endif
                }
            }
            _dependentFiles[dependentType] = dependent;
        }

        // Navigate the browser to Url
        protected abstract void UpdateDisplay(string newUrl);

        protected abstract void EnsureBrowserReadyToNavigate();

        public virtual bool IsReadyToNavigate => true;

        public void Navigate(string url, bool cleanupFileAfterNavigating)
        {
            // BL-513: Navigating to "about:blank" is causing the Pages panel to not be updated for a new book on Linux.
            if (url == "about:blank")
            {
                // Creating a temp file every time we need this seems excessive, and it turns out to
                // be fragile as well.  See https://issues.bloomlibrary.org/youtrack/issue/BL-5598.
                url = FileLocationUtilities.GetFileDistributedWithApplication("BloomBlankPage.htm");
                cleanupFileAfterNavigating = false;
            }

            if (InvokeRequired)
            {
                Invoke(new Action<string, bool>(Navigate), url, cleanupFileAfterNavigating);
                return;
            }

            EnsureBrowserReadyToNavigate();

            //TODO: fix up this hack. We found that deleting the pdf while we're still showing it is a bad idea.
            if (cleanupFileAfterNavigating && !url.EndsWith(".pdf", StringComparison.Ordinal))
            {
                SetNewDependent(TempFile.TrackExisting(url));
            }
            UpdateDisplay(url);
        }

        public abstract bool NavigateAndWaitTillDone(
            HtmlDom htmlDom,
            int timeLimit,
            InMemoryHtmlFileSource source,
            Func<bool> cancelCheck = null,
            bool throwOnTimeout = true
        );

        public void NavigateRawHtml(string html)
        {
            if (InvokeRequired)
            {
                Invoke(new Action<string>(NavigateRawHtml), html);
                return;
            }

            var tf = TempFile.WithExtension("htm"); // For some reason Gecko won't recognize a utf-8 file as html unless it has the right extension
            RobustFile.WriteAllText(tf.Path, html, Encoding.UTF8);
            SetNewDependent(tf);
            UpdateDisplay(tf.Path);
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            foreach (var dependent in _dependentFiles.Values)
                dependent.Dispose();
            _dependentFiles.Clear();
        }

        /// <summary>
        /// The normal Navigate() has a similar capability, but I'm not clear where it works
        /// or how it can work, since it expects an actual url, and once you have an actual
        /// url, how do you get back to the file path That you need to delete the temp file?
        /// So in any case, this version takes a path and handles making a url out of it as
        /// well as deleting it when this browser component is disposed of.
        /// </summary>
        /// <param name="path">The path to the temp file. Should be a valid Filesystem path.</param>
        /// <param name="urlQueryParams">The query component of a URL (that is, the part after the "?" char in a URL).
        /// This string should be a valid, appropriately encoded string ready to insert into a URL
        /// You may include or omit the "?" at the beginning, either way is fine.
        /// </param>
        public void NavigateToTempFileThenRemoveIt(string path, string urlQueryParams = "")
        {
            if (InvokeRequired)
            {
                Invoke(
                    new Action<string, string>(NavigateToTempFileThenRemoveIt),
                    path,
                    urlQueryParams
                );
                return;
            }

            // Convert from path to URL
            if (!String.IsNullOrEmpty(urlQueryParams))
            {
                if (!urlQueryParams.StartsWith("?", StringComparison.Ordinal))
                    urlQueryParams = '?' + urlQueryParams;
            }

            SetNewDependent(TempFile.TrackExisting(path));
            UpdateDisplay(path.ToLocalhost() + urlQueryParams);
        }

        public void OnOpenPageInEdge(object sender, EventArgs e)
        {
            Debug.Assert(!InvokeRequired);
            ProcessExtra.SafeStartInFront("msedge", $"{Url}");
            // intentionally letting any errors just escape, give us an error
        }

        /// <summary>
        /// Puts the HTML of the current page (the first .bloom-page element) on the clipboard.
        /// This is a developer aid for inspecting/reporting page markup.
        /// </summary>
        public async void OnCopyPageHtml(object sender, EventArgs e)
        {
            Debug.Assert(!InvokeRequired);
            var html = await GetStringFromJavascriptAsync(
                "document.getElementsByClassName('bloom-page')[0]?.outerHTML"
            );
            // After the await we're back on the UI thread, so it's safe to use the clipboard.
            if (!string.IsNullOrEmpty(html))
                BloomClipboard.SetText(html);
        }

        public abstract Task<string> GetStringFromJavascriptAsync(string script);
        public abstract Task<string> GetObjectFromJavascriptAsync(string script);
        public abstract Task RunJavascriptAsync(string script);
        public abstract void RunJavascriptFireAndForget(string script);

        public abstract void SaveHTML(string path);

        public abstract void SetEditingCommands(
            CutCommand cutCommand,
            CopyCommand copyCommand,
            PasteCommand pasteCommand,
            UndoCommand undoCommand
        );
        public abstract void ShowHtml(string html);
        public abstract void UpdateEditButtonsAsync();

        protected void AdjustContextMenu(IMenuItemAdder adder)
        {
            Debug.Assert(!InvokeRequired);

            ContextMenuLocation = PointToClient(Cursor.Position);

            if (ContextMenuProvider != null)
            {
                var replacesStdMenu = ContextMenuProvider(adder);

                // Currently, this whole if condition is useless and we could just remove it.
                // But some day we may reinstitute non-debug, standard menu items, and then
                // this logic will be needed.
                //if (replacesStdMenu)
                //{
                //	AddOtherMenuItemsForDebugging(adder);
                //	return;
                //}
            }

            // Here is where we would add the standard menu items, if we had any.

            AddOtherMenuItemsForDebugging(adder);
        }

        private void AddOtherMenuItemsForDebugging(IMenuItemAdder adder)
        {
            if (!WantDebugMenuItems)
                return;

            adder.Add(
                "Open Page in Edge", // dev only, no need to localize
                OnOpenPageInEdge
            );

            adder.Add(
                "Copy HTML", // dev only, no need to localize
                OnCopyPageHtml
            );
        }

        public abstract Task SaveDocumentAsync(string path);
    }

    public interface IMenuItemAdder
    {
        void Add(string caption, EventHandler handler, bool enabled = true);
    }
}
