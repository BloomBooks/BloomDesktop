using System;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.TeamCollection;
using Bloom.Utils;
using BloomTemp;
using BloomTests.DataBuilders;
using Moq;
using NUnit.Framework;
using SIL.IO;
using Directory = System.IO.Directory;
using File = System.IO.File;

namespace BloomTests.TeamCollection
{
    // While this makes considerable use of FolderTeamCollection, the tests here are focused on the code in the TeamCollection class.
    // Some of the code in TeamCollection is more easily tested by methods in FolderTeamCollectionTests. Most of the tests
    // here focus on SyncAtStartup.
    // Note: in a very early version, TeamCollection was called TeamRepo. While we've mostly gotten rid of the 'repo'
    // name, it was extensively used in test comments to indicate "the version of X in the shared location". I don't have
    // a better short name for that so for now I have kept it.
    public class TeamCollectionTests
    {
        private TemporaryFolder _sharedFolder;
        private TemporaryFolder _collectionFolder;
        private FolderTeamCollection _collection;
        private Mock<ITeamCollectionManager> _mockTcManager;
        private TeamCollectionMessageLog _tcLog;

        [SetUp]
        public void Setup()
        {
            TeamCollectionManager.ForceCurrentUserForTests("me@somewhere.org");

            _sharedFolder = new TemporaryFolder("TeamCollection_Shared");
            _collectionFolder = new TemporaryFolder("TeamCollection_Local");
            _tcLog = new TeamCollectionMessageLog(
                TeamCollectionManager.GetTcLogPathFromLcPath(_collectionFolder.FolderPath)
            );
            FolderTeamCollection.CreateTeamCollectionLinkFile(
                _collectionFolder.FolderPath,
                _sharedFolder.FolderPath
            );

            _mockTcManager = new Mock<ITeamCollectionManager>();
            _collection = new FolderTeamCollection(
                _mockTcManager.Object,
                _collectionFolder.FolderPath,
                _sharedFolder.FolderPath,
                _tcLog
            );
            _collection.CollectionId = Bloom.TeamCollection.TeamCollection.GenerateCollectionId();
        }

        [TearDown]
        public void TearDown()
        {
            TeamCollectionManager.ForceCurrentUserForTests(null);
            _collectionFolder.Dispose();
            _sharedFolder.Dispose();
        }

        [Test]
        public void GetLikelyLocalPathForBookId_RemotelyRenamedBook_ReturnsPathWithNewName()
        {
            const string oldName = "My old name";
            const string newName = "My new name";

            var bookFolderPath = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(oldName)
                .Build()
                .BuiltBookFolderPath;
            _collection.PutBook(bookFolderPath);

            var oldRepoPath = Path.Combine(_sharedFolder.FolderPath, "Books", oldName + ".bloom");
            var newRepoPath = Path.Combine(_sharedFolder.FolderPath, "Books", newName + ".bloom");
            RobustFile.Move(oldRepoPath, newRepoPath);

            var bookId = BookMetaData.FromFolder(bookFolderPath)?.Id;
            Assert.That(bookId, Is.Not.Null.And.Not.Empty);

            var resolvedPath = _collection.GetLikelyLocalPathForBookId(bookId);
            Assert.That(
                resolvedPath,
                Is.EqualTo(Path.Combine(_collectionFolder.FolderPath, newName))
            );
        }

