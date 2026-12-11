using Bloom.Book;
using Bloom.Edit;
using NUnit.Framework;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests for PageLayoutUpdateTrigger: when the Edit tab, having shown a page, runs the book's page
    /// layout update. The update itself needs a browser; these check only the decision. A book whose
    /// layout changed records that (BookProcessor.RecordPageLayoutChanged); a book that is behind
    /// without having changed is one an older Bloom last saved.
    /// </summary>
    [TestFixture]
    public class PageLayoutUpdateTriggerTests
    {
        private const string kBook = "book-1";
        private PageLayoutUpdateTrigger _trigger;

        [SetUp]
        public void Setup()
        {
            _trigger = new PageLayoutUpdateTrigger();
        }

        [TestCase(false)]
        [TestCase(true)]
        public void BookUpToDate_DoesNotUpdate(bool otherPagesShowing)
        {
            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.UpToDate, otherPagesShowing),
                Is.False
            );
        }

        [TestCase(false)]
        [TestCase(true)]
        public void LayoutChanged_Updates(bool otherPagesShowing)
        {
            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.Changed, otherPagesShowing),
                Is.True
            );
        }

        [Test]
        public void BookBehindOnlyFromAnOlderBloom_OnePageView_DoesNotUpdate()
        {
            Assert.That(_trigger.IsUpdateDue(kBook, PageLayoutState.Behind, false), Is.False);
        }

        [Test]
        public void BookBehindOnlyFromAnOlderBloom_AllPagesView_Updates()
        {
            Assert.That(_trigger.IsUpdateDue(kBook, PageLayoutState.Behind, true), Is.True);
        }

        [TestCase(PageLayoutState.Changed, false)]
        [TestCase(PageLayoutState.Changed, true)]
        [TestCase(PageLayoutState.Behind, true)]
        public void UpdateStartedButBookStillBehind_DoesNotUpdateAgain(
            PageLayoutState state,
            bool otherPagesShowing
        )
        {
            Assert.That(
                _trigger.IsUpdateDue(kBook, state, otherPagesShowing),
                Is.True,
                "SANITY: the update should be due"
            );
            _trigger.NoteUpdateStarting(kBook);

            // The update failed, so the book is still behind when the page is shown again.
            Assert.That(_trigger.IsUpdateDue(kBook, state, otherPagesShowing), Is.False);
        }

        [Test]
        public void UpdateStartedAndBookSeenUpToDate_ALaterChangeUpdatesAgain()
        {
            _trigger.NoteUpdateStarting(kBook);
            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.UpToDate, false),
                Is.False,
                "SANITY: an up-to-date book needs no update"
            );

            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.Changed, false),
                Is.True,
                "The update worked, so a new change to the layout should bring the book up to date again"
            );
        }

        [Test]
        public void UpdateFailed_ALaterChangeUpdatesAgain()
        {
            _trigger.NoteUpdateStarting(kBook);
            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.Changed, false),
                Is.False,
                "SANITY: the update failed, so it should not run again with every page shown"
            );

            _trigger.NoteLayoutChanged(kBook);

            Assert.That(
                _trigger.IsUpdateDue(kBook, PageLayoutState.Changed, false),
                Is.True,
                "The user changed the layout again, so the update should run again"
            );
        }

        [Test]
        public void BooksAreTrackedSeparately()
        {
            _trigger.NoteUpdateStarting(kBook);
            Assert.That(
                _trigger.IsUpdateDue("book-2", PageLayoutState.Changed, false),
                Is.True,
                "An update started on another book says nothing about this one"
            );
        }
    }
}
