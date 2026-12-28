using System.IO;
using Bloom.Api;
using Bloom.Book;
using Bloom.web.controllers;
using BloomTests.Book;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    [TestFixture]
    public class GameThemeEditorApiTests : BookTestsBase
    {
        // The first theme saved to a book creates customBookStyles2.css. Bloom decides which
        // stylesheets to link from what it knew when it opened the book, so unless it looks again,
        // the pages it shows next lack the new theme.
        [Test]
        public void SaveToBook_BookHadNoCustomStyles_PagesLinkToTheNewStylesheet()
        {
            var book = CreateBookWithPhysicalFile(
                "<div class='bloom-page numberedPage' id='1'></div>"
            );
            book.BringBookUpToDate(new SIL.Progress.NullProgress());
            const string kLink = "//link[@href='customBookStyles2.css']";
            var cssPath = Path.Combine(book.FolderPath, "customBookStyles2.css");
            Assert.That(File.Exists(cssPath), Is.False, "sanity check");
            AssertThatXmlIn
                .Dom(book.Storage.GetRelocatableCopyOfDom().RawDom)
                .HasNoMatchForXpath(kLink);

            var selection = new BookSelection();
            selection.SelectBook(book);
            var server = new BloomServer(selection);
            try
            {
                new GameThemeEditorApi(_collectionSettings, selection).RegisterWithApiHandler(
                    server.ApiHandler
                );
                ApiTest.PostString(
                    server,
                    "gameThemeEditor/saveToBook",
                    "{\"slug\":\"my-theme\",\"displayName\":\"My Theme\",\"variables\":{\"--game-secondary-color\":\"white\",\"--game-primary-color\":\"#7a1fa2\"}}",
                    ApiTest.ContentType.JSON
                );
            }
            finally
            {
                RetiredTestServers.Retire(server);
            }

            Assert.That(
                File.ReadAllText(cssPath),
                Is.EqualTo(
                    ".bloom-page.game-theme-my-theme {\n    --game-primary-color: #7a1fa2;\n    --game-secondary-color: white;\n}\n"
                )
            );
            AssertThatXmlIn
                .Dom(book.Storage.GetRelocatableCopyOfDom().RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(kLink, 1);
        }
    }
}
