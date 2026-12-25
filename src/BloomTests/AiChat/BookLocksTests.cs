using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.AiChat;
using Bloom.Book;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests which books are locked, and when a lock ends. The tests that need the sidebar's
    /// conversation are in AiChatApiTests.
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
            _locks.MustReadAgain += ids =>
            {
                lock (_toReadAgain)
                    _toReadAgain.AddRange(ids);
            };
        }

        [TearDown]
        public void TearDown()
        {
            BookLocks.Current = null;
            _locks.Dispose();
        }

        private bool Lock(string id, string chatId = null, int? processId = null) =>
            _locks.Lock(new[] { (id, @"C:\books\" + id) }, chatId, processId);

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

        // 1 and 2 stand for the programs of two AIs that run in terminals. Windows gives no program such an id.
        [TestCase(null, 1, null, 1, false, TestName = "IsLockedByAnother_SameProgram")]
        [TestCase(null, 1, null, 2, true, TestName = "IsLockedByAnother_AnotherProgram")]
        [TestCase(null, null, null, 2, false, TestName = "IsLockedByAnother_WeCannotTell")]
        [TestCase("chat1", null, "chat1", null, false, TestName = "IsLockedByAnother_SameChat")]
        [TestCase(
            "chat1",
            null,
            null,
            1,
            true,
            TestName = "IsLockedByAnother_TerminalAfterSidebar"
        )]
        [TestCase(
            null,
            1,
            "chat1",
            null,
            true,
            TestName = "IsLockedByAnother_SidebarAfterTerminal"
        )]
        [TestCase(null, 1, "undo", null, true, TestName = "IsLockedByAnother_UndoAfterTerminal")]
        public void IsLockedByAnother_TellsWhoeverElseAsks(
            string chatId,
            int? processId,
            string laterChatId,
            int? laterProcessId,
            bool expected
        )
        {
            _locks.WorkingChatId = chatId;
            Assert.That(Lock("cat", chatId, processId), Is.True, "sanity check");
            Assert.That(
                _locks.IsLockedByAnother("cat", laterChatId, laterProcessId),
                Is.EqualTo(expected)
            );
            Assert.That(_locks.IsLockedByAnother("dog", laterChatId, laterProcessId), Is.False);
        }

        [Test]
        public void Lock_LocksOnlyThoseBooks()
        {
            Assert.That(_locks.IsLocked(@"C:\books\cat"), Is.False, "sanity check");

            Assert.That(Lock("cat"), Is.True);

            Assert.That(_locks.IsLocked(@"C:\Books\Cat"), Is.True, "Windows ignores case");
            Assert.That(_locks.IsLocked(@"C:\books\dog"), Is.False);
            Assert.That(_changes, Is.EqualTo(1));
        }

        [Test]
        public void Lock_SameBookUnderANewFolderName_ReplacesTheOldLock()
        {
            Lock("cat");
            _locks.Lock(new[] { ("cat", @"C:\books\kitten") }, null);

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
        public void Lock_ByTheAiOfAChatThatIsNotWorking_IsRefused()
        {
            Assert.That(Lock("cat", "chat1"), Is.False);
            Assert.That(_locks.All, Is.Empty);

            _locks.WorkingChatId = "chat1";
            Assert.That(Lock("cat", "chat1"), Is.True);
            Assert.That(Lock("dog", "an earlier chat"), Is.False);
        }

        [Test]
        public void ReleaseAllOf_LeavesTheBooksOfAnotherAi()
        {
            _locks.WorkingChatId = "chat1";
            Lock("cat", "chat1");
            Lock("dog");

            _locks.ReleaseAllOf("chat1");

            Assert.That(_locks.All.Select(l => l.Id), Is.EqualTo(new[] { "dog" }));
            Assert.That(_toReadAgain, Is.EqualTo(new[] { "cat" }));
        }

        [Test]
        public void ProgramOfTheAiEnds_EndsItsLock()
        {
            // A program that waits for input that never comes.
            using var program = Process.Start(
                new ProcessStartInfo("cmd.exe", "/c pause")
                {
                    RedirectStandardInput = true,
                    RedirectStandardOutput = true,
                    CreateNoWindow = true,
                }
            );
            Lock("cat", processId: program.Id);
            Lock("dog");
            Assert.That(_locks.All.Count, Is.EqualTo(2), "sanity check");

            program.Kill();

            Assert.That(
                SpinWait.SpinUntil(() => _locks.All.Count == 1, TimeSpan.FromSeconds(20)),
                Is.True,
                "the lock should end with the program"
            );
            Assert.That(_locks.All.Single().Id, Is.EqualTo("dog"));
            Assert.That(
                SpinWait.SpinUntil(
                    () =>
                    {
                        lock (_toReadAgain)
                            return _toReadAgain.Contains("cat");
                    },
                    TimeSpan.FromSeconds(20)
                ),
                Is.True
            );
        }

        [Test]
        public void ProgramOfTheAiIsGoneAlready_LocksAllTheSame()
        {
            // Windows gives a process an id that is a multiple of four.
            Assert.That(Lock("cat", processId: 3), Is.True);
            Assert.That(_locks.All.Count, Is.EqualTo(1));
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

            _locks.Lock(new[] { ("cat", folder) }, null);
            Assert.That(info.IsSaveable, Is.False);

            _locks.ReleaseToReadAgain("cat");
            Assert.That(info.IsSaveable, Is.True);
        }
    }
}
