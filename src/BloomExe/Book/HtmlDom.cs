using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Controls;
using System.Windows.Markup;
using System.Xml;
using Bloom.Api;
using Bloom.ImageProcessing;
using Bloom.Publish; // for DynamicJson
using Bloom.Publish.Epub;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using Bloom.web.controllers;
using L10NSharp;
using Microsoft.CSharp.RuntimeBinder;
using SIL.Code;
using SIL.Extensions;
using SIL.IO;
using SIL.Reporting;
using SIL.Text;

namespace Bloom.Book
{
    /// <summary>
    /// HtmlDom manages the lower-level operations on a Bloom XHTML DOM.
    /// These doms can be a whole book, or just one page we're currently editing.
    /// They are actually XHTML, though when we save or send to a browser, we always convert to plain html.
    /// May also contain a BookInfo, which for certain operations should be kept in sync with the HTML.
    /// </summary>
    public partial class HtmlDom
    {
        public const string RelativePathAttrName = "data-base";
        public static readonly char[] kHtmlClassDelimiters = new char[] { ' ' };
        private static readonly Regex s_regexBangImportant = new Regex(
            "\\s*!\\s*important\\s*",
            RegexOptions.Compiled
        );
        private SafeXmlDocument _dom;

        public HtmlDom()
        {
            _dom = SafeXmlDocument.Create();
            _dom.LoadXml("<html><head></head><body></body></html>");
        }

        // Cloning used to be automatic, but I don't know why. Seems like quite often
        // we created the SafeXmlDocument precisely to be the content of an HtmlDom,
        // and cloning it just wastes time. For now I'm relaxing it very slightly,
        // allowing one to be created without cloning only when our own CreateFromHtmlFile
        // method produced the SafeXmlDocument.
        private HtmlDom(SafeXmlDocument domToWrap, bool clone)
        {
            _dom = clone ? domToWrap.Clone() : domToWrap;
        }

        public HtmlDom(SafeXmlDocument domToWrap)
            : this(domToWrap, true) { }

        public static HtmlDom CreateFromHtmlFile(string path)
        {
            return new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtmlFile(path), false);
        }

        /// <summary>
        /// Make a DOM out of the input
        /// </summary>
        /// <param name="xhtml"></param>
        /// <param name="preserveWhiteSpace">True to set PreserveWhiteSpace. My intuition is that this
        /// should always be true, as otherwise, it seems we can lose white space between spans in
        /// paragraphs. Moreover, our main XmlHtmlConverter.GetXmlDomFromHtml() sets it.
        /// But several of our unit tests fail if we set it here. So for now, just
        /// set it where we know we do need it.</param>
        public HtmlDom(string xhtml, bool preserveWhiteSpace = false)
        {
            _dom = SafeXmlDocument.Create();
            if (preserveWhiteSpace)
                _dom.PreserveWhitespace = true;
            _dom.LoadXml(xhtml);
        }

        public SafeXmlElement Head => _dom.Head;

        public SafeXmlElement Body => _dom.Body;

        public string Title
        {
            get { return _dom.GetTitleOfHtml(null); }
            set
            {
                var t = value.Trim();
                var titleNode = _dom.GetOrCreateElement("html/head", "title");
                if (titleNode == null && t.Length == 0)
                    return; // must be in a unit test.
                //ah, but maybe that contains html element in there, like <br/> where the user typed a return in the title,
                //so we set the xhtml (not the text) of the node
                titleNode.InnerXml = t;
                // then ask it for the text again (which drops the xhtml) and ensure that each run of whitespace
                // (which includes newline characters) is condensed to a single space character.
                // See https://silbloom.myjetbrains.com/youtrack/issue/BL-5979.
                var justTheText = Regex.Replace(titleNode.InnerText, "\\s+", " ");
                //then clear it
                titleNode.InnerXml = "";
                //and set the text again!
                titleNode.InnerText = justTheText;
            }
        }

        public SafeXmlDocument RawDom => _dom;

        public string InnerXml => _dom.InnerXml;

        internal bool PreserveExistingStylesheets;

        public HtmlDom Clone()
        {
            return new HtmlDom(RawDom);
        }

        public void UpdatePageDivs()
        {
            //add a unique id for our use
            //review: bookstarter sticks in the ids, this one updates (and skips if it it didn't have an id before). At a minimum, this needs explanation
            foreach (var node in _dom.SafeSelectNodes("/html/body/div"))
            {
                //in the beta, 0.8, the ID of the page in the front-matter template was used for the 1st
                //page of every book. This screws up thumbnail caching.
                const string guidMistakenlyUsedForEveryCoverPage =
                    "74731b2d-18b0-420f-ac96-6de20f659810";
                if (
                    String.IsNullOrEmpty(node.GetAttribute("id"))
                    || (node.GetAttribute("id") == guidMistakenlyUsedForEveryCoverPage)
                )
                    node.SetAttribute("id", Guid.NewGuid().ToString());
            }
        }

        public static string ReplaceAllIdValues(string xmlContent)
        {
            if (String.IsNullOrEmpty(xmlContent))
                return xmlContent;
            try
            {
                var doc = SafeXmlDocument.Create();
                doc.LoadXml("<div>" + xmlContent + "</div>"); // may be multiple paragraphs
                var nodes = doc
                    .FirstChild.SafeSelectNodes("(.//div|.//span)[@id]")
                    .Cast<SafeXmlElement>()
                    .ToList();
                foreach (var node in nodes)
                {
                    // Change the id since every element must have a different id value.
                    node.SetAttribute("id", HtmlDom.GenerateNewHtmlId());
                }
                //Console.WriteLine("DEBUG ReplaceAllIdValues(\"{0}\") => \"{1}\"", xmlContent, doc.FirstChild.InnerXml);
                xmlContent = doc.FirstChild.InnerXml; // exclude the outer div we introduced
            }
            catch (Exception e)
            {
                Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(e);

                // Ignore any errors: maybe it's not really XML after all?
            }
            return xmlContent;
        }

        public static string GenerateNewHtmlId()
        {
            // HTML ids must start with a letter.  This is true of audio ids in Bloom, and possibly
            // other id attribute values.  Page id values do not have this requirement.
            var newId = Guid.NewGuid().ToString();
            if (Char.IsDigit(newId[0]))
                newId = "i" + newId;
            return newId;
        }

        public static string SetNewHtmlIdValue(SafeXmlNode element)
        {
            string newId = GenerateNewHtmlId();
            element.SetAttribute("id", newId);
            return newId;
        }

        /// <summary>
        /// If the user added any custom pages in a version of bloom before 3.9 to a user defined template book created by
        /// Bloom 3.9, that page is unusable as a template page later in Bloom 3.9.  Fix it so that is is useable.
        /// </summary>
        /// <remarks>
        /// See http://issues.bloomlibrary.org/youtrack/issue/BL-4491.
        /// Note that if we change how template pages are generated, this code may well need to change.
        /// </remarks>
        public void FixAnyAddedCustomPages()
        {
            foreach (
                SafeXmlElement node in _dom.SafeSelectNodes(
                    "/html/body/div[contains(concat(' ', normalize-space(@class), ' '),' bloom-page ') and contains(concat(' ', normalize-space(@class), ' '),' customPage ')and @data-page='']"
                )
            )
            {
                node.SetAttribute("data-page", "extra");
                foreach (
                    SafeXmlElement label in SafeXmlElement.GetAllDivsWithClass(node, "pageLabel")
                )
                {
                    label.RemoveAttribute("data-i18n");
                    break;
                }
                foreach (
                    SafeXmlElement description in SafeXmlElement.GetAllDivsWithClass(
                        node,
                        "pageDescription"
                    )
                )
                {
                    description.InnerText = String.Empty;
                    break;
                }
            }
        }

        private string _baseForRelativePaths = null;

        /// <summary>
        /// This property records the folder in which the browser needs to find files referred to using
        /// non-absolute locations.
        /// This method is designed to be used in conjunction with BloomServer.MakeInMemoryHtmlFileInBookFolder().
        /// which generates URLs that give the browser the content of this DOM, and also handles derived urls
        /// relative to that one.
        /// </summary>
        /// <remarks>Originally, this method created a 'base' element in the DOM, and a real
        /// temporary file would typically be created. The base element caused the browser to
        /// redirect things in much the way described above. However, this strategy fails
        /// for internal links within the document: a url like #mybookmark is translated
        /// into localhost://c:/users/someone/bloom/mycollection/mybookfolder#mybookmark, with no
        /// document specified at all, and passed to the server, which fails to find anything.
        /// Later it was discovered that Configurator (for Wall Calendar) put in a 'base' element,
        /// so we still need the parts that remove any 'base' element.</remarks>
        public string BaseForRelativePaths
        {
            get { return _baseForRelativePaths; }
            set
            {
                var path = value;
                _baseForRelativePaths = path ?? String.Empty;
                var head = _dom.SelectSingleNodeHonoringDefaultNS("//head");
                if (head == null)
                    return;
                foreach (var baseNode in head.SafeSelectNodes("base"))
                {
                    head.RemoveChild(baseNode);
                }
            }
        }

        /// <summary>
        /// Set this for DOMs that should not get the on-screen enhancements (transparency, possibly compression)
        /// of images. Typically for generating print-quality PDFs.
        /// </summary>
        internal bool UseOriginalImages { get; set; }

        /// <summary>
        /// Make sure the DOM has a link to each of the stylesheets passed, and that all stylesheet links are in the right order.
        /// Return true if any stylesheets were added
        /// </summary>
        public bool EnsureStylesheetLinks(params string[] paths)
        {
            bool anyAdded = EnsureStylesheetLinksWithoutSorting(paths);
            SortStyleSheetLinks();
            return anyAdded;
        }

        /// <summary>
        /// Add a reference if we don't already have it for each of the specified stylesheets in the list of paths.
        /// Return true if any stylesheets were added
        /// </summary>
        public bool EnsureStylesheetLinksWithoutSorting(params string[] paths)
        {
            var anyAdded = false;
            foreach (string path in paths)
            {
                anyAdded |= EnsureStylesheetLinkWithoutSorting(path);
            }
            return anyAdded;
        }

        private bool EnsureStylesheetLinkWithoutSorting(string path)
        {
            // This version is in libpalaso, and it does weird things that are file:/// oriented, like looking for the file and giving it file path
            // RawDom.AddStyleSheet(path);

            // Remember, Linux filenames are case sensitive.
            var pathToCheck = path;
            pathToCheck = pathToCheck.Replace('\\', '/');

            // We don't need any link to be there twice. If we're already linked to this stylesheet, don't add it again.
            foreach (SafeXmlElement linkNode in RawDom.SafeSelectNodes("/html/head/link"))
            {
                var filename = linkNode.GetAttribute("href");

                filename = filename.Replace('\\', '/');
                if (filename == pathToCheck)
                    return false;
                Debug.Assert(
                    filename.ToLowerInvariant() != pathToCheck.ToLowerInvariant(),
                    "passing a filename with wrong case: " + filename
                );
            }

            var head = RawDom.GetOrCreateElement("//html", "head");
            var link = RawDom.CreateElement("link");
            link.SetAttribute("rel", "stylesheet");
            link.SetAttribute("href", path);
            link.SetAttribute("type", "text/css");
            head.AppendChild(link);
            return true;
        }

        public SafeXmlNode[] SafeSelectNodes(string xpath)
        {
            return RawDom.SafeSelectNodes(xpath);
        }

        public SafeXmlElement SelectSingleNode(string xpath)
        {
            return RawDom.SelectSingleNode(xpath) as SafeXmlElement;
        }

        public SafeXmlElement SelectSingleNodeHonoringDefaultNS(string xpath)
        {
            return _dom.SelectSingleNodeHonoringDefaultNS(xpath) as SafeXmlElement;
        }

        public SafeXmlElement AddJavascriptFile(string pathToJavascript, bool module = false)
        {
            var script = MakeJavascriptElement(pathToJavascript, module);
            Head.AppendChild(script);
            return script;
        }

        private SafeXmlElement MakeJavascriptElement(string pathToJavascript, bool module = false)
        {
            return AddScriptFile(RawDom, pathToJavascript.ToLocalhost(), module);
        }

        public static SafeXmlElement AddScriptFile(
            SafeXmlDocument doc,
            string src,
            bool module = false
        )
        {
            var head = doc.Head;
            // Our Vite build system is configured to build bundles using ESNext,
            // which produces files that require type module.
            // I wish for a better way to know which files need it.
            // If modules are imported as text/javascript, the browser complains
            // if the js has import or export statements.
            // Conceivably we could load the js and look for those as strings, but it would
            // be slow and unreliable (the words might occur in comments).
            var typeAttr =
                module || src.ToLowerInvariant().EndsWith("bundle.js", StringComparison.Ordinal)
                    ? "module"
                    : "text/javascript";
            var existingScript = head.SelectSingleNode(
                $"./script[@type='{typeAttr}' and @src='{src}']"
            );
            if (existingScript != null)
                return existingScript as SafeXmlElement; // already have it
            var script = doc.CreateElement("script");
            script.IsEmpty = false; // IF it is empty, write with open and close tags.
            script.SetAttribute("src", src);
            script.SetAttribute("type", typeAttr);
            head.AppendChild(script);
            return script;
        }

        public static void AddInlineScript(SafeXmlDocument doc, string content, bool module)
        {
            var script = doc.CreateElement("script");
            var typeAttr = module ? "module" : "text/javascript";
            script.InnerText = content;
            doc.Head.AppendChild(script);
        }

        // The attribute that marks the scripts that AddScriptToReloadIfAScriptFailsToLoad reloads for.
        private const string kReloadIfFailsAttribute = "data-bloom-reload-if-fails";

