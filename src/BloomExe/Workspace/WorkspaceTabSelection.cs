using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

namespace Bloom.Workspace
{
    public enum WorkspaceTab
    {
        collection,
        edit,
        publish,
    }

    /// <summary>
    /// An AutoFac-created object can obtain the one instance of this by requesting one in its
    /// constructor if it needs to know which tab is currently active in the Workspace.
    /// Enhance: if necessary we can add a change event.
    /// </summary>
    public class WorkspaceTabSelection
    {
        private WorkspaceTab _activeTab;

        /// <summary>
        /// The tab that is showing. Setting it clears PathInTab, which was about the tab we are leaving.
        /// </summary>
        public WorkspaceTab ActiveTab
        {
            get => _activeTab;
            set
            {
                _activeTab = value;
                PathInTab = null;
            }
        }

        /// <summary>
        /// Where the user is within the active tab, or null if they are just on the tab. So far only
        /// the Publish tab sets this, to the tool that is open, as the front end names it ("pdf",
        /// "web", "bloompub", "apps", "epub", "video").
        /// </summary>
        public string PathInTab { get; set; }

        /// <summary>
        /// Where in Bloom the user is, such as "collection", "edit" or "publish/epub". The front end's request
        /// that sets PathInTab can arrive after the user has left the Publish tab, so it counts only in that tab.
        /// </summary>
        public string Path
        {
            get
            {
                var tab = ActiveTab;
                var tool = PathInTab;
                return tab == WorkspaceTab.publish && tool != null
                    ? $"{tab}/{tool}"
                    : tab.ToString();
            }
        }
    }
}
