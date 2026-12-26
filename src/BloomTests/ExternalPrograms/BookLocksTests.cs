using System.Collections.Generic;
using System.IO;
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
        private List<string> _changes;

        [SetUp]
        public void Setup()
        {
            _locks = new BookLocks();
            _changes = new List<string>();
            _locks.Changed += _changes.Add;
        }

        [TearDown]
        public void TearDown()
        {
            BookLocks.Current = null;
            _locks.Dispose();
        }

        private void Lock(string id, int? processId = null) => _locks.Lock(new[] { id }, processId);

        [Test]
        public void Changed_NamesOnlyTheBooksWhoseLockBeganOrEnded()
        {
            _locks.Lock(new[] { "cat", "dog" });
            Assert.That(_changes, Is.EqualTo(new[] { "cat", "dog" }));

            _changes.Clear();
            _locks.Lock(new[] { "dog", "hen" });
            Assert.That(_changes, Is.EqualTo(new[] { "hen" }), "the dog was locked already");

            _changes.Clear();
            _locks.ReleaseToReadAgain("cat");
            _locks.TakeBack("dog");
            _locks.ReleaseToReadAgain("owl");
            Assert.That(_changes, Is.EqualTo(new[] { "cat", "dog" }));
        }

        // 1 and 2 stand for the programs of two AIs.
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
            Assert.That(_locks.IsLocked("cat"), Is.False, "sanity check");

            Lock("cat");

            Assert.That(_locks.IsLocked("cat"), Is.True);
            Assert.That(_locks.IsLocked("dog"), Is.False);
            Assert.That(_changes, Is.EqualTo(new[] { "cat" }));
        }

        [Test]
        public void ReleaseToReadAgain_EndsTheLockOfThatBookOnly()
        {
            Lock("cat");
            Lock("dog");

            _locks.ReleaseToReadAgain("cat");

            Assert.That(_locks.IsLocked("cat"), Is.False);
            Assert.That(_locks.IsLocked("dog"), Is.True);
        }

        [Test]
        public void TakeBack_EndsTheLock_AndIsRememberedUntilTheNextLock()
        {
            Lock("cat");

            Assert.That(_locks.TakeBack("cat"), Is.True);

            Assert.That(_locks.IsLocked("cat"), Is.False);
            Assert.That(_locks.WasTakenBack("cat"), Is.True);
            Lock("cat");
            Assert.That(_locks.WasTakenBack("cat"), Is.False);
        }

        [Test]
        public void TakeBack_AfterTheAiHasFinished_DoesNothing()
        {
            Lock("cat");
            _locks.ReleaseToReadAgain("cat");

            Assert.That(_locks.TakeBack("cat"), Is.False);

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

            Lock(info.Id);
            Assert.That(info.IsSaveable, Is.False);

            _locks.ReleaseToReadAgain(info.Id);
            Assert.That(info.IsSaveable, Is.True);
        }
    }
}
