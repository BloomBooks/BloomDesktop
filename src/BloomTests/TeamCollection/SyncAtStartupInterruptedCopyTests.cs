using System.IO;
using System.Linq;
using Bloom.TeamCollection;
using BloomTemp;
using Moq;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.TeamCollection
{
    /// <summary>
    /// When Bloom stops part way through copying a book in from the Team Collection, the local
    /// collection keeps a book folder that holds only some of the book's files and no status file
    /// (CopyBookFromRepoToLocal writes the status last). The next startup sync must still bring
    /// the Team Collection's copy in (BL-17371).
    /// </summary>
    [TestFixture]
    public class SyncAtStartupInterruptedCopyTests
    {
        private const string kBookName = "Half copied book";
        private const string kRepoContent = "This is the content in the Team Collection";

        private TemporaryFolder _repoFolder;
        private TemporaryFolder _collectionFolder;
        private FolderTeamCollection _collection;
        private ProgressSpy _progressSpy;
        private bool _syncResult;

        [OneTimeSetUp]
        public void OneTimeSetup()
        {
            _repoFolder = new TemporaryFolder("SyncAtStartupInterruptedCopy_Repo");
            _collectionFolder = new TemporaryFolder("SyncAtStartupInterruptedCopy_Local");
            FolderTeamCollection.CreateTeamCollectionLinkFile(
                _collectionFolder.FolderPath,
                _repoFolder.FolderPath
            );
            var tcLog = new TeamCollectionMessageLog(
                TeamCollectionManager.GetTcLogPathFromLcPath(_collectionFolder.FolderPath)
            );
            _collection = new FolderTeamCollection(
                new Mock<ITeamCollectionManager>().Object,
                _collectionFolder.FolderPath,
                _repoFolder.FolderPath,
                tcLog: tcLog
            );
            _collection.CollectionId = Bloom.TeamCollection.TeamCollection.GenerateCollectionId();
            TeamCollectionManager.ForceCurrentUserForTests("test@somewhere.org");

            var bookFolder = SyncAtStartupTests.MakeFakeBook(
                _collectionFolder.FolderPath,
                kBookName,
                "<p>" + kRepoContent + "</p>"
            );
            _collection.PutBook(bookFolder);

            // Leave the folder as an interrupted copy does: the unzip wrote meta.json, then
            // Bloom stopped before it wrote the .htm and the status file.
            foreach (var file in Directory.GetFiles(bookFolder))
            {
                if (Path.GetFileName(file) != "meta.json")
                    RobustFile.Delete(file);
            }
            Assert.That(Directory.GetFiles(bookFolder), Has.Length.EqualTo(1));

            _progressSpy = new ProgressSpy();
            _syncResult = _collection.SyncAtStartup(_progressSpy, false);
        }

        [OneTimeTearDown]
        public void OneTimeTearDown()
        {
            TeamCollectionManager.ForceCurrentUserForTests(null);
            _collectionFolder.Dispose();
            _repoFolder.Dispose();
        }

        [Test]
        public void SyncAtStartup_HalfCopiedBook_GetsTheTeamCollectionCopy()
        {
            var htmPath = Path.Combine(_collectionFolder.FolderPath, kBookName, kBookName + ".htm");
            Assert.That(RobustFile.Exists(htmPath), Is.True, "the book never arrived");
            Assert.That(RobustFile.ReadAllText(htmPath), Does.Contain(kRepoContent));
            Assert.That(_collection.GetLocalStatus(kBookName).checksum, Is.Not.Null.And.Not.Empty);
        }

        [Test]
        public void SyncAtStartup_HalfCopiedBook_LeavesNoRenamedJunkFolder()
        {
            var junk = Directory
                .GetDirectories(_collectionFolder.FolderPath)
                .Select(Path.GetFileName)
                .Where(n =>
                    n.StartsWith(kBookName, System.StringComparison.Ordinal) && n != kBookName
                );
            Assert.That(junk, Is.Empty);
        }

        [Test]
        public void SyncAtStartup_HalfCopiedBook_ReportsNoError()
        {
            Assert.That(_progressSpy.Errors, Is.Empty, string.Join("; ", _progressSpy.Errors));
            Assert.That(_syncResult, Is.False, "sync reported problems");
        }
    }
}
