using System.Collections.Generic;
using System.IO;
using System.Linq;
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
            Assert.That(failures.Single().Ok, Is.False);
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
                    MakeBook(_root.FolderPath, "Staging"),
                },
                failures
            );

            Assert.That(found, Is.Empty);
            Assert.That(
                failures.Select(f => f.Error),
                Is.EqualTo(
                    new[]
                    {
                        "there is no book here, and no collection with books",
                        "there is no book here, and no collection with books",
                        "there is no .bloomCollection file beside this book's folder",
                    }
                )
            );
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
    }
}
