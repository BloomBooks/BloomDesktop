using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.ExternalPrograms;
using Bloom.Utils;
using BloomTests.TestDoubles.CollectionTab;
using BloomTests.Utils;
using BloomTests.web.controllers;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests of AiBookChanges.PutBack, run on a background thread as AiChatApi runs it, with the real
    /// snapshot tool, on a collection whose snapshot 1 is from before the AI's work. A
    /// <see cref="HoldingUiThread"/> holds what it wants done on the UI thread.
    /// </summary>
    [TestFixture]
    public class AiBookChangesTests
    {
        private const string kChat = "chat1";
        private const string kStores = "BLOOM_ASSISTANT_SNAPSHOTS";
        private const string kTextFromAi = "<html>from the AI</html>";

        // Only deadlines: each wait ends as soon as its condition holds.
        private static readonly TimeSpan kDeadline = TimeSpan.FromSeconds(30);

        private string _storesBefore;
        private TemporaryFolder _stores;
        private TemporaryFolder _collection;
        private FakeCollectionModel _collectionModel;
        private BookLocks _bookLocks;
        private ProcessBookApi _processBookApi;
        private BookLockApi _bookLockApi;
        private AiBookChanges _changes;
        private HoldingUiThread _uiThread;
        private IDisposable _restoreUiThread;

        private string CatHtmPath => _collection.Combine("cat", "cat.htm");
        private string DogFolder => _collection.Combine("dog");

        /// <summary>Make a collection of one book, with snapshots, and hold work for the UI thread.</summary>
        [SetUp]
        public void Setup()
        {
            _storesBefore = Environment.GetEnvironmentVariable(kStores);
            _stores = new TemporaryFolder("AiBookChangesTests_Stores");
            Environment.SetEnvironmentVariable(kStores, _stores.Path);
            _collection = new TemporaryFolder("AiBookChangesTests");
            var settingsPath = _collection.Combine("animals.bloomCollection");
            File.WriteAllText(settingsPath, "<Collection/>");
            MakeBook("cat", "<html/>");

            _collectionModel = new FakeCollectionModel(_collection);
            // This can write files that belong to the collection, which must be in the snapshot.
            _collectionModel.ReloadEditableCollection();
            _bookLocks = new BookLocks();
            _processBookApi = new ProcessBookApi(null, _collectionModel, null, null, _bookLocks);
            _bookLockApi = new BookLockApi(
                _bookLocks,
                null,
                _processBookApi,
                _collectionModel,
                null,
                null
            );
            _changes = new AiBookChanges(
                new CollectionSettings { SettingsFilePath = settingsPath },
                _collectionModel,
                _bookLocks,
                _bookLockApi,
                new BookSelection()
            )
            {
                // What ProcessBookApi.InvokeOnUiThread does when there is a main window.
                InvokeOnUiThread = (action, projectClosings) =>
                    BloomApiHandler.InvokeUnlessCollectionClosedSince(
                        projectClosings ?? BloomApiHandler.ProjectClosingCount,
                        action
                    ),
            };
            _uiThread = new HoldingUiThread();
            _restoreUiThread = UiThread.ReplaceForTests(_uiThread);
        }

        /// <summary>Let go of anything still waiting, and put back what Setup replaced.</summary>
        [TearDown]
        public void TearDown()
        {
            // Ends a PutBack that a failed test left waiting.
            _uiThread.ShutDown();
            _restoreUiThread.Dispose();
            _changes.Dispose();
            _bookLockApi.Dispose();
            _bookLocks.Dispose();
            _collection.Dispose();
            _stores.Dispose();
            Environment.SetEnvironmentVariable(kStores, _storesBefore);
        }

        /// <summary>
        /// The collection closes while the undo waits for the UI thread to lock the books. The undo
        /// then ends with an exception and leaves the books' files alone.
        /// </summary>
        [Test]
        public void PutBack_CollectionClosesWhileWaitingToLock_ThrowsAndLeavesTheFilesAlone()
        {
            LetAiWork(() => File.WriteAllText(CatHtmPath, kTextFromAi));

            var undo = StartPutBack();
            WaitUntilUiThreadHasWork(undo);
            ApiRequestUiThreadTests.CloseCollection();
            _uiThread.RunHeld();

            AssertEndedWithoutUndoing(undo);
        }

        /// <summary>
        /// The books could not be locked at the first attempt, and the collection closes before the
        /// next one. That attempt must not lock books, although the closing came before it was made:
        /// it would use the project that is gone.
        /// </summary>
        [Test]
        public void PutBack_CollectionClosesBetweenAttemptsToLock_ThrowsAndLeavesTheFilesAlone()
        {
            LetAiWork(() => File.WriteAllText(CatHtmPath, kTextFromAi));
            // LockBooks says that Bloom is busy, so that PutBack tries again.
            _processBookApi.IsFinishingABook = true;
            var invoke = _changes.InvokeOnUiThread;
            var attempts = 0;
            _changes.InvokeOnUiThread = (action, projectClosings) =>
                invoke(
                    () =>
                    {
                        action();
                        attempts++;
                        _processBookApi.IsFinishingABook = false;
                        // On the UI thread, so that this comes before the next attempt for certain.
                        ApiRequestUiThreadTests.CloseCollection();
                    },
                    projectClosings
                );

            var undo = StartPutBack();
            WaitUntilUiThreadHasWork(undo);
            _uiThread.RunHeld();
            Assert.That(attempts, Is.EqualTo(1), "SANITY: the first attempt should have run");
            WaitUntilUiThreadHasWork(undo);
            _uiThread.RunHeld();

            AssertEndedWithoutUndoing(undo);
            Assert.That(attempts, Is.EqualTo(1), "the second attempt must not run");
        }

        /// <summary>
        /// When no collection closes, the undo locks the books, puts them back, and has the collection
        /// read again because a book that the AI made is gone.
        /// </summary>
        [Test]
        public void PutBack_CollectionStaysOpen_RemovesTheBookThatTheAiMade()
        {
            LetAiWork(() => MakeBook("dog", kTextFromAi));
            _collectionModel.ReloadEditableCollection();
            Assert.That(GetBookNames(), Is.EqualTo(new[] { "cat", "dog" }), "SANITY");

            var undo = StartPutBack();
            WaitUntilUiThreadHasWork(undo);
            Assert.That(Directory.Exists(DogFolder), Is.True, "nothing changes before the lock");
            _uiThread.RunHeld();
            WaitUntilUiThreadHasWork(undo);
            _uiThread.RunHeld();

            Assert.That(undo.Wait(kDeadline), Is.True, "the undo did not end");
            Assert.That(undo.Result, Is.True, "the undo should have happened");
            Assert.That(Directory.Exists(DogFolder), Is.False, "the AI's book should be gone");
            Assert.That(GetBookNames(), Is.EqualTo(new[] { "cat" }));
        }

        private string[] GetBookNames() =>
            _collectionModel
                .TheOneEditableCollection.GetBookInfos()
                .Select(b => Path.GetFileName(b.FolderPath))
                .ToArray();

        private void MakeBook(string name, string html)
        {
            var folder = _collection.Combine(name);
            Directory.CreateDirectory(folder);
            File.WriteAllText(
                Path.Combine(folder, "meta.json"),
                $"{{\"bookInstanceId\":\"id-of-{name}\"}}"
            );
            File.WriteAllText(Path.Combine(folder, name + ".htm"), html);
        }

        /// <summary>Do something between snapshots 1 and 2 as the AI of the conversation.</summary>
        private void LetAiWork(Action work)
        {
            AiChatApiTests.RunSnapshotTool("take", _collection.Path, "a job");
            work();
            AiChatApiTests.RunSnapshotTool("done", _collection.Path, "a job", "--chat", kChat);
        }

        private Task<bool> StartPutBack() =>
            Task.Run(() => _changes.PutBack(kChat, 1, overwriteLaterEdits: false));

        private void WaitUntilUiThreadHasWork(Task undo)
        {
            Assert.That(
                SpinWait.SpinUntil(() => _uiThread.HeldCount == 1 || undo.IsCompleted, kDeadline),
                Is.True,
                "the undo never asked for the UI thread"
            );
            Assert.That(
                undo.IsCompleted,
                Is.False,
                "the undo ended without the UI thread: " + undo.Exception
            );
        }

        private void AssertEndedWithoutUndoing(Task<bool> undo)
        {
            Assert.That(
                SpinWait.SpinUntil(() => undo.IsCompleted, kDeadline),
                Is.True,
                "the undo did not end"
            );
            Assert.That(
                File.ReadAllText(CatHtmPath),
                Is.EqualTo(kTextFromAi),
                "the undo must not change the book"
            );
            Assert.That(_bookLocks.All, Is.Empty, "no book should be locked");
            var thrown = Assert.ThrowsAsync<InvalidOperationException>(() => undo);
            Assert.That(thrown.Message, Does.Contain("the collection was closed"));
        }
    }
}
