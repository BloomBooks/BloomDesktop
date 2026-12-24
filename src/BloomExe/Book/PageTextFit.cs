using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;

namespace Bloom.Book
{
    /// <summary>
    /// A page named the way a person or a program outside Bloom can find it: by the number or name it
    /// goes by, its position in the book, and its id in the HTML.
    /// </summary>
    public class PageIdentity
    {
        /// <summary>The number printed on the page or, for a page without one, what kind of front or
        /// back matter page it is (e.g. "frontCover"), or "" if it is neither.</summary>
        [JsonProperty("name")]
        public string Name;

        /// <summary>1 for the first page of the book, counting every page.</summary>
        [JsonProperty("position")]
        public int Position;

        [JsonProperty("pageId")]
        public string PageId;

        /// <summary>
        /// Identify <paramref name="page"/>, which is the <paramref name="position"/>th page of its
        /// book (counting from 1).
        /// </summary>
        public static PageIdentity Of(IPage page, int position)
        {
            var div = page.GetDivNodeForThisPage();
            var name = div.GetAttribute("data-page-number");
            if (string.IsNullOrEmpty(name))
                name = div.GetAttribute("data-xmatter-page");
            return new PageIdentity
            {
                Name = name ?? "",
                Position = position,
                PageId = page.Id,
            };
        }

        public override string ToString() =>
            string.IsNullOrEmpty(Name) ? $"(number {Position} in the file)" : Name;
    }

    /// <summary>
    /// One text box whose text does not fit.
    /// </summary>
    public class OverflowingBox
    {
        [JsonProperty("lang")]
        public string Lang;

        /// <summary>The start of the text, to recognize the box by.</summary>
        [JsonProperty("textStart")]
        public string TextStart;

        /// <summary>True if the box itself runs past what contains it (a pane or the margin), rather
        /// than its text running past the box.</summary>
        [JsonProperty("boxRunsPastItsContainer")]
        public bool BoxRunsPastItsContainer;
    }

    /// <summary>
    /// Whether the text on one page fits, according to the same marks that the Edit tab shows.
    /// </summary>
    public class PageTextFit
    {
        [JsonProperty("page")]
        public PageIdentity Page;

        /// <summary>The boxes whose text does not fit; empty if everything fits.</summary>
        [JsonProperty("boxes")]
        public List<OverflowingBox> Boxes = new List<OverflowingBox>();

        /// <summary>True if this page's layout lets the reader scroll the text (as phone layouts do),
        /// so that none of it is lost.</summary>
        [JsonProperty("readerCanScroll")]
        public bool ReaderCanScroll;

        /// <summary>Why we can't say whether the text fits, or null if we can.</summary>
        [JsonProperty("notCheckedBecause", NullValueHandling = NullValueHandling.Ignore)]
        public string NotCheckedBecause;

        /// <summary>Whether there is anything here to tell somebody about.</summary>
        [JsonIgnore]
        public bool IsWorthReporting => Boxes.Count > 0 || NotCheckedBecause != null;

        // Has the page's own code check every text box, just as it does in the Edit tab, and returns
        // what it marked. The marks go on the live page, so this must run after the page's content has
        // been captured. An empty box can be marked too, when its pane is lower than a line of text; we
        // leave that out, since no words are lost.
        // checkOverflowAfterMove is private in CanvasElementManager.ts. It is the one thing that the
        // page's bundle exposes that checks every box in an element together and immediately (a check of
        // the page as it loads waits a second). A real version of this belongs in
        // captureContentForExternalProcessing in bloomEditing.ts.
        internal const string kScript =
            @"(() => { try {
    const page = document.querySelector('.bloom-page');
    const boxes = Array.from(page.querySelectorAll('.bloom-editable.bloom-visibility-code-on'));
    if (boxes.length > 30) return JSON.stringify({ notCheckedBecause:
        'Bloom does not check pages with more than 30 text boxes' });
    window.editablePageBundle.getTheOneCanvasElementManager().checkOverflowAfterMove(page);
    return JSON.stringify({
        readerCanScroll: !page.classList.contains('pageOverflows'),
        boxes: boxes
            .filter((b) => b.matches('.overflow, .thisOverflowingParent') && b.textContent.trim())
            .map((b) => ({
                lang: b.getAttribute('lang'),
                textStart: b.textContent.replace(/\s+/g, ' ').trim().substring(0, 60),
                boxRunsPastItsContainer: b.classList.contains('thisOverflowingParent'),
            })),
    });
} catch (e) { return JSON.stringify({ notCheckedBecause: 'the check failed: ' + (e && e.message) }); } })()";

        /// <summary>
        /// Make sense of what <see cref="kScript"/> returned for <paramref name="page"/>.
        /// </summary>
        internal static PageTextFit FromScriptResult(PageIdentity page, string json)
        {
            var result = string.IsNullOrEmpty(json)
                ? new PageTextFit { NotCheckedBecause = "the page did not answer" }
                : JsonConvert.DeserializeObject<PageTextFit>(json);
            result.Page = page;
            // A page where everything fits has no overflow mark either, but "can scroll" says nothing
            // useful about it.
            if (result.Boxes.Count == 0)
                result.ReaderCanScroll = false;
            return result;
        }

        /// <summary>
        /// The pages where some text is cut off or runs into something else.
        /// </summary>
        internal static List<PageTextFit> WhereTextDoesNotFit(IEnumerable<PageTextFit> pages) =>
            pages.Where(p => p.Boxes.Count > 0).ToList();

        /// <summary>
        /// The pages that Bloom could not check.
        /// </summary>
        internal static List<PageTextFit> NotChecked(IEnumerable<PageTextFit> pages) =>
            pages.Where(p => p.NotCheckedBecause != null).ToList();
    }

    /// <summary>
    /// Thrown when BookProcessor could not process one of a book's pages. It says which.
    /// </summary>
    public class PageProcessingException : ApplicationException
    {
        public PageIdentity Page { get; }

        /// <summary>
        /// Wrap whatever went wrong on <paramref name="page"/>.
        /// </summary>
        public PageProcessingException(PageIdentity page, Exception cause)
            : base(cause.Message, cause)
        {
            Page = page;
        }
    }
}
