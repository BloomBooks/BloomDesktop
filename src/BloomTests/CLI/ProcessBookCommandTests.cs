using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.CLI;
using Bloom.Collection;
using Bloom.web.controllers;
using Bloom.Workspace;
using BloomTemp;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.CLI
{
    /// <summary>
    /// Tests the parts of the processBook command, and of the external/ API that does the same job, that
    /// need no browser.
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

        [TestCase(WorkspaceTab.edit, true, null, false, "Edit tab")]
        [TestCase(WorkspaceTab.publish, true, null, false, "Publish tab")]
        [TestCase(WorkspaceTab.publish, false, "making an ePUB", false, "making an ePUB")]
        [TestCase(WorkspaceTab.publish, false, null, true, "Try again")]
        [TestCase(WorkspaceTab.collection, true, null, false, null)]
        [TestCase(WorkspaceTab.edit, false, null, false, null)]
        [TestCase(WorkspaceTab.publish, false, null, false, null)]
        public void WhyNotProcessBookNow_RefusesOnlyWhatIsUnsafe(
            WorkspaceTab tab,
            bool isSelectedBook,
            string otherWork,
            bool busy,
            string expected
        )
        {
            var whyNot = ExternalApi.WhyNotProcessBookNow(tab, isSelectedBook, otherWork, busy);
            Assert.That(whyNot, expected == null ? Is.Null : Does.Contain(expected));
        }

        [Test]
        public async Task MissingExternalEndpoint_Answers404WithJson_AndReportsNothing()
        {
            var handler = new BloomApiHandler(new BookSelection());
            handler.RegisterEndpointHandler("external/real", r => r.PostSucceeded(), false);
            handler.RegisterEndpointHandler("other", r => r.PostSucceeded(), false);
            NonFatalProblem.LastNonFatalProblemReported = null;
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/guess"
            );

            await handler.ProcessRequestAsync(request, "api/external/guess");

            Assert.That(request.StatusCode, Is.EqualTo(404));
            Assert.That(request.StatusDescription, Does.Contain("\"endpoint\":\"external/guess\""));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            Assert.That(
                handler.GetRegisteredEndpoints("external/"),
                Is.EqualTo(new[] { "external/real" })
            );
        }
    }
}
