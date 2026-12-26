using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.Book;
using Bloom.ExternalPrograms;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.ExternalPrograms
{
    /// <summary>
    /// Tests which books are locked, and when a lock ends.
    /// </summary>
    [TestFixture]
    public class BookLocksTests
    {
        private BookLocks _locks;
        private int _changes;
        private List<string> _toReadAgain;

        [SetUp]
        public void Setup()
        {
            _locks = new BookLocks();
            _changes = 0;
            _toReadAgain = new List<string>();
            _locks.Changed += () => _changes++;
            _locks.MustReadAgain += _toReadAgain.Add;
        }

        [TearDown]
        public void TearDown()
        {
            BookLocks.Current = null;
            _locks.Dispose();
        }

        private void Lock(string id, int? processId = null) =>
            _locks.Lock(new[] { (id, @"C:\books\" + id) }, processId);

        [Test]
        public void IsNewsAbout_OnlyWhenTheLockOfThatBookBeganOrEnded()
        {
            using var api = new BookLockApi(_locks, null, null, null, null, null);
            Assert.That(api.IsNewsAbout("cat"), Is.False, "nothing is locked");
            Lock("dog");
            Assert.That(api.IsNewsAbout("cat"), Is.False, "another book was locked");
            Lock("cat");
            Assert.That(api.IsNewsAbout("cat"), Is.True, "locked");
            Assert.That(api.IsNewsAbout("cat"), Is.False, "still locked");
            Assert.That(api.IsNewsAbout(null), Is.False, "no book is selected");
            // The person has selected the dog, which has been locked all the time.
            _locks.TakeBack("dog");
            Assert.That(api.IsNewsAbout("dog"), Is.True, "its lock ended");
        }

        // 1 and 2 stand for the programs of two AIs that run in terminals.
        [TestCase(1, 1, false, TestName = "IsLockedByAnother_SameProgram")]
        [TestCase(1, 2, true, TestName = "IsLockedByAnother_AnotherProgram")]
        [TestCase(null, 2, false, TestName = "IsLockedByAnother_WeCannotTell")]
        public void IsLockedByAnother_TellsWhoeverElseAsks(
            int? processId,
            int laterProcessId,
            bool expected
        )
        {
            Lock("cat", processId);
            Assert.That(_locks.IsLockedByAnother("cat", laterProcessId), Is.EqualTo(expected));
            Assert.That(_locks.IsLockedByAnother("dog", laterProcessId), Is.False);
        }

        [Test]
        public void Lock_LocksOnlyThoseBooks()
        {
            Assert.That(_locks.IsLocked(@"C:\books\cat"), Is.False, "sanity check");

            Lock("cat");

            Assert.That(_locks.IsLocked(@"C:\Books\Cat"), Is.True, "Windows ignores case");
            Assert.That(_locks.IsLocked(@"C:\books\dog"), Is.False);
            Assert.That(_changes, Is.EqualTo(1));
        }

        [Test]
        public void Lock_SameBookUnderANewFolderName_ReplacesTheOldLock()
        {
            Lock("cat");
            _locks.Lock(new[] { ("cat", @"C:\books\kitten") });

            Assert.That(_locks.All.Single().FolderPath, Is.EqualTo(@"C:\books\kitten"));
        }

        [Test]
        public void ReleaseToReadAgain_EndsTheLock_AndLeavesTheReadingToTheCaller()
        {
            Lock("cat");
            Lock("dog");

            _locks.ReleaseToReadAgain("cat");

            Assert.That(_locks.All.Select(l => l.Id), Is.EqualTo(new[] { "dog" }));
            Assert.That(_toReadAgain, Is.Empty);
        }

        [Test]
        public void TakeBack_EndsTheLockAndHasTheBookReadAgain_AndIsRememberedUntilTheNextLock()
        {
            Lock("cat");

            _locks.TakeBack("cat");

            Assert.That(_locks.All, Is.Empty);
            Assert.That(_toReadAgain, Is.EqualTo(new[] { "cat" }));
            Assert.That(_locks.WasTakenBack("cat"), Is.True);
            Lock("cat");
            Assert.That(_locks.WasTakenBack("cat"), Is.False);
        }

        [Test]
        public void TakeBack_AfterTheAiHasFinished_DoesNothing()
        {
            Lock("cat");
            _locks.ReleaseToReadAgain("cat");

            _locks.TakeBack("cat");

            Assert.That(_toReadAgain, Is.Empty);
            Assert.That(_locks.WasTakenBack("cat"), Is.False);
        }

        [Test]
        public void LockedBook_CannotBeSaved_UntilTheLockEnds()
        {
            using var collection = new TemporaryFolder("BookLocksTests");
            var folder = Path.Combine(collection.FolderPath, "cat");
            Directory.CreateDirectory(folder);
            var info = new BookInfo(folder, true, EditableCollectionSaveContext.Singleton);
            Assert.That(info.IsSaveable, Is.True, "sanity check: no collection is open");
            BookLocks.Current = _locks;
            Assert.That(info.IsSaveable, Is.True, "sanity check: no book is locked");

            _locks.Lock(new[] { ("cat", folder) });
            Assert.That(info.IsSaveable, Is.False);

            _locks.ReleaseToReadAgain("cat");
            Assert.That(info.IsSaveable, Is.True);
        }
    }
}
