using System.IO;
using System.Linq;
using Bloom.Book;
using Bloom.TeamCollection;
using BloomTemp;
using Moq;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.TeamCollection
{
    /// <summary>
    /// BL-17357: a first-time join (Join and Merge) where the local collection has the team's book
    /// under its own name AND another copy of it (same book id) under another name.
    /// The copy under another name must go to Lost and Found, as it does when the local collection
    /// has only that copy (SyncAtStartup_IdConflict_MovesToLostAndFound); it must not be shared
    /// into the Team Collection as a second book with the same id.
    /// </summary>
    [TestFixture]
    public class JoinMergeDuplicateIdTests
    {
        private const string kSharedName = "Book-x";
        private const string kCopyName = "Copy under another name";
        private TemporaryFolder _repoFolder;
        private TemporaryFolder _collectionFolder;
        private FolderTeamCollection _collection;
        private TeamCollectionMessageLog _tcLog;
        private ProgressSpy _progressSpy;

        [OneTimeSetUp]
        public void OneTimeSetup()
        {
            _repoFolder = new TemporaryFolder("JoinMergeDuplicateId_Repo");
            _collectionFolder = new TemporaryFolder("JoinMergeDuplicateId_Local");
            FolderTeamCollection.CreateTeamCollectionLinkFile(
                _collectionFolder.FolderPath,
                _repoFolder.FolderPath
            );
            var mockTcManager = new Mock<ITeamCollectionManager>();
            _tcLog = new TeamCollectionMessageLog(
                TeamCollectionManager.GetTcLogPathFromLcPath(_collectionFolder.FolderPath)
            );
            _collection = new FolderTeamCollection(
                mockTcManager.Object,
                _collectionFolder.FolderPath,
                _repoFolder.FolderPath,
                tcLog: _tcLog
            );
            _collection.CollectionId = Bloom.TeamCollection.TeamCollection.GenerateCollectionId();
            TeamCollectionManager.ForceCurrentUserForTests("test@somewhere.org");

            // User A's shared book.
            var sharedPath = SyncAtStartupTests.MakeFakeBook(
                _collectionFolder.FolderPath,
                kSharedName,
                "Team version"
            );
            _collection.PutBook(sharedPath);
            var id = BookMetaData.FromFolder(sharedPath)?.Id;
            Assert.That(id, Is.Not.Null.And.Not.Empty, "setup: the shared book should have an id");

            // User B's local collection: the same book by name, with other contents and no status...
            RobustFile.Delete(
                Bloom.TeamCollection.TeamCollection.GetStatusFilePath(
                    kSharedName,
                    _collectionFolder.FolderPath
                )
            );
            RobustFile.WriteAllText(
                Path.Combine(sharedPath, kSharedName + ".htm"),
                "<html><body>Local version</body></html>"
            );
            // ...and a copy with the same id in a folder of another name, also with no status.
            var copyPath = Path.Combine(_collectionFolder.FolderPath, kCopyName);
            Directory.CreateDirectory(copyPath);
            foreach (var file in Directory.GetFiles(sharedPath))
                RobustFile.Copy(file, Path.Combine(copyPath, Path.GetFileName(file)));
            RobustFile.Move(
                Path.Combine(copyPath, kSharedName + ".htm"),
                Path.Combine(copyPath, kCopyName + ".htm")
            );
            Assert.That(
                BookMetaData.FromFolder(copyPath)?.Id,
                Is.EqualTo(id),
                "setup: the copy should have the shared book's id"
            );

            _progressSpy = new ProgressSpy();
            _collection.SyncAtStartup(_progressSpy, firstTimeJoin: true);
        }

        [OneTimeTearDown]
        public void OneTimeTearDown()
        {
            TeamCollectionManager.ForceCurrentUserForTests(null);
            _collectionFolder.Dispose();
            _repoFolder.Dispose();
        }

        [Test]
        public void JoinMerge_CopyWithSharedIdUnderAnotherName_NotSharedIntoTeamCollection()
        {
            var sharedBooks = Directory
                .EnumerateFiles(Path.Combine(_repoFolder.FolderPath, "Books"), "*.bloom")
                .Select(Path.GetFileNameWithoutExtension)
                .ToArray();
            Assert.That(sharedBooks, Is.EquivalentTo(new[] { kSharedName }));
        }

        [Test]
        public void JoinMerge_CopyWithSharedIdUnderAnotherName_MovedToLostAndFound()
        {
            Assert.That(
                RobustFile.Exists(
                    Path.Combine(_repoFolder.FolderPath, "Lost and Found", kCopyName + ".bloom")
                ),
                Is.True
            );
            Assert.That(
                Directory.Exists(Path.Combine(_collectionFolder.FolderPath, kCopyName)),
                Is.False
            );
            var expected = string.Format(
                "The book \"{0}\" was moved to Lost and Found, since it has the same ID as the book \"{1}\" in the team collection.",
                kCopyName,
                kSharedName
            );
            Assert.That(_progressSpy.Errors, Contains.Item(expected));
        }
    }
}
