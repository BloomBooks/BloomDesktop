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
        private readonly PageSelection _pageSelection;

        /// <summary>
        /// The one for the collection that is open, for the application-level common/instanceInfo.
        /// Null when none is open.
        /// </summary>
        public static WhatBloomShows Current { get; set; }

        public WhatBloomShows(WorkspaceTabSelection tabSelection, PageSelection pageSelection)
        {
            _tabSelection = tabSelection;
            _pageSelection = pageSelection;
        }

        /// <summary>The workspace tab that is showing.</summary>
        public WorkspaceTab ActiveTab => _tabSelection.ActiveTab;

        /// <summary>
        /// The id of the page that is open in the Edit tab, or null if that tab is not showing.
        /// </summary>
        public string PageId =>
            ActiveTab == WorkspaceTab.edit ? _pageSelection.CurrentSelection?.Id : null;

        /// <summary>
        /// The tool that the Publish tab is showing, or null if that tab is not showing.
        /// </summary>
        public string PublishTool =>
            ActiveTab == WorkspaceTab.publish ? _tabSelection.PublishToolLastChosen : null;
    }
}
