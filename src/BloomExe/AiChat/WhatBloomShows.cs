using Bloom.Book;
using Bloom.Edit;
using Bloom.Workspace;

namespace Bloom.AiChat
{
    /// <summary>
    /// What the person has in front of them in Bloom, which is what "this page" and "this book" mean
    /// when they talk to an AI. common/instanceInfo gives it to any program that asks.
    /// </summary>
    public class WhatBloomShows
    {
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly BookSelection _bookSelection;
        private readonly PageSelection _pageSelection;

        /// <summary>
        /// The one for the collection that is open, for the application-level common/instanceInfo.
        /// Null when none is open.
        /// </summary>
        public static WhatBloomShows Current { get; set; }

        /// <summary>
        /// The Publish tab's tool that the person chose, as the front end names it ("pdf", "web",
        /// "bloompub", "apps", "epub", "video"), or null if they have not chosen one since they came
        /// to that tab.
        /// </summary>
        public static string PublishToolLastChosen { get; set; }

        public WhatBloomShows(
            WorkspaceTabSelection tabSelection,
            BookSelection bookSelection,
            PageSelection pageSelection
        )
        {
            _tabSelection = tabSelection;
            _bookSelection = bookSelection;
            _pageSelection = pageSelection;
        }

        /// <summary>
        /// The id of the page that is open in the Edit tab, or null if that tab is not showing.
        /// </summary>
        public string PageId =>
            _tabSelection.ActiveTab == WorkspaceTab.edit
                ? _pageSelection.CurrentSelection?.Id
                : null;

        /// <summary>
        /// The tool that the Publish tab is showing, or null if that tab is not showing.
        /// </summary>
        public string PublishTool =>
            _tabSelection.ActiveTab == WorkspaceTab.publish ? PublishToolLastChosen : null;

        /// <summary>
        /// A line for an AI, to go with something that the person said. Call it on the UI thread,
        /// since it reads the book.
        /// </summary>
        public string DescribeForAi()
        {
            var book = _bookSelection.CurrentSelection;
            var description = $"[In Bloom now: {_tabSelection.ActiveTab} tab";
            if (PublishTool != null)
                description += $", {PublishTool} tool";
            if (book != null)
                description += $"; selected book {book.FolderPath}";
            if (book != null && PageId != null)
                description += $"; open page {DescribePage(book, PageId)}";
            return description + "]";
        }

        /// <summary>A page's printed number, or its name if it has no number, and its id.</summary>
        private static string DescribePage(Book.Book book, string pageId)
        {
            var pageNumber = 0;
            foreach (var page in book.GetPages())
            {
                var name = page.GetCaptionOrPageNumber(ref pageNumber, out _);
                if (page.Id == pageId)
                    return $"\"{name}\", id {pageId}";
            }
            return "id " + pageId;
        }
    }
}
