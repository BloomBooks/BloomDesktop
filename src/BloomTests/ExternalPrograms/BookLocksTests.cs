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

        private bool Lock(string id, int? processId = null, string chatId = null) =>
            _locks.Lock(new[] { (id, @"C:\books\" + id) }, processId, chatId);

        private void LockAll(params string[] ids) =>
            _locks.Lock(ids.Select(id => (id, @"C:\books\" + id)));

        [Test]
        public void Changed_NamesOnlyTheBooksWhoseLockBeganOrEnded()
        {
            LockAll("cat", "dog");
            Assert.That(_changes, Is.EqualTo(new[] { "cat", "dog" }));

            _changes.Clear();
            LockAll("dog", "hen");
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

        [TestCase("chat1", null, "chat1", null, false, TestName = "IsLockedByAnother_SameChat")]
        [TestCase("chat1", null, null, 1, true, TestName = "IsLockedByAnother_TerminalAfterChat")]
        [TestCase(null, 1, "chat1", null, true, TestName = "IsLockedByAnother_ChatAfterTerminal")]
        [TestCase(null, 1, "undo", null, true, TestName = "IsLockedByAnother_UndoAfterTerminal")]
        public void IsLockedByAnother_TellsTheAssistantsAiFromOthers(
            string chatId,
            int? processId,
            string laterChatId,
            int? laterProcessId,
            bool expected
        )
        {
            _locks.WorkingChatId = chatId;
            Assert.That(Lock("cat", processId, chatId), Is.True, "sanity check");
            Assert.That(
                _locks.IsLockedByAnother("cat", laterProcessId, laterChatId),
                Is.EqualTo(expected)
            );
            Assert.That(_locks.IsLockedByAnother("dog", laterProcessId, laterChatId), Is.False);
        }

        [Test]
        public void Lock_ByTheAiOfAChatThatIsNotWorking_IsRefused()
        {
            Assert.That(Lock("cat", chatId: "chat1"), Is.False);
            Assert.That(_locks.All, Is.Empty);

            _locks.WorkingChatId = "chat1";
            Assert.That(Lock("cat", chatId: "chat1"), Is.True);
            Assert.That(Lock("dog", chatId: "an earlier chat"), Is.False);
        }

        [Test]
        public void Lock_SameBookUnderANewFolderName_ReplacesTheOldLock()
        {
            Lock("cat");
            _locks.Lock(new[] { ("cat", @"C:\books\kitten") });

            Assert.That(_locks.All.Single().FolderPath, Is.EqualTo(@"C:\books\kitten"));
        }

        [Test]
        public void ReleaseAllOf_LeavesTheBooksOfAnotherAi_AndHasTheOthersReadAgain()
        {
            var toReadAgain = new List<string>();
            _locks.MustReadAgain += toReadAgain.AddRange;
            _locks.WorkingChatId = "chat1";
            Lock("cat", chatId: "chat1");
            Lock("dog");
            _changes.Clear();

            _locks.ReleaseAllOf("chat1");

            Assert.That(_locks.All.Select(l => l.Id), Is.EqualTo(new[] { "dog" }));
            Assert.That(toReadAgain, Is.EqualTo(new[] { "cat" }));
            Assert.That(_changes, Is.EqualTo(new[] { "cat" }));
        }

        [TestCase(null, true, false)]
        [TestCase("chat1", false, true)]
        [TestCase(BookLocks.kUndo, false, false)]
        [TestCase(BookLocks.kUpload, false, false)]
        public void TakeBack_StopsOnlyTheAssistantsAi_WhichThenEndsTheLock(
            string chatId,
            bool isTaken,
            bool mustStop
        )
        {
            var stopped = new List<string>();
            _locks.MustStop += stopped.Add;
            _locks.WorkingChatId = chatId;
            Lock("cat", chatId: chatId);

            Assert.That(_locks.TakeBack("cat"), Is.EqualTo(isTaken));

            Assert.That(_locks.IsLocked("cat"), Is.EqualTo(!isTaken));
            Assert.That(_locks.WasTakenBack("cat"), Is.EqualTo(isTaken));
            Assert.That(stopped, Is.EqualTo(mustStop ? new[] { chatId } : new string[0]));
        }

        [TestCase(null, "otherAi")]
        [TestCase("chat1", "assistant")]
        [TestCase(BookLocks.kUndo, "undo")]
        [TestCase(BookLocks.kUpload, "upload")]
        public void WhoLockedInOpenCollection_TellsThePages(string chatId, string expected)
        {
            BookLocks.Current = _locks;
            _locks.WorkingChatId = chatId;
            Lock("cat", chatId: chatId);
            Assert.That(BookLocks.WhoLockedInOpenCollection("cat"), Is.EqualTo(expected));
            Assert.That(BookLocks.WhoLockedInOpenCollection("dog"), Is.Null);
            Assert.That(BookLocks.WhoLockedInOpenCollection(null), Is.Null);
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
