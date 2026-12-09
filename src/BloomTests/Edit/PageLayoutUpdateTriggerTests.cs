using Bloom.Edit;
using NUnit.Framework;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests for PageLayoutUpdateTrigger: when the Edit tab, having shown a page, runs the book's page
    /// layout update. The update itself needs a browser; these check only the decision. A change
    /// count is how many page layout changes this Bloom session has recorded for the book.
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

        [TestCase(0, false)]
        [TestCase(0, true)]
        [TestCase(2, false)]
        [TestCase(2, true)]
        public void BookUpToDate_DoesNotUpdate(int changeCount, bool otherPagesShowing)
        {
            Assert.That(
                _trigger.IsUpdateDue(kBook, false, otherPagesShowing, changeCount),
                Is.False
            );
        }

        [TestCase(false)]
        [TestCase(true)]
        public void ChangeRecordedThisSession_Updates(bool otherPagesShowing)
        {
            Assert.That(_trigger.IsUpdateDue(kBook, true, otherPagesShowing, 1), Is.True);
        }

        [Test]
        public void BookBehindOnlyFromAnOlderBloom_OnePageView_DoesNotUpdate()
        {
            Assert.That(_trigger.IsUpdateDue(kBook, true, false, 0), Is.False);
        }

        [Test]
        public void BookBehindOnlyFromAnOlderBloom_AllPagesView_Updates()
        {
            Assert.That(_trigger.IsUpdateDue(kBook, true, true, 0), Is.True);
        }

        [TestCase(false, 1)]
        [TestCase(true, 1)]
        [TestCase(true, 0)]
        public void UpdateStartedButBookStillBehind_DoesNotUpdateAgainUntilAnotherChange(
            bool otherPagesShowing,
            int changeCount
        )
        {
            Assert.That(
                _trigger.IsUpdateDue(kBook, true, otherPagesShowing, changeCount),
                Is.True,
                "SANITY: the update should be due"
            );
            _trigger.NoteUpdateStarting(kBook, changeCount);

            // The update failed, so the book is still behind when the page is shown again.
            Assert.That(
                _trigger.IsUpdateDue(kBook, true, otherPagesShowing, changeCount),
                Is.False
            );

            Assert.That(
                _trigger.IsUpdateDue(kBook, true, otherPagesShowing, changeCount + 1),
                Is.True,
                "Another change should try again"
            );
        }

        [Test]
        public void BooksAreTrackedSeparately()
        {
            _trigger.NoteUpdateStarting(kBook, 1);
            Assert.That(
                _trigger.IsUpdateDue("book-2", true, false, 1),
                Is.True,
                "An update started on another book says nothing about this one"
            );
        }
    }
}
