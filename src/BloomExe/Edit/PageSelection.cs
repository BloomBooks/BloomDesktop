using System;
using Bloom.Book;

namespace Bloom.Edit
{
    /// <summary>
    /// Keeps track of the current page being edited.
    /// Earlier versions had about-to-change and changed events, but only EditingModel used them, and they
    /// did not play well with the new async way of handling Save.
    /// Review: EditingStateMachine also keeps track of the current page. Possibly we should expose that somehow
    /// and get rid of this class?
    /// </summary>
    public class PageSelection
    {
        /// <summary>
        /// Set the current page.
        /// </summary>
        public bool SelectPage(IPage page)
        {
            CurrentSelection = page;
            return true;
        }

        public IPage CurrentSelection { get; private set; }

        private (string pageId, string mode) _gameMode;

        /// <summary>
        /// Remember which mode (Start, Correct, Wrong or Play) the page with this id is in. It is a page
        /// with a game that has these modes.
        /// </summary>
        public void SetGameMode(string pageId, string mode) => _gameMode = (pageId, mode);

        /// <summary>
        /// The mode that the current page is in, or null if it is not a game with modes.
        /// </summary>
        public string GameMode
        {
            get
            {
                var (pageId, mode) = _gameMode;
                return pageId != null && pageId == CurrentSelection?.Id ? mode : null;
            }
        }
    }
}
