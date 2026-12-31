using System.IO;
using System.Linq;
using Bloom.Api;
using Bloom.Book;
using Bloom.web.controllers;
using BloomTests.Book;
using Newtonsoft.Json.Linq;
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

            Post(
                book,
                "saveToBook",
                "{\"slug\":\"my-theme\",\"displayName\":\"My Theme\",\"variables\":{\"--game-secondary-color\":\"white\",\"--game-primary-color\":\"#7a1fa2\"}}"
            );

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

        private string Post(Bloom.Book.Book book, string endpoint, string json)
        {
            var selection = new BookSelection();
            selection.SelectBook(book);
            var server = new BloomServer(selection);
            try
            {
                new GameThemeEditorApi(_collectionSettings, selection).RegisterWithApiHandler(
                    server.ApiHandler
                );
                return ApiTest.PostString(
                    server,
                    "gameThemeEditor/" + endpoint,
                    json,
                    ApiTest.ContentType.JSON
                );
            }
            finally
            {
                RetiredTestServers.Retire(server);
            }
        }

        // The editor shows some of what a theme's rule can have. "--page-background-color" is one that it shows and that the
        // person has just reset.
        [TestCase("night", "night", TestName = "SaveToBook_SameName_KeepsWhatEditorDoesNotShow")]
        [TestCase("night", "dusk", TestName = "SaveToBook_NewName_KeepsWhatEditorDoesNotShow")]
        [TestCase(
            "",
            "dusk",
            TestName = "SaveToBook_NewThemeFromAnother_KeepsWhatEditorDoesNotShow"
        )]
        public void SaveToBook_KeepsWhatEditorDoesNotShow(string renameFrom, string slug)
        {
            var book = CreateBookWithPhysicalFile(
                "<div class='bloom-page numberedPage' id='1'></div>"
            );
            var cssPath = Path.Combine(book.FolderPath, "customBookStyles2.css");
            File.WriteAllText(
                cssPath,
                @".bloom-page.game-theme-night {
    --game-primary-color: red; // not blue
    --page-background-color: blue;
    --game-own: 3px;
    background-image: url(data:image/png;base64,AA//BB);
}"
            );

            var reply = Post(
                book,
                "saveToBook",
                $"{{\"slug\":\"{slug}\",\"renameFrom\":\"{renameFrom}\",\"basedOn\":\"night\",\"variables\":{{\"--game-primary-color\":\"white\"}},\"shownVariables\":[\"--game-primary-color\",\"--page-background-color\"]}}"
            );

            var css = File.ReadAllText(cssPath);
            Assert.That(
                GameThemeRules.GetDeclarations(css, slug),
                Is.EqualTo(
                    new[]
                    {
                        "--game-primary-color: white",
                        "--game-own: 3px",
                        "background-image: url(data:image/png;base64,AA//BB)",
                    }
                )
            );
            Assert.That(css, Does.Contain(reply), "the page shows the reply until it loads again");
            Assert.That(
                css.Contains("game-theme-night"),
                Is.EqualTo(slug == "night" || renameFrom == "")
            );
        }

        [Test]
        public void SaveToBook_ThemeOfCollection_BookGetsCopyAndCollectionKeepsItsOwn()
        {
            var book = CreateBookWithPhysicalFile(
                "<div class='bloom-page numberedPage' id='1'></div>"
            );
            var collectionCssPath = Path.Combine(
                _collectionSettings.FolderPath,
                "customCollectionStyles.css"
            );
            const string kCollectionCss =
                ".bloom-page.game-theme-ours {\n    --game-primary-color: red;\n    --game-own: 3px;\n}\n";
            File.WriteAllText(collectionCssPath, kCollectionCss);

            Post(
                book,
                "saveToBook",
                "{\"slug\":\"ours\",\"renameFrom\":\"ours\",\"basedOn\":\"ours\",\"variables\":{\"--game-primary-color\":\"white\"},\"shownVariables\":[\"--game-primary-color\"]}"
            );

            Assert.That(
                GameThemeRules.GetDeclarations(
                    File.ReadAllText(Path.Combine(book.FolderPath, "customBookStyles2.css")),
                    "ours"
                ),
                Is.EqualTo(new[] { "--game-primary-color: white", "--game-own: 3px" })
            );
            Assert.That(File.ReadAllText(collectionCssPath), Is.EqualTo(kCollectionCss));
        }

        [Test]
        public void DeleteFromBook_RemovesOnlyThatThemeFromTheBook()
        {
            var book = CreateBookWithPhysicalFile(
                "<div class='bloom-page numberedPage' id='1'></div>"
            );
            var cssPath = Path.Combine(book.FolderPath, "customBookStyles2.css");
            File.WriteAllText(
                cssPath,
                ".bloom-page.game-theme-night { --game-primary-color: red; }\n.bloom-page.game-theme-night-sky { --game-primary-color: blue; }\n"
            );

            Post(book, "deleteFromBook", "{\"slug\":\"night\"}");

            var css = File.ReadAllText(cssPath);
            Assert.That(GameThemeRules.GetDeclarations(css, "night"), Is.Null);
            Assert.That(GameThemeRules.GetDeclarations(css, "night-sky"), Is.Not.Null);
        }

        [Test]
        public void SaveToBook_NewName_EveryGameAndPageWithTheThemeGetsIt()
        {
            var book = CreateBookWithPhysicalFile(
                string.Concat(
                    Enumerable
                        .Range(1, 4)
                        .Select(i => $"<div class='bloom-page numberedPage' id='{i}'></div>")
                )
            );
            // Selecting the book would do this, and give the pages the classes of a template.
            book.EnsureUpToDate();
            var pages = book
                .OurHtmlDom.GetPageElements()
                .Where(p => p.HasClass("numberedPage"))
                .ToList();
            var themes = new[] { "night", "night", "blue-on-white", "night-sky" };
            for (var i = 0; i < themes.Length; i++)
                pages[i].AddClass("game-theme-" + themes[i]);
            pages[2].SetAttribute("data-missing-game-theme", "night");
            GamesOfBook.Write(
                book.BookData,
                JObject.Parse(
                    "{'a':{'name':'A','theme':'night'},'b':{'name':'B','theme':'night'},'c':{'name':'C','theme':'night-sky'}}"
                )
            );

            Post(
                book,
                "saveToBook",
                "{\"slug\":\"dusk\",\"renameFrom\":\"night\",\"basedOn\":\"night\",\"variables\":{},\"shownVariables\":[]}"
            );

            Assert.That(
                GamesOfBook.Read(book.BookData).Properties().Select(g => (string)g.Value["theme"]),
                Is.EqualTo(new[] { "dusk", "dusk", "night-sky" })
            );
            Assert.That(
                book.OurHtmlDom.GetPageElements()
                    .SelectMany(p => p.GetClasses())
                    .Where(c => c.StartsWith("game-theme-", System.StringComparison.Ordinal)),
                Is.EqualTo(
                    new[]
                    {
                        "game-theme-dusk",
                        "game-theme-dusk",
                        "game-theme-dusk",
                        "game-theme-night-sky",
                    }
                )
            );
            Assert.That(
                book.OurHtmlDom.SelectSingleNode("//div[@data-missing-game-theme]"),
                Is.Null
            );
        }

        [Test]
        public void SaveToBook_BookHasLegacyLook_FailsAndWritesNothing()
        {
            var book = CreateBookWithPhysicalFile(
                "<div class='bloom-page numberedPage' id='1'></div>"
            );
            // Selecting the book would do this, and choose a look.
            book.EnsureUpToDate();
            book.BookInfo.AppearanceSettings.CssThemeName = "legacy-5-6";

            Assert.Throws<System.Net.Http.HttpRequestException>(() =>
                Post(
                    book,
                    "saveToBook",
                    "{\"slug\":\"my-theme\",\"variables\":{\"--game-primary-color\":\"red\"}}"
                )
            );

            Assert.That(
                File.Exists(Path.Combine(book.FolderPath, "customBookStyles2.css")),
                Is.False
            );
        }
    }
}
