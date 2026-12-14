using System.IO;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.SafeXml;
using BloomTests.web.controllers;
using Moq;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.web
{
    /// <summary>
    /// Tests for ToolboxApi's toolbox/bookToolState endpoint, which the toolbox asks once when it
    /// loads for the book's enabled tools and whether the book is a leveled or decodable reader
    /// (BL-17112).
    /// </summary>
    [TestFixture]
    public class ToolboxApiTests
    {
        private BloomServer _server;
        private BookSelection _bookSelection;

        [SetUp]
        public void Setup()
        {
            _bookSelection = new BookSelection();
            _server = new BloomServer(_bookSelection);
            _server.SetCollectionSettingsDuringInitialization(new CollectionSettings());
            new ToolboxApi(_bookSelection).RegisterWithApiHandler(_server.ApiHandler);
        }

        [TearDown]
        public void TearDown()
        {
            RetiredTestServers.Retire(_server);
            _server = null;
        }

        [TestCase("leveled-reader", true, false)]
        [TestCase("decodable-reader", false, true)]
        [TestCase("leveled-reader decodable-reader", true, true)]
        [TestCase("leveled-reader-off decodable-reader-off", false, false)]
        public void GetBookToolState_ReaderFlagsFollowTheBooksBody(
            string bodyClasses,
            bool expectedLeveled,
            bool expectedDecodable
        )
        {
            SelectBookWithBodyClasses(bodyClasses);

            var state = GetBookToolState();
            Assert.That((bool)state["isLeveledReader"], Is.EqualTo(expectedLeveled), "leveled");
            Assert.That(
                (bool)state["isDecodableReader"],
                Is.EqualTo(expectedDecodable),
                "decodable"
            );
        }

        /// <summary>
        /// The switch in a reader tool changes the book's body through Book.SetIsLeveled and
        /// Book.SetIsDecodable; a toolbox loaded after that must be told what the switch said.
        /// </summary>
        [Test]
        public void GetBookToolState_FollowsSetIsLeveledAndSetIsDecodable()
        {
            var book = SelectBookWithBodyClasses("");
            var state = GetBookToolState();
            Assert.That(
                (bool)state["isLeveledReader"],
                Is.False,
                "test setup: the book starts as not leveled"
            );
            Assert.That(
                (bool)state["isDecodableReader"],
                Is.False,
                "test setup: the book starts as not decodable"
            );

            book.SetIsLeveled(true);
            Assert.That((bool)GetBookToolState()["isLeveledReader"], Is.True);
            book.SetIsDecodable(true);
            Assert.That((bool)GetBookToolState()["isDecodableReader"], Is.True);

            book.SetIsLeveled(false);
            Assert.That((bool)GetBookToolState()["isLeveledReader"], Is.False);
            book.SetIsDecodable(false);
            Assert.That((bool)GetBookToolState()["isDecodableReader"], Is.False);
        }

        [Test]
        public void GetBookToolState_ListsOnlyTheEnabledTools()
        {
            var book = SelectBookWithBodyClasses("");
            book.BookInfo.Tools.Clear();
            book.BookInfo.Tools.Add(Tool("leveledReader", true));
            book.BookInfo.Tools.Add(Tool("talkingBook", false));
            book.BookInfo.Tools.Add(Tool("music", true));

            var tools = GetBookToolState()["enabledTools"].Select(t => (string)t).ToArray();
            Assert.That(tools, Is.EqualTo(new[] { "leveledReader", "music" }));
        }

        /// <summary>
        /// The toolbox can load when no book is selected (BL-16017).
        /// </summary>
        [Test]
        public void GetBookToolState_WithNoBook_AnswersNoToolsAndNotAReader()
        {
            Assert.That(_bookSelection.CurrentSelection, Is.Null, "test setup: no book selected");

            var state = GetBookToolState();
            Assert.That(state["enabledTools"].Count(), Is.EqualTo(0));
            Assert.That((bool)state["isLeveledReader"], Is.False);
            Assert.That((bool)state["isDecodableReader"], Is.False);
        }

        private static ToolboxToolState Tool(string toolId, bool enabled)
        {
            var tool = ToolboxToolState.CreateFromToolId(toolId);
            tool.Enabled = enabled;
            return tool;
        }

        private JObject GetBookToolState()
        {
            return JObject.Parse(ApiTest.GetString(_server, "toolbox/bookToolState"));
        }

        private Bloom.Book.Book SelectBookWithBodyClasses(string bodyClasses)
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                $"<html><head><meta charset='UTF-8'></meta></head><body class='{bodyClasses}'>"
                    + "<div class='bloom-page numberedPage' id='page1'></div></body></html>"
            );
            var storage = CreateMockStorage(new HtmlDom(doc));
            var book = new Bloom.Book.Book(storage.Object.BookInfo, storage.Object);
            _bookSelection.SelectBook(book);
            return book;
        }

        private static Mock<IBookStorage> CreateMockStorage(HtmlDom htmlDom)
        {
            var folderPath = Path.Combine(Path.GetTempPath(), nameof(ToolboxApiTests));
            var storage = new Mock<IBookStorage>();
            storage.Setup(x => x.GetLooksOk()).Returns(true);
            storage.SetupGet(x => x.Dom).Returns(htmlDom);
            storage.SetupGet(x => x.Key).Returns("testkey");
            storage.Setup(x => x.GetFileLocator()).Returns(new Mock<IFileLocator>().Object);
            storage.SetupGet(x => x.FolderPath).Returns(folderPath);
            storage.SetupGet(x => x.BookInfo).Returns(new BookInfo(folderPath, true));
            return storage;
        }
    }
}
