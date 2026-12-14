using System.Collections.Generic;
using Bloom.Book;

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
    /// with pictures and canvas elements where the old layout put them (BL-17164). So a book that
    /// records such a change (BookProcessor.IsPageLayoutChangeRecorded) is brought up to date at once,
    /// whichever view is showing. A book that is behind only because an older Bloom last saved it is
    /// brought up to date only when the All Pages view shows it (that view draws the other pages in
    /// full, as saved).
    ///
    /// Once an update has started on a book, no further update starts on it in this Bloom session
    /// until the book has been seen up to date, or the user has changed its page layout again
    /// (NoteLayoutChanged), because a book whose update failed still needs it, and asking again
    /// with every page shown would run it over and over.
    /// </summary>
    public class PageLayoutUpdateTrigger
    {
        // The ids of the books whose page layout update has started and that have not been seen up
        // to date since.
        private readonly HashSet<string> _booksUpdateStartedOn = new HashSet<string>();

        /// <summary>
        /// Should the page layout update run now on the book with <paramref name="bookId"/>, if the
        /// Edit tab has just finished showing a page of it, or is about to show one again?
        /// </summary>
        /// <param name="state">What the book's recorded page layout update level says about its
        /// pages (BookProcessor.RecordedPageLayoutState).</param>
        /// <param name="otherPagesShowing">Whether the All Pages view is showing the book's other pages
        /// around the page.</param>
        public bool IsUpdateDue(string bookId, PageLayoutState state, bool otherPagesShowing)
        {
            if (state == PageLayoutState.UpToDate)
            {
                // Any update started on it has done its work.
                _booksUpdateStartedOn.Remove(bookId);
                return false;
            }
            if (_booksUpdateStartedOn.Contains(bookId))
                return false;
            return otherPagesShowing || state == PageLayoutState.Changed;
        }

        /// <summary>
        /// Record that the page layout update is starting on the book with <paramref name="bookId"/>.
        /// </summary>
        public void NoteUpdateStarting(string bookId)
        {
            _booksUpdateStartedOn.Add(bookId);
        }

        /// <summary>
        /// Record that the user has just changed the page layout of the book with
        /// <paramref name="bookId"/> (a new theme, margins, page size or orientation). That is a
        /// new reason to update it, so the update is due again even if an earlier one failed.
        /// </summary>
        public void NoteLayoutChanged(string bookId)
        {
            _booksUpdateStartedOn.Remove(bookId);
        }
    }
}
