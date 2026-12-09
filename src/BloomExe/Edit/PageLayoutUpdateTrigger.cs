using System.Collections.Generic;

namespace Bloom.Edit
{
    /// <summary>
    /// Decides, each time the Edit tab has shown a page or is about to show one again after a save
    /// that changed the book, whether to run the book's page layout update
    /// (BookProcessor.UpdatePageLayoutIfNeededThen) now. It decides only whether; how the update runs
    /// is up to the caller, so a caller that one day runs it in the background can use the same
    /// decisions.
    ///
    /// The page list draws every page as last saved, so a page that the update has not reached since
    /// a page layout change (a new theme, margins, page size or orientation) shows in its thumbnail
    /// with pictures and canvas elements where the old layout put them (BL-17164). So a change
    /// recorded in this Bloom session brings the whole book up to date at once, whichever view is
    /// showing. A book that is behind only because an older Bloom last saved it is brought up to date
    /// only when the All Pages view shows it (that view draws the other pages in full, as saved).
    ///
    /// Once an update has started on a book, no further update starts on it until something records
    /// another page layout change, because a book whose update failed still needs it, and asking
    /// again with every page shown would run it over and over.
    /// </summary>
    public class PageLayoutUpdateTrigger
    {
        // For each book (by id) whose page layout update has started, the book's
        // BookProcessor.PageLayoutChangeCount when it did.
        private readonly Dictionary<string, int> _changeCountWhenUpdateStarted =
            new Dictionary<string, int>();

        /// <summary>
        /// Should the page layout update run now on the book with <paramref name="bookId"/>, if the
        /// Edit tab has just finished showing a page of it, or is about to show one again?
        /// </summary>
        /// <param name="isBehind">Whether the book records a page layout update level below ours
        /// (BookProcessor.RecordsPageLayoutUpdateLevelBelowOurs).</param>
        /// <param name="otherPagesShowing">Whether the All Pages view is showing the book's other pages
        /// around the page.</param>
        /// <param name="changeCount">BookProcessor.PageLayoutChangeCount(bookId) now: how many page
        /// layout changes this Bloom session has recorded for the book.</param>
        public bool IsUpdateDue(
            string bookId,
            bool isBehind,
            bool otherPagesShowing,
            int changeCount
        )
        {
            if (!isBehind)
                return false;
            if (
                _changeCountWhenUpdateStarted.TryGetValue(bookId, out var countWhenStarted)
                && countWhenStarted == changeCount
            )
                return false;
            return otherPagesShowing || changeCount > 0;
        }

        /// <summary>
        /// Record that the page layout update is starting on the book with <paramref name="bookId"/>,
        /// when BookProcessor.PageLayoutChangeCount(bookId) was <paramref name="changeCount"/>.
        /// </summary>
        public void NoteUpdateStarting(string bookId, int changeCount)
        {
            _changeCountWhenUpdateStarted[bookId] = changeCount;
        }
    }
}
