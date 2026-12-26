using Bloom.Book;
using Bloom.Edit;
using Bloom.Workspace;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// What the person has in front of them in Bloom, which is what "this page" and "this book" mean when they talk
    /// to an AI. common/instanceInfo gives it to any program that asks.
    /// </summary>
    public class WhatUserSees
    {
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly PageSelection _pageSelection;
        private readonly BookSelection _bookSelection;

        /// <summary>
        /// The one for the collection that is open, for the application-level common/instanceInfo.
        /// Null when none is open.
        /// </summary>
        public static WhatUserSees Current { get; set; }

        public WhatUserSees(
            WorkspaceTabSelection tabSelection,
            PageSelection pageSelection,
            BookSelection bookSelection
        )
        {
            _tabSelection = tabSelection;
            _pageSelection = pageSelection;
            _bookSelection = bookSelection;
        }

        /// <summary>The workspace tab that is showing.</summary>
        public WorkspaceTab ActiveTab => _tabSelection.ActiveTab;

        /// <summary>
        /// The id of the page that is open in the Edit tab, or null if that tab is not showing.
        /// </summary>
        public string PageId =>
            ActiveTab == WorkspaceTab.edit ? _pageSelection.CurrentSelection?.Id : null;

        /// <summary>
        /// Where in Bloom the person is, such as "collection", "edit" or "publish/epub".
        /// </summary>
        public string Path => _tabSelection.Path;

        /// <summary>
        /// A line for the Assistant's AI, to go with something that the person said. Call it on the UI thread,
        /// since it reads the book.
        /// </summary>
        public string DescribeForAi()
        {
            var book = _bookSelection.CurrentSelection;
            var description = $"[In Bloom now: tab {Path}";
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
