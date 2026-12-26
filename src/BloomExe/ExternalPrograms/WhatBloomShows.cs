using Bloom.Book;
using Bloom.Edit;
using Bloom.Workspace;

namespace Bloom.ExternalPrograms
{
    /// <summary>
    /// What the person has in front of them in Bloom. common/instanceInfo gives it to any program that asks.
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
            _tabSelection.ActiveTab == WorkspaceTab.publish
                ? _tabSelection.PublishToolLastChosen
                : null;
    }
}
