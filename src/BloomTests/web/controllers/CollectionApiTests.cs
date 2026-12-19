using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.CollectionTab;
using Bloom.web.controllers;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Tests of CollectionApi endpoints that can be reached without a collection on disk.
    /// </summary>
    [TestFixture]
    public class CollectionApiTests
    {
        private BloomApiHandler _handler;

        /// <summary>
        /// Register CollectionApi's endpoints on a fresh handler, with a CollectionModel whose
        /// collections have never been asked for, as they are when a collection has just opened.
        /// </summary>
        [SetUp]
        public void Setup()
        {
            var collectionModel = new CollectionModel(
                pathToCollection: null,
                collectionSettings: null,
                bookSelection: new BookSelection(),
                sourceCollectionsList: null,
                bookCollectionFactory: null,
                editBookCommand: null,
                createFromSourceBookCommand: new CreateFromSourceBookCommand(),
                bookServer: null,
                currentEditableCollectionSelection: new CurrentEditableCollectionSelection(),
                thumbNailer: null,
                tcManager: null,
                webSocketServer: null,
                bookCollectionHolder: null,
                localizationChangedEvent: null
            );
            var collectionApi = new CollectionApi(
                null,
                collectionModel,
                new BookSelection(),
                null,
                null,
                null,
                null
            );
            _handler = new BloomApiHandler(new BookSelection());
            collectionApi.RegisterWithApiHandler(_handler);
        }

        /// <summary>
        /// The Collections tab of the collection that is closing can still ask for this while the
        /// next collection opens, before that collection's model has loaded its collections. That
        /// is not an error, so the answer is an empty name, the value that the book button starts
        /// with, and no problem is reported. See BL-17569.
        /// </summary>
        [Test]
        public async Task GetCurrentEditableCollectionName_BeforeCollectionsAreLoaded_RepliesWithEmptyName()
        {
            const string localPath =
                "api/" + CollectionApi.kApiUrlPart + "getCurrentEditableCollectionName";
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + localPath
            );
            NonFatalProblem.LastNonFatalProblemReported = null;

            await _handler.ProcessRequestAsync(info, localPath);

            Assert.That(info.StatusCode, Is.Not.EqualTo(500).And.Not.EqualTo(503));
            Assert.That(info.ReplyContents, Is.EqualTo(""));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }
    }
}
