using System.Collections.Generic;
using Bloom.Properties;
using NUnit.Framework;

namespace BloomTests.Book
{
    [TestFixture]
    public class BookSelectionTests
    {
        /// <summary>
        /// SelectBook() must not touch Settings.Default.CurrentBookPath. That setting is persisted
        /// and process-wide, so when SelectBook() wrote it, a test that selected a book in a
        /// temporary folder left later tests looking at a folder that no longer existed, and the
        /// command-line bulk uploader replaced the user's remembered book with each book it
        /// uploaded. Remembering the selection is now WorkspaceView's job. See BL-16660.
        /// </summary>
        [Test]
        public void SelectBook_DoesNotChangeCurrentBookPathSetting()
        {
            const string sentinel = @"C:\a\path\that\SelectBook\must\leave\alone";
            var originalPath = Settings.Default.CurrentBookPath;
            Settings.Default.CurrentBookPath = sentinel;
            try
            {
                Assert.That(
                    Settings.Default.CurrentBookPath,
                    Is.EqualTo(sentinel),
                    "Setup failed: could not put a known value in the setting"
                );

                var selection = new Bloom.Book.BookSelection();
                var book = new Bloom.Book.Book();
                selection.SelectBook(book);

                // Sanity check, so that a SelectBook() which did nothing at all could not pass.
                Assert.That(
                    selection.CurrentSelection,
                    Is.SameAs(book),
                    "SelectBook() did not actually select the book"
                );
                Assert.That(
                    Settings.Default.CurrentBookPath,
                    Is.EqualTo(sentinel),
                    "SelectBook() must not write the remembered book path"
                );

                selection.SelectBook(null);

                Assert.That(
                    selection.CurrentSelection,
                    Is.Null,
                    "SelectBook(null) did not actually clear the selection"
                );
                Assert.That(
                    Settings.Default.CurrentBookPath,
                    Is.EqualTo(sentinel),
                    "SelectBook(null) must not clear the remembered book path"
                );
            }
            finally
            {
                Settings.Default.CurrentBookPath = originalPath;
            }
        }

        /// <summary>
        /// BookSelection lasts for Bloom's whole run, but objects belonging to one collection
        /// subscribe to it, and some never unsubscribe. When a collection closes, their handlers
        /// must go and Bloom's own must stay, on both events. See BL-17439.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_RemovesOnlyThoseSubscribedAfterRecording()
        {
            var calls = new List<string>();
            var selection = new Bloom.Book.BookSelection();
            selection.SelectionChanged += (s, e) => calls.Add("application");
            selection.SelectionChangedHighPriority += (s, e) =>
                calls.Add("application high priority");
            selection.RecordApplicationLevelSubscribers();
            selection.SelectionChanged += (s, e) => calls.Add("project");
            selection.SelectionChangedHighPriority += (s, e) => calls.Add("project high priority");
            selection.InvokeSelectionChanged(false);
            Assert.That(
                calls,
                Is.EquivalentTo(
                    new[]
                    {
                        "application",
                        "application high priority",
                        "project",
                        "project high priority",
                    }
                ),
                "Setup failed: every handler should hear the change before clearing"
            );
            calls.Clear();

            selection.ClearProjectLevelSubscribers();
            selection.InvokeSelectionChanged(false);

            Assert.That(calls, Is.EqualTo(new[] { "application high priority", "application" }));
        }

        /// <summary>
        /// With nothing recorded, no handler counts as application-level, so clearing removes all of
        /// them from both events.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_BeforeRecording_RemovesEveryHandler()
        {
            var calls = new List<string>();
            var selection = new Bloom.Book.BookSelection();
            selection.SelectionChanged += (s, e) => calls.Add("changed");
            selection.SelectionChangedHighPriority += (s, e) => calls.Add("high priority");

            selection.ClearProjectLevelSubscribers();
            selection.InvokeSelectionChanged(false);

            Assert.That(calls, Is.Empty);
        }

        /// <summary>
        /// Every collection that opens subscribes its objects again, so clearing has to work every
        /// time, not just the first.
        /// </summary>
        [Test]
        public void ClearProjectLevelSubscribers_SecondCollection_IsClearedToo()
        {
            var calls = new List<string>();
            var selection = new Bloom.Book.BookSelection();
            selection.SelectionChanged += (s, e) => calls.Add("application");
            selection.RecordApplicationLevelSubscribers();
            selection.SelectionChanged += (s, e) => calls.Add("first collection");
            selection.ClearProjectLevelSubscribers();
            selection.SelectionChanged += (s, e) => calls.Add("second collection");

            selection.ClearProjectLevelSubscribers();
            selection.InvokeSelectionChanged(false);

            Assert.That(calls, Is.EqualTo(new[] { "application" }));
        }
    }
}
