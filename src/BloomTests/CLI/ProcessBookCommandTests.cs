using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.CLI;
using Bloom.Collection;
using BloomTemp;
using BloomTests.TeamCollection;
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
                SyncAtStartupTests.MakeFakeBook(folder, book, "");
            return folder;
        }

        [Test]
        public void FindBooks_CollectionFolderAndOneOfItsBooks_FindsEachBookOnce()
        {
            var collection = MakeCollection("Mine", false, "One", "Two");
            var webPage = Path.Combine(collection, "Not a book");
            Directory.CreateDirectory(webPage);
            RobustFile.WriteAllText(Path.Combine(webPage, "Not a book.html"), "<html/>");
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[] { Path.Combine(collection, "Two") + "\\", collection },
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
                failures
            );

            Assert.That(failures.Single().Error, Does.Contain("Team Collection"));
            Assert.That(found.Values.Single().Single(), Does.EndWith("One"));
        }

        [Test]
        public void FindBooks_NoBookOrNoCollection_SaysSo()
        {
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[]
                {
                    Path.Combine(_root.FolderPath, "Missing"),
                    MakeCollection("Empty", false),
                    SyncAtStartupTests.MakeFakeBook(_root.FolderPath, "Staging", ""),
                },
                failures
            );

            Assert.That(found, Is.Empty);
            Assert.That(failures.Count, Is.EqualTo(3));
            Assert.That(failures[0].Error, Does.Contain("no book here"));
            Assert.That(failures[1].Error, Does.Contain("no book here"));
            Assert.That(failures[2].Error, Does.Contain("no .bloomCollection file"));
        }

        [Test]
        public void ProcessOneBook_ReadOnlyBook_SaysSoAtOnce()
        {
            var book = SyncAtStartupTests.MakeFakeBook(_root.FolderPath, "One", "");
            var htm = Path.Combine(book, "One.htm");
            File.SetAttributes(htm, FileAttributes.ReadOnly);

            var result = ProcessBookCommand.ProcessOneBook(null, book);

            File.SetAttributes(htm, FileAttributes.Normal); // so that TearDown can delete it
            Assert.That(result.Error, Does.Contain("cannot write"));
        }

        [Test]
        public void IsOpenInAnotherBloom_LeavesOutOurOwnLock_AndKeepsIt()
        {
            var settings = Path.Combine(MakeCollection("Mine", false), "Mine.bloomCollection");
            var ours = new CollectionLock(settings);
            var theirs = new CollectionLock(settings);
            File.SetAttributes(settings, FileAttributes.ReadOnly);
            Assert.That(ours.IsOpenInAnotherBloom(), Is.False, "read-only, but nobody has it yet");
            File.SetAttributes(settings, FileAttributes.Normal);
            ours.Lock();
            try
            {
                Assert.That(ours.IsOpenInAnotherBloom(), Is.False);
                Assert.That(theirs.IsOpenInAnotherBloom(), Is.True, "we still have it locked");
                theirs.Lock();
                Assert.That(ours.IsOpenInAnotherBloom(), Is.True);
            }
            finally
            {
                theirs.Unlock();
                ours.Unlock();
            }
        }
    }
}
