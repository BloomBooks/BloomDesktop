using System;
using Bloom.Book;
using Bloom.Edit;
using Bloom.Workspace;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// What is going on in Bloom's window, for answering what the person means or asks about: "this page", "this
    /// book", "this tool", and later also open dialogs, and the selected object or text.
    /// It stores nothing. It asks the owner of each fact each time, and leaves out what does not fit with the rest.
    /// common/instanceInfo gives it to any program that asks, and the Assistant sends a line of it with each request.
    /// </summary>
    public class BloomUIState
    {
        private readonly WorkspaceTabSelection _tabSelection;
        private readonly PageSelection _pageSelection;
        private readonly BookSelection _bookSelection;

        /// <summary>
        /// The one for the collection that is open, for the application-level common/instanceInfo.
        /// Null when none is open.
        /// </summary>
        public static BloomUIState Current { get; set; }

        public BloomUIState(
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
        /// The id of the page that is open in the Edit tab, or null if that tab is not showing. It is null too while
        /// the tab opens with another book, until it has a page of that book.
        /// </summary>
        public string PageId
        {
            get
            {
                var page = _pageSelection.CurrentSelection;
                return
                    ActiveTab == WorkspaceTab.edit
                    && page != null
                    && page.Book == _bookSelection.CurrentSelection
                    ? page.Id
                    : null;
            }
        }

        /// <summary>The id of the book that is open in the Edit tab, or null if that tab is not showing.</summary>
        public string BookIdInEditTab =>
            ActiveTab == WorkspaceTab.edit ? _bookSelection.CurrentSelection?.BookInfo.Id : null;

        /// <summary>
        /// The mode that a game page is in: "Start", "Correct", "Wrong" or "Play". Null if no such page is open in
        /// the Edit tab.
        /// </summary>
        public string GameMode => PageId == null ? null : _pageSelection.GameMode;

        /// <summary>
        /// The tool that is open in the toolbox beside the page, such as "game" or "talkingBook" (see toolIds.ts).
        /// Null if the toolbox is closed or no page is open in the Edit tab.
        /// </summary>
        public string OpenTool
        {
            get
            {
                var info = PageId == null ? null : _bookSelection.CurrentSelection?.BookInfo;
                if (info?.ToolboxIsOpen != true || string.IsNullOrEmpty(info.CurrentTool))
                    return null;
                // The book has most of the names with this at the end.
                const string suffix = "Tool";
                return info.CurrentTool.EndsWith(suffix, StringComparison.Ordinal)
                    ? info.CurrentTool.Substring(0, info.CurrentTool.Length - suffix.Length)
                    : info.CurrentTool;
            }
        }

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
            if (GameMode != null)
                description += $"; game mode {GameMode}";
            if (OpenTool != null)
                description += $"; open tool {OpenTool}";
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
