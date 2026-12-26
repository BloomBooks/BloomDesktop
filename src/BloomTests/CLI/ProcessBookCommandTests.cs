using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Book;
using Bloom.CLI;
using Bloom.Collection;
using BloomTemp;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.CLI
{
    /// <summary>
    /// Tests the parts of the processBook command that need no browser.
    /// </summary>
    [TestFixture]
    public class ProcessBookCommandTests
    {
        private TemporaryFolder _root;

        [SetUp]
        public void Setup()
        {
            _root = new TemporaryFolder("ProcessBookCommandTests");
        }

        [TearDown]
        public void TearDown()
        {
            _root.Dispose();
        }

        // Make a folder that looks like a collection with these books in it. Returns its path.
        private string MakeCollection(string name, bool isTeamCollection, params string[] books)
        {
            var folder = Path.Combine(_root.FolderPath, name);
            Directory.CreateDirectory(folder);
            RobustFile.WriteAllText(
                Path.Combine(folder, name + ".bloomCollection"),
                "<Collection/>"
            );
            if (isTeamCollection)
                RobustFile.WriteAllText(
                    Path.Combine(folder, "TeamCollectionLink.txt"),
                    "somewhere"
                );
            foreach (var book in books)
                MakeBook(folder, book);
            return folder;
        }

        private static string MakeBook(string parent, string name)
        {
            var folder = Path.Combine(parent, name);
            Directory.CreateDirectory(folder);
            RobustFile.WriteAllText(Path.Combine(folder, "meta.json"), "{}");
            RobustFile.WriteAllText(Path.Combine(folder, name + ".htm"), "<html/>");
            return folder;
        }

        [Test]
        public void FindBooks_CollectionFolderAndOneOfItsBooks_FindsEachBookOnce()
        {
            var collection = MakeCollection("Mine", false, "One", "Two");
            Directory.CreateDirectory(Path.Combine(collection, "Not a book"));
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[] { Path.Combine(collection, "Two") + "\\", collection },
                null,
                failures
            );

            Assert.That(failures, Is.Empty);
            Assert.That(
                found.Keys.Single(),
                Is.EqualTo(Path.Combine(collection, "Mine.bloomCollection"))
            );
            Assert.That(
                found.Values.Single().Select(Path.GetFileName),
                Is.EquivalentTo(new[] { "One", "Two" })
            );
        }

        [Test]
        public void FindBooks_BookInTeamCollection_RefusesItAndKeepsTheOthers()
        {
            var team = MakeCollection("Team", true, "Shared");
            var mine = MakeCollection("Mine", false, "One");
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[] { Path.Combine(team, "Shared"), Path.Combine(mine, "One") },
                null,
                failures
            );

            Assert.That(failures.Single().Error, Does.Contain("Team Collection"));
            Assert.That(failures.Single().Ok, Is.False);
            Assert.That(found.Values.Single().Single(), Does.EndWith("One"));
        }

        [Test]
        public void FindBooks_BookOutsideAnyCollection_NeedsCollectionPath()
        {
            var staging = MakeBook(_root.FolderPath, "Staging");
            var mine = MakeCollection("Mine", false);
            var settings = Path.Combine(mine, "Mine.bloomCollection");
            var failures = new List<ProcessBookCommand.BookResult>();

            Assert.That(ProcessBookCommand.FindBooks(new[] { staging }, null, failures), Is.Empty);
            Assert.That(failures.Single().Error, Does.Contain("--collectionPath"));

            failures.Clear();
            var found = ProcessBookCommand.FindBooks(new[] { staging }, settings, failures);
            Assert.That(failures, Is.Empty);
            Assert.That(found[settings], Is.EqualTo(new[] { staging }));
        }

        [Test]
        public void IsOpenInAnotherBloom_TrueOnlyWhileSomebodyHasTheFileLocked()
        {
            var settings = Path.Combine(MakeCollection("Mine", false), "Mine.bloomCollection");
            Assert.That(
                CollectionLock.IsOpenInAnotherBloom(settings),
                Is.False,
                "nobody has it yet"
            );
            var otherBloom = new CollectionLock(settings);
            otherBloom.Lock();
            try
            {
                Assert.That(CollectionLock.IsOpenInAnotherBloom(settings), Is.True);
            }
            finally
            {
                otherBloom.Unlock();
            }
            Assert.That(CollectionLock.IsOpenInAnotherBloom(settings), Is.False);
        }

        [Test]
        public void IsSharedWithAnotherBloom_LeavesOutOurOwnLock_AndKeepsIt()
        {
            var settings = Path.Combine(MakeCollection("Mine", false), "Mine.bloomCollection");
            var ours = new CollectionLock(settings);
            var theirs = new CollectionLock(settings);
            ours.Lock();
            try
            {
                Assert.That(ours.IsSharedWithAnotherBloom(), Is.False);
                Assert.That(CollectionLock.IsOpenInAnotherBloom(settings), Is.True, "still locked");
                theirs.Lock();
                Assert.That(ours.IsSharedWithAnotherBloom(), Is.True);
            }
            finally
            {
                theirs.Unlock();
                ours.Unlock();
            }
        }

        [Test]
        public void IsOwnCollectionOpenInBloom_LooksAtTheCollectionThatTheBookIsIn()
        {
            var mine = MakeCollection("Mine", false, "One");
            var book = Path.Combine(mine, "One");
            var mySettings = Path.Combine(mine, "Mine.bloomCollection");
            var otherSettings = Path.Combine(
                MakeCollection("Other", false),
                "Other.bloomCollection"
            );
            Assert.That(
                ProcessBookCommand.IsOwnCollectionOpenInBloom(book, otherSettings),
                Is.False,
                "no Bloom has it open yet"
            );
            var bloom = new CollectionLock(mySettings);
            bloom.Lock();
            try
            {
                Assert.That(
                    ProcessBookCommand.IsOwnCollectionOpenInBloom(book, otherSettings),
                    Is.True
                );
                Assert.That(
                    ProcessBookCommand.IsOwnCollectionOpenInBloom(book, mySettings),
                    Is.False,
                    "the lock can be our own"
                );
            }
            finally
            {
                bloom.Unlock();
            }
        }

        [Test]
        public void ToLine_SaysOnWhichPagesTheAiMustLook()
        {
            PageTextFit Page(string name, bool canScroll, string notChecked = null) =>
                new PageTextFit
                {
                    Page = new PageIdentity { Name = name, Position = 7 },
                    ReaderCanScroll = canScroll,
                    NotCheckedBecause = notChecked,
                    Boxes =
                        notChecked == null
                            ? new List<OverflowingBox> { new OverflowingBox() }
                            : new List<OverflowingBox>(),
                };
            var done = new ProcessBookCommand.BookResult
            {
                Ok = true,
                NewBookFolder = "Moon",
                TextFitProblems = new List<PageTextFit>
                {
                    Page("3", false),
                    Page("5", false),
                    Page("6", true),
                    Page("", false, "too many boxes"),
                },
            };
            var line = done.ToLine();
            Assert.That(line, Does.StartWith("OK: Moon"));
            Assert.That(line, Does.Contain("; text does not fit on page 3, 5;"));
            Assert.That(line, Does.Contain("must scroll to see all the text on page 6;"));
            Assert.That(line, Does.EndWith("whether text fits on page (number 7 in the file)"));

            var failed = new ProcessBookCommand.BookResult
            {
                BookFolder = "Moon",
                Error = "It broke.",
                FailedPage = new PageIdentity { Name = "4" },
            };
            Assert.That(failed.ToLine(), Is.EqualTo("FAILED on page 4: Moon: It broke."));
        }

        [Test]
        public void PageTextFit_FromCapturedContent_ReportsOnlyPagesWithSomethingToSay()
        {
            var page = new PageIdentity { Name = "3", Position = 5 };
            var fits = PageTextFit.FromCapturedContent(
                page,
                "<div/><SPLIT-DATA>.a{}<SPLIT-DATA>{\"readerCanScroll\":true,\"boxes\":[]}",
                out var content
            );
            Assert.That(content, Is.EqualTo("<div/><SPLIT-DATA>.a{}"));
            Assert.That(fits.IsWorthReporting, Is.False);
            Assert.That(fits.ReaderCanScroll, Is.False);

            var tooLong = PageTextFit.FromCapturedContent(
                page,
                "<div/><SPLIT-DATA><SPLIT-DATA>{\"readerCanScroll\":true,\"boxes\":[{\"lang\":\"fr\",\"textStart\":\"Il\"}]}",
                out content
            );
            Assert.That(content, Is.EqualTo("<div/><SPLIT-DATA>"), "a page with no user styles");
            Assert.That(tooLong.IsWorthReporting, Is.True);
            Assert.That(tooLong.ReaderCanScroll, Is.True);
            Assert.That(tooLong.Boxes.Single().Lang, Is.EqualTo("fr"));
            Assert.That(tooLong.Page, Is.SameAs(page));
        }

        [Test]
        public void PageTextFit_FromCapturedContent_WithoutTextFit_Throws()
        {
            Assert.Throws<System.ApplicationException>(() =>
                PageTextFit.FromCapturedContent(new PageIdentity(), "<div/><SPLIT-DATA>", out _)
            );
        }
    }
}
