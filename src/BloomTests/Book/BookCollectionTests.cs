using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.Utils;
using BloomTests.DataBuilders;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.Book
{
    [TestFixture]
    public class BookCollectionTests
    {
        private BookCollection _collection;
        private TemporaryFolder _folder;
        private IChangeableFileLocator _fileLocator;

        [SetUp]
        public void Setup()
        {
            SIL.Reporting.ErrorReport.IsOkToInteractWithUser = false;
            _folder = new TemporaryFolder("BookCollectionTests");
            _fileLocator = new BloomFileLocator(
                new CollectionSettings(),
                new XMatterPackFinder(new string[] { }),
                ProjectContext.GetFactoryFileLocations(),
                ProjectContext.GetFoundFileLocations(),
                ProjectContext.GetAfterXMatterFileLocations()
            );
            _collection = new BookCollection(
                _folder.Path,
                BookCollection.CollectionType.TheOneEditableCollection,
                new BookSelection()
            );
        }

        Bloom.Book.Book BookFactory(BookInfo bookInfo, IBookStorage storage, bool editable)
        {
            return new Bloom.Book.Book(
                bookInfo,
                storage,
                null,
                new CollectionSettings(
                    new NewCollectionSettings()
                    {
                        PathToSettingsFile = CollectionSettings.GetPathForNewSettings(
                            _folder.Path,
                            "test"
                        ),
                        Language1Tag = "xyz",
                    }
                ),
                new PageListChangedEvent(),
                new BookRefreshEvent()
            );
        }

        BookStorage BookStorageFactory(string folderPath)
        {
            return new BookStorage(
                folderPath,
                _fileLocator,
                new BookRenamedEvent(),
                new CollectionSettings()
            );
        }

        /// <summary>
        /// Selecting a book ignores changes to its folder for ten seconds, with a timer that takes
        /// the folder off the list again. A console verb (upload selects each book it uploads) has
        /// no UI thread to tick that timer, and nothing there reads the list, so it starts none.
        /// </summary>
        [TestCase(false, 1, TestName = "Running Bloom: starts the timer")]
        [TestCase(true, 0, TestName = "Console verb: starts no timer")]
        public void TemporariliyIgnoreChangesToFolder_StartsATimerOnlyOutsideConsoleMode(
            bool runningInConsoleMode,
            int expectedTimers
        )
        {
            var originalConsoleMode = Program.RunningInConsoleMode;
            var ui = new NoUiThread();
            try
            {
                Program.RunningInConsoleMode = runningInConsoleMode;
                using (UiThread.ReplaceForTests(ui))
                {
                    BookCollection.TemporariliyIgnoreChangesToFolder(
                        Path.Combine(_folder.Path, "some book")
                    );
                    Assert.That(
                        ui.Timers.Count(t => t.Enabled),
                        Is.EqualTo(expectedTimers),
                        runningInConsoleMode
                            ? "under a console verb no timer should be left running that nothing will tick"
                            : "the running Bloom should start a timer to stop ignoring the folder"
                    );
                    // Let a timer that did start take the folder off the list again.
                    ui.TickEnabledTimers();
                    Assert.That(
                        ui.Timers,
                        Is.Empty,
                        "SANITY: the timer disposes itself on its tick"
                    );
                }
            }
            finally
            {
                Program.RunningInConsoleMode = originalConsoleMode;
            }
        }

        private void AddBook()
        {
            AddBook(_folder, "alpha");
        }

        internal static void AddBook(TemporaryFolder collectionFolder, string bookTitle)
        {
            string path = collectionFolder.Combine(bookTitle);
            Directory.CreateDirectory(path);
            File.WriteAllText(Path.Combine(path, $"{bookTitle}.htm"), @"<html></html>");
        }

        /// <summary>
        /// Working out a book's thumbnail label can mean parsing its whole HTML file, and the label is
        /// read only for a book whose meta.json has no title, so listing the books must work it out for
        /// those books alone.
        /// </summary>
        [Test]
        public void GetBookInfos_ThumbnailLabelIsWorkedOutOnlyForBooksWithoutAMetaJsonTitle()
        {
            new BookFolderBuilder()
                .WithRootFolder(_folder.Path)
                .WithTitle("withTitle")
                .WithHtm("<html></html>")
                .WithMetaDataJson(
                    new BookMetaData
                    {
                        Id = "11111111-1111-1111-1111-111111111111",
                        Title = "Has a title",
                        AllTitles = "{\"en\":\"Has a title\"}",
                    }.Json
                )
                .Build();
            new BookFolderBuilder()
                .WithRootFolder(_folder.Path)
                .WithTitle("noTitle")
                .WithHtm("<html></html>")
                .WithMetaDataJson(
                    new BookMetaData
                    {
                        Id = "22222222-2222-2222-2222-222222222222",
                        AllTitles = "{\"en\":\"Label from allTitles\"}",
                    }.Json
                )
                .Build();

            var infos = _collection.GetBookInfos().ToList();

            var titled = infos.Single(i => Path.GetFileName(i.FolderPath) == "withTitle");
            var untitled = infos.Single(i => Path.GetFileName(i.FolderPath) == "noTitle");
            Assert.That(
                titled.Title,
                Is.EqualTo("Has a title"),
                "test setup: meta.json title read"
            );
            Assert.That(untitled.Title, Is.Null.Or.Empty, "test setup: no meta.json title");
            Assert.That(titled.ThumbnailLabel, Is.Null);
            Assert.That(untitled.ThumbnailLabel, Is.EqualTo("Label from allTitles"));
        }

        [Test]
        public void DeleteBook_FirstBookInEditableCollection_RemovedFromCollection()
        {
            AddBook();
            var book = _collection.GetBookInfos().First();
            var bookFolder = book.FolderPath;
            _collection.DeleteBook(book);

            Assert.IsFalse(_collection.GetBookInfos().Contains(book));
            Assert.IsFalse(Directory.Exists(bookFolder));
        }

        [Test]
        public void DeleteBook_FirstBookInEditableCollection_RaisesCollectionChangedEvent()
        {
            AddBook();
            bool triggered = false;
            _collection.CollectionChanged += (x, y) => triggered = true;
            _collection.DeleteBook(_collection.GetBookInfos().First());
            Assert.IsTrue(triggered);
        }

        [Test]
        public void InsertBook_NotPresent_InsertsInCorrectOrder()
        {
            var info1 = new BookInfo("book1", true);
            var info2 = new BookInfo("book2", true);
            var info3 = new BookInfo("book10", true);
            var info4 = new BookInfo("book20", true);
            var infoNew = new BookInfo("book11", true);
            var state = new List<BookInfo>(new[] { info1, info2, info3, info4 });
            var collection = new BookCollection(state);
            collection.InsertBookInfo(infoNew);
            Assert.That(
                state[3],
                Is.EqualTo(infoNew),
                "book info should be inserted between book10 and book20"
            );

            var infoLast = new BookInfo("book30", true);
            collection.InsertBookInfo(infoLast);
            Assert.That(state[5], Is.EqualTo(infoLast), "book info should be inserted at end");

            var infoFirst = new BookInfo("abc", true);
            collection.InsertBookInfo(infoFirst);
            Assert.That(state[0], Is.EqualTo(infoFirst), "book info should be inserted at start");
        }

        [Test]
        public void InsertBook_NotPresent_InsertsInEmptyList()
        {
            var infoNew = new BookInfo("book11", true);
            var state = new List<BookInfo>();
            var collection = new BookCollection(state);
            collection.InsertBookInfo(infoNew);
            Assert.That(
                state[0],
                Is.EqualTo(infoNew),
                "book info should be inserted between book10 and book20"
            );
        }

        [Test]
        public void GetBookInfos_XmatterInCollectionPathAndBookName_StillListsBooks()
        {
            // A checkout, a user folder, a collection, or a book with "xmatter" somewhere in its
            // name must not lose its books. Only a folder named exactly xMatter is special.
            using (var folder = new TemporaryFolder("BookCollectionTests-xmatter-in-path"))
            {
                AddBook(folder, "alpha");
                AddBook(folder, "Xmatter Packs Test");
                var collection = new BookCollection(
                    folder.Path,
                    BookCollection.CollectionType.SourceCollection,
                    new BookSelection()
                );

                Assert.That(
                    collection.GetBookInfos().Select(b => b.FolderName).ToArray(),
                    Is.EquivalentTo(new[] { "alpha", "Xmatter Packs Test" })
                );
            }
        }

        [Test]
        public void GetBookInfos_CollectionFolderIsXMatter_ListsNothing()
        {
            // templates/xMatter is scanned like any other source collection folder, but what it
            // holds are front/back matter packs, not books.
            using (var folder = new TemporaryFolder("BookCollectionTests-xmatter-folders"))
            {
                var xmatterFolder = Path.Combine(folder.Path, "xMatter");
                Directory.CreateDirectory(xmatterFolder);
                var pack = Path.Combine(xmatterFolder, "SIL-Cameroon-Mothballed");
                Directory.CreateDirectory(pack);
                File.WriteAllText(
                    Path.Combine(pack, "SIL-Cameroon-Mothballed.htm"),
                    "<html></html>"
                );
                var collection = new BookCollection(
                    xmatterFolder,
                    BookCollection.CollectionType.SourceCollection,
                    new BookSelection()
                );

                Assert.That(collection.GetBookInfos(), Is.Empty);
            }
        }

        [Test]
        public void GetBookInfos_BookFolderNamedXMatter_IsSkipped()
        {
            using (var folder = new TemporaryFolder("BookCollectionTests-xmatter-child"))
            {
                AddBook(folder, "alpha");
                AddBook(folder, "xMatter");
                var collection = new BookCollection(
                    folder.Path,
                    BookCollection.CollectionType.SourceCollection,
                    new BookSelection()
                );

                Assert.That(
                    collection.GetBookInfos().Select(b => b.FolderName).ToArray(),
                    Is.EqualTo(new[] { "alpha" })
                );
            }
        }

        [Test]
        public void InsertBook_Present_Replaces()
        {
            var info1 = new BookInfo("book1", true);
            var info2 = new BookInfo("book2", true);
            var info3 = new BookInfo("book10", true);
            var info4 = new BookInfo("book20", true);
            var infoNew = new BookInfo("book10", true);
            var state = new List<BookInfo>(new[] { info1, info2, info3, info4 });
            var collection = new BookCollection(state);
            collection.InsertBookInfo(infoNew);
            Assert.That(state[2], Is.EqualTo(infoNew), "book info should replace existing book");
            Assert.That(state, Has.Count.EqualTo(4));
        }

        /// <summary>
        /// A folder whose changes are being ignored is ignored only until the timer that
        /// TemporariliyIgnoreChangesToFolder starts ticks; the tick stops ignoring it and disposes
        /// the timer.
        /// </summary>
        [Test]
        public void TemporariliyIgnoreChangesToFolder_TimerTicks_StopsIgnoringTheFolder()
        {
            var uiThread = new NoUiThread();
            var folder = Path.Combine(_folder.Path, "a downloaded book");
            var ignoredFolders =
                (HashSet<string>)
                    typeof(BookCollection)
                        .GetField("_changingFolders", BindingFlags.NonPublic | BindingFlags.Static)
                        .GetValue(null);
            Assert.That(
                ignoredFolders,
                Does.Not.Contain(folder),
                "SANITY: the folder should not be ignored before the test ignores it"
            );

            using (UiThread.ReplaceForTests(uiThread))
            {
                BookCollection.TemporariliyIgnoreChangesToFolder(folder);

                Assert.That(
                    ignoredFolders,
                    Does.Contain(folder),
                    "the folder should be ignored until the timer ticks"
                );
                Assert.That(
                    uiThread.Timers.Count(t => t.Enabled),
                    Is.EqualTo(1),
                    "a running timer should be waiting to stop ignoring the folder"
                );

                uiThread.TickEnabledTimers();

                Assert.That(
                    ignoredFolders,
                    Does.Not.Contain(folder),
                    "the timer's tick should have stopped ignoring the folder"
                );
                Assert.That(
                    uiThread.Timers,
                    Is.Empty,
                    "the timer should have disposed itself after its tick"
                );
            }
        }

        // Can't find a way to test this now that debounce (using timers) is in this class.
        // Any way I can find to wait for it prevents the timer ticking, even calling DoEvents()
        // repeatedly.
        //[Test]
        //public void WatchDirectory_CausesNotification_OnAddFile()
        //{
        //	var temp = new TemporaryFolder("BookCollectionWatch");
        //	var collection = new BookCollection(temp.Path, BookCollection.CollectionType.SourceCollection, null);
        //	collection.WatchDirectory();
        //	bool gotNotification = false;
        //	collection.FolderContentChanged += (sender, args) =>
        //	{
        //		gotNotification = true;
        //	};
        //	File.WriteAllText(Path.Combine(temp.Path, "somefile"), @"This is some test data");
        //	// It takes a little time to get the notification. This tells NUnit to try every 20ms for up to 1s.
        //	Assert.That(() => gotNotification, Is.True.After(1000, 20));
        //}
    }
}