        [Test]
        public void HandleNewBook_CreatesNewStuffMessage()
        {
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle("My new book")
                .Build(); // Writes the book to disk based on the above specified values
            string bookFolderPath = bookBuilder.BuiltBookFolderPath; // Gets the location the book was written to

            _collection.PutBook(bookFolderPath);
            SIL.IO.RobustIO.DeleteDirectoryAndContents(bookFolderPath);
            var prevMessages = _tcLog.Messages.Count;

            // SUT: We're mainly testing HandleNewbook, but it's convenient to check that this method calls it properly.
            _collection.QueuePendingBookChange(
                new NewBookEventArgs() { BookFileName = "My new book.bloom" }
            );
            _collection.HandleRemoteBookChangesOnIdle(null, new EventArgs());

            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.NewStuff)
            );
        }

        [Test]
        public void HandleModifiedFile_NoLocalBook_DoesNothing()
        {
            // Setup //
            // Simulate that a book appeared remotely. We should eventually get a created notice.
            // Sometimes, for reasons we don't fully understand, we get a modified notice
            // first. Or the book might be modified again before we fetch it. In any case,
            // we don't need modify messages until we fetch a local copy.
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build(); // Writes the book to disk based on the above specified values
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            // pretending we had nothing local before the change.
            RobustIO.DeleteDirectory(bookFolderPath, true);

            // Anticipate verification
            var prevMessages = _tcLog.Messages.Count;
            _mockTcManager
                .Setup(m => m.RaiseBookStatusChanged(It.IsAny<BookStatusChangeEventArgs>()))
                .Throws(new ArgumentException("RaiseBookStatus should not be called"));

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages));
        }

        // TODO: Add a test for GivenModifiedToCheckedOutByOther. But, getting it set up has been proving more thorny than worth right now
        [Test]
        public void HandleModifiedFile_NoConflictBookNotChangedCheckedOutRemoved_RaisesCheckedOutByNoneButNoNewStuffMessage()
        {
            // Setup //
            // Simulate (sort of) that a book was just overwritten with the following new contents,
            // including that book.status does not indicate it's checked out
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build(); // Writes the book to disk based on the above specified values
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            // pretending this is what it was before the change.
            _collection.WriteLocalStatus(bookFolderName, status.WithLockedBy("fred@somewhere.org"));
            var prevMessages = _tcLog.Messages.Count;

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            var eventArgs = (BookStatusChangeEventArgs)_mockTcManager.Invocations[0].Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.None));

            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages));
        }

        [Test]
        public void HandleModifiedFile_NoConflictBookChangedNotCheckedOut_RaisesCheckedOutByNoneAndNewStuffMessage()
        {
            // Simulate (sort of) that a book was just overwritten with the following new contents,
            // including that book.status does not indicate it's checked out
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .WithHtm("This is pretending to be new content from remote")
                .Build();

            string bookFolderPath = bookBuilder.BuiltBookFolderPath;
            var status = _collection.PutBook(bookFolderPath);
            RobustFile.WriteAllText(
                bookBuilder.BuiltBookHtmPath,
                "This is pretending to be old content"
            );
            // pretending this is what it was before the change.
            _collection.WriteLocalStatus(
                bookFolderName,
                status.WithChecksum(
                    Bloom.TeamCollection.TeamCollection.MakeChecksum(bookFolderPath)
                )
            );
            var prevMessages = _tcLog.Messages.Count;

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            var eventArgs = (BookStatusChangeEventArgs)_mockTcManager.Invocations[0].Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.None));

            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.NewStuff)
            );
        }

        [Test]
        public void HandleModifiedFile_NoConflictBookCheckedOutRemotely_RaisesCheckedOutByOtherButNoNewStuffMessage()
        {
            // Setup //
            // Simulate (sort of) that a book was just overwritten with the following new contents,
            // including that book.status indicates a remote checkout
            const string bookFolderName = "My other book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            _collection.PutBook(bookFolderPath);
            _collection.AttemptLock("My other book", "nancy@somewhere.com");
            // Enhance: to make it more realistic, we could write a not-checked-out-here local status,
            // but it's not necessary for producing the effects we want to test here.
            var prevMessages = _tcLog.Messages.Count;

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            var eventArgs = (BookStatusChangeEventArgs)
                _mockTcManager.Invocations.Last().Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.Other));

            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages)); // checksums didn't change
        }

        [Test]
        public void HandleModifiedFile_CheckedOutToMe_RemotelyToOther_RaisesCheckedOutByOtherAndErrorMessage()
        {
            // Setup //
            // Simulate a book was just overwritten with contents indicating a remote checkout,
            // while locally it is checked out to me.
            const string bookFolderName = "My conflict book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            TeamCollectionManager.ForceCurrentUserForTests("me@somewhere.org");

            _collection.PutBook(bookFolderPath);
            // Temporarily, it looks locked by Nancy in both places.
            _collection.AttemptLock("My conflict book", "nancy@somewhere.com");
            var status = _collection
                .GetStatus("My conflict book")
                .WithLockedBy(TeamCollectionManager.CurrentUser);
            // Now it is locally checked out to me. (The state changes are in the opposite order to what
            // we're trying to simulate, because we don't have an easy way to change remote checkout status without
            // changing local status to match at the same time.)
            _collection.WriteLocalStatus("My conflict book", status);
            var prevMessages = _tcLog.Messages.Count;

            // System Under Test...basically HandleModifiedFile, but this is a convenient place to
            // make sure we take the right path through this calling method.
            _collection.QueuePendingBookChange(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );
            _collection.HandleRemoteBookChangesOnIdle(null, new EventArgs());

            // Verification
            var eventArgs = (BookStatusChangeEventArgs)_mockTcManager.Invocations[2].Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.Other));

            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.Error)
            );
            Assert.That(
                _tcLog.Messages[prevMessages].L10NId,
                Is.EqualTo("TeamCollection.ConflictingCheckout")
            );
            TeamCollectionManager.ForceCurrentUserForTests(null);
        }

        [Test]
        public void HandleModifiedFile_CheckedOutToMe_ContentChangedRemotely_RaisesCheckedOutByNoneAndErrorMessage()
        {
            // Setup //
            // Simulate a book that was checked out and modified by me, but then we get a remote change
            // notification.
            const string bookFolderName = "My conflicting change book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .WithHtm("We will be simulating a remote change to this.")
                .Build();

            string bookFolderPath = bookBuilder.BuiltBookFolderPath;
            string bookPath = bookBuilder.BuiltBookHtmPath;

            _collection.PutBook(bookFolderPath);
            var pathToBookFileInRepo = _collection.GetPathToBookFileInRepo(bookFolderName);
            // Save the data we will eventually write back to the .bloom file to simulate the remote change.
            var remoteContent = RobustFile.ReadAllBytes(pathToBookFileInRepo);

            _collection.AttemptLock(bookFolderName);
            RobustFile.WriteAllText(bookPath, "Pretend this was the state when we checked it out.");
            _collection.PutBook(bookFolderPath);

            RobustFile.WriteAllText(
                bookPath,
                "This is a further change locally, not checked in anywhere"
            );

            // But now it's been changed remotely to the other state. (Ignore the fact that it was a previous local state;
            // that was just a trick to get a valid alternative state.)
            RobustFile.WriteAllBytes(pathToBookFileInRepo, remoteContent);

            var prevMessages = _tcLog.Messages.Count;

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            var eventArgs = (BookStatusChangeEventArgs)_mockTcManager.Invocations[0].Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.None));

            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.Error)
            );
            Assert.That(
                _tcLog.Messages[prevMessages].L10NId,
                Is.EqualTo("TeamCollection.EditedFileChangedRemotely")
            );
        }

        [Test]
        public void HandleModifiedFile_BookCopiedDuringSync_DropboxTwoPhaseDelivery_AutoRecopiesAndSendsReload_NoNewStuff()
        {
            // Verifies the Dropbox two-phase delivery fix. When a book is remotely renamed, Dropbox
            // sometimes delivers it in two writes: Phase 1 has the correct folder name but Phase 1
            // content (old title in HTML). Phase 2, arriving seconds later, has the final content.
            // SyncAtStartup copies Phase 1 via CopyBookFromRepoToLocal, which tracks the book in
            // _booksCopiedDuringSync. When the watcher fires for Phase 2, HandleModifiedFile should
            // silently re-copy from the repo and send bookContent/reload, rather than writing a
            // NewStuff message that would force the user to click Reload a second time.

            // Setup //
            const string bookFolderName = "Phase Two Book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .WithHtm("<html>Phase 1 content</html>")
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            // Put Phase 1 in the repo and record its status (checksum)
            _collection.PutBook(bookFolderPath);
            var phase1Status = _collection.GetLocalStatus(bookFolderName);

            // Simulate SyncAtStartup copying Phase 1 — sets _syncIsRunning so that
            // CopyBookFromRepoToLocal populates _booksCopiedDuringSync as it does during real sync
            _collection.TestOnly_BeginFakeSync();
            Assert.That(
                _collection.CopyBookFromRepoToLocal(bookFolderName),
                Is.Null,
                "CopyBookFromRepoToLocal should succeed (sanity)"
            );
            Assert.That(
                _collection.HasBeenChangedRemotely(bookFolderName),
                Is.False,
                "Book is not yet changed remotely immediately after copy (sanity)"
            );

            // Simulate Phase 2 arriving in the repo: update the book content in the repo
            RobustFile.WriteAllText(bookBuilder.BuiltBookHtmPath, "<html>Phase 2 content</html>");
            _collection.PutBook(bookFolderPath); // overwrites repo with Phase 2; also updates local status

            // Reset local status to Phase 1 checksum — local is "behind" the repo, as if
            // Phase 2 arrived after sync had already recorded Phase 1 as current
            _collection.WriteLocalStatus(bookFolderName, phase1Status);

            Assert.That(
                _collection.HasBeenChangedRemotely(bookFolderName),
                Is.True,
                "Phase 2 in repo now differs from Phase 1 local status (sanity)"
            );

            var prevMessages = _tcLog.Messages.Count;

            // System Under Test //
            _collection.HandleModifiedFile(
                new BookRepoChangeEventArgs() { BookFileName = $"{bookFolderName}.bloom" }
            );

            // Verification
            // No NewStuff message — the update was handled silently, no second Reload needed
            Assert.That(
                _tcLog.Messages.Count,
                Is.EqualTo(prevMessages),
                "No new log messages: no Reload button should appear"
            );

            // The preview iframe must be told to refresh from disk
            _mockTcManager.Verify(m => m.SendBookContentReload(), Times.Once());

            // The book is now up-to-date locally (Phase 2 was re-copied)
            Assert.That(
                _collection.GetLocalStatus(bookFolderName).checksum,
                Is.EqualTo(_collection.GetStatus(bookFolderName).checksum),
                "Local checksum matches repo after auto-recopy"
            );
            Assert.That(
                _collection.HasBeenChangedRemotely(bookFolderName),
                Is.False,
                "Book is no longer considered changed remotely after auto-recopy"
            );
        }

        [Test]
        public void SyncAtStartup_BookChangedByTeammate_TellsUiToReadStatusOnceBookIsUpToDate()
        {
            // After a Reload, the Collections tab may read the selected book's status while the sync
            // is still running, and be told that the book was changed remotely. Unless the sync tells
            // it to read the status again once the book is up to date, the status panel keeps asking
            // for a reload that has already happened (BL-17493).

            // Setup //
            const string bookFolderName = "Teammate's Book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .WithHtm("<html>before the teammate's check-in</html>")
                .Build();
            _collection.PutBook(bookBuilder.BuiltBookFolderPath, checkin: true);
            var statusBeforeCheckIn = _collection.GetLocalStatus(bookFolderName);

            // A teammate checks in a changed version: the repo has it, and the local copy does not.
            RobustFile.WriteAllText(
                bookBuilder.BuiltBookHtmPath,
                "<html>after the teammate's check-in</html>"
            );
            _collection.PutBook(bookBuilder.BuiltBookFolderPath, checkin: true);
            _collection.WriteLocalStatus(bookFolderName, statusBeforeCheckIn);
            Assert.That(
                _collection.HasBeenChangedRemotely(bookFolderName),
                Is.True,
                "Before the sync, the status panel is told the book needs a reload (sanity)"
            );

            // Null until the sync tells the UI to read the status; then whether the book still
            // looked changed remotely at that moment.
            bool? changedRemotelyWhenUiTold = null;
            _mockTcManager
                .Setup(m => m.SendBookStatusReload())
                .Callback(() =>
                    changedRemotelyWhenUiTold = _collection.HasBeenChangedRemotely(bookFolderName)
                );

            // System Under Test //
            _collection.SyncAtStartup(new ProgressSpy());

            // Verification //
            Assert.That(
                changedRemotelyWhenUiTold,
                Is.False,
                "Once the book is up to date, the sync should tell the UI to read the status again"
            );
        }

        [Test]
        public void HandleBookRename_CheckedOutToMe_FixesStatusProperly()
        {
            // Setup //
            const string originalBookName = "Hello. Goodbye!";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(originalBookName)
                .WithHtm("<html><body>This is just a dummy</body></html>")
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;
            string htmlPath = bookBuilder.BuiltBookHtmPath;

            TeamCollectionManager.ForceCurrentUserForTests("steve@somewhere.org");
            _collection.PutBook(bookFolderPath);

            var locked = _collection.AttemptLock(originalBookName);

            Assert.That(locked, Is.True, "successfully checked out book to steve@somewhere.org");

            // SUT: rename changes status in local collection folder, but not in shared repo folder
            const string newBookName = "Testing is Fun. Sometimes";
            var newBookFolderPath = Path.Combine(_collectionFolder.FolderPath, newBookName);
            File.Move(htmlPath, Path.Combine(bookFolderPath, newBookName + ".htm"));
            Directory.Move(bookFolderPath, newBookFolderPath);

            _collection.HandleBookRename(originalBookName, newBookName);
            var newStatus = _collection.GetLocalStatus(newBookName);
            var repoStatus = _collection.GetStatus(newBookName);

            Assert.That(newStatus, Is.Not.Null, "local status of renamed book is not null");
            Assert.That(repoStatus, Is.Not.Null, "repo status of renamed book is not null");
            Assert.That(
                newStatus.checksum,
                Is.EqualTo(repoStatus.checksum),
                "checksums of local and remote match after rename"
            );
            Assert.That(
                newStatus.lockedBy,
                Is.EqualTo(repoStatus.lockedBy),
                "lockedBy of local and remote match after rename"
            );
            Assert.That(
                newStatus.lockedWhen,
                Is.EqualTo(repoStatus.lockedWhen),
                "lockedWhen of local and remote match after rename"
            );
            Assert.That(
                newStatus.lockedWhere,
                Is.EqualTo(repoStatus.lockedWhere),
                "lockedWhere of local and remote match after rename"
            );
            Assert.That(
                newStatus.oldName,
                Is.EqualTo(originalBookName),
                "local status has original name in oldName field after rename"
            );
            Assert.That(
                repoStatus.oldName,
                Is.Null,
                "repo status still has null oldName field after rename"
            );
        }

        [Test]
        public void HandleBookRename_CaseChangeOnly_WorksRight()
        {
            // Setup //
            const string originalBookName = "A new book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(originalBookName)
                .WithHtm("<html><body>This is just a dummy</body></html>")
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;
            string htmlPath = bookBuilder.BuiltBookHtmPath;

            TeamCollectionManager.ForceCurrentUserForTests("steve@somewhere.org");
            _collection.PutBook(bookFolderPath);

            var locked = _collection.AttemptLock(originalBookName);

            Assert.That(locked, Is.True, "successfully checked out book to steve@somewhere.org");

            // SUT: rename changes status in local collection folder, but not in shared repo folder
            const string newBookName = "A New Book";
            var newBookFolderPath = Path.Combine(_collectionFolder.FolderPath, newBookName);
            File.Move(htmlPath, Path.Combine(bookFolderPath, newBookName + ".htm"));
            // renaming directory doesn't work when names are 'the same'
            var tempPath = Path.Combine(_collectionFolder.FolderPath, "tempxxyy");
            Directory.Move(bookFolderPath, tempPath);
            Directory.Move(tempPath, newBookFolderPath);

            _collection.HandleBookRename(originalBookName, newBookName);

            _collection.PutBook(newBookFolderPath, true);

            var newRepoPath = Path.Combine(
                _sharedFolder.FolderPath,
                "Books",
                newBookName + ".bloom"
            );
            // It should not have been deleted! This is a regression test for BL-10156.
            // The danger is that Windows considers the old and new names the same, so after
            // we move the file to the new name, if we go to delete the old name, we get rid of the new one.
            Assert.That(File.Exists(newRepoPath));

            // Did it get renamed?
            var matchingFiles = Directory
                .EnumerateFiles(
                    Path.Combine(_sharedFolder.FolderPath, "Books"),
                    newBookName + ".bloom"
                )
                .ToArray();
            Assert.That(
                matchingFiles[0],
                Is.EqualTo(Path.Combine(_sharedFolder.FolderPath, "Books", newBookName + ".bloom"))
            );

            var newStatus = _collection.GetLocalStatus(newBookName);
            var repoStatus = _collection.GetStatus(newBookName);

            Assert.That(newStatus, Is.Not.Null, "local status of renamed book is not null");
            Assert.That(repoStatus, Is.Not.Null, "repo status of renamed book is not null");
            Assert.That(
                newStatus.checksum,
                Is.EqualTo(repoStatus.checksum),
                "checksums of local and remote match after rename"
            );
            Assert.That(
                newStatus.lockedBy,
                Is.EqualTo(null),
                "lockedBy of local and remote match after rename"
            );
            Assert.That(
                newStatus.oldName,
                Is.Null,
                "local status has original name cleared after commit"
            );
        }

        [TestCase(null)]
        [TestCase("someone.else@nowhere.org")]
        public void HandleDeletedFile_NoConflictBook_DeletesAndRaisesCheckedOutByDeletedButNoMessage(
            string checkedOutTo
        )
        {
            // Simulate that a book was just deleted in the repo
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            if (checkedOutTo != null)
                _collection.AttemptLock(bookFolderName, checkedOutTo);
            _collection.DeleteBookFromRepo(bookFolderPath);

            var prevMessages = _tcLog.Messages.Count;
            var prevInvocations = _mockTcManager.Invocations.Count;

            // System Under Test //
            _collection.HandleDeletedRepoFile($"{bookFolderName}.bloom");

            // Verification
            // (This is a bit fragile, as it depends on how many times the method calls ANY function in the
            // mock TC manager, and in what order. Currently we call it once to ask for a book selection,
            // and then, (the call we're interested in) to raise book status changed.
            Assert.That(_mockTcManager.Invocations.Count, Is.EqualTo(prevInvocations + 2));
            var eventArgs = (BookStatusChangeEventArgs)
                _mockTcManager.Invocations[prevInvocations + 1].Arguments[0];
            Assert.That(eventArgs.CheckedOutByWhom, Is.EqualTo(CheckedOutBy.Deleted));
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages));
            Assert.That(
                Directory.Exists(bookFolderPath),
                Is.False,
                "The local book should have been deleted"
            );
        }

        [Test]
        public void DeleteBookFromRepo_CreatesTombstone()
        {
            const string bookFolderName = "Delete away";

            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            _collection.DeleteBookFromRepo(bookFolderPath);
            Assert.That(_collection.KnownToHaveBeenDeleted("Delete away"), Is.True);
        }

        [Test]
        public void DeleteBookFromRepo_RenamedBeforeCheckin_DeletesOldRepoFileAndCreatesTombstone()
        {
            const string originalBookName = "Old TC Name";
            const string renamedBookName = "New Local Name";

            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(originalBookName)
                .WithHtm("<html><body>This is just a dummy</body></html>")
                .Build();
            var originalBookFolderPath = bookBuilder.BuiltBookFolderPath;
            var originalHtmlPath = bookBuilder.BuiltBookHtmPath;

            TeamCollectionManager.ForceCurrentUserForTests("steve@somewhere.org");
            _collection.PutBook(originalBookFolderPath);
            var locked = _collection.AttemptLock(originalBookName);
            Assert.That(locked, Is.True, "successfully checked out book to steve@somewhere.org");

            var renamedBookFolderPath = Path.Combine(_collectionFolder.FolderPath, renamedBookName);
            File.Move(
                originalHtmlPath,
                Path.Combine(originalBookFolderPath, renamedBookName + ".htm")
            );
            Directory.Move(originalBookFolderPath, renamedBookFolderPath);
            _collection.HandleBookRename(originalBookName, renamedBookName);

            var oldRepoPath = Path.Combine(
                _sharedFolder.FolderPath,
                "Books",
                originalBookName + ".bloom"
            );
            var newRepoPath = Path.Combine(
                _sharedFolder.FolderPath,
                "Books",
                renamedBookName + ".bloom"
            );
            Assert.That(
                File.Exists(oldRepoPath),
                Is.True,
                "old repo file should exist before delete"
            );
            Assert.That(
                File.Exists(newRepoPath),
                Is.False,
                "new repo file should not exist before delete"
            );

            _collection.DeleteBookFromRepo(renamedBookFolderPath);

            Assert.That(File.Exists(oldRepoPath), Is.False, "old repo file should be deleted");
            Assert.That(File.Exists(newRepoPath), Is.False, "new repo file should still not exist");
            Assert.That(
                _collection.KnownToHaveBeenDeleted(renamedBookName),
                Is.True,
                "tombstone should be created for the deleted book"
            );
        }

        [Test]
        public void DeleteBookFromRepo_StaleStatusFromAnotherCollection_IgnoresOldName()
        {
            const string currentBookName = "Current Book";
            const string wrongOldName = "Wrong Old Name";

            var currentBookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(currentBookName)
                .WithHtm("<html><body>This is just a dummy</body></html>")
                .Build();
            var currentBookFolderPath = currentBookBuilder.BuiltBookFolderPath;

            var wrongBookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(wrongOldName)
                .WithHtm("<html><body>This is just a dummy</body></html>")
                .Build();
            var wrongBookFolderPath = wrongBookBuilder.BuiltBookFolderPath;

            _collection.PutBook(currentBookFolderPath);
            _collection.PutBook(wrongBookFolderPath);

            _collection.WriteLocalStatus(
                currentBookName,
                new BookStatus().WithOldName(wrongOldName),
                collectionId: "not-this-collection"
            );

            var currentRepoPath = Path.Combine(
                _sharedFolder.FolderPath,
                "Books",
                currentBookName + ".bloom"
            );
            var wrongRepoPath = Path.Combine(
                _sharedFolder.FolderPath,
                "Books",
                wrongOldName + ".bloom"
            );
            Assert.That(
                File.Exists(currentRepoPath),
                Is.True,
                "current repo book should exist before delete"
            );
            Assert.That(
                File.Exists(wrongRepoPath),
                Is.True,
                "wrong repo book should exist before delete"
            );

            _collection.DeleteBookFromRepo(currentBookFolderPath);

            Assert.That(
                File.Exists(currentRepoPath),
                Is.False,
                "current repo book should be deleted"
            );
            Assert.That(
                File.Exists(wrongRepoPath),
                Is.True,
                "stale oldName must not delete a different repo book"
            );
            Assert.That(_collection.KnownToHaveBeenDeleted(currentBookName), Is.True);
            Assert.That(_collection.KnownToHaveBeenDeleted(wrongOldName), Is.False);
        }

        [Test]
        public void HandleDeletedFile_BookNotDeleted_DoesNothing()
        {
            // Simulate that a book was reported as deleted in the repo, but actually, it's still there
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);

            var prevMessages = _tcLog.Messages.Count;
            var prevInvocations = _mockTcManager.Invocations.Count;

            // System Under Test: a spurious notification //
            _collection.HandleDeletedRepoFile($"{bookFolderName}.bloom");

            // Verification
            Assert.That(_mockTcManager.Invocations.Count, Is.EqualTo(prevInvocations));
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages));
            Assert.That(
                Directory.Exists(bookFolderPath),
                Is.True,
                "The local book should not have been deleted"
            );
        }

        [Test]
        public void HandleDeletedFile_BookDeletedButNoTombstone_DoesNothing()
        {
            // Simulate that a book is reported as deleted in the repo (and it is), but there is no tombstone
            const string bookFolderName = "My other book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);

            // Delete but do NOT make tombstone
            _collection.DeleteBookFromRepo(bookFolderPath, false);

            var prevMessages = _tcLog.Messages.Count;
            var prevInvocations = _mockTcManager.Invocations.Count;

            // System Under Test: a valid notification, but one we want to ignore //
            _collection.HandleDeletedRepoFile($"{bookFolderName}.bloom");

            // Verification
            Assert.That(_mockTcManager.Invocations.Count, Is.EqualTo(prevInvocations));
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages));
            Assert.That(
                Directory.Exists(bookFolderPath),
                Is.True,
                "The local book should not have been deleted"
            );
        }

        [Test]
        public void HandleDeletedFile_ConflictBookDeleted_LogsProblem()
        {
            // Simulate that a book which is checked out here was just deleted in the repo
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            _collection.AttemptLock(bookFolderName);
            // But, in spite of that, it's gone!
            _collection.DeleteBookFromRepo(bookFolderPath);

            var prevMessages = _tcLog.Messages.Count;
            var prevInvocations = _mockTcManager.Invocations.Count;

            // System Under Test //
            _collection.HandleDeletedRepoFile($"{bookFolderName}.bloom");

            // Verification
            Assert.That(_mockTcManager.Invocations.Count, Is.EqualTo(prevInvocations));
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages + 1));
            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.ErrorNoReload)
            );
            Assert.That(
                Directory.Exists(bookFolderPath),
                Is.True,
                "The local book should not have been deleted"
            );
        }

        [Test]
        public void HandleDeletedFile_BookSelected_LogsProblem()
        {
            // Simulate that a book which is currently selected was just deleted in the repo
            const string bookFolderName = "My book";
            var bookBuilder = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle(bookFolderName)
                .Build();
            string bookFolderPath = bookBuilder.BuiltBookFolderPath;

            var status = _collection.PutBook(bookFolderPath);
            // But, although we have all the status to indicate it is in the repo, it's gone!
            _collection.DeleteBookFromRepo(bookFolderPath);

            // But it can't go away locally...it's the selected book!
            var book = new Mock<Bloom.Book.Book>();
            book.Setup(m => m.FolderPath).Returns(bookFolderPath);
            var selection = new Mock<BookSelection>();
            selection.Setup(m => m.CurrentSelection).Returns(book.Object);
            _mockTcManager.Setup(m => m.BookSelection).Returns(selection.Object);

            var prevMessages = _tcLog.Messages.Count;
            var prevInvocations = _mockTcManager.Invocations.Count;

            // System Under Test //
            _collection.HandleDeletedRepoFile($"{bookFolderName}.bloom");

            // Verification
            Assert.That(_tcLog.Messages.Count, Is.EqualTo(prevMessages + 1));
            Assert.That(
                _tcLog.Messages[prevMessages].MessageType,
                Is.EqualTo(MessageAndMilestoneType.Error)
            );
            Assert.That(
                Directory.Exists(bookFolderPath),
                Is.True,
                "The local book should not have been deleted"
            );
        }

        [TestCase("", null)]
        [TestCase(
            @"{""a11y_NoEssentialInfoByColor"":false,""a11y_NoTextIncludedInAnyImages"":false,""bookInstanceId"":""d62ce553-5ad3-4857-a33a-6d4092840018"",""suitableForMakingShells"":false,""suitableForMakingTemplates"":false,""suitableForVernacularLibrary"":true,""bloomdVersion"":1,""experimental"":false,""descriptor"":""Local-Community"",""nameLocked"":false,""folio"":false,""isRtl"":false,""title"":""Comic drag test"",""allTitles"":""{\""en\"":\""Comic drag test\""}"",""originalTitle"":""Comic drag test"",""baseUrl"":null,""bookOrder"":null,""isbn"":"""",""bookLineage"":""056B6F11-4A6C-4942-B2BC-8861E62B03B3"",""downloadSource"":null,""license"":null,""formatVersion"":""2.1"",""licenseNotes"":null,""copyright"":null,""credits"":"""",""tags"":[],""pageCount"":0,""languages"":[],""langPointers"":null,""summary"":null,""allowUploadingToBloomLibrary"":true,""bookletMakingIsAppropriate"":true,""country"":""United States"",""province"":"""",""district"":"""",""uploader"":null,""tools"":[{""name"":""overlay"",""enabled"":true,""state"":null}],""currentTool"":""overlayTool"",""toolboxIsOpen"":true,""author"":null,""publisher"":null,""originalPublisher"":null,""subjects"":null,""hazards"":null,""a11yFeatures"":null,""a11yLevel"":null,""a11yCertifier"":null,""readingLevelDescription"":null,""typicalAgeRange"":null,""features"":[""comic""],""page-number-style"":""Decimal"",""language-display-names"":{""en"":""English"",""de"":""German, Standard""},""internetLimits"":null,""use-original-copyright"":false,""imported-book-source-url"":null,""phashOfFirstContentImage"":null}",
            "d62ce553-5ad3-4857-a33a-6d4092840018"
        )] // a real metadata
        [TestCase("This is absolute junk, with nothing that looks like a bookInstanceId", null)]
        // Here, as in one real case, bloomVersion is unexpectedly a float. We will fall back to looking for the ID by Regex
        [TestCase(
            @"{""bookInstanceId"":""d62ce553-5ad3-4857-a33a-6d4092840019"",""suitableForMakingShells"":false,""bloomdVersion"":1.0}",
            "d62ce553-5ad3-4857-a33a-6d4092840019"
        )]
        [TestCase(
            @"This is a corrupted mess, but""bookInstanceId"":""d62ce553-5ad3-4857-a33a-6d4092840019"" it does have something that looks like an ID}",
            "d62ce553-5ad3-4857-a33a-6d4092840019"
        )]
        public void GetIdFrom_YieldsResult(string metadata, string id)
        {
            Assert.That(
                Bloom.TeamCollection.TeamCollection.GetIdFrom(metadata, "fake"),
                Is.EqualTo(id)
            );
        }

        /// <summary>
        /// SetupMonitoringBehavior hands queued remote changes to the UI thread's Idle, and Dispose
        /// takes that handler off Idle again.
        /// </summary>
        [Test]
        public void SetupMonitoringBehavior_HandlesQueuedChangesOnIdle_UntilDisposed()
        {
            var bookFolderPath = new BookFolderBuilder()
                .WithRootFolder(_collectionFolder.FolderPath)
                .WithTitle("My new book")
                .Build()
                .BuiltBookFolderPath;
            _collection.PutBook(bookFolderPath);
            SIL.IO.RobustIO.DeleteDirectoryAndContents(bookFolderPath);
            var prevMessages = _tcLog.Messages.Count;
            var uiThread = new NoUiThread();

            using (UiThread.ReplaceForTests(uiThread))
            {
                Assert.That(uiThread.HasIdleHandlers, Is.False, "SANITY: nothing is on Idle yet");

                _collection.SetupMonitoringBehavior();
                Assert.That(
                    uiThread.HasIdleHandlers,
                    Is.True,
                    "SetupMonitoringBehavior should have put its handler on Idle"
                );

                _collection.QueuePendingBookChange(
                    new NewBookEventArgs() { BookFileName = "My new book.bloom" }
                );
                Assert.That(
                    _tcLog.Messages.Count,
                    Is.EqualTo(prevMessages),
                    "SANITY: the queued change should wait for Idle"
                );
                uiThread.RaiseIdle();
                Assert.That(
                    _tcLog.Messages.Count,
                    Is.EqualTo(prevMessages + 1),
                    "Idle should have handled the queued change"
                );
                Assert.That(
                    _tcLog.Messages[prevMessages].MessageType,
                    Is.EqualTo(MessageAndMilestoneType.NewStuff)
                );

                _collection.Dispose();
                Assert.That(
                    uiThread.HasIdleHandlers,
                    Is.False,
                    "Dispose should have taken the handler off Idle"
                );
            }
        }

        /// <summary>
        /// While a window is open, the watcher's handler for a change to a collection-level file
        /// puts the sync to the repo on the UI thread's Idle; the sync runs once, takes itself off
        /// Idle, and copies the collection files to the repo.
        /// </summary>
        [Test]
        [Apartment(ApartmentState.STA)]
        public void CollectionFileChanged_WhileAFormIsOpen_SyncsToRepoOnNextIdle()
        {
            File.WriteAllText(
                CollectionSettings.GetDefaultSettingsFilePath(_collectionFolder.FolderPath),
                "<Collection/>"
            );
            var repoZipPath = FolderTeamCollection.GetRepoProjectFilesZipPath(
                _sharedFolder.FolderPath
            );
            Assert.That(
                RobustFile.Exists(repoZipPath),
                Is.False,
                "SANITY: the repo should have no collection files yet"
            );
            var uiThread = new NoUiThread();

            using (UiThread.ReplaceForTests(uiThread))
            using (var form = new UnobtrusiveForm())
            {
                form.Show();
                Assert.That(
                    Shell.GetShellOrOtherOpenForm(),
                    Is.Not.Null,
                    "SANITY: the handler acts only while some form is open"
                );

                RaiseLocalFolderChanged("customCollectionStyles.css");

                Assert.That(
                    uiThread.HasIdleHandlers,
                    Is.True,
                    "the change should have put the sync on Idle"
                );
                Assert.That(
                    RobustFile.Exists(repoZipPath),
                    Is.False,
                    "the sync should wait for Idle"
                );

                uiThread.RaiseIdle();

                Assert.That(
                    uiThread.HasIdleHandlers,
                    Is.False,
                    "the sync should have taken itself off Idle"
                );
                Assert.That(
                    RobustFile.Exists(repoZipPath),
                    Is.True,
                    "the sync should have copied the collection files to the repo"
                );
            }
        }

        /// <summary>
        /// With no window open, as in console commands, the watcher's handler for a change to a
        /// collection-level file does not put a sync on Idle.
        /// </summary>
        [Test]
        public void CollectionFileChanged_WithNoFormOpen_DoesNotSubscribeToIdle()
        {
            Assert.That(
                Shell.GetShellOrOtherOpenForm(),
                Is.Null,
                "SANITY: some earlier test left a form open"
            );
            var uiThread = new NoUiThread();

            using (UiThread.ReplaceForTests(uiThread))
            {
                RaiseLocalFolderChanged("customCollectionStyles.css");

                Assert.That(uiThread.HasIdleHandlers, Is.False);
            }
        }

        /// <summary>
        /// A form that, when shown, counts as open (it is in Application.OpenForms) but takes no
        /// focus, has no taskbar button, and sits off screen and transparent, so a developer
        /// working while the tests run is not disturbed.
        /// </summary>
        private class UnobtrusiveForm : Form
        {
            public UnobtrusiveForm()
            {
                FormBorderStyle = FormBorderStyle.None;
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                Location = new System.Drawing.Point(-32000, -32000);
                Size = new System.Drawing.Size(1, 1);
                Opacity = 0;
            }

            protected override bool ShowWithoutActivation => true;
        }

        /// <summary>
        /// Call the collection's handler for its local folder watcher, as the watcher would when
        /// the file <paramref name="name"/> at the root of the collection folder changes.
        /// </summary>
        private void RaiseLocalFolderChanged(string name)
        {
            var onChanged = typeof(Bloom.TeamCollection.TeamCollection).GetMethod(
                "OnChanged",
                BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.DeclaredOnly
            );
            Assert.That(onChanged, Is.Not.Null, "SANITY: TeamCollection.OnChanged was not found");
            onChanged.Invoke(
                _collection,
                new object[]
                {
                    null,
                    new FileSystemEventArgs(
                        WatcherChangeTypes.Changed,
                        _collectionFolder.FolderPath,
                        name
                    ),
                }
            );
        }
    }
}