        // The body of the script that AddScriptToReloadIfAScriptFailsToLoad puts in a page. It must
        // not contain '<', '>' or '&', because the page reaches the browser through an XML writer,
        // which would escape them inside the script.
        private const string kReloadIfAScriptFailsToLoad =
            @"
(function () {
    var key = 'bloomScriptLoadReloads:' + location.href;
    var maxReloads = 3;
    var aScriptFailed = false;
    window.addEventListener('error', function (event) {
        var element = event.target;
        // An error of the window itself (a script that threw) has no attributes.
        if (aScriptFailed || !element.hasAttribute) return;
        if (!element.hasAttribute('"
            + kReloadIfFailsAttribute
            + @"')) return;
        aScriptFailed = true;
        var reloads = Number(sessionStorage.getItem(key) || 0);
        if (reloads === maxReloads) {
            console.error('Bloom: ' + element.src + ' (or a script that it imports) failed to load again, after ' + maxReloads + ' reloads of the page, so the page will not work.');
            return;
        }
        sessionStorage.setItem(key, String(reloads + 1));
        console.warn('Bloom: ' + element.src + ' (or a script that it imports) failed to load, so the page will load again (' + (reloads + 1) + ' of ' + maxReloads + ').');
        setTimeout(function () { location.reload(); }, 1000 * (reloads + 1));
    }, true);
    window.addEventListener('load', function () {
        if (!aScriptFailed) sessionStorage.removeItem(key);
    });
})();
";

        /// <summary>
        /// Put a script first in the page's head that loads the page again when one of
        /// <paramref name="scripts"/> fails to load, up to three times, waiting a second longer
        /// before each. A module script runs only if every module that it imports loads, so one
        /// chunk that fails to load leaves the page with none of its code. WebView2 can fail such a
        /// load on its own: when two of the Edit tab's frames ask for the same large chunk at once,
        /// the second can read it from the HTTP cache while the first is still writing it there,
        /// and get net::ERR_CACHE_READ_FAILURE (BL-17671). By the time the page loads again, the
        /// first frame has finished, and the chunk comes whole from the cache. The count of reloads
        /// is kept per address, and each navigation of the Edit tab gives the page a new address,
        /// so each navigation starts again from none.
        ///
        /// Only those scripts count. A page's own scripts (a game page may have some) and the
        /// scripts that CKEditor adds once the page is being edited do not, because a reload then
        /// would only slow the page down, or lose what the user typed since the last save.
        /// </summary>
        public static void AddScriptToReloadIfAScriptFailsToLoad(
            SafeXmlDocument doc,
            IEnumerable<SafeXmlElement> scripts
        )
        {
            foreach (var script in scripts)
                script.SetAttribute(kReloadIfFailsAttribute, "true");
            var reloadScript = doc.CreateElement("script");
            reloadScript.SetAttribute("type", "text/javascript");
            reloadScript.InnerText = kReloadIfAScriptFailsToLoad;
            doc.Head.PrependChild(reloadScript);
        }

        public void AddOrReplaceMetaElement(string name, string content)
        {
            var meta = _dom.SelectSingleNode($"/html/head/meta[@name='{name}']") as SafeXmlElement;
            if (meta != null)
            {
                meta.SetAttribute("content", content);
                return;
            }
            meta = Head.AppendChild(_dom.CreateElement("meta")) as SafeXmlElement;
            meta.SetAttribute("name", name);
            meta.SetAttribute("content", content);
        }

        /// <summary>
        /// Give the head a style element with this name and content. An existing one keeps its
        /// place and gets the new content, because the order of style elements decides which of
        /// two rules for the same thing wins, and because moving it would change the book when
        /// nothing in it changed, which then looks like a change still to be saved. A new one goes
        /// after nodeThisShouldComeAfter, or first in the head when that is null. A caller that
        /// needs an existing element moved removes it first.
        /// </summary>
        public static void AddOrReplaceStyleElement(
            SafeXmlDocument dom,
            string name,
            string content,
            SafeXmlNode nodeThisShouldComeAfter // set to null if it should come at the beginning
        )
        {
            // NB: do not use `title` attribute: that will actuall cause the style to be ignored, browsers take it meen you have alternate stylesheets
            var element = dom.SelectSingleNode($"/html/head/style[@name='{name}']");
            if (element != null)
            {
                if (element.InnerXml != content)
                    element.InnerXml = content;
                return;
            }

            element = dom.CreateElement("style");
            element.SetAttribute("type", "text/css");
            element.SetAttribute("name", name);
            element.InnerXml = content;

            if (nodeThisShouldComeAfter == null)
            {
                // put it at the beginning
                dom.Head.PrependChild(element);
            }
            else
            {
                var parent = nodeThisShouldComeAfter.ParentNode;
                parent.InsertAfter(element, nodeThisShouldComeAfter);
            }
        }

        public void AddJavascriptFileToBody(string pathToJavascript)
        {
            Body.AppendChild(MakeJavascriptElement(pathToJavascript));
        }

        public void RemoveModeStyleSheets()
        {
            foreach (SafeXmlElement linkNode in RawDom.SafeSelectNodes("/html/head/link"))
            {
                var href = linkNode.GetAttribute("href");
                if (String.IsNullOrEmpty(href))
                {
                    continue;
                }

                var fileName = Path.GetFileName(href);
                if (fileName.Contains("edit") || fileName.Contains("preview"))
                {
                    linkNode.ParentNode.RemoveChild(linkNode);
                }
            }
            // If present, remove the editMode attribute that tells use which mode we're editing in (original or translation)
            var body = RawDom.SafeSelectNodes("/html/body")[0] as SafeXmlElement;
            if (body.HasAttribute("editMode"))
                body.RemoveAttribute("editMode");
        }

        public string ValidateBook(string descriptionOfBookForErrorLog, bool mustHavePages)
        {
            var ids = new List<string>();
            var builder = new StringBuilder();

            if (mustHavePages)
            {
                var pages = RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]");
                Ensure(pages.Length > 0, "Must have at least one page", builder);

                // Tried a couple of 3rd-party Html parsers (HtmlAgilityPack and AngleSharp) and they either
                // found errors where they shouldn't have (Wall Calendar htm) or didn't find any errors at all.
                // The below method verifies that each page is still at the right level of the DOM, which actually
                // goes a long way to making sure that the htm parses correctly.
                // BL-6273 hand-edited html was causing crashes because we didn't catch invalid html of page, so
                // at least check that we can find each page.
                foreach (var pageNode in pages)
                {
                    var id = pageNode.GetAttribute("id");
                    // if there is a .bloom-page div with no id attribute, we're probably in a test.
                    if (String.IsNullOrEmpty(id) && Program.RunningUnitTests)
                        continue;
                    // test that the "page" is at the right level in the DOM
                    if (pageNode.ParentNode?.Name.ToLowerInvariant() != "body")
                        builder.AppendLine("Bloom-page element not found at root level: " + id);
                }
            }
            EnsureIdsAreUnique(this, "textarea", ids, builder);
            EnsureIdsAreUnique(this, "p", ids, builder);
            EnsureIdsAreUnique(this, "img", ids, builder);

            var x = builder.ToString().Trim();
            if (x.Length == 0)
            {
                //Logger.WriteEvent(
                //    "HtmlDom.ValidateBook({0}): No Errors",
                //    descriptionOfBookForErrorLog
                //);
            }
            else
            {
                Logger.WriteEvent(
                    "HtmlDom.ValidateBook({0}): {1}",
                    descriptionOfBookForErrorLog,
                    x
                );
            }

            return builder.ToString();
        }

        private static void Ensure(bool passes, string message, StringBuilder builder)
        {
            if (!passes)
                builder.AppendLine(message);
        }

        private static void EnsureIdsAreUnique(
            HtmlDom dom,
            string elementTag,
            List<string> ids,
            StringBuilder builder
        )
        {
            foreach (SafeXmlElement element in dom.SafeSelectNodes("//" + elementTag + "[@id]"))
            {
                // TODO: Maybe it should ignore empty strings?
                // This can throw an error which prevents saving the book, but the error is arguably a false positive.
                // Documentation says: "If the id value is not the empty string, it must be unique in a document."
                // https://developer.mozilla.org/en-US/docs/Web/API/Element/id
                //
                // On the other hand, the W3 validator reports "An ID must not be the empty string", so alternatively we can return an error for any empty string, not just the 2nd one.

                var id = element.GetAttribute("id");
                if (ids.Contains(id))
                    builder.AppendLine(
                        "The id of this "
                            + elementTag
                            + " must be unique, but is not: "
                            + element.OuterXml
                    );
                else
                    ids.Add(id);
            }
        }

        public void SortStyleSheetLinks()
        {
            List<SafeXmlElement> links = new();
            foreach (SafeXmlElement link in SafeSelectNodes("//link[@rel='stylesheet']"))
            {
                links.Add(link);
            }
            if (links.Count < 2)
                return;

            var headNode = links[0].ParentNode;

            //clear them out
            foreach (var xmlElement in links)
            {
                headNode.RemoveChild(xmlElement);
            }

            links.Sort(new StyleSheetLinkSorter());

            //add them back
            foreach (var xmlElement in links)
            {
                var href = xmlElement.GetAttribute("href");
                if (
                    PreserveExistingStylesheets
                    || !BookStorage.CssFilesThatAreObsolete.Contains(href)
                )
                {
                    headNode.AppendChild(xmlElement);
                }
            }
        }

        /// <summary>
        /// gecko 11 required the file://, but modern browsers can't handle it.
        /// </summary>
        public void RemoveFileProtocolFromStyleSheetLinks()
        {
            foreach (SafeXmlElement link in SafeSelectNodes("//link[@rel='stylesheet']"))
            {
                var href = link.GetAttribute("href");
                link.SetAttribute("href", href.Replace("file:///", "").Replace("file://", ""));
            }
        }

        public void RemoveDirectorySpecificationFromStyleSheetLinks()
        {
            foreach (SafeXmlElement link in SafeSelectNodes("//link[@rel='stylesheet']"))
            {
                var href = link.GetAttribute("href");
                link.SetAttribute("href", Path.GetFileName(href));
            }
        }

        public static void AddRtlDir(SafeXmlElement e)
        {
            e.SetAttribute("dir", "rtl");
        }

        public static void RemoveRtlDir(SafeXmlElement e)
        {
            e.RemoveAttribute("dir");
        }

        public static void RemoveClassesBeginningWith(
            SafeXmlElement xmlElement,
            string classPrefix,
            HashSet<string> classesToKeep = null
        )
        {
            if (classesToKeep == null)
                classesToKeep = new HashSet<string>();
            var oldClasses = xmlElement.GetClasses();

            if (oldClasses.Length == 0)
                return;

            var classes = "";
            foreach (var part in oldClasses)
            {
                if (
                    !part.StartsWith(classPrefix, StringComparison.Ordinal)
                    || classesToKeep.Contains(part)
                )
                    classes += part + " ";
            }
            xmlElement.SetAttribute("class", classes.Trim());

            //	Debug.WriteLine("RemoveClassesBeginningWith    " + xmlElement.InnerText+"     |    "+original + " ---> " + classes);
        }

        public string GetMetaValue(string name, string defaultValue)
        {
            return _dom.GetMetaValue(name, defaultValue);
        }

        public void RemoveMetaElement(string name)
        {
            _dom.RemoveMetaElement(name);
        }

        /// <summary>
        /// creates if necessary, then updates the named <meta></meta> in the head of the html
        /// </summary>
        public void UpdateMetaElement(string name, string value)
        {
            _dom.UpdateMetaElement(name, value);
        }

        /// <summary>
        /// Can be called without knowing that the old exists.
        /// If it already has the new, the old is just removed.
        /// This is just for migration.
        /// </summary>
        public void RemoveMetaElement(string oldName, Func<string> read, Action<string> write)
        {
            _dom.RemoveMetaElement(oldName, read, write);
        }

        public bool HasMetaElement(string name)
        {
            return _dom.HasMetaElement(name);
        }

        // Constants are also defined in typescript.
        public static string kCanvasElementClass = "bloom-canvas-element";
        public static string kBloomCanvasClass = "bloom-canvas";
        public static string kBloomCanvasSelector = "." + kBloomCanvasClass;
        public static string kBackgroundImageClass = "bloom-backgroundImage";
        public static string kImageContainerClass = "bloom-imageContainer";

        /// <summary>
        /// How much of its page an image slot covers, written onto every image container by the
        /// front end when a page is saved; see kFractionOfPageAttribute /
        /// recordFractionOfPageOnImageSlots in imageTargetResolution.ts. It is the only record
        /// of how big a slot ends up on screen, because the book's HTML otherwise says nothing
        /// about that, and it is what lets the AI image editor suggest a size for images on
        /// pages nobody has open. (For a canvas background image the front end measures the
        /// whole bloom-canvas, but the value still lands on the container.)
        /// </summary>
        public const string kFractionOfPageAttribute = "data-fraction-of-page";

        public static bool HasBackgroundImage(SafeXmlElement imageContainer)
        {
            var canvasElement =
                imageContainer.ChildNodes.FirstOrDefault(child =>
                    child is SafeXmlElement e && e.HasClass(kCanvasElementClass)
                ) as SafeXmlElement;
            return canvasElement != null && (canvasElement.HasClass("bloom-backgroundImage"));
        }

        /// <summary>
        /// Fix BL-2789, where Tok Pisin and Indonesian would show up in the source bubble for book titles,
        /// saying the equivalent of "new book" in each language. BasicBook doesn't have that anymore,
        /// but this cleans it up in books made from old shells.
        /// </summary>
        public void RemoveExtraBookTitles()
        {
            //NB: here we're just keeping it simple, not even making sure, for example, that
            //"Nupela Book" is in a Tok Pisin div. If it was in English, we'd zap it as well.
            //This xpath will collect up both divs in the data-div, and also copies of this
            //that may be in a bloom-translationGroup in the cover and title pages.
            var genericBookNames = new[] { "Basic Book", "Nupela Buk", "Buku Dasar" };
            foreach (var n in _dom.SafeSelectNodes("//*[@data-book='bookTitle']"))
            {
                if (genericBookNames.Contains(n.InnerText.Trim()))
                {
                    n.ParentNode.RemoveChild(n);
                }
            }
        }

        public void RemoveExtraContentTypesMetas()
        {
            bool first = true;
            foreach (var n in _dom.SafeSelectNodes("//head/meta[@http-equiv='Content-Type']"))
            {
                if (first) //leave one
                {
                    first = false;
                    continue;
                }

                n.ParentNode.RemoveChild(n);
            }
        }

        private static HashSet<string> stylesheetsToIgnoreAdding = new HashSet<string>(
            new[] { "previewMode.css", "editMode.css" }
        );

        /// <summary>
        /// We're trying to get names of style sheets that need to be copied from one book to another.
        /// So not the standard ones that every book has, but things like one specific to the particular
        /// template the source was made from, or that got added becuase we used an Activity page that
        /// has an associated one.
        /// </summary>
        /// <returns></returns>
        public virtual IEnumerable<string> GetTemplateStyleSheets()
        {
            var stylesheetsToIgnore = new List<string>();
            // Remember, Linux filenames are case sensitive!
            stylesheetsToIgnore.Add("basePage"); // will work for basePage.css, basePage-legacy-5-6.css, etc.
            stylesheetsToIgnore.Add("editMode.css");
            // Like editMode.css, editPaneGlobal.css is an edit-time stylesheet, and
            // RemoveModeStyleSheets strips it whenever a book is saved. If we treat it as a
            // template stylesheet, AddStylesheetFromAnotherBook re-adds it on every page
            // inserted from a template that links it (e.g. Basic Book), and so reports the
            // book's stylesheet collection as changed on every insert, forcing a needless
            // full reload of the page thumbnail list each time.
            stylesheetsToIgnore.Add("editPaneGlobal.css");
            stylesheetsToIgnore.Add("previewMode.css");
            stylesheetsToIgnore.Add("XMatter");
            // origami.css is one of BookStorage.CssFilesThatAreAlwaysWanted: storage links it
            // into every stored book itself, so a template never needs to contribute it.
            stylesheetsToIgnore.Add("origami.css");
            stylesheetsToIgnore.AddRange(BookStorage.CssFilesThatAreDynamicallyUpdated);

            foreach (var link in _dom.SafeSelectNodes("//link[@rel='stylesheet']"))
            {
                var fileName = link.GetAttribute("href");
                var nameToCheck = fileName;
                if (Environment.OSVersion.Platform == PlatformID.Win32NT)
                    nameToCheck = fileName.ToLowerInvariant();
                bool match = false;
                foreach (var nameOrFragment in stylesheetsToIgnore)
                {
                    var nameStyle = nameOrFragment;
                    if (Environment.OSVersion.Platform == PlatformID.Win32NT)
                        nameStyle = nameStyle.ToLowerInvariant();
                    if (nameToCheck.Contains(nameStyle))
                    {
                        match = true;
                        break;
                    }
                }
                if (!match)
                    yield return fileName;
            }
        }

        public static void CopyMissingStylesheetFiles(
            HtmlDom sourceDom,
            string sourceFolder,
            string destFolder
        )
        {
            foreach (string sheetName in sourceDom.GetTemplateStyleSheets())
            {
                var destinationPath = Path.Combine(destFolder, sheetName);
                if (!RobustFile.Exists(destinationPath))
                {
                    var sourcePath = Path.Combine(sourceFolder, sheetName);
                    if (RobustFile.Exists(sourcePath))
                        RobustFile.Copy(sourcePath, destinationPath);
                }
            }
        }

        public void AddPublishClassToBody(string kindOfPublication = null)
        {
            AddPublishClassToBody(_dom, kindOfPublication);
        }

        /// <summary>
        /// By including this class, we help stylesheets do something different for edit vs. publish mode.
        /// </summary>
        public static void AddPublishClassToBody(
            SafeXmlDocument dom,
            string kindOfPublication = null
        )
        {
            dom.AddClassToBody("publishMode");
            if (null != kindOfPublication)
                dom.AddClassToBody(kindOfPublication);
        }

        public static void AddRightToLeftClassToBody(SafeXmlDocument dom)
        {
            dom.AddClassToBody("rightToLeft");
        }

        public static void AddHidePlaceHoldersClassToBody(SafeXmlDocument dom)
        {
            dom.AddClassToBody("hidePlaceHolders");
        }

        public static void AddCalendarFoldClassToBody(SafeXmlDocument dom)
        {
            dom.AddClassToBody("calendarFold");
        }

        /// <summary>
        /// clear out any old stylesheet links before we add them back. Things like xmatter.css and basePage might be replaced with different versions
        /// </summary>
        public void RemoveNormalStyleSheetsLinks()
        {
            if (Monitor.IsEntered(RawDom))
            {
                Debug.Fail(
                    "RemoveNormalStyleSheetsLinks: RawDom is locked, which we don't expect. In BL-12919 we added the lock on a hunch but did not have confirmation that it was ever used."
                );
            }

            //mystery: without this lock, some async process sometimes leads the linkNode to have a null parent when we go to remove it
            lock (RawDom)
            {
                var links = RawDom
                    .SafeSelectNodes("/html/head/link")
                    .Cast<SafeXmlElement>()
                    .ToArray();
                foreach (var linkNode in links)
                {
                    var href = linkNode.GetAttribute("href");
                    var name = Path.GetFileName(href).ToLowerInvariant();
                    if (
                        name.EndsWith("xmatter.css", StringComparison.Ordinal)
                        || BookStorage.AutomaticallyAddedCssFilePrefixes.Any(prefix =>
                            name.StartsWith(prefix.ToLowerInvariant(), StringComparison.Ordinal)
                        )
                    )
                    {
                        linkNode.ParentNode.RemoveChild(linkNode);
                    }
                }
            }
        }

        public bool UpdatePageToTemplate(
            HtmlDom pageDom,
            SafeXmlElement templatePageDiv,
            string pageId,
            bool allowDataLoss = true
        )
        {
            var pageDiv =
                pageDom.SafeSelectNodes("//body/div[@id='" + pageId + "']").FirstOrDefault()
                as SafeXmlElement;
            if (pageDiv != null)
            {
                var templateId = templatePageDiv.GetAttribute("id");
                bool didChange;
                var oldLineage = MigrateEditableData(
                    pageDiv,
                    templatePageDiv,
                    templateId,
                    allowDataLoss,
                    out didChange
                );
                if (!didChange)
                    return false;
                var props = new Dictionary<string, string>();
                props["newLayout"] = templateId;
                props["oldLineage"] = oldLineage;
                BloomAnalytics.Track("Change Page Layout", props);
                return true;
            }
            return false;
        }

        public static (
            int textCount,
            int imageCount,
            int videoCount,
            int widgetCount
        ) GetEditableDataCounts(SafeXmlElement page)
        {
            return (
                // See comment on GetEltsWithClassNotInBloomCanvasInternal() below.
                GetTranslationGroupNotInCanvasElementCount(page),
                // never nested, but still an easy way to get them.
                GetEltsWithClassNotInBloomCanvas(page, kBloomCanvasClass).Count,
                GetEltsWithClassNotInBloomCanvas(page, "bloom-videoContainer").Count,
                GetEltsWithClassNotInBloomCanvas(page, "bloom-widgetContainer").Count
            );
        }

        /// <summary>
        /// Replace page in its parent with an element which is a clone of template, but with the contents
        /// of page transferred as far as possible. Retain the id of the page. Set its lineage to the supplied value
        /// </summary>
        /// <param name="page"></param>
        /// <param name="template"></param>
        /// <param name="lineage"></param>
        /// <param name="allowDataLoss"></param>
        /// <param name="didChange"></param>
        internal string MigrateEditableData(
            SafeXmlElement page,
            SafeXmlElement template,
            string lineage,
            bool allowDataLoss,
            out bool didChange
        )
        {
            if (!allowDataLoss)
            {
                var (oldTextCount, oldImageCount, oldVideoCount, oldWidgetCount) =
                    GetEditableDataCounts(page);
                var (newTextCount, newImageCount, newVideoCount, newWidgetCount) =
                    GetEditableDataCounts(template);
                if (
                    newTextCount < oldTextCount
                    || newImageCount < oldImageCount
                    || newVideoCount < oldVideoCount
                    || newWidgetCount < oldWidgetCount
                )
                {
                    didChange = false;
                    return null;
                }
            }

            var newPage = (SafeXmlElement)page.OwnerDocument.ImportNode(template, true);
            page.ParentNode.ReplaceChild(newPage, page);
            newPage.SetAttribute("id", page.GetAttribute("id"));
            var oldLineage = page.GetAttribute("data-pagelineage");
            newPage.SetAttribute("data-pagelineage", lineage);

            //preserve the data-page attribute of the old page, which will normally be empty or missing
            var dataPageValue = page.GetAttribute("data-page");
            if (String.IsNullOrEmpty(dataPageValue))
            {
                newPage.RemoveAttribute("data-page");
            }
            else
            {
                newPage.SetAttribute("data-page", dataPageValue); //the template has these as data-page='extra'
            }

            // Preserve the data-page-number attribute of the old page, which might be empty or missing.  (BL-12903)
            var dataPageNumber = page.GetAttribute("data-page-number");
            if (String.IsNullOrEmpty(dataPageNumber))
            {
                newPage.RemoveAttribute("data-page-number");
            }
            else
            {
                newPage.SetAttribute("data-page-number", dataPageNumber);
            }

            // preserve the 'side' setting of the old page
            var classes = page.GetAttribute("class");
            var sideMatch = new Regex(@"\bside-\w*\b").Match(classes);
            if (sideMatch.Success)
            {
                newPage.SetAttribute(
                    "class",
                    newPage.GetAttribute("class") + " " + sideMatch.Value
                );
            }

            // preserve the page size and orientation of the old page
            newPage.SetAttribute(
                "class",
                TransferOrientation(classes, newPage.GetAttribute("class"))
            );

            //the leading '.'s here are needed because newPage is an element in a larger DOM, and we only want to search in this page
            // migrate text (between visible translation groups!)
            // enhance: I wish there was a better way to detect invisible translation groups than just knowing about one class
            // that currently hides them.
            MigrateChildren(
                GetTranslationGroupsNotInCanvasElements(page),
                GetTranslationGroupsNotInCanvasElements(newPage)
            );
            // migrate bloom-canvas elements
            MigrateChildrenWithCommonClass(page, kBloomCanvasClass, newPage);
            // migrate videos
            MigrateChildrenWithCommonClass(page, "bloom-videoContainer", newPage);
            // migrate HTML widgets
            MigrateChildrenWithCommonClass(page, "bloom-widgetContainer", newPage);
            RemovePlaceholderVideoClass(newPage);
            RemovePlaceholderWidgetClass(newPage);
            didChange = true;
            return oldLineage;
        }

        private static int GetTranslationGroupNotInCanvasElementCount(SafeXmlElement pageElement)
        {
            var result = GetTranslationGroupsNotInCanvasElements(pageElement);

            return result.Count;
        }

        private static List<SafeXmlElement> GetTranslationGroupsNotInCanvasElements(
            SafeXmlElement pageElement
        )
        {
            return GetEltsWithClassNotInBloomCanvas(pageElement, "bloom-translationGroup");
        }

        private static List<SafeXmlElement> GetEltsWithClassNotInBloomCanvas(
            SafeXmlElement pageElement,
            string targetClass
        )
        {
            var result = new List<SafeXmlElement>();
            GetEltsWithClassNotInBloomCanvasInternal(pageElement, ref result, targetClass);

            return result;
        }

        // We want to count all the elements with the specified class that do not occur inside of a bloom-canvas div.
        // The reason for this is that bloom-canvases can have canvas element divs and imageDescription divs inside of them
        // and these are completely independent of the template page. We need to count regular translationGroups etc and
        // also ensure that translationGroups inside of images get migrated correctly. If this algorithm changes, be
        // sure to also change 'countTranslationGroupsForChangeLayout()' in PageChooserDialog.tsx.
        // We could just do this with an xpath if canvas element divs and bloom-imageDescription divs had
        // the same structure internally, but a text canvas element CONTAINS a translationGroup,
        // whereas image description IS a translationGroup.
        private static void GetEltsWithClassNotInBloomCanvasInternal(
            SafeXmlElement currentElement,
            ref List<SafeXmlElement> result,
            string targetClass
        )
        {
            if (currentElement.HasClass(targetClass))
            {
                // box-header-off/on appears to be vestigial at this point,
                // but suffice it to say "box-header-off" translationGroups are not visible and should not
                // count for figuring out whether we the old and new layouts are compatible.
                if (!currentElement.HasClass("box-header-off"))
                {
                    result.Add(currentElement);
                }

                return; // this is one of the elements we wanted; they don't nest, so no need to look further
            }

            if (currentElement.HasClass(kBloomCanvasClass))
                return; // we don't want to count anything inside a bloom-canvas

            if (!currentElement.HasChildNodes)
                return;
            foreach (var childNode in currentElement.ChildNodes)
            {
                var childElement = childNode as SafeXmlElement;
                if (childElement == null) // if the node is not castable to XmlElement
                    continue;

                GetEltsWithClassNotInBloomCanvasInternal(childElement, ref result, targetClass);
            }
        }

        /// <summary>
        /// Gets a list of colors used in the current book.
        /// </summary>
        public List<string> GetColorsUsedInBookCanvasElements()
        {
            var colorElementList = new List<string>();
            var canvasElements = GetCanvasElements(Body);
            foreach (var node in canvasElements)
            {
                var styleAttr = node.GetOptionalStringAttribute("style", "");
                if (!String.IsNullOrEmpty(styleAttr))
                {
                    // Possible canvs element text color
                    var textColorValue = GetColorValueFromStyle(styleAttr);
                    if (!String.IsNullOrEmpty(textColorValue))
                    {
                        var textColorString = DynamicJson.Serialize(
                            new { colors = new[] { textColorValue } }
                        );
                        colorElementList.Add(textColorString);
                    }
                }
                var dataBubbleAttr = node.GetOptionalStringAttribute("data-bubble", "");
                if (String.IsNullOrEmpty(dataBubbleAttr))
                    continue;

                // Possible bubble background color
                var jsonObject = GetJsonObjectFromDataBubble(dataBubbleAttr);
                if (jsonObject == null)
                    continue; // only happens if it fails to parse the "json"

                // Note: background color strings with opacity will be in the form "rgba(r, g, b, a)",
                // while text color strings and background strings w/o opacity could be hex strings or even named colors.
                string[] backgroundColorArray = GetBackgroundColorsFromDataBubbleJsonObj(
                    jsonObject
                );
                if (backgroundColorArray == null || backgroundColorArray.Length == 0)
                    continue;

                var backgroundColorString = DynamicJson.Serialize(
                    new { colors = backgroundColorArray }
                );

                colorElementList.Add(backgroundColorString);
            }

            return colorElementList;
        }

        private static string GetColorValueFromStyle(string styleAttrVal)
        {
            // Looking for something like "color: rgb(x,y,z);" or "color: #aaaaaa;"
            var styleRegex = new Regex(@"\s*color\s*:\s*(.+)\s*;");
            var match = styleRegex.Match(styleAttrVal);
            // If successful, group 1 should be everything between "color: " and ";"
            return match.Success ? match.Groups[1].Value : String.Empty;
        }

        internal static dynamic GetJsonObjectFromDataBubble(string dataBubbleAttrVal)
        {
            dynamic result;
            try
            {
                result = DynamicJson.Parse(dataBubbleAttrVal.Replace("`", "\""));
            }
            catch (Exception)
            {
                Logger.WriteEvent(
                    "HtmlDom.GetJsonObjectFromDataBubble() failed to parse data-bubble: "
                        + dataBubbleAttrVal
                );
                result = null;
            }
            return result;
        }

        private static string[] GetBackgroundColorsFromDataBubbleJsonObj(dynamic jsonObject)
        {
            if (jsonObject == null)
                return null;
            try
            {
                return jsonObject.backgroundColors;
            }
            catch (RuntimeBinderException)
            {
                return null; // This is the 'normal' branch if backgroundColors aren't defined.
            }
        }

        internal static string GetStyleFromDataBubbleJsonObj(dynamic jsonObject)
        {
            if (jsonObject == null)
                return "none";
            try
            {
                return jsonObject.style;
            }
            catch (RuntimeBinderException)
            {
                return "none";
            }
        }

        private static IEnumerable<SafeXmlElement> GetCanvasElements(SafeXmlElement bookBodyElement)
        {
            return SafeXmlElement
                .GetAllDivsWithClass(bookBodyElement, kCanvasElementClass)
                .Cast<SafeXmlElement>();
        }

        /// <summary>
        /// Returns the bloom-editable divs that have valid (e.g. non-empty) language attributes on them.
        /// Ignores divs that are under bloom-ignoreChildrenForBookLanguageList
        /// </summary>
        /// <param name="includeXMatter">True to include divs in xmatter pages, false to exclude them</param>
        internal IEnumerable<SafeXmlElement> GetLanguageDivs(bool includeXMatter)
        {
            // These are the elements that represent a bloom-page
            var pageElements = includeXMatter ? GetPageElements() : GetContentPageElements();

            // Search the bloom-page for which elements are the language divs,
            // then flattern the list of lists into a single list.
            var langDivs = pageElements.SelectMany(page =>
                page.SafeSelectNodes(".//div[@class and @lang]").Cast<SafeXmlElement>()
            );

            // Check each language div against some additional criteria
            langDivs = langDivs
                // BL-8228. Don't proceed if this is a text without normal parentage, e.g. boilerplate text from a Branding pack.
                // Before we added this line, the next one (testing for bloom-ignoreChildrenForBookLanguageList) would throw with
                // the Juarez and Associates (Guatemala) Branding Pack.
                .Where(div => !string.IsNullOrEmpty(div.ParentNode.GetAttribute("class")))
                // At least up through 4.7, bloom-ignoreChildrenForBookLanguageList is used to prevent counting localized
                // headers in comprehension quiz as languages of the book.
                .Where(div =>
                    !div
                        .ParentNode.GetAttribute("class")
                        .Contains("bloom-ignoreChildrenForBookLanguageList")
                )
                .Where(div =>
                    div.GetAttribute("class")
                        .IndexOf("bloom-editable", StringComparison.InvariantCulture) >= 0
                )
                .Where(div => HtmlDom.IsLanguageValid(div.GetAttribute("lang")));

            return langDivs;
        }

        /// <summary>
        /// Get all the language tags which have visible content in this DOM
        /// </summary>
        /// <returns>Set of language tags</returns>
        public ISet<string> GetLanguagesWithContent()
        {
            ISet<string> result = new HashSet<string>();
            var langDivSet = new HashSet<SafeXmlElement>();
            // If xmatter text isn't visible, its language data doesn't really matter.
            // See https://issues.bloomlibrary.org/youtrack/issue/BL-9831.
            langDivSet.AddRange(
                GetLanguageDivs(true)
                    .Where(div => div.GetAttribute("class").Contains("bloom-visibility-code-on"))
            );
            // Now add other languages from content pages only that have text that are not marked
            // as visible, but could be made visible by the user in Bloom Reader.
            langDivSet.AddRange(GetLanguageDivs(false));
            foreach (var div in langDivSet)
            {
                if (!String.IsNullOrWhiteSpace(div.InnerText))
                    result.Add(div.GetAttribute("lang"));
            }
            return result;
        }

        public static bool DivHasContent(SafeXmlElement div)
        {
            var divClone = div.CloneNode(true);

            // Don't count a language if it only has text in a label.
            // For some xmatter fields, the label is outside the editables.
            // But for back cover, at least, it is inside.
            var labels = divClone.SafeSelectNodes("label").Cast<SafeXmlElement>();
            foreach (var label in labels)
                divClone.RemoveChild(label);

            return !string.IsNullOrWhiteSpace(divClone.InnerText);
        }

        /// <summary>
        /// Checks if the specified language is considered valid (e.g. non-empty, not "*", not "z")
        /// </summary>
        internal static bool IsLanguageValid(string lang)
        {
            return !String.IsNullOrWhiteSpace(lang) && lang != "*" && lang != "z"; // Not valid languages, though we sometimes use them for special purposes
        }

        private static void RemovePlaceholderVideoClass(SafeXmlElement newPage)
        {
            const string videoPlaceholderClass = "bloom-noVideoSelected";
            var nodesWithPlaceholder = newPage.SafeSelectNodes(
                "//div[contains(@class,'" + videoPlaceholderClass + "')]"
            );
            foreach (SafeXmlElement placeholderDiv in nodesWithPlaceholder)
            {
                if (placeholderDiv.HasChildNodes && placeholderDiv.FirstChild.Name == "video")
                {
                    // We migrated a video node into here, delete the placeholder class.
                    placeholderDiv.RemoveClass(videoPlaceholderClass);
                }
            }
        }

        private static void RemovePlaceholderWidgetClass(SafeXmlElement newPage)
        {
            const string widgetPlaceholderClass = "bloom-noWidgetSelected";
            var nodesWithPlaceholder = newPage.SafeSelectNodes(
                "//div[contains(@class,'" + widgetPlaceholderClass + "')]"
            );
            foreach (SafeXmlElement placeholderDiv in nodesWithPlaceholder)
            {
                if (placeholderDiv.HasChildNodes && placeholderDiv.FirstChild.Name == "iframe")
                {
                    // We migrated a widget node into here, delete the placeholder class.
                    placeholderDiv.RemoveClass(widgetPlaceholderClass);
                }
            }
        }

        internal static string TransferOrientation(string classes, string newClasses)
        {
            var soRegex = new Regex(@"\b\S*(Portrait|Landscape)\b");
            var oldMatch = soRegex.Match(classes);
            if (oldMatch.Success)
            {
                var newMatch = soRegex.Match(newClasses);
                if (newMatch.Success)
                {
                    newClasses = soRegex.Replace(newClasses, oldMatch.Value);
                }
                else
                {
                    newClasses = newClasses + " " + oldMatch.Value;
                }
            }
            return newClasses;
        }

        /// <summary>
        /// For each div in the page which has the specified class, find the corresponding div with that class in newPage,
        /// and replace its contents with the contents of the source page.
        /// For translation groups, also updates the bloom-editable divs to have the expected class.
        /// </summary>
        /// <param name="page"></param>
        /// <param name="className"></param>
        /// <param name="newPage"></param>
        private static void MigrateChildrenWithCommonClass(
            SafeXmlElement page,
            string className,
            SafeXmlElement newPage
        )
        {
            var oldParents = new List<SafeXmlElement>(
                GetEltsWithClassNotInBloomCanvas(page, className)
            );
            var newParents = new List<SafeXmlElement>(
                GetEltsWithClassNotInBloomCanvas(newPage, className)
            );
            MigrateChildren(oldParents, newParents);
        }

        private const string defaultLangKey = "z";

        // Migrate container (translationGroup, video, image) children from an old page to their new template equivalent.
        private static void MigrateChildren(
            IReadOnlyList<SafeXmlElement> oldParentElements,
            IReadOnlyList<SafeXmlElement> templateParentElements
        )
        {
            // 'xParentElements' are either 'bloom-translationGroup', 'bloom-canvas', 'bloom-widgetContainer', or 'bloom-videoContainer'
            // The Math.Min is not needed yet; in fact, we don't yet have any cases where there is more than one
            // thing to copy or where the numbers are not equal. It's just a precaution.
            for (
                var i = 0;
                i < Math.Min(templateParentElements.Count, oldParentElements.Count);
                i++
            )
            {
                var oldParent = oldParentElements[i];
                var newParent = templateParentElements[i];
                // Our template page may have style classes on bloom-editables (or possibly other elements
                // inside of the container element). We want to preserve them when we copy the child nodes into the new page,
                // so we collect them by lang attribute value.
                // It is possible (using Template Starter or the ChangeLayout toggle) to create a situation where different
                // lang attribute bloom-editables have different style classes ('x-style').
                var childClassesFromTemplateByLang = new Dictionary<string, string>();
                foreach (var templateContainerChild in newParent.ChildNodes)
                {
                    // Look for an 'x-style' class in the child and squirrel it away in our dictionary, keyed on language.
                    var langAttr = templateContainerChild.GetAttribute("lang");
                    var childClassFromTemplate = GetStyle(templateContainerChild);
                    // langAttr check probably only possible to fail if the child is NOT a div
                    if (langAttr != null && childClassFromTemplate != null)
                    {
                        string dummy;
                        if (langAttr == "*" || langAttr == "z")
                            langAttr = defaultLangKey;
                        if (childClassesFromTemplateByLang.TryGetValue(langAttr, out dummy)) // paranoia
                            continue;
                        childClassesFromTemplateByLang.Add(langAttr, childClassFromTemplate);
                    }
                    // Whether we found a style class or not, remove the template container's children to make way for the
                    // children of the old page's matching container.
                    newParent.RemoveChild(templateContainerChild);
                }
                // apparently we are modifying the ChildNodes collection by removing the child from there to insert in the new location,
                // which messes things up unless we make a copy of the collection.
                foreach (var oldContainerChild in oldParent.ChildNodes)
                {
                    // add the old container's children to the new container matching the template
                    newParent.AppendChild(oldContainerChild);
                    // .bloom-editable divs should have the user-defined class specified in the template if there is one.
                    FixStyle(oldContainerChild, "bloom-editable", childClassesFromTemplateByLang);
                    AddKnownStyleIfMissing(oldContainerChild);
                }

                // At least this attribute must be copied for bloom-canvases, or we don't get the right adjustments
                // for the probably changed size of the bloom-canvas.
                // Tempting to copy them all, but some might be specific to the old layout.
                var oldSize = oldParent.GetAttribute("data-imgsizebasedon");
                if (!string.IsNullOrEmpty(oldSize))
                    newParent.SetAttribute("data-imgsizebasedon", oldSize);
            }
        }

        private static Dictionary<string, string> _stylesToDefine;

        private static Dictionary<string, string> StylesToDefine
        {
            get
            {
                if (_stylesToDefine == null)
                {
                    _stylesToDefine = new Dictionary<string, string>();
                    _stylesToDefine["BigWords"] =
                        ".BigWords-style { font-size: 45pt !important; text-align: center !important; }";
                }
                return _stylesToDefine;
            }
        }

        private static void AddKnownStyleIfMissing(SafeXmlNode child)
        {
            var classAttr = child.GetAttribute("class");
            if (string.IsNullOrEmpty(classAttr))
                return;
            foreach (
                var style in classAttr
                    .Split(' ')
                    .Where(x => x.EndsWith("-style", StringComparison.Ordinal))
            )
            {
                var key = style.Substring(0, style.Length - ".style".Length);
                string defaultDefn;
                if (!StylesToDefine.TryGetValue(key, out defaultDefn))
                    continue; // I don't think there should be more than one -style item, but just in case...
                // Todo: conditions...
                var headElt = child.OwnerDocument.Head;
                var userStyles = GetUserModifiedStyleElement(headElt);
                if (userStyles == null)
                {
                    userStyles = AddEmptyUserModifiedStylesNode(headElt);
                    userStyles.InnerText = defaultDefn;
                    continue;
                }
                var content = userStyles.InnerText;
                var lookFor = new Regex("\\." + style + "\\s*{");
                if (lookFor.IsMatch(content))
                    continue; // style already defined
                userStyles.InnerText += String.IsNullOrEmpty(content)
                    ? defaultDefn
                    : " " + defaultDefn;
            }
        }

        public static string GetStyle(SafeXmlNode elt)
        {
            var classAttr = elt.GetAttribute("class") ?? "";
            return classAttr
                .Split(' ')
                .FirstOrDefault(x => x.EndsWith("-style", StringComparison.Ordinal));
        }

        /// <remarks>
        /// Child may already have a style, but we want it to have the style used by the template.
        /// </remarks>
        private static void FixStyle(
            SafeXmlNode child,
            string requiredClass,
            Dictionary<string, string> desiredStyleByLang
        )
        {
            if (
                !(child is SafeXmlElement) // can be a whitespace node (BL-13977)
                || !child.GetAttribute("class").Contains(requiredClass)
            )
                return;
            var childStyle = GetStyle(child);
            var langAttr = child.GetAttribute("lang");
            if (langAttr == null || langAttr == "*" || langAttr == "z")
                langAttr = defaultLangKey;
            string newStyle;
            if (!desiredStyleByLang.TryGetValue(langAttr, out newStyle))
            {
                // If there is no default style, the copied text will not have a style, and the
                // Styles gear icon will not show up in the text box.  So we need a default style.
                // See BL-13977.
                string defaultStyle = null;
                // First, try a default set by the template in the default bloom-editable (lang='z').
                desiredStyleByLang.TryGetValue(defaultLangKey, out defaultStyle); // if unsuccessful, 'defaultStyle' will be ""
                if (string.IsNullOrEmpty(defaultStyle))
                {
                    // If the template doesn't set a default, try the translationGroup's style, if any.
                    // child has already been added to the translationGroup copied from the template.
                    var group =
                        child.SelectSingleNode(
                            "ancestor::div[contains(@class,'bloom-translationGroup')]"
                        ) as SafeXmlElement;
                    if (group != null)
                        defaultStyle = GetStyle(group);
                }
                if (string.IsNullOrEmpty(defaultStyle))
                {
                    // If the translationGroup doesn't have a style, try the first bloom-editable div in the
                    // template's translationGroup that has a style.
                    defaultStyle = desiredStyleByLang.Values.FirstOrDefault(x =>
                        x != null && x.EndsWith("-style", StringComparison.Ordinal)
                    );
                    if (string.IsNullOrEmpty(defaultStyle))
                    {
                        // If all else fails, either retain the current style or use Normal.
                        defaultStyle = string.IsNullOrEmpty(childStyle)
                            ? "normal-style" // Normal is better than nothing.
                            : childStyle; // Retain original style if template doesn't have one.
                    }
                }
                newStyle = defaultStyle;
            }
            if (!string.IsNullOrEmpty(childStyle))
                (child as SafeXmlElement).RemoveClass(childStyle);
            (child as SafeXmlElement).AddClass(newStyle);
        }

        // relative to the DOM's Head element
        public const string UserModifiedStyleXPath =
            "./style[@type='text/css' and @title='userModifiedStyles']";

        /// <summary>
        /// Finds the style element that contains css rules for 'userModifiedStyles',
        /// or null if it doesn't exist.
        /// </summary>
        /// <param name="headElement"></param>
        internal static SafeXmlElement GetUserModifiedStyleElement(SafeXmlNode headElement)
        {
            return headElement.SafeSelectNodes(UserModifiedStyleXPath).FirstOrDefault()
                as SafeXmlElement;
        }

        /// <summary>
        /// Finds the style element that contains css rules for 'coverColor',
        /// or null if it doesn't exist.
        /// </summary>
        /// <param name="headElement"></param>
        internal static SafeXmlElement GetCoverColorStyleElement(SafeXmlNode headElement)
        {
            return (SafeXmlElement)
                headElement.SelectSingleNode(
                    "./style[@type='text/css' and contains(.,'coverColor')]"
                );
        }

        internal static SafeXmlElement AddEmptyUserModifiedStylesNode(SafeXmlNode headElement)
        {
            var styleNode = headElement.OwnerDocument.CreateElement("style");
            styleNode.SetAttribute("type", "text/css");
            styleNode.SetAttribute("title", "userModifiedStyles");

            // apparently to make sure that the user's css rules get back to the dom
            // we need to ensure that the 'userModifiedStyles' element comes BEFORE the 'coverColor' element in the Head.
            var existingCoverColorNode = GetCoverColorStyleElement(headElement);
            if (existingCoverColorNode == null)
                headElement.AppendChild(styleNode);
            else
                headElement.InsertBefore(styleNode, existingCoverColorNode);
            return styleNode;
        }

        /// <summary>
        /// Return the definitions of the user-modifiable styles used in the page.
        /// </summary>
        /// <param name="domForInsertedPage"></param>
        /// <returns></returns>
        internal static string GetUserModifiableStylesUsedOnPage(HtmlDom domForInsertedPage)
        {
            return GetUserModifiableStylesUsedOnPage(
                domForInsertedPage.Head,
                domForInsertedPage.Body
            );
        }

        internal static string GetUserModifiableStylesUsedOnPage(
            SafeXmlElement head,
            SafeXmlElement contentToSearch
        )
        {
            // there should only be one userModifiedStyles node, so this will only grab the first one
            var userStyleElementFromTemplate = GetUserModifiedStyleElement(head);
            if (userStyleElementFromTemplate == null)
                return "";

            var keyDict = GetUserStyleKeyDict(userStyleElementFromTemplate);
            var keysUsedOnPage = new Dictionary<string, string>();
            foreach (var keyPair in keyDict)
            {
                var style = GetStyleNameFromRuleSelector(keyPair.Key);
                var searchResult = SafeXmlElement.GetAllDivsWithClass(contentToSearch, style);
                if (searchResult.Length > 0)
                    keysUsedOnPage.Add(keyPair.Key, keyPair.Value);
            }
            return GetCompleteFilteredUserStylesInnerText(keysUsedOnPage);
        }

        // Like GetUserModifiableStylesUsedOnPage, but unfiltered by use
        public static string GetAllUserModifiableStylesInHead(SafeXmlElement head)
        {
            var userStyleElement = GetUserModifiedStyleElement(head);
            if (userStyleElement == null)
                return "";
            return GetCompleteFilteredUserStylesInnerText(GetUserStyleKeyDict(userStyleElement));
        }

        private static string GetStyleNameFromRuleSelector(string selector)
        {
            // Key.Substring(1) strips off initial period from class name
            // Stripping off everything after -style removes [lang] stuff and >p stuff.
            var indexOfStyle = selector.LastIndexOf("-style", StringComparison.InvariantCulture);
            return selector.Substring(1, indexOfStyle + "-style".Length - 1);
        }

        public static string MergeUserStylesOnInsertion(
            SafeXmlNode existingUserStyleNode,
            SafeXmlNode insertedPageUserStyleNode
        )
        {
            return MergeUserStylesOnInsertion(
                existingUserStyleNode,
                insertedPageUserStyleNode?.InnerText ?? "",
                out bool dummy
            );
        }

        /// <summary>
        /// Merges the user modified styles from an existing book with the ones used on a page inserted from a different template.
        /// This method will not overwrite a style already defined with the same name in the "receptor" book.
        /// It might, however, add a style where a pre-existing style differed only in language attribute.
        /// </summary>
        /// <param name="existingUserStyleNode">From current book's storage</param>
        /// <param name="insertedPageUserStyles">Should be the InnerText (not InnerXml) of a style node.</param>
        /// <returns>The InnerXml to which the user modified styles element should be set.</returns>
        public static string MergeUserStylesOnInsertion(
            SafeXmlNode existingUserStyleNode,
            string insertedPageUserStyles,
            out bool didAdd
        )
        {
            didAdd = false;
            // this method in production is currently always called just after
            // CurrentBook.GetOrCreateUserModifiedStyleElementFromStorage()
            Guard.AgainstNull(existingUserStyleNode, "existingUserStyleNode");

            if (insertedPageUserStyles == null || insertedPageUserStyles == String.Empty)
                return WrapUserStyleInCdata(existingUserStyleNode.InnerText);

            var existingStyleKeyDict = GetUserStyleKeyDict(existingUserStyleNode);
            var existingStyleNames = new HashSet<string>();
            foreach (var key in existingStyleKeyDict.Keys)
            {
                existingStyleNames.Add(GetStyleNameFromRuleSelector(key));
            }
            var insertedPageStyleKeyDict = GetUserStyleKeyDict(insertedPageUserStyles); // could be empty
            foreach (var keyPair in insertedPageStyleKeyDict)
            {
                if (existingStyleNames.Contains(GetStyleNameFromRuleSelector(keyPair.Key)))
                    continue;
                existingStyleKeyDict.Add(keyPair);
                didAdd = true;
            }
            return WrapUserStyleInCdata(
                GetCompleteFilteredUserStylesInnerText(existingStyleKeyDict)
            );
        }

        /// <summary>
        /// Wraps the inner css styles for userModifiedStyles in commented CDATA so we can handle invalid
        /// xhtml characters like >.
        /// </summary>
        private static string WrapUserStyleInCdata(string innerCssStyles)
        {
            if (innerCssStyles.StartsWith(XmlHtmlConverter.CdataPrefix, StringComparison.Ordinal))
            {
                // For some reason, we are already wrapped in CDATA.
                // Could happen in HtmlDom.MergeUserStylesOnInsertion().
                return innerCssStyles;
            }
            // Now, our styles string may contain invalid xhtml characters like >
            // We shouldn't have &gt; in XHTML because the content of <style> is supposed to be CSS, and &gt; is an HTML escape.
            // And in XElement we can't just have > like we can in HTML (<style> is PCDATA, not CDATA).
            // So, we want to mark the main body of the rules as <![CDATA[ ...]]>, within which we CAN have >.
            // But, once again, that's HTML markup that's not valid CSS. To fix it we wrap each of the markers
            // in CSS comments, so the wrappers end up as /*<![CDATA[*/.../*]]>*/.
            var cdataString = new StringBuilder();
            cdataString.AppendLine(XmlHtmlConverter.CdataPrefix);
            cdataString.Append(innerCssStyles); // Not using AppendLine, since innerCssStyles is likely several lines
            cdataString.AppendLine(XmlHtmlConverter.CdataSuffix);
            return cdataString.ToString();
        }

        public static string CreateUserModifiedStyles(string userCssContent)
        {
            var outerStyleElementString = new StringBuilder();
            outerStyleElementString.AppendLine(
                "<style title='userModifiedStyles' type='text/css'>"
            );
            outerStyleElementString.Append(WrapUserStyleInCdata(userCssContent));
            outerStyleElementString.AppendLine("</style>");
            return outerStyleElementString.ToString();
        }

        private static string GetCompleteFilteredUserStylesInnerText(
            IDictionary<string, string> stylesDict
        )
        {
            var sb = new StringBuilder();
            foreach (var keyPair in stylesDict)
            {
                sb.AppendLine(keyPair.Value);
            }
            return sb.ToString();
        }

        private const int minStyleLength = 6; // "-style".Length

        private static IDictionary<string, string> GetUserStyleKeyDict(SafeXmlNode userStyleNode)
        {
            return GetUserStyleKeyDict(userStyleNode.InnerText);
        }

        private static IDictionary<string, string> GetUserStyleKeyDict(string userStyles)
        {
            var keyDict = new Dictionary<string, string>();
            var styleStrings = GetStyles(userStyles); // skips empty lines
            foreach (var styleString in styleStrings)
            {
                if (styleString.Length < minStyleLength)
                    continue; // not sure how we'd get this... but just in case.
                var indexOfBrace = styleString.IndexOf("{", StringComparison.InvariantCulture);
                if (indexOfBrace < 0)
                    continue; // doesn't have a rule...unlikely...anyway not useful.
                var key = styleString.Substring(0, indexOfBrace).Trim();
                keyDict[key] = styleString;
            }
            return keyDict;
        }

        private static IEnumerable<string> GetStyles(string innerTextOfStyleElement)
        {
            var styleLines = new List<string>();
            using (var sr = new StringReader(innerTextOfStyleElement))
            {
                string line;
                while ((line = sr.ReadLine()) != null)
                {
                    if (String.IsNullOrWhiteSpace(line))
                    {
                        continue;
                    }
                    styleLines.Add(line.Trim()); // e.g. could have leading tabs
                }
            }
            // Handle possibility of multi-line style rules; side-effect: eliminates rules that don't START with a period (after trimming)
            var completeRule = String.Empty;
            foreach (var nextLine in styleLines)
            {
                if (nextLine.StartsWith(".", StringComparison.Ordinal))
                {
                    if (!String.IsNullOrEmpty(completeRule))
                    {
                        yield return completeRule;
                    }
                    completeRule = nextLine;
                }
                else
                {
                    if (String.IsNullOrEmpty(completeRule))
                    {
                        continue;
                    }
                    completeRule += Environment.NewLine + nextLine;
                }
            }
            yield return completeRule;
        }

        /* The following, to use normal url query parameters to say if we wanted transparency,
         * was a nice idea, but turned out to not be necessary. I'm leave the code here in
         * case in the future we do find a need to add query parameters.
        public  void SetImagesForMode(bool editMode)
        {
            SetImagesForMode((SafeXmlNode)RawDom, editMode);
        }

        public static void SetImagesForMode(SafeXmlNode pageNode, bool editMode)
        {
            foreach (SafeXmlElement imgNode in pageNode.SafeSelectNodes(".//img"))
            {
                var src = imgNode.GetAttribute("src");
                const string kTransparent = "?makeWhiteTransparent=true";
                src = src.Replace(kTransparent, "");
                if (editMode)
                    src = src + kTransparent;
                imgNode.SetAttribute("src",src);
            }
        }
        */

        /// <summary>
        ///  See BLoom Book File Format: Book Features
        ///  https://docs.google.com/document/d/16M8Fvt1SLYgUX5UbWy3q9s2_ab0Ni39mVumtIYzxKm4/edit#heading=h.pdn1blelp3ds
        /// </summary>
        /// <remarks>Currently, this is only setting the values on the body element, where it can be read by BloomReader
        /// and CSS. We plan to make the standard "data-div" be "official" registry of feature settings.
        /// We will still be echoing them on the body, though, because CSS could never get at them in the data-div.  </remarks>
        /// <param name="dom"></param>
        /// <param name="featureName"></param>
        /// <param name="orientationConstraint"></param>
        /// <param name="mediaConstraint"></param>
        public void SetBookFeature(
            string featureName,
            string orientationConstraint,
            string mediaConstraint
        )
        {
            Debug.Assert(
                featureName == featureName.ToLowerInvariant(),
                "HTML requires attribute names to be all lower case (feature)"
            );
            Body.SetAttribute(
                "data-bf" + featureName,
                orientationConstraint + ";" + mediaConstraint
            );
        }

        /// <summary>
        /// Remove the specified feature. I included the constraints for consistency with SetBookFeature,
        /// but actually we don't currently support more than one constraint pair per feature, so any remove
        /// removes that featre completely, irrespective of constraints.
        /// </summary>
        /// <param name="featureName"></param>
        /// <param name="orientationConstraint"></param>
        /// <param name="mediaConstraint"></param>
        public void ClearBookFeature(
            string featureName,
            string orientationConstraint,
            string mediaConstraint
        )
        {
            Body.RemoveAttribute("data-bf" + featureName);
        }

        /// <summary>
        /// Returns true if the specified feature name matches the specified orientationConstraint, mediaConstraint pair
        /// </summary>
        /// <param name="featureName">The data-bf feature to check if its value matches</param>
        /// <param name="orientationConstraint">The orientation constraint to match</param>
        /// <param name="mediaConstraint">The media constraint to match</param>
        public bool BookHasFeature(
            string featureName,
            string orientationConstraint,
            string mediaConstraint
        )
        {
            var attr = Body.GetAttribute("data-bf" + featureName);
            // If we generalize this it should be something like contains, or else split at commas and then see if present.
            // But it may be more complicated than that...Does a book have a feature in landscape orientation
            // if it has it in all orientations, or not?
            return attr == orientationConstraint + ";" + mediaConstraint;
        }

        public static void MakeEditableDomShowAsTemplate(HtmlDom dom)
        {
            var label = dom.SelectSingleNode("//div[contains(@class,'pageLabel')]");
            if (label != null)
            {
                label.SetAttribute("contenteditable", "true");
            }
            var page = dom.SelectSingleNode("//div[contains(@class, 'bloom-page')]");
            page.SetAttribute("class", page.GetAttribute("class") + " bloom-templateMode");
        }

        // This should reverse what MakeEditableDomShowAsTemplate does.
        public static void RemoveTemplateEditingMarkup(SafeXmlElement editedPageDiv)
        {
            var label =
                editedPageDiv.SelectSingleNode("//div[contains(@class,'pageLabel')]")
                as SafeXmlElement;
            if (label != null)
            {
                label.RemoveAttribute("contenteditable");
            }

            editedPageDiv.SetAttribute(
                "class",
                editedPageDiv.GetAttribute("class").Replace(" bloom-templateMode", "")
            );
        }

        // duplicates information in musicToolsControl.tsx
        public const string musicAttrName = "data-backgroundaudio";
        public const string musicVolumeName = musicAttrName + "volume";

        /* Why do we whitelist? Agent says:
        Bloom already has history of bad results from copying inline style too broadly.
        The nearby element-level comment in BookData.cs:2073 explains one concrete example:
        inline display rules copied into saved content caused visibility regressions on covers, while some inline style still had to
         be preserved for legitimate cases like image cropping. Same pattern here: don’t ban style completely,
         but only allow the specific inline properties that represent intentional persisted settings.

        These five properties are exactly the ones the Page Settings UI writes onto the page element in PageSettingsConfigrPages.tsx:191.
        Everything else about page appearance is supposed to come from theme CSS and userModifiedStyles, not from arbitrary leftovers in
        the page’s inline style.

        Summary: we whitelist because page.style is a noisy transport layer coming back from the live editor,
        not a durable format. Without the whitelist, saving a page would risk persisting accidental editor state and causing hard-to-debug visual
        regressions.*/
        private static readonly string[] kPageStylePropertiesToPersist =
        {
            "--page-background-color",
            "--pageNumber-color",
            "--pageNumber-outline-color",
            "--pageNumber-background-color",
        };

        private static string GetPersistedPageStyleValue(SafeXmlElement editedPageDiv)
        {
            var style = editedPageDiv.GetAttribute("style");
            if (string.IsNullOrWhiteSpace(style))
                return string.Empty;

            var persistedStyleSegments = style
                .Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(segment => segment.Trim())
                .Where(segment => !string.IsNullOrEmpty(segment))
                .Where(segment =>
                {
                    var colonIndex = segment.IndexOf(':');
                    if (colonIndex <= 0)
                        return false;

                    var propertyName = segment.Substring(0, colonIndex).Trim();
                    return kPageStylePropertiesToPersist.Contains(
                        propertyName,
                        StringComparer.OrdinalIgnoreCase
                    );
                })
                .ToArray();

            return persistedStyleSegments.Any()
                ? string.Join("; ", persistedStyleSegments)
                : string.Empty;
        }

        public static void RemovePageBackgroundColorStyles(SafeXmlDocument dom)
        {
            foreach (
                SafeXmlElement pageDiv in dom.SafeSelectNodes(
                    "//div[contains(@class,'bloom-page')]"
                )
            )
            {
                RemoveStyleProperties(pageDiv, "--page-background-color");
            }
        }

        /// <summary>
        /// Returns true if the given bloom-page div has a non-white, non-transparent background
        /// color, meaning images on this page should have their backgrounds made transparent.
        /// Considers --page-background-color in the page's inline style (content pages set via
        /// Page Settings) and the coverColor class (cover pages, reading the cover color from
        /// AppearanceSettings when available, then falling back to GetCoverBackgroundColorFromOldInlineStyle).
        /// This should be consistent with bloomImages.getOwningPageBackgroundColor().
        /// </summary>
        /// <param name="settings">Optional AppearanceSettings from BookInfo; pass when publishing
        /// so that modern non-legacy books get the cover color from AppearanceSettings rather than
        /// only from the legacy CSS rule.</param>
        public static bool PageNeedsTransparentImages(
            SafeXmlElement pageDiv,
            AppearanceSettings settings = null
        )
        {
            // Content pages: --page-background-color is written directly into the page div's style.
            var style = pageDiv.GetAttribute("style");
            if (!string.IsNullOrEmpty(style))
            {
                foreach (
                    var segment in style.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                )
                {
                    var colonIndex = segment.IndexOf(':');
                    if (colonIndex <= 0)
                        continue;
                    if (
                        segment
                            .Substring(0, colonIndex)
                            .Trim()
                            .Equals("--page-background-color", StringComparison.OrdinalIgnoreCase)
                    )
                        return ImageUtils.ShouldMakeTransparentForPageBackground(
                            segment.Substring(colonIndex + 1).Trim()
                        );
                }
            }

            // Cover pages: background comes from AppearanceSettings (modern non-legacy books) or
            // from the CSS rule written into the document's <style> element by
            // SetBackwardsCompatibleCoverBackgroundColor (legacy books).
            if (pageDiv.HasClass("coverColor"))
            {
                string coverColor = null;
                if (settings != null && settings.CssThemeName != "legacy-5-6")
                    coverColor = settings.GetStringPropertyValueOrDefault(
                        "cover-background-color",
                        null
                    );
                coverColor ??= GetCoverBackgroundColorFromOldInlineStyle(pageDiv.OwnerDocument);
                return ImageUtils.ShouldMakeTransparentForPageBackground(coverColor);
            }

            return false;
        }

        /// <summary>
        /// Returns the active cover background color: first checks AppearanceSettings for
        /// non-legacy books, then falls back to the CSS rule in the document's style element.
        /// </summary>
        public string GetCoverColor(AppearanceSettings settings)
        {
            if (settings != null && settings.CssThemeName != "legacy-5-6")
            {
                var color = settings.GetStringPropertyValueOrDefault(
                    "cover-background-color",
                    null
                );
                if (color != null)
                    return color;
            }
            return GetCoverBackgroundColorFromOldInlineStyle(RawDom);
        }

        /// <summary>
        /// Reads the cover background color from the CSS rule written into the document's
        /// &lt;style&gt; element by SetBackwardsCompatibleCoverBackgroundColor.
        /// Returns "#FFFFFF" if no rule is found.
        /// </summary>
        public static string GetCoverBackgroundColorFromOldInlineStyle(SafeXmlDocument dom)
        {
            foreach (
                SafeXmlElement stylesheet in dom.SafeSelectNodes("//style").Cast<SafeXmlElement>()
            )
            {
                var content = stylesheet.InnerText;
                var match = new Regex(
                    @".*\.bloom-page\.coverColor\s*{.*?background-color:\s*(#[0-9a-fA-F]*|[a-z]*)",
                    RegexOptions.Singleline
                ).Match(content);
                if (match.Success)
                    return match.Groups[1].Value;
            }
            return "#FFFFFF";
        }

        /// <summary>
        /// Returns true when <paramref name="element"/> is (or is inside) a canvas element layered
        /// over a real background image: any bloom-canvas-element other than the background image,
        /// on a bloom-canvas whose background image is not a placeholder. A white line-art background
        /// on such an overlay would hide the picture beneath it, so it needs transparency even on a
        /// white page (BL-16993). Mirrors isOverlayOnBackgroundImage() in bloomImages.ts.
        /// </summary>
        internal static bool IsInCanvasOverlayOnBackgroundImage(SafeXmlElement element)
        {
            // On a custom-layout cover the branding logo and QR code are canvas elements beside the
            // cover picture. They are not pictures layered over it, and making a QR code
            // transparent could make it harder to scan.
            if (element.HasClass("branding") || element.HasClass("bloom-qrcode"))
                return false;
            var canvasElement = element
                .SafeSelectNodes("ancestor-or-self::div[contains(@class,'bloom-canvas-element')]")
                .Cast<SafeXmlElement>()
                .LastOrDefault(); // last ancestor = nearest canvas element
            if (canvasElement == null || canvasElement.HasClass("bloom-backgroundImage"))
                return false;
            // contains() would also match bloom-canvas-element, so check the exact class.
            var bloomCanvas = canvasElement
                .SafeSelectNodes("ancestor::div[contains(@class,'bloom-canvas')]")
                .Cast<SafeXmlElement>()
                .LastOrDefault(div => div.HasClass("bloom-canvas"));
            return bloomCanvas != null && BloomCanvasHasRealBackgroundImage(bloomCanvas);
        }

        /// <summary>
        /// Returns true when <paramref name="bloomCanvas"/> has a real (not placeholder) background
        /// image. In the book itself that is normally the image in its background canvas element.
        /// But a page that has not yet been opened in Edit or put through the page layout update
        /// still has the legacy form, an img directly inside the bloom-canvas, and so does every
        /// page after PublishHelper.SimplifyBackgroundImages (ePUB, BloomPUB). BloomPubMaker's
        /// ConvertImagesToBackground then turns that img into a background-image style on the
        /// bloom-canvas itself. Mirrors bloomCanvasHasRealBackgroundImage() in bloomImages.ts,
        /// which needs only the first case.
        /// </summary>
        internal static bool BloomCanvasHasRealBackgroundImage(SafeXmlElement bloomCanvas)
        {
            var bgCanvasElement = bloomCanvas
                .SafeSelectNodes(".//div[contains(@class,'bloom-backgroundImage')]")
                .Cast<SafeXmlElement>()
                .FirstOrDefault(div => div.HasClass("bloom-backgroundImage"));
            SafeXmlElement imageHolder;
            if (bgCanvasElement != null)
            {
                // SimplifyBackgroundImages leaves the background canvas element in place on a page
                // that also still has a real old-style img (the interrupted conversion of BL-16870),
                // so ConvertImagesToBackground may have given its image container a style, too.
                imageHolder = bgCanvasElement
                    .SafeSelectNodes(".//img[@src] | .//div[contains(@style,'background-image')]")
                    .Cast<SafeXmlElement>()
                    .FirstOrDefault();
            }
            else
            {
                imageHolder =
                    bloomCanvas.SafeSelectNodes("img[@src]").Cast<SafeXmlElement>().FirstOrDefault()
                    ?? (
                        (bloomCanvas.GetAttribute("style") ?? "").Contains("background-image")
                            ? bloomCanvas
                            : null
                    );
            }
            if (imageHolder == null)
                return false;
            var url = GetImageElementUrl(imageHolder).NotEncoded;
            if (string.IsNullOrEmpty(url))
                return false;
            var queryIndex = url.IndexOf('?');
            if (queryIndex >= 0)
                url = url.Substring(0, queryIndex);
            return !ImageUtils.IsPlaceholderImageFilename(url);
        }

        /// <summary>
        /// Returns the transparency mode for a specific image, given its class and whether the page
        /// needs transparent images (i.e., has a non-white background).
        /// bloom-opaque and bloom-transparent classes override the page background check, but in the
        /// absence of those, we use the page background to determine whether we will (later) apply
        /// our algorithm to decide whether the image looks like line art. Images in canvas overlays
        /// on a real background image get that treatment even on a white page, since they would
        /// otherwise hide the picture beneath them.
        /// </summary>
        internal static ImageTransparencyMode GetImageTransparencyMode(
            SafeXmlElement img,
            bool pageNeedsTransparent
        )
        {
            // bloom-opaque is an explicit user override: never apply transparency.
            if (img.HasClass("bloom-opaque"))
                return ImageTransparencyMode.None;
            // bloom-transparent is an explicit user override: always force transparency,
            // even for images that don't look (at least to our algorithm) like line art.
            // This can also 'erase' very light-colored parts of an image, even on a white page.
            if (img.HasClass("bloom-transparent"))
                return ImageTransparencyMode.Force;
            if (!pageNeedsTransparent && !IsInCanvasOverlayOnBackgroundImage(img))
                return ImageTransparencyMode.None;
            return ImageTransparencyMode.Auto;
        }

        /// <summary>
        /// For each image that needs transparent rendering, append the appropriate
        /// <c>transparent</c> query parameter to the img src:
        /// <c>transparent=yes</c> for auto-detect mode, <c>transparent=force</c> to
        /// bypass the line-art check (bloom-transparent class). Images with bloom-opaque
        /// or on white pages (unless they have bloom-transparent or are in a canvas overlay
        /// on a real background image) receive no parameter.
        /// When <paramref name="suppressBackgroundColors"/> is true every page is treated
        /// as having a white background, so only bloom-transparent images and canvas overlays
        /// on a real background image get a parameter.
        /// Returns a list of modified (element, original-src) pairs so the caller can
        /// restore them with <see cref="RestoreImageSrcs"/>, typically after making
        /// HTML out of the temporarily modified DOM..
        /// </summary>
        internal static List<(SafeXmlElement img, string src)> AddTransparencyParamToImages(
            HtmlDom dom,
            bool suppressBackgroundColors = false
        )
        {
            var modified = new List<(SafeXmlElement, string)>();
            foreach (
                SafeXmlElement pageDiv in dom.SafeSelectNodes(
                        "//div[contains(@class,'bloom-page')]"
                    )
                    .Cast<SafeXmlElement>()
            )
            {
                var pageNeedsTransparent =
                    !suppressBackgroundColors && PageNeedsTransparentImages(pageDiv);
                foreach (
                    SafeXmlElement img in pageDiv
                        .SafeSelectNodes(".//img[@src]")
                        .Cast<SafeXmlElement>()
                )
                {
                    if (img.HasClass("branding") || img.HasClass("bloom-qrcode"))
                        continue;
                    var mode = GetImageTransparencyMode(img, pageNeedsTransparent);
                    if (mode == ImageTransparencyMode.None)
                        continue;
                    var src = img.GetAttribute("src");
                    if (string.IsNullOrEmpty(src))
                        continue;
                    modified.Add((img, src));
                    var paramValue = mode == ImageTransparencyMode.Force ? "force" : "yes";
                    img.SetAttribute("src", GetSrcWithTransparencyParam(src, paramValue));
                }
            }
            return modified;
        }

        /// <summary>Restore image srcs saved by <see cref="AddTransparencyParamToImages"/>.</summary>
        internal static void RestoreImageSrcs(List<(SafeXmlElement img, string src)> modifications)
        {
            foreach (var (img, src) in modifications)
                img.SetAttribute("src", src);
        }

        /// <summary>
        /// Returns <paramref name="src"/> with the <c>transparent</c> query parameter set to
        /// <paramref name="paramValue"/> ("yes" or "force"), replacing any existing value.
        /// When <paramref name="src"/> has no query string (the common case) this is a simple append.
        /// </summary>
        internal static string GetSrcWithTransparencyParam(string src, string paramValue)
        {
            var qIndex = src.IndexOf('?');
            if (qIndex < 0)
                return $"{src}?transparent={paramValue}";

            // Strip any pre-existing transparent= param, then append the new one.
            var path = src[..qIndex];
            var remaining = string.Join(
                "&",
                src[(qIndex + 1)..]
                    .Split('&')
                    .Where(p => !p.StartsWith("transparent=", StringComparison.OrdinalIgnoreCase))
            );
            return remaining.Length > 0
                ? $"{path}?{remaining}&transparent={paramValue}"
                : $"{path}?transparent={paramValue}";
        }

        /// <summary>
        /// Remove any <c>transparent=yes</c> or <c>transparent=force</c> query parameter
        /// from img srcs in <paramref name="pageDiv"/>. Call this when page content is
        /// received back from the browser before saving it permanently to the book DOM.
        /// </summary>
        internal static void RemoveTransparencyParamFromImages(SafeXmlElement pageDiv)
        {
            foreach (
                SafeXmlElement img in pageDiv.SafeSelectNodes(".//img[@src]").Cast<SafeXmlElement>()
            )
            {
                var src = img.GetAttribute("src");
                if (src == null || !src.Contains("transparent="))
                    continue;

                var qIndex = src.IndexOf('?');
                if (qIndex < 0)
                    continue; // no query string; nothing to remove
                var path = src[..qIndex];
                var remaining = string.Join(
                    "&",
                    src[(qIndex + 1)..]
                        .Split('&')
                        .Where(p =>
                            !p.StartsWith("transparent=", StringComparison.OrdinalIgnoreCase)
                        )
                );
                img.SetAttribute("src", remaining.Length > 0 ? path + "?" + remaining : path);
            }
        }

        /// <summary>
        /// Removes the named CSS declarations from the element's style attribute, leaving any
        /// others alone, and removes the attribute entirely when nothing is left.
        /// </summary>
        internal static void RemoveStyleProperties(
            SafeXmlElement element,
            params string[] propertyNames
        )
        {
            var style = element.GetAttribute("style");
            if (string.IsNullOrWhiteSpace(style))
                return;

            var filteredSegments = style
                .Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(segment => segment.Trim())
                .Where(segment => !string.IsNullOrEmpty(segment))
                .Where(segment =>
                {
                    var colonIndex = segment.IndexOf(':');
                    if (colonIndex < 0)
                        return true;

                    var propertyName = segment.Substring(0, colonIndex).Trim();
                    return !propertyNames.Contains(propertyName);
                })
                .ToArray();

            if (filteredSegments.Length == 0)
            {
                element.RemoveAttribute("style");
                return;
            }

            element.SetAttribute("style", string.Join("; ", filteredSegments) + ";");
        }

        /// <summary>
        /// Undo what C# itself adds to a page when it hands the page to the editor, which the
        /// browser does not know to remove: template mode (MakeEditableDomShowAsTemplate) and the
        /// image-processing parameter on picture sources (AddTransparencyParamToImages). Anything
        /// new that C# adds to a page only for editing belongs here too. Doing it twice is harmless.
        /// </summary>
        public static void RemoveMarkupBloomAddedForEditing(SafeXmlElement pageDiv)
        {
            RemoveTemplateEditingMarkup(pageDiv);
            RemoveTransparencyParamFromImages(pageDiv);
        }

        public static void ProcessPageAfterEditing(
            SafeXmlElement destinationPageDiv,
            SafeXmlElement edittedPageDiv
        )
        {
            // The editor's own chrome is already gone: anything marked bloom-ui or
            // ui-resizable-handle, CKEditor's cke_ classes, and Change Layout mode
            // (origami-layout-mode). Every page we are given was gathered from a clone the browser
            // cleaned first (removeEditorChromeFromClone and removeEditingDebrisFromClone), for the
            // live editor and the off-screen page layout update alike. What remains is what the
            // browser does not know to remove: what C# itself added.
            RemoveMarkupBloomAddedForEditing(edittedPageDiv);

            destinationPageDiv.InnerXml = edittedPageDiv.InnerXml;

            //Enhance: maybe we should just copy over all attributes?
            destinationPageDiv.SetAttribute("class", edittedPageDiv.GetAttribute("class"));
            //The SIL LEAD SHRP templates rely on "lang" on some ancestor to trigger the correct rules in labels.css.
            //Those get set by putting data-metalanguage on Page, which then leads to a lang='xyz'. Let's save that
            //back to the html in keeping with our goal of having the page look right if you were to just open the
            //html file in a browser.
            destinationPageDiv.SetAttribute("lang", edittedPageDiv.GetAttribute("lang"));

            // Save only the page color custom properties we manage in Page Settings.
            // If all are missing, remove any previously-saved page-level custom properties.
            var style = GetPersistedPageStyleValue(edittedPageDiv);
            if (string.IsNullOrEmpty(style))
                destinationPageDiv.RemoveAttribute("style");
            else
                destinationPageDiv.SetAttribute("style", style);

            // Copy the two background audio attributes which can be set using the music toolbox.
            // Ensuring that volume is missing unless the main attribute is non-empty is
            // currently redundant, everything should work if we just copied all attributes.
            // (But, it IS important to DELETE any old versions of these attributes if the edited page div
            // does NOT have them.)
            // Review: should we copy all attributes? All data- attributes?
            string[] attrsToCopy = new[]
            {
                musicAttrName,
                musicVolumeName,
                "data-correct-sound",
                "data-wrong-sound",
                "data-same-size",
                "data-show-targets-during-play",
                "data-show-answers-in-targets",
                "data-missing-game-theme",
            };
            foreach (var attr in attrsToCopy)
            {
                var value = edittedPageDiv.GetAttribute(attr);
                if (string.IsNullOrEmpty(value))
                    destinationPageDiv.RemoveAttribute(attr);
                else
                    destinationPageDiv.SetAttribute(attr, value);
            }
            // These attributes are of use only for template pages being displayed in the Add Pages
            // dialog, or possibly similar temporary UI purposes.
            string[] attrsToRemove = new[] { "data-ui-mark-bilingual" };
            foreach (var attrToRemove in attrsToRemove)
            {
                if (destinationPageDiv.HasAttribute(attrToRemove))
                    destinationPageDiv.RemoveAttribute(attrToRemove);
            }

            // If we have no music, we don't want to save a volume.
            if (edittedPageDiv.GetAttribute(musicAttrName) == null)
            {
                destinationPageDiv.RemoveAttribute(musicVolumeName);
            }

            var dataActivityName = "data-activity";

            // copy the data-activity attribute which may be set if the user adds an activity
            var dataActivity = edittedPageDiv.GetAttribute(dataActivityName);
            if (String.IsNullOrEmpty(dataActivity))
            {
                destinationPageDiv.RemoveAttribute(dataActivityName);
            }
            else
            {
                destinationPageDiv.SetAttribute(dataActivityName, dataActivity);
            }

            // Remove any empty <a> elements left by editing.  These cause trouble when the book/page is reopened.
            // Also remove the extraneous data-cke-saved-href attribute gratuitously inserted.
            CleanupAnchorElements(destinationPageDiv);
        }

        /// <summary>
        /// Remove any empty &lt;a&gt; elements left by editing.  These cause trouble when the book/page is reopened.
        /// Also remove the gratuitous data-cke-saved-href attribute added by ckeditor.  (It may have been involved
        /// with the troublesome behavior noticed by the programmer.  It's certainly not needed.)
        /// </summary>
        public static void CleanupAnchorElements(SafeXmlElement topElement)
        {
            foreach (
                var element in topElement.SafeSelectNodes(".//a").Cast<SafeXmlElement>().ToArray()
            )
            {
                var branding = element.ChildNodes.FirstOrDefault(n =>
                    n is SafeXmlElement e
                    && n.Name.ToLowerInvariant() == "img"
                    && e.HasClass("branding")
                );
                if (branding != null)
                    continue; // Don't remove an <a> that contains a branding image, even if it has no text.
                if (element.InnerText == "")
                    element.ParentNode.RemoveChild(element);
                else if (element.HasAttribute("data-cke-saved-href"))
                    element.RemoveAttribute("data-cke-saved-href");
            }
        }

        /// <summary>
        /// Gives all the unique language codes found in datadiv elements that have data-book
        /// </summary>
        /// <returns></returns>
        public List<string> GatherDataBookLanguages()
        {
            var dataBookElements = RawDom.SafeSelectNodes(
                "//div[@id='bloomDataDiv']/div[@data-book]"
            );
            return dataBookElements
                .Cast<SafeXmlElement>()
                .Select(node => node.GetOptionalStringAttribute("lang", null))
                .Where(lang => !String.IsNullOrEmpty(lang) && (lang != "*" && lang != "z"))
                .Distinct()
                .ToList();
        }

        public MultiTextBase GetBookSetting(string key)
        {
            var result = new MultiTextBase();
            foreach (
                SafeXmlElement e in RawDom.SafeSelectNodes(
                    "//div[@id='bloomDataDiv']/div[@data-book='"
                        + key
                        + "' or @data-derived='"
                        + key
                        + "']"
                )
            )
            {
                var lang = e.GetAttribute("lang");
                result.SetAlternative(lang ?? "", e.InnerXml.Trim());
            }
            return result;
        }

        public void RemoveBookSetting(string key)
        {
            foreach (
                var e in RawDom
                    .SafeSelectNodes(
                        "//div[@id='bloomDataDiv']/div[@data-book='"
                            + key
                            + "' or @data-derived='"
                            + key
                            + "']"
                    )
                    .Cast<SafeXmlElement>()
                    .ToList()
            )
            {
                e.ParentNode.RemoveChild(e);
            }
        }

        public void SetBookSetting(string key, string writingSystemId, string form)
        {
            var dataDiv = GetOrCreateDataDiv(RawDom);

            // Some old books may have values for this key with no language. Because GetBookSetting is coded to
            // find these, they may take precendence over the one we are setting. To prevent this, once a book
            // is updated using the new system, any obsolete no-language versions will be removed.
            var obsoleteNode =
                dataDiv.SelectSingleNode(String.Format("div[@data-book='{0}' and not(@lang)]", key))
                as SafeXmlElement;
            if (obsoleteNode != null)
                dataDiv.RemoveChild(obsoleteNode);

            var node =
                dataDiv.SelectSingleNode(
                    String.Format("div[@data-book='{0}' and @lang='{1}']", key, writingSystemId)
                ) as SafeXmlElement;

            if (String.IsNullOrEmpty(form))
            {
                if (null != node)
                    dataDiv.RemoveChild(node);
                return;
            }

            if (null == node)
            {
                node = RawDom.CreateElement("div");
                node.SetAttribute("data-book", key);
                node.SetAttribute("lang", writingSystemId);
            }
            SetElementFromUserStringSafely(node, form);
            dataDiv.AppendChild(node);
        }

        public static void SetElementFromUserStringSafely(SafeXmlElement node, string form)
        {
            //Note: this method is a compromise... it replaces a couple instances where we were
            //explicitly using innerText instead of innerXml, presumably on purpose. Of course that
            //makes it impossible to have any html markup. My particular need right now (BL-3832) is to
            //allow <br> to get through this filter. And later (BL-8221) to allow <cite> . A future alternative
            //might be to remove the filter altogether and see if there's a better way to handle
            //whatever scenarios the filtering was designed to prevent.

            // not InnerXml as it may contain things like SILA & LASI that are not valid XML
            const string kBR = "LINEBREAKHERE";
            var withBreaksHidden = form.Replace("<br />", kBR).Replace("<br/>", kBR);

            // Singleline, because titles from older books can contain a line break (BL-17031).
            var match = new Regex(".*(<cite[^>]*>).*</cite>.*", RegexOptions.Singleline).Match(
                withBreaksHidden
            );
            const string kCiteBegin = "BEGINCITEHERE";
            const string kCiteEnd = "ENDCITEHERE";
            if (match.Success)
            {
                withBreaksHidden = withBreaksHidden
                    .Replace(match.Groups[1].Value, kCiteBegin)
                    .Replace("</cite>", kCiteEnd);
            }

            //going to innertext means we treat everything literally, for better or worse (definitely safer)
            node.InnerText = withBreaksHidden;
            // finally, restore the breaks and <cite> markup
            var safeText = node.InnerXml; // anything XML-ish has been escaped
            if (match.Success)
            {
                safeText = safeText
                    .Replace(kCiteEnd, "</cite>")
                    .Replace(kCiteBegin, match.Groups[1].Value);
            }
            safeText = safeText.Replace(kBR, "<br/>");
            node.InnerXml = safeText;
        }

        internal static void StripUnwantedTagsPreservingText(
            SafeXmlDocument dom,
            SafeXmlNode element,
            string[] tagsToPreserve
        )
        {
            if (element.HasChildNodes)
            {
                var countOfChildren = element.ChildNodes.Length;
                for (var i = 0; i < countOfChildren; i++)
                {
                    var childNode = element.ChildNodes[i];
                    if (childNode is SafeXmlText)
                        continue;

                    StripUnwantedTagsPreservingText(dom, childNode, tagsToPreserve);
                }
            }
            if (tagsToPreserve.Contains(element.Name))
                return;
            var replacementNode = dom.CreateTextNode(element.InnerText);
            element.ParentNode.ReplaceChild(replacementNode, element);
        }

        /// <summary>
        /// Blindly merge the classes from the source into the target.
        /// </summary>
        /// <param name="sourcePage"></param>
        /// <param name="targetPage"></param>
        /// <param name="classesToDrop"></param>
        public static void MergeClassesIntoNewPage(
            SafeXmlElement sourcePage,
            SafeXmlElement targetPage,
            string[] classesToDrop
        )
        {
            foreach (var c in sourcePage.GetClasses())
            {
                if (!classesToDrop.Contains(c))
                    targetPage.AddClass(c);
            }
        }

        /// <summary>
        /// Example that matches this regular expression in the defaultLangStylesContent:
        /// <code>
        /// [lang='en']
        /// {
        ///     font-family: 'Andika New Basic';
        ///     direction: ltr;
        /// }
        /// </code>
        /// Group 0 is the entire CSS rule matched by the regular expression.
        /// Group 1 is the opening quote for the language code(used internally in the regular expression).
        /// Group 2 is the language code. This may contain digits (e.g., "es-419"), but never matches
        /// "*" (see CollectionSettings, where the rule for lang="*" content is written).
        /// Group 3 is the entire set of CSS value settings associated with the language code.
        /// Group 4 is the font-family value associated with the language code.
        /// </summary>
        public static Regex DefaultLangStylesCssRegex = new Regex(
            @"\[\s*lang\s*=\s*(['""])([-a-zA-Z0-9]*)\1\s*\]\s*{([^}]*font-family:([^;]*);[^}]*)}",
            RegexOptions.Singleline | RegexOptions.Compiled
        );

        /// <summary>
        /// Returns a dictionary of language codes to font names found in the book's defaultLangStyles.css file.
        /// Only languages with content are included in the result.
        /// </summary>
        /// <Returns>
        /// A dictionary of language codes to font names found in the book's defaultLangStyles.css file, or null
        /// if defaultLangStyles does not exist.
        /// </Returns>
        public Dictionary<string, string> GetDefaultFontsForLanguages(string bookFolder)
        {
            var defaultLangStylesPath = Path.Combine(bookFolder, "defaultLangStyles.css");
            if (RobustFile.Exists(defaultLangStylesPath))
            {
                var langToFont = new Dictionary<string, string>();
                var languagesWithContent = GetLanguagesWithContent().ToArray();
                var defaultLangStylesContent = RobustFile.ReadAllText(
                    defaultLangStylesPath,
                    System.Text.Encoding.UTF8
                );
                foreach (Match match in DefaultLangStylesCssRegex.Matches(defaultLangStylesContent))
                {
                    var lang = match.Groups[2].Value;
                    // Note that only a single font is listed in defaultLangStyles.css, and it is not marked
                    // with !important.  So, we can just take the whole value listed for each language.
                    var font = match.Groups[4].Value.Trim(new[] { ' ', '\t', '"', '\'' });
                    if (languagesWithContent.Contains(lang))
                        langToFont[lang] = font;
                }
                return langToFont;
            }
            return null;
        }

        /// <summary>
        /// Finds a list of fonts used in the given css
        /// </summary>
        /// <param name="cssContent">Content of either a CSS file or an HTML file</param>
        /// <param name="result">set of fonts found in the CSS markup</param>
        /// <param name="includeFallbackFonts">true to include fallback fonts, false to include only the first font in each font family</param>
        public static void FindFontsUsedInCss(
            string cssContent,
            HashSet<string> result,
            bool includeFallbackFonts
        )
        {
            // The actual content may be an HTML file instead of a CSS file.  HTML can contain embedded CSS
            // in either style elements or style attributes.
            if (cssContent.Contains("<html>") && cssContent.Contains("</html>"))
            {
                FindFontsUsedInEmbeddedCss(cssContent, result, includeFallbackFonts);
                return;
            }
            cssContent = RemoveCommentsFromCss(cssContent);
            var findFF = new Regex("font-family:\\s*([^;}]*)[;}]");
            foreach (Match match in findFF.Matches(cssContent))
            {
                foreach (var family in match.Groups[1].Value.Split(','))
                {
                    var name = family.Trim();
                    // Removing !important must come before stripping surrounding quotes.  For instance,
                    //   font-family: "Andika New Basic" !important, Comic Sans MS ! important;
                    // should extract Andika New Basic and Comic Sans MS (two strings without any quotes).
                    name = s_regexBangImportant.Replace(name, "");
                    // Strip matched quotes
                    if ((name[0] == '\'' || name[0] == '"') && name[0] == name[name.Length - 1])
                        name = name.Substring(1, name.Length - 2);
                    if (
                        name.ToLowerInvariant() != "inherit"
                        && name.ToLowerInvariant() != "segoe ui"
                    )
                        result.Add(name);
                    if (!includeFallbackFonts)
                        break;
                }
            }
        }

        /// <summary>
        /// Patterns to match in the userModifiedStyles embedded in a style element in the HTML:
        /// <code>
        /// .BigWords-style[lang="en"] { font-family: Cambria !important; }
        /// .normal-style[lang="en"] { font-size: 13pt !important; font-family: "Charis SIL Literacy AmArea" !important; }
        /// .TextToMatch-style[lang="es"] { font-size: 14pt!important; font-family: ABeeZee!important; }
        /// </code>
        /// Group 0 is the entire CSS rule matched by the regular expression.
        /// Group 1 is the style name (with the -style suffix removed).
        /// Group 2 is an optional language attribute selector in its entirety.
        /// Group 3 is the opening quote for the optional language code (used internally by regular expression).
        /// Group 4 is optional language code. This may be "*" for language-independent fields such
        /// as the ISBN on the credits page (BL-16851), and may contain digits (e.g., "es-419").
        /// Group 5 is the complete set of CSS value settings associated with the style (and language code).
        /// Group 6 is the font-family setting associated with the style (and language code).
        /// Group 7 is the font-family value associated with the style (and language code).
        /// </summary>
        public static Regex UserModifiedStyleFontRegex = new Regex(
            @"\.([^\s]+)-style(\[lang=(['""])([A-Za-z0-9*-]*)\3\])?\s*{([^}]*?(font-family:([^};]*))[^}]*)}",
            RegexOptions.Compiled
        );

        private static void FindFontsUsedInEmbeddedCss(
            string htmlContent,
            HashSet<string> result,
            bool includeFallbackFonts
        )
        {
            var dom = XmlHtmlConverter.GetXmlDomFromHtml(htmlContent);
            var styles = dom.SafeSelectNodes("/html/head/style");
            foreach (SafeXmlElement style in styles)
            {
                // A font-family used by a Bloom style is not actually used in the book if the style is not used.
                // See BL-13655.
                var cssContent = style.InnerText;
                var rulesMatched = UserModifiedStyleFontRegex.Matches(cssContent);
                foreach (Match match in rulesMatched)
                {
                    if (string.IsNullOrEmpty(match.Groups[6].Value))
                        continue; // no font-family setting in this rule
                    var className = match.Groups[1].Value + "-style";
                    var lang = match.Groups[4].Value;
                    string selector;
                    if (string.IsNullOrEmpty(lang))
                        selector = $"//div[contains(@class, '{className}')]";
                    else
                        selector = $"//div[contains(@class, '{className}') and @lang='{lang}']";
                    var elements = dom.SafeSelectNodes(selector);
                    if (elements.Length > 0)
                    {
                        var cssDeclarationBlock = match.Groups[5].Value;
                        FindFontsUsedInCss(cssDeclarationBlock, result, includeFallbackFonts);
                    }
                }
                // If there's some css content that doesn't match the style-setting pattern, it must be
                // some sort of global css.  We'll just look for font-family in it.
                if (rulesMatched.Count == 0)
                    FindFontsUsedInCss(cssContent, result, includeFallbackFonts);
            }
            var elementsWithStyleAttribute = dom.SafeSelectNodes("/html/body//*[@style]");
            foreach (SafeXmlElement element in elementsWithStyleAttribute)
            {
                var cssContent = element.GetAttribute("style");
                if (
                    !String.IsNullOrEmpty(cssContent)
                    && cssContent.Contains("font-family:")
                    && !String.IsNullOrEmpty(element.InnerText)
                )
                    FindFontsUsedInCss(cssContent, result, includeFallbackFonts);
            }
        }

        /// <summary>
        /// Find the ranges of either //  and /*...*/ comments in the css data, taking into account
        /// quoted strings along the way.  Then remove each comment from the string and return the
        /// string without any comments in it.  This is still a bit naive compared to a full css parser,
        /// but good enough for what we need.
        /// </summary>
        public static string RemoveCommentsFromCss(string cssContent)
        {
            for (
                var idxStart = FindCommentStartOutsideQuotes(cssContent, 0);
                idxStart >= 0;
                idxStart = FindCommentStartOutsideQuotes(cssContent, idxStart)
            )
            {
                int idxEnd = 0;
                if (cssContent[idxStart + 1] == '*')
                {
                    idxEnd = cssContent.IndexOf("*/", idxStart + 2, StringComparison.Ordinal);
                    if (idxEnd < 0)
                        idxEnd = cssContent.Length;
                    else
                        idxEnd += 2;
                }
                else
                {
                    idxEnd = cssContent.IndexOf("\n", idxStart + 2, StringComparison.Ordinal);
                    if (idxEnd < 0)
                        idxEnd = cssContent.Length;
                }
                cssContent = cssContent.Remove(idxStart, idxEnd - idxStart);
            }
            return cssContent;
        }

        private static int FindCommentStartOutsideQuotes(string content, int start)
        {
            char[] quotes = { '"', '\'' };
            var idxComment = content.IndexOf("//", start, StringComparison.Ordinal);
            var idxComment2 = content.IndexOf("/*", start, StringComparison.Ordinal);
            if (idxComment2 >= 0 && (idxComment2 < idxComment || idxComment < 0))
                idxComment = idxComment2;
            if (idxComment < 0)
                return idxComment; // no comment found, inside or outside any quotes
            var idxQuote = content.IndexOfAny(quotes, start);
            if (idxQuote < 0 || idxQuote > idxComment)
                return idxComment;
            var endQuote = content.IndexOf(content[idxQuote], idxQuote + 1);
            if (endQuote < 0)
                return idxComment; // ignore unterminated quote
            return FindCommentStartOutsideQuotes(content, endQuote + 1);
        }

        /// <summary>
        /// Remove unwanted language rules from the css text.
        /// </summary>
        /// <remarks>
        /// If our CSS parsing needs get much greater, we may have to start using a CSS parser.
        /// I think we can still get by with regular expressions for the CSS generated by Bloom.
        /// It's only the CSS in customCollectionStyles.css that may baffle our efforts.
        /// </remarks>
        /// <returns>possibly modified css text</returns>
        public static string RemoveUnwantedLanguageRulesFromCss(
            string cssText,
            IEnumerable<string> languagesToInclude
        )
        {
            var wantedLanguages = new HashSet<string>(languagesToInclude);
            var unwantedLanguages = new HashSet<string>();
            var matches = Regex.Matches(
                cssText,
                @"[\r\n][-.\s\w]*\[lang=(['""])([-a-zA-Z]+)\1\]\s*{[^}]*}"
            );
            foreach (Match match in matches)
            {
                var lang = match.Groups[2].Value;
                if (!wantedLanguages.Contains(lang))
                    unwantedLanguages.Add(lang);
            }
            foreach (var lang in unwantedLanguages)
                cssText = Regex.Replace(
                    cssText,
                    @"([\r\n]+)[-.\s\w]*\[lang=(['""])" + lang + @"\2\]\s*{[^}]*}",
                    "$1"
                );

            return cssText;
        }

        /// <summary>
        /// Gets the url for the image, either from an img element or any other element that has
        /// an inline style with background-image set.
        /// </summary>
        public static UrlPathString GetImageElementUrl(SafeXmlElement imgOrDivWithBackgroundImage)
        {
            if (imgOrDivWithBackgroundImage.Name.ToLower() == "img")
            {
                var src = imgOrDivWithBackgroundImage.GetAttribute("src");
                return UrlPathString.CreateFromUrlEncodedString(src);
            }
            else
            {
                var styleRule = imgOrDivWithBackgroundImage.GetAttribute("style") ?? "";
                var regex = new Regex(
                    "background-image\\s*:\\s*url\\((.*)\\)",
                    RegexOptions.IgnoreCase
                );
                var match = regex.Match(styleRule);
                if (match.Groups.Count == 2)
                {
                    return UrlPathString.CreateFromUrlEncodedString(
                        match.Groups[1].Value.Trim(new[] { '\'', '"' })
                    );
                }
            }
            //we choose to return this instead of null to reduce errors created by things like
            // HtmlDom.GetImageElementUrl(element).UrlEncoded. If we just returned null, that has to be written
            // as something that checks for null, like:
            //  var url = HtmlDom.GetImageElementUrl(element). if(url!=null) url.UrlEncoded
            return UrlPathString.CreateFromUnencodedString(String.Empty);
        }

        /// <summary>
        /// Gets the url for a video, starting from a parent div which may or may not contain a video element.
        /// </summary>
        public static UrlPathString GetVideoElementUrl(SafeXmlElement videoContainer)
        {
            var videoElt = videoContainer.GetChildWithName("video");
            // we choose to return an empty path for failure instead of null to reduce errors created by things like
            // HtmlDom.GetImageElementUrl(element).UrlEncoded.
            if (videoElt == null)
                return UrlPathString.CreateFromUnencodedString(String.Empty);
            var srcElt = videoElt.GetChildWithName("source");
            if (srcElt == null)
                return UrlPathString.CreateFromUnencodedString(String.Empty);

            var src = srcElt.GetAttribute("src");
            string dummy;
            var fileName = SignLanguageApi.StripTimingFromVideoUrl(src, out dummy);
            return UrlPathString.CreateFromUrlEncodedString(fileName);
        }

        /// <summary>
        /// Gets the url for the audio, either from an audio-sentence class or any other element that has
        /// an inline style with data-backgroundaudio set.
        /// </summary>
        public static UrlPathString GetAudioElementUrl(SafeXmlElement audioOrDivWithBackgroundMusic)
        {
            var classStr = audioOrDivWithBackgroundMusic.GetAttribute("class");
            if (classStr.Contains("audio-sentence"))
            {
                var id = audioOrDivWithBackgroundMusic.GetAttribute("id");
                return UrlPathString.CreateFromUrlEncodedString(id);
            }

            var backgroundAudioFileName =
                audioOrDivWithBackgroundMusic.GetAttribute("data-backgroundaudio") ?? String.Empty;
            if (backgroundAudioFileName != String.Empty)
            {
                // data-backgroundaudio really IS URL-encoded -- the music tool writes it through
                // encodeAndSetPageAttr (encodeURIComponent). Do not "correct" this to match its
                // neighbours data-sound / data-correct-sound / data-wrong-sound, which are plain.
                // See the encoding conventions note on UrlPathString.
                return UrlPathString.CreateFromUrlEncodedString(backgroundAudioFileName);
            }

            //we choose to return this instead of null to reduce errors created by things like
            // HtmlDom.GetAudioElementUrl(element).UrlEncoded. If we just returned null, that has to be written
            // as something that checks for null, like:
            //  var url = HtmlDom.GetAudioElementUrl(element). if(url!=null) url.UrlEncoded
            return UrlPathString.CreateFromUnencodedString(String.Empty);
        }

        /// <summary>
        /// Returns true if the element name could potentially contain a valid attribute called "audio-sentence" (used by Talking Books).
        /// </summary>
        /// <param name="elementName">HTML element name such as "span"</param>
        public static bool DoesElementAllowAudioSentence(string elementName)
        {
            return elementName == "span" || elementName == "div";
        }

        /// <summary>
        /// Sets the url attribute either of an img (the src attribute)
        /// or a div with an inline style with an background-image rule.
        /// This logic is duplicated in TypeScript, currently in a listener inside
        /// the SetupElements method in bloomEditing.ts. We need it there so that
        /// we can immediately update the current edit DOM, live in Javascript,
        /// when we change an image in edit mode. And there are many callers where we need
        /// to set the source of an image from C#. I don't see any likelihood
        /// that we can get rid of this duplication, though if we end up needing it
        /// in more than one place on the JS side, we should extract a common method there.
        /// Note: in both places, the code assumes that background-image is the ONLY
        /// thing that needs to be set in the element's explicit style attribute.
        /// </summary>
        public static void SetImageElementUrl(
            SafeXmlElement imgOrDivWithBackgroundImage,
            UrlPathString url,
            bool urlEncode = true
        )
        {
            string urlFormToUse = urlEncode ? url.UrlEncoded : url.NotEncoded;

            if (imgOrDivWithBackgroundImage.Name.ToLower() == "img")
            {
                // This does not need to be encoded until sent over the network.
                // Indeed, encoding it breaks links within epubs.

                // This is really convoluted to process, but regardless of whether it's UrlEncoded or NotEncoded,
                // that is URL encoding and irrelevant to the XML Encoding.
                // From the XML perspective, neither of these strings have been XML-Encoded yet, so we should call XmlString.FromUnencoded.
                // (Also, from a legacy perspective, the old SetAttribute function would pass these into subfunctions that expect unencoded values, so that's a 2nd reason)
                XmlString urlAttributeValue = XmlString.FromUnencoded(urlFormToUse);
                imgOrDivWithBackgroundImage.SetAttribute("src", urlAttributeValue.Unencoded);
            }
            else
            {
                // The string formatting must match BookCompressor.kBackgroundImage
                imgOrDivWithBackgroundImage.SetAttribute(
                    "style",
                    XmlString
                        .FromUnencoded(String.Format("background-image:url('{0}')", urlFormToUse))
                        .Unencoded
                );
            }
        }

        /// <summary>
        /// Set the video that will play for this container.
        /// Includes creating the video and source elements if they don't already exist.
        /// Does not yet handle setting to an empty url and restoring the bloom-noVideoSelected state.
        /// </summary>
        public static void SetVideoElementUrl(
            SafeXmlElement videoContainer,
            UrlPathString url,
            bool urlEncode = true
        )
        {
            var videoElt = videoContainer.GetChildWithName("video");
            if (videoElt == null)
            {
                videoElt = videoContainer.AppendChild("video");
            }

            var srcElement = videoElt.GetChildWithName("source");
            if (srcElement == null)
            {
                srcElement = videoElt.AppendChild("source");
                var type = url.NotEncoded.EndsWith(".webm", StringComparison.Ordinal)
                    ? "video/webm"
                    : "video/mp4";
                srcElement.SetAttribute("type", type);
            }
            SetSrcOfVideoElement(url, srcElement, urlEncode);
            // Hides the placeholder.

            videoContainer.RemoveClass("bloom-noVideoSelected");
        }

        /// <summary>
        /// Set the src attribute of the element to the path indicated by the url argument, optionally
        /// adding the supplied params. If urlEncodePath is true, we will take the encoded path version
        /// of the url argument. Caller is responsible to encode the paramString if necessary.
        /// </summary>
        public static void SetSrcOfVideoElement(
            UrlPathString url,
            SafeXmlElement srcElement,
            bool urlEncodePath,
            string encodedParamString = ""
        )
        {
            if (encodedParamString == null)
                encodedParamString = "";
            if (
                !String.IsNullOrEmpty(encodedParamString)
                && !(encodedParamString.StartsWith("?", StringComparison.Ordinal))
            )
                encodedParamString = "?" + encodedParamString;
            string srcUrl =
                (urlEncodePath ? url.PathOnly.UrlEncodedForHttpPath : url.PathOnly.NotEncoded)
                + encodedParamString;
            srcElement.SetAttribute("src", XmlString.FromUnencoded(srcUrl).Unencoded);
        }

        /// <summary>
        /// Move the content of the element to its parent, then remove the now-empty element.
        /// </summary>
        public static void RemoveElementLayer(SafeXmlElement element)
        {
            foreach (var node in element.ChildNodes)
            {
                element.RemoveChild(node);
                element.ParentNode.InsertBefore(node, element);
            }
            element.ParentNode.RemoveChild(element);
        }

        public static SafeXmlNode[] SelectChildImgAndBackgroundImageElements(SafeXmlElement element)
        {
            return element.SafeSelectNodes(".//img | .//*[contains(@style,'background-image')]");
        }

        /// <summary>
        /// Returns all file names for background music which are referenced in the DOM.
        /// This should include items from the data div.
        /// </summary>
        public IEnumerable<string> GetBackgroundMusicFileNamesReferencedInBook()
        {
            return GetAudioSourceIdentifiers(
                    HtmlDom.SelectChildBackgroundMusicElements(RawDom.DocumentElement)
                )
                .Where(AudioProcessor.HasBackgroundMusicFileExtension)
                .Select(BookStorage.GetNormalizedPathForOS);
        }

        /// <summary>
        /// Could be simply an ID without an extension (as for narration)
        /// or an actual file name (as for background music)
        /// </summary>
        private static List<string> GetAudioSourceIdentifiers(SafeXmlNode[] nodeList)
        {
            return (
                from SafeXmlElement audio in nodeList
                select HtmlDom.GetAudioElementUrl(audio).PathOnly.NotEncoded
            )
                .Distinct()
                .ToList();
        }

        public static IEnumerable<SafeXmlElement> SelectRealChildNarrationAudioElements(
            SafeXmlElement element,
            bool includeSplitTextBoxAudio,
            IEnumerable<string> langsToExclude = null
        )
        {
            return SelectChildNarrationAudioElements(
                    element,
                    includeSplitTextBoxAudio,
                    langsToExclude
                )
                .Cast<SafeXmlElement>()
                .Where(e => e.ParentOrSelfWithClass("bloom-editable") != null);
        }

        /// <summary>
        /// Note that this currently includes elements with this class in the data-div
        /// </summary>
        public static SafeXmlNode[] SelectChildNarrationAudioElements(
            SafeXmlElement element,
            bool includeSplitTextBoxAudio,
            IEnumerable<string> langsToExclude = null
        )
        {
            string xPathToEditable = "";
            if (langsToExclude != null && langsToExclude.Any())
            {
                var langXPath = String.Join(
                    " and ",
                    langsToExclude.Select(lang => $"@lang!='{lang}'")
                );
                xPathToEditable =
                    $"descendant-or-self::div[contains(concat(' ', @class, ' '), ' bloom-editable ') and {langXPath}]/";
            }

            string xPathToAudioSentence =
                xPathToEditable
                + "descendant-or-self::node()[contains(concat(' ', @class, ' '), ' audio-sentence ')]";
            string xPath = xPathToAudioSentence;
            if (includeSplitTextBoxAudio)
            {
                // This will select bloom-editables (i.e. text boxes) recorded in TextBox mode which might not be audio-sentences, but do contain descendants which are.
                // (That is, find cases where RecordingMode=TextBox but PlaybackMode=Sentence, a.k.a. the result of a Hard Split.
                xPath +=
                    $" | {xPathToAudioSentence}/ancestor::div[contains(concat(' ', @class, ' '), ' bloom-editable ') and @data-audiorecordingmode='TextBox']";
            }
            return element.SafeSelectNodes(xPath);
        }

        public static SafeXmlNode[] SelectChildBackgroundMusicElements(SafeXmlElement element)
        {
            return element.SafeSelectNodes(
                ".//div[@data-backgroundaudio and string-length(@data-backgroundaudio)!=0]"
            );
        }

        public static SafeXmlNode[] SelectChildVideoElements(SafeXmlElement element)
        {
            return element.SafeSelectNodes(".//div[contains(@class,'bloom-videoContainer')]");
        }

        public static SafeXmlNode[] SelectChildVideoSourceElements(SafeXmlElement element)
        {
            return element.SafeSelectNodes(
                ".//div[contains(@class,'bloom-videoContainer')]/video/source"
            );
        }

        public IEnumerable<string> GetAllVideoPaths()
        {
            var paths = new List<string>();
            foreach (
                var source in SelectChildVideoSourceElements(RawDom.DocumentElement)
                    .Cast<SafeXmlElement>()
            )
            {
                var src = source.GetAttribute("src");
                if (!String.IsNullOrEmpty(src))
                    paths.Add(src);
            }
            return paths;
        }

        private static readonly string kAudioSentenceElementsXPath =
            "descendant-or-self::node()[contains(@class,'audio-sentence') and string-length(@id) > 0]";

        public static SafeXmlNode[] SelectRecordableDivOrSpans(SafeXmlElement element)
        {
            string xpath1 = kAudioSentenceElementsXPath;
            // We only want the ones with ids, so add check for string-length(@id)
            string xpath2 =
                "descendant-or-self::node()[contains(@class,'bloom-editable') and not(contains(@class,'bloom-noAudio'))  and string-length(@id) > 0 ]";
            // Also add on any other spans. (e.g., bloom-highlight segments, which won't be matched by xpath1.
            string xpath3 =
                "descendant-or-self::node()[contains(@class,'bloom-editable') and not(contains(@class,'bloom-noAudio'))]//span[string-length(@id) > 0]";
            return element.SafeSelectNodes($"{xpath1}|{xpath2}|{xpath3}");
        }

        public static SafeXmlNode[] SelectAudioSentenceElements(SafeXmlElement element)
        {
            // It's unexpected for a book to have nodes with class audio-sentence and no id to link them to a file, but
            // if they do occur, it's better to ignore them than for other code to crash when looking for the ID.
            return element.SafeSelectNodes(kAudioSentenceElementsXPath);
        }

        public IEnumerable<SafeXmlElement> GetRecordedAudioSentences(string bookFolder)
        {
            return HtmlDom
                .SelectAudioSentenceElements(RawDom.DocumentElement)
                .Cast<SafeXmlElement>()
                .Where(span =>
                    AudioProcessor.DoesAudioExistForSegment(bookFolder, span.GetAttribute("id"))
                );
        }

        public static SafeXmlNode[] SelectAudioSentenceElementsWithDataDuration(
            SafeXmlElement element
        )
        {
            return element.SafeSelectNodes(
                "descendant-or-self::node()[contains(@class,'audio-sentence') and @data-duration]"
            );
        }

        public static SafeXmlNode[] SelectAudioSentenceElementsWithRecordingMd5(
            SafeXmlElement element
        )
        {
            return element.SafeSelectNodes(
                "descendant-or-self::node()[@recordingmd5 and (contains(@class,'audio-sentence') or contains(@class,'bloom-highlightSegment'))]"
            );
        }

        public static bool HasAudioSentenceElementsWithoutId(SafeXmlElement element)
        {
            // It's unexpected for a book to have nodes with class audio-sentence and no id to link them to a file, but
            // if they do occur, it's better to ignore them than for other code to crash when looking for the ID.
            var nodes = element.SafeSelectNodes(
                "descendant-or-self::node()[contains(@class,'audio-sentence') and string-length(@id) = 0]"
            );
            return nodes?.Length >= 1;
        }

        public bool HasMotionPages()
        {
            var nodes = _dom.SafeSelectNodes("//*[@data-initialrect]");
            return nodes?.Length >= 1;
        }

        public bool HasQuizPages()
        {
            return HasQuizPageContent(_dom.DocumentElement);
        }

        public static bool HasQuizPageContent(SafeXmlElement element)
        {
            // Current style comprehension quiz pages
            if (
                element
                    .SafeSelectNodes(".//*[contains(@class, 'simple-comprehension-quiz')]")
                    ?.Length >= 1
            )
                return true;
            // Legacy style comprehension quiz pages
            return element.SafeSelectNodes(".//*[contains(@class, 'questions')]")?.Length >= 1;
        }

        // "Widgets" are HTML Activities that the user creates outside of Bloom, as distinct from our built-in activities.
        public bool HasWidgetPages()
        {
            var nodes = _dom.SafeSelectNodes("//*[@data-activity='iframe']");
            return nodes?.Length >= 1;
        }

        // "simple-dom-choice" are simple built-in activities where the prompt is a text
        // or an image, and the choices are a text or a image.
        public bool HasSimpleDomChoicePages()
        {
            var nodes = _dom.SafeSelectNodes("//*[@data-activity='simple-dom-choice']");
            return nodes?.Length >= 1;
        }

        public bool HasDragGamePages()
        {
            var nodes = _dom.SafeSelectNodes("//*[starts-with(@data-activity, 'drag-')]");
            return nodes?.Length >= 1;
        }

        // Can be either a user-supplied html widget or a built-in game page like quizzes, simple-choice, or drag-game pages
        public bool HasGamesOrWidgetsPages()
        {
            // I think the test for bloom-interactivePage is sufficient for all current game pages,
            // but for compatibility with legacy books (and in case I'm wrong) I'm keeping the other checks.
            // This test should be consistent with the isActivity method in bloom player's bloom-player-core code.
            return _dom.SelectSingleNode("//div[contains(@class, 'bloom-interactive-page')]")
                    != null
                || HasQuizPages()
                || HasWidgetPages();
        }

        public bool HasNonWidgetGamePages()
        {
            var nodes = _dom.SafeSelectNodes($"//{FeatureRegistry.kNonWidgetGamePageXPath}");
            return nodes?.Length >= 1;
        }

        public static bool IsGameOrWidgetPage(SafeXmlElement pageElement)
        {
            var classes = pageElement.GetAttribute("class");
            // I'd say it's impossible for this to be empty or null, but...
            Debug.Assert(!string.IsNullOrEmpty(classes), "How did we get a page with no classes!?");
            if (
                classes.Contains("bloom-interactive-page")
                || pageElement.HasAttribute("data-activity")
            )
                return true;

            return HasQuizPageContent(pageElement);
        }

        /// <summary>
        /// This is true if it has canvas elements of the type that require ComicalJs support.
        /// </summary>
        public bool HasComicalCanvasElements()
        {
            // This feature is entirely determined by the presence of an SVG image generated by the comical.js npm package.
            // The actual feature name stored in the meta.json file remains "comic" for backwards compatibility with
            // older versions of Bloom, the book record database, and Bloom Library.
            return _dom.SelectSingleNode(BookStorage.ComicalXpath) != null;
        }

        /// <summary>
        /// True if it has any canvas elements at all. (Text-only ones don't require a ComicalJs SVG, but they
        /// could still get misplaced by a migration to Default appearance.)
        /// </summary>
        public bool HasCanvasElements()
        {
            return _dom.SelectSingleNode("//div[contains(@class, '" + kCanvasElementClass + "')]")
                != null;
        }

        public bool HasLegacyCanvasElements()
        {
            return _dom.SelectSingleNode("//div[contains(@class, 'bloom-textOverPicture')]")
                != null;
        }

        public bool HasImageDescriptions =>
            _dom.SafeSelectNodes("//div[contains(@class, 'bloom-imageDescription')]")
                .Cast<SafeXmlElement>()
                // This is needed because it's possible to get elements with the class just by taking a look
                // at the tool, without ever actually creating an image description.
                .Any(x => !string.IsNullOrWhiteSpace(x.InnerText));

        public SafeXmlNode[] SelectVideoSources()
        {
            return RawDom.SafeSelectNodes(
                "//div[contains(@class, 'bloom-videoContainer')]//source"
            );
        }

        public static IEnumerable<SafeXmlElement> GetWidgetIframes(SafeXmlElement element)
        {
            return element
                .SafeSelectNodes(".//div[contains(@class, 'bloom-widgetContainer')]//iframe")
                .Cast<SafeXmlElement>();
        }

        /// <summary>
        /// Determines which languages contain at least one meaningful image description
        /// Image descriptions in XMatter don't count
        /// </summary>
        /// <returns>Returns a distinct list of the language codes that do</returns>
        public IEnumerable<string> GetLangCodesWithImageDescription()
        {
            var pageElements = GetContentPageElements();

            // Search the bloom-page for which elements are the language divs (under image descriptions),
            // then flattern the list of lists into a single list.
            var langDivs = pageElements
                .SelectMany(page =>
                    page.SafeSelectNodes(
                            ".//*[contains(@class, 'bloom-imageDescription')]/div[@lang]"
                        )
                        .Cast<SafeXmlElement>()
                )
                .ToList();

            var langCodes = langDivs
                .Where(node => !String.IsNullOrWhiteSpace(node.InnerText)) // Note that it is common for InnerText to contain whitespace like "\r\n"
                .Select(node => node.GetAttribute("lang"))
                .Where(IsLanguageValid)
                .Distinct();

            return langCodes;
        }

        /// <summary>
        /// Finds the lanaguage code which is closest to the startElement
        /// The search begins at (and includes) the startElement and continues up through its ancestors
        /// </summary>
        /// <param name="startElement">The element to start at</param>
        /// <returns>The first lang code found on a "lang" attribute, or "" if none found.</returns>
        internal static string GetClosestLangCode(SafeXmlElement startElement)
        {
            var currentElement = startElement;
            while (currentElement != null)
            {
                if (currentElement.HasAttribute("lang"))
                {
                    return currentElement.GetAttribute("lang");
                }

                currentElement = currentElement.ParentNode as SafeXmlElement;
            }

            return "";
        }

        public static bool IsImgOrSomethingWithBackgroundImage(SafeXmlElement element)
        {
            return element
                    .SafeSelectNodes("self::img | self::*[contains(@style,'background-image')]")
                    .Length == 1;
        }

        public static SafeXmlElement GetOrCreateDataDiv(SafeXmlNode dom)
        {
            var dataDiv = dom.SelectSingleNode("//div[@id='bloomDataDiv']") as SafeXmlElement;
            if (dataDiv == null)
            {
                var doc = dom as SafeXmlDocument;
                if (doc == null)
                    doc = dom.OwnerDocument;
                dataDiv = doc.CreateElement("div");
                dataDiv.SetAttribute("id", "bloomDataDiv");
                dom.SelectSingleNode("//body").InsertAfter(dataDiv, null);
            }
            return dataDiv;
        }

        /// <summary>
        /// Add to targetBookDom a reference to any stylesheet that sourceBookDom
        /// refers to and which it does not already refer to. Return true if anything
        /// was added.
        /// </summary>
        /// <returns></returns>
        public static bool AddStylesheetFromAnotherBook(
            HtmlDom sourceBookDom,
            HtmlDom targetBookDom
        )
        {
            //This was refactored from book, where there was these notes:
            //     NB: at this point this code can't handle the "userModifiedStyles" from children, it'll ignore them (they would conflict with each other)
            //     NB: at this point custom styles (e.g. larger/smaller font rules) from children will be lost.
            return targetBookDom.EnsureStylesheetLinks(
                sourceBookDom.GetTemplateStyleSheets().ToArray()
            );
        }

        public static string ConvertHtmlBreaksToNewLines(string html)
        {
            // newlines had no meaning in html-land, may well have been introduced for readability of the xml/html
            html = html.Replace("\r", "").Replace("\n", ""); // works for \n (linux) and \r\n (windows)

            //now we can move from the html br to newlines for non-html use
            return html.Replace("<br/>", Environment.NewLine)
                .Replace("<br />", Environment.NewLine)
                .Replace("<br>", Environment.NewLine);
        }

        public IEnumerable<SafeXmlElement> GetContentPageElements()
        {
            return _dom.SafeSelectNodes(
                    "/html/body/div[contains(@class,'bloom-page') and not(contains(@class,'bloom-frontMatter')) and not(contains(@class,'bloom-backMatter'))]"
                )
                .OfType<SafeXmlElement>();
        }

        public IEnumerable<SafeXmlElement> GetPageElements()
        {
            return _dom.SafeSelectNodes("/html/body/div[contains(@class,'bloom-page')]")
                .Cast<SafeXmlElement>();
        }

        /// <summary>
        /// Can switch a page from being a template page or back to a normal page.
        /// </summary>
        /// <param name="areTemplatePages"></param>
        public void MarkPagesWithTemplateStatus(bool areTemplatePages)
        {
            foreach (var page in GetContentPageElements())
            {
                MakePageWithTemplateStatus(areTemplatePages, page);
            }
        }

        /// <summary>
        /// Can switch a page from being a template page or back to a normal page.
        /// </summary>
        public static void MakePageWithTemplateStatus(bool isTemplatePage, SafeXmlElement page)
        {
            page.SetAttribute("data-page", isTemplatePage ? "extra" : "");
            if (!isTemplatePage)
                return;
            if (page.SelectSingleNode("div[contains(@class,'pageLabel')]") is SafeXmlElement label)
            {
                // Assume that they are going to change the name. Note as of 3.9 at least, we don't have a way of localizing these.
                label.RemoveAttribute("data-i18n");
            }
        }

        /// <summary>
        /// Reads the Generator meta tag.
        /// </summary>
        /// <returns> the version if it can find it, else version 0.0</returns>
        public Version GetGeneratorVersion()
        {
            var generator = GetMetaValue("Generator", "");
            var match = Regex.Match(generator, "[0-9]+(\\.[0-9]+)+");
            if (match.Success)
                return new Version(match.Captures[0].Value);
            return new Version(0, 0);
        }

        /// <summary>
        /// Figure out what page number would be shown on the page
        /// </summary>
        public int GetPageNumberOfPage(SafeXmlElement pageDiv)
        {
            return GetPageNumberOfPage(
                pageDiv,
                RawDom.SafeSelectElements("html/body/div[contains(@class,'bloom-page')]")
            );
        }

        private static int GetPageNumberOfPage(
            SafeXmlElement pageDiv,
            IEnumerable<SafeXmlElement> allPages
        )
        {
            var pageNumber = 0;
            foreach (SafeXmlElement p in allPages)
            {
                if (p.HasClass("numberedPage") || p.HasClass("countPageButDoNotShowNumber"))
                {
                    ++pageNumber;
                }
                if (p.HasClass("bloom-startPageNumbering"))
                {
                    pageNumber = 1;
                }
                if (p == pageDiv)
                    return pageNumber;
            }
            return -1;
        }

        public SafeXmlElement FindPageById(string pageId)
        {
            return (SafeXmlElement)RawDom.SelectSingleNode("//body/div[@id='" + pageId + "']");
        }

        /// <summary>
        /// Updates the side-right and side-left classes of every page div in the supplied dom.
        /// These will only be correct if the dom is the full book; from a dom made of one page,
        /// we cannot determine if it is left or right, nor what page.
        /// </summary>
        public void UpdatePageNumberAndSideClassOfPages(
            string charactersForDigits,
            bool languageIsRightToLeft
        )
        {
            var pageDivs = GetPageElements();
            UpdatePageNumberAndSideClassOfPages(
                charactersForDigits,
                languageIsRightToLeft,
                pageDivs
            );
        }

        public static void UpdatePageNumberAndSideClassOfPages(
            string charactersForDigits,
            bool languageIsRightToLeft,
            IEnumerable<SafeXmlElement> pageDivs
        )
        {
            var i = 0;
            foreach (var pageDiv in pageDivs)
            {
                UpdateSideClass(pageDiv, i, languageIsRightToLeft);
                // enhance: we could optimize this since we are doing them all in sequence...
                // we'd have to call this until we get a non-empty page number, but perhaps
                // we could keep going through the back cover so long as the stylesheet
                // ignores the numbers on those so no one will see them?
                var number = GetPageNumberOfPage(pageDiv, pageDivs);
                // Don't set data-page-number for xmatter (or other unnumbered) pages.  See https://issues.bloomlibrary.org/youtrack/issue/BL-7303.
                var numberInScript =
                    (number > 0 && pageDiv.HasClass("numberedPage"))
                        ? GetNumberStringRepresentation(number, charactersForDigits)
                        : "";
                pageDiv.SetAttribute("data-page-number", numberInScript);
                i++;
            }
        }

        /// <summary>
        /// Simplified from https://stackoverflow.com/a/35099462/723299
        /// If there are number systems that can't be represented by just exchanging digits, this won't work for them.
        /// </summary>
        private static string GetNumberStringRepresentation(
            int postiveInteger,
            string charactersForDigits
        )
        {
            if (String.IsNullOrEmpty(charactersForDigits))
                return postiveInteger.ToString(CultureInfo.InvariantCulture);

            // normal charactersForDigits.length gives 20 for chakma's 10 characters... I gather because it is converted to utf 16  and then
            // those bytes are counted? Here's all the info:
            // "In short, the length of a string is actually a ridiculously complex question and calculating it can take a lot of CPU time as well as data tables."
            // https://stackoverflow.com/questions/26975736/why-is-the-length-of-this-string-longer-than-the-number-of-characters-in-it
            var infoOnDigitsCharacters = new StringInfo(charactersForDigits);
            Debug.Assert(infoOnDigitsCharacters.LengthInTextElements == 10);

            return String.Join(
                "",
                postiveInteger
                    .ToString(CultureInfo.InvariantCulture)
                    .Select(x =>
                    {
                        if ("1234567890".Contains(x.ToString()))
                            return infoOnDigitsCharacters.SubstringByTextElements(x - '0', 1);
                        else
                            return x.ToString();
                    })
            );
        }

        private static void UpdateSideClass(
            SafeXmlElement pageDiv,
            int indexOfPageZeroBased,
            bool languageIsRightToLeft
        )
        {
            RemoveClassesBeginningWith(pageDiv, "side-");
            var rightSideRemainder = languageIsRightToLeft ? 1 : 0;
            pageDiv.AddClass(
                indexOfPageZeroBased % 2 == rightSideRemainder ? "side-right" : "side-left"
            );
        }

        /// <summary>
        /// Sets an attribute that css can use, kind of like media queries; those we can't actually control or set
        /// to things like "bloomreader", so we basically do our own on the body element. Envisionsed choices include
        /// print, bloomReader, epub, video.
        /// </summary>
        /// <param name="media"></param>
        public void SetMedia(string media)
        {
            Body.SetAttribute("data-media", media);
        }

        /// <summary>
        /// Set the alt of every picture in the book from its description (see
        /// SetImageAltAttrFromDescription).
        /// </summary>
        public void SetImageAltAttrsFromDescriptions(string descriptionLang)
        {
            SetImageAltAttrsFromDescriptions(RawDom.DocumentElement, descriptionLang);
        }

        /// <summary>
        /// Set the alt of every picture inside `root`, and of no other, from its description (see
        /// SetImageAltAttrFromDescription). A page's save passes just that page, and writes just
        /// that page when nothing book-wide changed, so a change to a picture elsewhere would stay
        /// in memory and never reach disk.
        /// </summary>
        public static void SetImageAltAttrsFromDescriptions(
            SafeXmlElement root,
            string descriptionLang
        )
        {
            // ".//", not "//": "//img" would search the whole document that root belongs to.
            foreach (SafeXmlElement img in root.SafeSelectNodes(".//img"))
            {
                SetImageAltAttrFromDescription(img, descriptionLang);
            }
        }

        public static string GetNumberOrLabelOfPageWhereElementLives(
            SafeXmlElement childElement,
            IEnumerable<string> langs = null
        )
        {
            var pageElement =
                childElement.SelectSingleNode(
                    "ancestor-or-self::div[contains(@class,'bloom-page')]"
                ) as SafeXmlElement;
            if (pageElement == null)
            {
#if DEBUG
                throw new ApplicationException("Don't feed non-page images to this method!");
#else
                return "unknown";
#endif
            }
            // optional because unit tests might be missing data-page-number
            var pageNumber = pageElement.GetOptionalStringAttribute("data-page-number", "unknown");
            if (
                // front matter won't have a pageNumber
                String.IsNullOrWhiteSpace(pageNumber)
                // back matter pages actually have page numbers (maybe that's an oversight in some other code?)
                // but it's clearer to just call them by name.
                || HtmlDom.IsBackMatterPage(pageElement)
            )
            {
                var labelNode = pageElement.SelectSingleNode("./div[@class='pageLabel']");
                return LocalizePageLabel(labelNode?.InnerText.Trim(), langs);
            }
            return pageNumber;
        }

        private static string LocalizePageLabel(string label, IEnumerable<string> langs)
        {
            if (langs == null || String.IsNullOrEmpty(label))
                return label;
            var id = "TemplateBooks.PageLabel." + label;
            return LocalizationManager.GetString(id, label, "", langs, out _);
        }

        public static bool IsBackMatterPage(SafeXmlElement pageElement)
        {
            return pageElement.HasClass("bloom-backMatter");
        }

        // Here, we specifically mean a page with the calendar layout,
        // not any page in a calendar book.
        // For the more general test of being in a calendar book, use Book.IsCalendar().
        public static bool IsCalendarPage(SafeXmlElement pageElement)
        {
            return pageElement.HasClass("calendarMonthBottom");
        }

        // See XMatterHelper.InjectFlyleafIfNeeded().
        public static bool IsFlyleafPage(SafeXmlElement pageElement)
        {
            return pageElement.HasClass("bloom-flyleaf");
        }

        public static bool IsBackgroundImage(SafeXmlElement img)
        {
            // Generally a background image has a parent bloom-imageContainer, and the parent of that is
            // a bloom-canvas-element that also has bloom-backgroundImage. However, a page that has not
            // been migrated to the background-canvas-element approach, or one in the process of being
            // published that has been converted back, may be a direct child of the bloom-canvas-element.
            return (img.ParentElement?.ParentElement?.HasClass(kBackgroundImageClass) ?? false)
                || img.ParentElement.HasClass(kBloomCanvasClass);
        }

        // Make the image's alt attr match the image description for the specified language, if it is the
        // background image for its bloom-canvas.
        // If we don't have an image description, or if this is some other image in another canvas element,
        // make the alt attr exactly an empty string (except branding images may be allowed to have custom alt text).
        private static void SetImageAltAttrFromDescription(
            SafeXmlElement img,
            string descriptionLang
        )
        {
            var bloomCanvas = img.ParentWithClass(kBloomCanvasClass);
            // checking that bloomCanvas is not null is a formality, but we only want an image to get an alt
            // from the image description if it is the main background image of the bloom-canvas.
            if (bloomCanvas != null && IsBackgroundImage(img))
            {
                var description = bloomCanvas.ChildNodes.FirstOrDefault(n =>
                    n is SafeXmlElement && ((SafeXmlElement)n).HasClass("bloom-imageDescription")
                );
                if (description != null)
                {
                    foreach (var node in description.ChildNodes)
                    {
                        var editable = node as SafeXmlElement;
                        if (editable == null)
                            continue;
                        if (!editable.HasClass("bloom-editable"))
                            continue;
                        if (editable.GetAttribute("lang") != descriptionLang)
                            continue;
                        // We found the relevant description. (Even if it's empty, we won't find a better one,
                        // so stop here anyway.)
                        // Enhance: we may want to do something about over-long descriptions. Epub accessibility
                        // guidelines recommend alt should not be more than about 200 characters. There is
                        // a mechanism in WCAG 2.0 for providing a 'long description' by means of a link in
                        // a longdesc attr (does anything implement this?) or a separate link element whose 'alt'
                        // indicates that it is a link to a long description. Not sure how that could work in an
                        // epub, either.
                        img.SetAttribute("alt", editable.InnerText.Trim());
                        return;
                    }
                }
            }

            if (!EpubMaker.IsBranding(img) || IsPlaceholderImageAltText(img))
            {
                // Images in accessible epubs should have explicit empty alt attr if no useful description
                img.SetAttribute("alt", "");
            }
        }

        /// <summary>
        /// Check if the alt text looks like Bloom Editor placeholder alt text (which we don't want in the published version)
        /// Looks like: "The image, {0}, is missing or was loading too slowly"
        /// </summary>
        /// <param name="altText"></param>
        /// <returns>True if it appears to be some sort of placeholder alt text, false otherwise</returns>
        public static bool IsPlaceholderImageAltText(SafeXmlElement imageElement)
        {
            // Note: It's (currently) better for this to be more aggressive about returning true, based on how the callers use it.
            //       False positives don't really hurt, but false negatives are not ideal.

            string altText = imageElement.GetAttribute("alt");
            if (String.IsNullOrEmpty(altText))
            {
                return true;
            }

            // Check some partial match on English strings
            if (altText.Contains(" is missing or was loading too slowly")) // Text from bloomImages.ts::SetAlternateTextOnImages(), need to update both
            {
                return true;
            }

            // Check for an exact match on localized string.
            string localizedFormatString = LocalizationManager.GetString(
                "EditTab.Image.AltMsg",
                "This image, {0}, is missing or was loading too slowly."
            );
            string localizedString = String.Format(
                localizedFormatString,
                imageElement.GetAttribute("src")
            );

            if (altText.Equals(localizedString, StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            // Test for Partial match based on localized string
            int indexOfFormatReplacement = localizedFormatString.IndexOf(
                "{0}",
                StringComparison.Ordinal
            );
            if (indexOfFormatReplacement >= 0)
            {
                string localizedSubstring;
                // There is a replacement somewhere in the string (well, supposed to be, but can't guarantee...)
                // Split the string in half around the location of the replacement
                // Then pick the longer half so that we have more text to match
                if (indexOfFormatReplacement > localizedFormatString.Length / 2)
                {
                    localizedSubstring = localizedFormatString.Substring(
                        0,
                        indexOfFormatReplacement
                    );
                }
                else
                {
                    localizedSubstring = localizedFormatString.Substring(
                        indexOfFormatReplacement + "{0}".Length
                    );
                }

                return altText.Contains(localizedSubstring, StringComparison.OrdinalIgnoreCase);
            }

            return false;
        }

        /// <summary>
        /// Intended for Export to Word/Libre Office only. Sets an inline style to a given value, adding to what
        /// might already be there.
        /// </summary>
        public static void AppendInlineStyle(SafeXmlElement element, string styleToAppend)
        {
            if (String.IsNullOrWhiteSpace(styleToAppend))
                return;

            var existingStyle = element.GetAttribute("style")?.Trim() ?? String.Empty;
            var appendStyle = styleToAppend.Trim().TrimStart(';').TrimStart();
            if (appendStyle.Length == 0)
                return;

            if (existingStyle.Length == 0)
            {
                element.SetAttribute("style", appendStyle);
                return;
            }

            if (!existingStyle.EndsWith(";", StringComparison.Ordinal))
                existingStyle += ";";

            element.SetAttribute("style", existingStyle + " " + appendStyle);
        }

        /// <summary>
        /// If the element has an attribute 'style' with a declaration for the specified subfield,
        /// remove that declaration from the style attribute. For example, if subfieldName is "display"
        /// and style is "display: none; color: red;", then the style attribute will be changed to "color: red;".
        /// If style is "display:block", then the style attribute will be removed entirely.
        /// </summary>
        /// <param name="element"></param>
        /// <param name="subfieldName"></param>
        public static void RemoveInlineStyleSubfield(SafeXmlElement element, string subfieldName)
        {
            if (element == null || String.IsNullOrWhiteSpace(subfieldName))
                return;

            var existingStyle = element.GetAttribute("style");
            if (String.IsNullOrWhiteSpace(existingStyle))
                return;

            var filteredStyleDeclarations = existingStyle
                .Split(';')
                .Select(part => part.Trim())
                .Where(part => !String.IsNullOrWhiteSpace(part))
                .Where(part =>
                {
                    var colonIndex = part.IndexOf(':');
                    if (colonIndex < 0)
                        return true;
                    var propertyName = part.Substring(0, colonIndex).Trim();
                    return !propertyName.Equals(subfieldName, StringComparison.OrdinalIgnoreCase);
                })
                .ToList();

            if (filteredStyleDeclarations.Any())
            {
                element.SetAttribute("style", String.Join("; ", filteredStyleDeclarations));
            }
            else if (element.HasAttribute("style"))
            {
                element.RemoveAttribute("style");
            }
        }

        /// <summary>
        /// Reorder any div elements that need to be reordered for proper use in publications.
        /// The different-language children of a translation group are ordered in Bloom's displays by flex-box CSS
        /// that puts the div with class bloom-content1 before the one with bloom-content2 etc.  Since we don't
        /// (and can't) rely on flex-box in epubs, we need to actually put the elements in the right order.
        /// In addition, the published audio playback on all platforms currently relies on the html being in the correct order.
        /// </summary>
        /// <remarks>
        /// See https://silbloom.myjetbrains.com/youtrack/issue/BL-6299
        /// and
        /// https://issues.bloomlibrary.org/youtrack/issue/BL-7300
        /// </remarks>
        public void FixDivOrdering()
        {
            FixDivOrdering(
                RawDom
                    .DocumentElement.SafeSelectNodes("//div[contains(@class, 'translationGroup')]")
                    .Cast<SafeXmlElement>()
            );
        }

        private static void FixDivOrdering(IEnumerable<SafeXmlElement> nodeList)
        {
            foreach (var multilingualDiv in nodeList)
            {
                var divs = multilingualDiv
                    .SafeSelectNodes("./div[contains(@class, 'bloom-content')]")
                    .Cast<SafeXmlElement>()
                    .ToList();
                divs.Sort(CompareMultilingualDivs);
                for (var i = divs.Count - 1; i >= 1; --i)
                    multilingualDiv.InsertBefore(divs[i - 1], divs[i]);
            }
        }

        private static int CompareMultilingualDivs(SafeXmlElement x, SafeXmlElement y)
        {
            string xKey = ExtractKeyForMultilingualDivs(x);
            string yKey = ExtractKeyForMultilingualDivs(y);
            return String.Compare(xKey, yKey, StringComparison.Ordinal);
        }

        private static string ExtractKeyForMultilingualDivs(SafeXmlElement x)
        {
            // bloom-content[23] do not seem to be reliable.  "1", "National1", and "National2" sort correctly.
            // But I think we do want the newer markup to be reliable, so I'm leaving this line commented out.
            //var xClass = x.GetAttribute("class").Replace("bloom-contentNational", "");
            var xClass = x.GetAttribute("class");
            var idx = xClass.IndexOf("bloom-content", StringComparison.Ordinal);
            Debug.Assert(idx >= 0);
            return xClass.Substring(idx);
        }

        /// <summary>
        /// Returns true if the node is part of something that would cause it to be copied to the bloomDataDiv.
        /// Such nodes are allowed to contain duplicate audio ids, because for one thing they are duplicated in the
        /// bloomDataDiv itself, and for another, they may (like title on the cover and title page) be deliberately
        /// duplicated in actual pages.
        /// </summary>
        public static bool DoesNodeGetCopiedToDataDiv(SafeXmlNode node)
        {
            bool isMatch = DoesSelfOrAncestorMatchCondition(
                node,
                n =>
                {
                    if (n.AttributeNames?.Length == 0)
                    {
                        return false;
                    }
                    else if (n.GetOptionalStringAttribute("data-book", null) != null)
                    {
                        return true;
                    }
                    else if (n.GetOptionalStringAttribute("data-collection", null) != null)
                    {
                        return true;
                    }
                    else if (n is SafeXmlElement element && element.HasClass("bloom-customLayout"))
                    {
                        // Custom-layout page content can intentionally duplicate ids that also
                        // appear in separately persisted data-book/data-derived entries.
                        return true;
                    }

                    return false;
                }
            );

            return isMatch;
        }

        public static bool DoesSelfOrAncestorMatchCondition(
            SafeXmlNode node,
            Func<SafeXmlNode, bool> matcher
        )
        {
            if (node == null)
            {
                return false;
            }

            var ancestor = node;

            while (ancestor != null)
            {
                if (matcher(ancestor))
                {
                    return true;
                }

                ancestor = ancestor.ParentNode;
            }

            return false;
        }

        /// <summary>
        /// Returns the first node, starting from {startNode} and going up toward the earliest ancestor, that matchesthe condition (i.e. the provided {matcher} function returns true
        /// </summary>
        /// <param name="startNode">The SafeXmlNode to start the search from. The search is inclusive.</param>
        /// <param name="matcher">A function that, given a node in the tree, returns true if it matches the desired condition</param>
        /// <returns></returns>
        public static SafeXmlNode FindSelfOrAncestorMatchingCondition(
            SafeXmlNode startNode,
            Func<SafeXmlNode, bool> matcher
        )
        {
            if (startNode == null)
            {
                return null;
            }

            var ancestor = startNode;

            while (ancestor != null)
            {
                if (matcher(ancestor))
                {
                    return ancestor;
                }

                ancestor = ancestor.ParentNode;
            }

            return null;
        }

        public static void InsertFullBleedMarkup(SafeXmlElement body)
        {
            body.AddClass("bloom-fullBleed");
            foreach (
                var page in body.SafeSelectNodes("//div[contains(@class, 'bloom-page')]")
                    .Cast<SafeXmlElement>()
                    .ToArray()
            )
            {
                var mediaBoxDiv = page.OwnerDocument.CreateElement("div");
                (page.ParentNode as SafeXmlElement).ReplaceChild(mediaBoxDiv, page);
                mediaBoxDiv.AppendChild(page);
                // In an ideal world, the page size class would be on the body, and style rules for
                // the media box could simply use it. As it is, the page size class is on the page,
                // and to write style rules that use it, we need to copy it to the new container.
                var pageSizeClass = page.GetAttribute("class")
                    .Split(' ')
                    .First(x =>
                        x.EndsWith("Portrait", StringComparison.Ordinal)
                        || x.EndsWith("Landscape", StringComparison.Ordinal)
                    );
                mediaBoxDiv.SetAttribute("class", $"bloom-mediaBox {pageSizeClass}");
            }
        }

        /// <summary>
        /// Remove from the argument (presumed to be a translation group) any children not in the list
        /// of languages to keep.
        /// </summary>
        public static void RemoveOtherLanguages(SafeXmlElement group, List<string> languagesToKeep)
        {
            var deletableChildren = @group
                .ChildNodes.Where(x =>
                    x is SafeXmlElement e
                    && (e.GetAttribute("class") ?? "").Contains("bloom-editable")
                )
                .Cast<SafeXmlElement>()
                .ToList();

            RemoveOtherLanguages(deletableChildren, group, languagesToKeep);
        }

        /// <summary>
        /// Remove from the parent any of the listed children which are not in the list
        /// of languages to keep.
        /// </summary>
        public static void RemoveOtherLanguages(
            List<SafeXmlElement> deletableChildren,
            SafeXmlElement parent,
            List<string> languagesToKeep
        )
        {
            foreach (var element in deletableChildren)
            {
                var lang = element.GetAttribute("lang");
                if (lang == "z")
                    continue;
                if (!languagesToKeep.Contains(lang))
                    parent.RemoveChild(element);
            }
        }

        public static SafeXmlElement GetEditableChildInLang(SafeXmlElement parent, string lang)
        {
            return parent.ChildNodes.FirstOrDefault(x =>
                    x is SafeXmlElement e
                    && (lang == null || e.GetAttribute("lang") == lang)
                    && (e.GetAttribute("class") ?? "").Contains("bloom-editable")
                ) as SafeXmlElement;
        }

        // Note, this doesn't do XmlHtmlConverter.MakeXmlishTagsSafeForInterpretationAsHtml()
        // which would be needed if we were going to come back to xml at some point.
        public string getHtmlStringDisplayOnly()
        {
            var output = new StringBuilder();
            using (var writer = XmlWriter.Create(output, GetXmlWriterSettingsForHtml5()))
            {
                this.RawDom.WriteContentTo(writer);
                writer.Close();
            }

            return CleanupHtml5(output.ToString());
        }

        // xml output will produce things like <title /> or <div /> for empty elements, which are not valid HTML 5 and produce
        // weird results; for example, the browser interprets <title /> as the beginning of an element that is not terminated
        // until the end of the whole document. Thus, everything becomes part of the title. This then causes errors in our
        // thumbnail generation because gecko thinks the document has an empty  body (the real one is lost inside the title).
        // Also, embedded controls (like ReaderTools.htm) now pass through this xml-to-html conversion, and this file contains
        // several more kinds of empty element, some of which have attributes.
        // There are probably more elements than these which may not be empty. However we can't just use [^ ]* in place of title|div
        // because there are some elements that never have content like <br /> which should NOT be converted.
        // It seems safest to just list the ones that can occur empty in Bloom...if we can't find a more reliable way to convert to HTML5.
        private static readonly Regex s_regexEmptyElementNeedingEndTag = new Regex(
            "<(title|div|i|table|td|span|style|script|textarea|button) ([^<]*)/>",
            RegexOptions.Compiled
        );

        private static string CleanupHtml5(string xhtml)
        {
            xhtml = s_regexEmptyElementNeedingEndTag.Replace(xhtml, "<$1 $2></$1>");
            //now insert the non-xml-ish <!doctype html>
            return string.Format("<!DOCTYPE html>{0}{1}", Environment.NewLine, xhtml);
        }

        /// <summary>
        /// Return the settings that should be used for an XmlWriter to write a DOM as HTML5.
        /// (The writer results should then be passed through CleanupHtml5.)
        /// </summary>
        /// <returns></returns>
        private static XmlWriterSettings GetXmlWriterSettingsForHtml5()
        {
            XmlWriterSettings settings = new XmlWriterSettings();
            settings.Indent = true;
            settings.CheckCharacters = true;
            settings.OmitXmlDeclaration = true; //we're aiming at normal html5, here. Not xhtml.
            //CAN'T DO THIS: settings.OutputMethod = XmlOutputMethod.Html; // JohnT: someone please explain why not?
            return settings;
        }

        public IEnumerable<NameValue> GetBodyAttributesThatMayAffectDisplay()
        {
            //example: [(data-bookshelfurlkey, "kyrgyzstan2020-grade2")]
            return this.Body.AttributePairs.Where(a =>
                a.Name.StartsWith("data-", StringComparison.Ordinal)
            );
        }

        internal static void AddMissingAudioHighlightRules(SafeXmlElement userStylesNode)
        {
            var userStyleKeyDict = GetUserStyleKeyDict(userStylesNode);
            var rulesToCheck = new HashSet<string>();
            var updatedRule = false;
            foreach (var key in userStyleKeyDict.Keys)
            {
                if (key.EndsWith(" span.ui-audioCurrent", StringComparison.Ordinal))
                    rulesToCheck.Add(key);
            }
            foreach (var key in rulesToCheck)
            {
                var newKey = key + " > span.ui-enableHighlight";
                if (!userStyleKeyDict.Keys.Contains(newKey))
                {
                    // The value includes the key, so we can't just add a new key with the old value.
                    var value = userStyleKeyDict[key]
                        .Replace(
                            ".ui-audioCurrent {",
                            ".ui-audioCurrent > span.ui-enableHighlight {"
                        );
                    userStyleKeyDict.Add(newKey, value);
                    updatedRule = true;
                }
            }
            if (updatedRule)
            {
                // Update the DOM to reflect the changes.
                var rawCSS = GetCompleteFilteredUserStylesInnerText(userStyleKeyDict);
                userStylesNode.InnerXml = WrapUserStyleInCdata(rawCSS);
            }
        }

        public bool HasClassOnBody(string className)
        {
            return Body.HasClass(className);
        }

        public void SetClassOnBody(bool shouldHaveClass, string className)
        {
            if (Body == null)
                return;

            if (shouldHaveClass && !HasClassOnBody(className))
            {
                RawDom.AddClassToBody(className);
            }
            else if (!shouldHaveClass && HasClassOnBody(className))
            {
                RawDom.RemoveClassFromBody(className);
            }
        }

        /// <summary>
        /// Gather some data from an img node and its parents that we need to reconstruct a
        /// (possibly cropped) background image from attributes stored in the data div.
        /// </summary>
        public static List<Tuple<string, string>> GetDataForReconstructingBackgroundImgWrapper(
            SafeXmlElement node
        )
        {
            var result = new List<Tuple<string, string>>();
            // Don't save any of this data for an image in the custom margin box. We don't
            // need it for reconstructing that image, because it is saved with all its parents
            // in the data-div entry for the custom margin box. And we don't want to transfer
            // its layout settings to the standard one.
            if (IsInCustomLayoutPage(node))
                return result;
            var ce = node.ParentElement?.ParentElement;
            if (ce != null)
            {
                if (ce.HasClass(HtmlDom.kCanvasElementClass))
                {
                    result.Add(
                        Tuple.Create(kCanvasElementStyleTupleName, ce.GetAttribute("style"))
                    );
                }

                var bloomCanvas = ce.ParentElement;
                if (bloomCanvas != null && bloomCanvas.HasClass(HtmlDom.kBloomCanvasClass))
                {
                    result.Add(
                        Tuple.Create(
                            kCanvasImgSizeBasedOnTupleName,
                            bloomCanvas.GetAttribute("data-imgsizebasedon")
                        )
                    );
                    // The image container's share of its page, which the front end can only
                    // measure while the page is laid out in the editor. Without carrying it
                    // here, bringing a book's xmatter up to date would throw the cover's value
                    // away and the AI image editor could no longer say how big a cover image
                    // ought to be. It is optional: a book saved before this attribute existed
                    // has none, and reconstruction must still work for it.
                    var fractionOfPage = node.ParentElement?.GetAttribute(kFractionOfPageAttribute);
                    if (!string.IsNullOrEmpty(fractionOfPage))
                    {
                        result.Add(Tuple.Create(kContainerFractionOfPageTupleName, fractionOfPage));
                    }
                }
            }

            return result;
        }

        // The names under which the data-div keeps the things GetDataForReconstructingBackgroundImgWrapper
        // saves. Each says where the value lives in the structure being rebuilt, and none of
        // them is the name of the attribute it ends up as, because the data-div holds them all
        // as attributes of one element (the coverImage entry).
        public const string kCanvasImgSizeBasedOnTupleName = "data-canvas-imgsizebasedon";
        public const string kCanvasElementStyleTupleName = "data-canvas-element-style";
        public const string kContainerFractionOfPageTupleName = "data-container-fraction-of-page";

        /// <summary>
        /// Returns a list of the tuple names created by GetDataForReconstructingBackgroundImgWrapper
        /// and whose data is passed to ReconstructBackgroundImgWrapper
        /// </summary>
        public static string[] BackgroundImgTupleNames =>
            new string[]
            {
                kCanvasImgSizeBasedOnTupleName,
                kCanvasElementStyleTupleName,
                kContainerFractionOfPageTupleName,
            };

        /// <summary>
        /// Whether the values gathered under <see cref="BackgroundImgTupleNames"/> describe a
        /// background image whose wrapper we can rebuild. Only the first two are required: the
        /// third is extra information about the rebuilt container rather than part of the
        /// structure, and a book last saved by a Bloom that did not write it has none.
        /// </summary>
        public static bool HaveDataForReconstructingBackgroundImgWrapper(
            string[] backgroundImgValues
        )
        {
            return backgroundImgValues[0] != null && backgroundImgValues[1] != null;
        }

        /// <summary>
        /// Use the data saved by GetDataForReconstructingBackgroundImgWrapper to restore the background
        /// image structure and state. The input node may already have the required wrappers, which just
        /// need to be updated, or they may need to be constructed.
        /// </summary>
        public static void ReconstructBackgroundImgWrapper(
            SafeXmlElement node,
            // One value for each item in BackgroundImgTupleNames, in that order
            string[] backgroundImgValues
        )
        {
            // We don't need to do this to the cover image that is on a page with custom layout,
            // because its containers with the style on the bloom-canvas-element
            // and the data-imgsizebasedon of the bloom-canvas are saved as part of the content
            // of the custom margin box. (We won't find one in the data-div copy, because we rename
            // the data-book attribute there.)
            if (IsInCustomLayoutPage(node))
                return;
            // The situation we want to establish is that the image is inside an imageContainer
            // inside a canvasElement inside a bloomCanvas. That may not be true initially.
            var imageContainer = node.ParentElement;
            var canvasElement = imageContainer?.ParentElement;
            var bloomCanvas = canvasElement?.ParentElement;
            if (imageContainer.HasClass(HtmlDom.kBloomCanvasClass))
            {
                // Often, the image starts out directly inside a bloomCanvas and we have to create the two
                // intermediate levels. (We have retained the simpler structure in our various xmatter templates,
                // because when we don't have this extra data saved, we can do a better job of positioning
                // the image when we let the TS code convert it to the new structure. So that's what we'll
                // find if we are copying data from the data-div to an updated xmatter element.)
                bloomCanvas = imageContainer;
                imageContainer = node.OwnerDocument.CreateElement("div");
                imageContainer.SetAttribute("class", HtmlDom.kImageContainerClass);
                canvasElement = node.OwnerDocument.CreateElement("div");
                // Currently this only works for images that are, in fact, background canvas images. If we use this for
                // something that is not it will need adjusting.
                canvasElement.SetAttribute(
                    "class",
                    HtmlDom.kCanvasElementClass + " " + HtmlDom.kBackgroundImageClass
                );
                canvasElement.AppendChild(imageContainer);
                bloomCanvas.InsertAfter(canvasElement, node); // before we move node!
                imageContainer.AppendChild(node); // move it
            }
            else if (
                bloomCanvas == null
                || !bloomCanvas.HasClass(HtmlDom.kBloomCanvasClass)
                || !canvasElement.HasClass(HtmlDom.kCanvasElementClass)
                || !imageContainer.HasClass(HtmlDom.kImageContainerClass)
            )
            {
                // If it's not an xmatter situation, we expect to already have the correct structure.
                // If that's not true, we don't have either of the situations we can handle. Safest to do
                // nothing.
                return;
            }
            // Either pre-existing or just created, we have the expected structure.
            bloomCanvas.AddClass("bloom-has-canvas-element"); // probably only necessary if we added the canvas element
            bloomCanvas.SetAttribute("data-imgsizebasedon", backgroundImgValues[0]);
            canvasElement.SetAttribute("style", backgroundImgValues[1]);
            // Optional; see HaveDataForReconstructingBackgroundImgWrapper. Note that a legacy
            // cover whose image is a plain img in a bloom-canvas, with no canvas element, saves
            // none of this data and so loses the attribute when its xmatter is brought up to
            // date. The per-page pass writes it again, because it re-saves the cover like every
            // other page, so a book that has been through that pass (which launching the AI image
            // editor arranges, BL-16852) has it. Until then the AI image editor simply offers that
            // slot no automatic size.
            if (!string.IsNullOrEmpty(backgroundImgValues[2]))
                imageContainer.SetAttribute(kFractionOfPageAttribute, backgroundImgValues[2]);
        }

        public static bool IsInCustomLayoutPage(SafeXmlElement node)
        {
            return node.ParentWithClass("bloom-customLayout") != null;
        }
    }
}
