using System.IO;
using System.Linq;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.Book
{
    /// <summary>
    /// What InsertPageAfter brings along when the page is a game from another book: its script and the
    /// rule of its theme.
    /// </summary>
    [TestFixture]
    public class CopyGamePageToAnotherBookTests : BookTestsBase
    {
        private const string kNightSky =
            "--game-primary-color: #fff6cf; --game-secondary-color: #16264f;";
        private const string kLinkToCustomStyles = "//link[@href='customBookStyles2.css']";
        private TemporaryFolder _collections;

        public override void Setup()
        {
            base.Setup();
            _collections = new TemporaryFolder("CopyGamePageToAnotherBookTests");
        }

        public override void TearDown()
        {
            _collections.Dispose();
            base.TearDown();
        }

        /// <summary>Make a book with one page, in a folder such as "one/source" of our collections.</summary>
        private Bloom.Book.Book MakeBook(string relativePath, string pageAttributes)
        {
            var folder = Path.Combine(_collections.FolderPath, relativePath);
            Directory.CreateDirectory(folder);
            // Without this file, a book has the legacy look.
            File.WriteAllText(
                Path.Combine(folder, "appearance.json"),
                "{\"cssThemeName\":\"default\"}"
            );
            File.WriteAllText(
                Path.Combine(folder, Path.GetFileName(relativePath) + ".htm"),
                XmlHtmlConverter.CreateHtmlString(
                    $"<div id='page1' {pageAttributes}><div class='marginBox'></div></div>",
                    null
                )
            );
            var settings = CreateDefaultCollectionsSettings();
            var storage = new BookStorage(
                folder,
                new BloomFileLocator(
                    settings,
                    new XMatterPackFinder(new string[] { }),
                    ProjectContext.GetFactoryFileLocations(),
                    ProjectContext.GetFoundFileLocations(),
                    ProjectContext.GetAfterXMatterFileLocations()
                ),
                new BookRenamedEvent(),
                settings
            );
            return new Bloom.Book.Book(
                new BookInfo(folder, true),
                storage,
                _templateFinder.Object,
                settings,
                _pageListChangedEvent,
                new BookRefreshEvent()
            );
        }

        private Bloom.Book.Book MakeSourceBook(string theme = "night-sky") =>
            MakeBook(
                "one/source",
                $"class='bloom-page numberedPage game-theme-{theme}' data-game-script='my-game.js'"
            );

        private Bloom.Book.Book MakeDestinationBook(string collection = "two") =>
            MakeBook(collection + "/destination", "class='bloom-page numberedPage'");

        private static void Write(Bloom.Book.Book book, string relativePath, string content) =>
            File.WriteAllText(Path.Combine(book.FolderPath, relativePath), content);

        private static string Read(Bloom.Book.Book book, string relativePath) =>
            File.ReadAllText(Path.Combine(book.FolderPath, relativePath));

        private static string Rule(string slug, string declarations) =>
            $".bloom-page.game-theme-{slug} {{ {declarations} }}";

        /// <summary>Copy the source book's page into the other book. Returns the new page.</summary>
        private static Bloom.SafeXml.SafeXmlElement CopyPage(
            Bloom.Book.Book source,
            Bloom.Book.Book destination
        )
        {
            var id = destination.InsertPageAfter(
                destination.GetPages().First(),
                source.GetPages().First()
            );
            Assert.That(
                source.GetPages().First().GetDivNodeForThisPage().GetAttribute("data-game-script"),
                Is.EqualTo("my-game.js"),
                "the page in the source book should not change"
            );
            return destination.GetPage(id).GetDivNodeForThisPage();
        }

        private static string ScriptOf(Bloom.SafeXml.SafeXmlElement page, Bloom.Book.Book book) =>
            (string)GamesOfBook.Read(book.BookData)[page.GetAttribute("data-game")]["script"];

        private static string ThemeOf(Bloom.SafeXml.SafeXmlElement page) =>
            page.GetClasses()
                .Single(c => c.StartsWith("game-theme-", System.StringComparison.Ordinal));

        [Test]
        public void Script_Missing_IsCopied()
        {
            var source = MakeSourceBook();
            Write(source, "my-game.js", "one");
            var destination = MakeDestinationBook();

            var page = CopyPage(source, destination);

            Assert.That(ScriptOf(page, destination), Is.EqualTo("my-game.js"));
            Assert.That(Read(destination, "my-game.js"), Is.EqualTo("one"));
        }

        [Test]
        public void Script_SameIsThere_IsReused()
        {
            var source = MakeSourceBook();
            Write(source, "my-game.js", "one");
            var destination = MakeDestinationBook();
            Write(destination, "my-game.js", "one");

            var page = CopyPage(source, destination);

            Assert.That(ScriptOf(page, destination), Is.EqualTo("my-game.js"));
            Assert.That(Directory.GetFiles(destination.FolderPath, "*.js").Length, Is.EqualTo(1));
        }

        [Test]
        public void Script_OtherOfThatNameIsThere_GetsNewNameOnce()
        {
            var source = MakeSourceBook();
            Write(source, "my-game.js", "one");
            var destination = MakeDestinationBook();
            Write(destination, "my-game.js", "another");

            var page = CopyPage(source, destination);
            var secondPage = CopyPage(source, destination);

            Assert.That(ScriptOf(page, destination), Is.EqualTo("my-game-2.js"));
            Assert.That(ScriptOf(secondPage, destination), Is.EqualTo("my-game-2.js"));
            Assert.That(Read(destination, "my-game.js"), Is.EqualTo("another"));
            Assert.That(Read(destination, "my-game-2.js"), Is.EqualTo("one"));
            Assert.That(Directory.GetFiles(destination.FolderPath, "*.js").Length, Is.EqualTo(2));
        }

        [TestCase("one/source/customBookStyles2.css")]
        [TestCase("one/customCollectionStyles.css")]
        public void Theme_Missing_RuleIsAddedAndLinked(string stylesheetWithRule)
        {
            var source = MakeSourceBook();
            File.WriteAllText(
                Path.Combine(_collections.FolderPath, stylesheetWithRule),
                Rule("night-sky", kNightSky)
            );
            var destination = MakeDestinationBook();
            // The state in which a book is when it is open.
            destination.SettingsUpdated();
            AssertThatXmlIn
                .Dom(destination.Storage.GetRelocatableCopyOfDom().RawDom)
                .HasNoMatchForXpath(kLinkToCustomStyles);

            var page = CopyPage(source, destination);

            Assert.That(ThemeOf(page), Is.EqualTo("game-theme-night-sky"));
            Assert.That(
                Read(destination, "customBookStyles2.css"),
                Is.EqualTo(
                    ".bloom-page.game-theme-night-sky {\n    --game-primary-color: #fff6cf;\n    --game-secondary-color: #16264f;\n}\n"
                )
            );
            AssertThatXmlIn
                .Dom(destination.Storage.GetRelocatableCopyOfDom().RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(kLinkToCustomStyles, 1);
        }

        [TestCase("two/destination/customBookStyles2.css")]
        [TestCase("two/customCollectionStyles.css")]
        public void Theme_SameIsThere_IsReused(string stylesheetWithRule)
        {
            var source = MakeSourceBook();
            Write(source, "customBookStyles2.css", Rule("night-sky", kNightSky));
            var destination = MakeDestinationBook();
            // The same declarations, written in another way.
            var path = Path.Combine(_collections.FolderPath, stylesheetWithRule);
            var css = Rule(
                "night-sky",
                "\n--game-secondary-color:#16264f;\n  --game-primary-color:  #fff6cf\n"
            );
            File.WriteAllText(path, css);

            var page = CopyPage(source, destination);

            Assert.That(ThemeOf(page), Is.EqualTo("game-theme-night-sky"));
            Assert.That(File.ReadAllText(path), Is.EqualTo(css));
            Assert.That(
                Directory.GetFiles(destination.FolderPath, "customBookStyles2.css").Length,
                Is.EqualTo(stylesheetWithRule.Contains("destination") ? 1 : 0)
            );
        }

        [Test]
        public void Theme_OtherOfThatNameIsThere_GetsNewNameOnce()
        {
            var source = MakeSourceBook();
            Write(source, "customBookStyles2.css", Rule("night-sky", kNightSky));
            var destination = MakeDestinationBook();
            var otherRule = Rule("night-sky", "--game-primary-color: red;");
            Write(destination, "customBookStyles2.css", otherRule);

            var page = CopyPage(source, destination);
            var secondPage = CopyPage(source, destination);

            Assert.That(ThemeOf(page), Is.EqualTo("game-theme-night-sky-2"));
            Assert.That(ThemeOf(secondPage), Is.EqualTo("game-theme-night-sky-2"));
            var css = Read(destination, "customBookStyles2.css");
            Assert.That(css, Does.StartWith(otherRule));
            Assert.That(
                GameThemeRules.GetDeclarations(css, "night-sky-2"),
                Is.EqualTo(
                    new[] { "--game-primary-color: #fff6cf", "--game-secondary-color: #16264f" }
                )
            );
            Assert.That(css, Does.Not.Contain("night-sky-3"));
        }

        [Test]
        public void Theme_InStylesheetOfTheSameCollection_NothingIsAdded()
        {
            var source = MakeSourceBook();
            File.WriteAllText(
                Path.Combine(_collections.FolderPath, "one", "customCollectionStyles.css"),
                Rule("night-sky", kNightSky)
            );
            var destination = MakeDestinationBook("one");

            var page = CopyPage(source, destination);

            Assert.That(ThemeOf(page), Is.EqualTo("game-theme-night-sky"));
            Assert.That(
                File.Exists(Path.Combine(destination.FolderPath, "customBookStyles2.css")),
                Is.False
            );
        }

        [Test]
        public void Theme_DestinationHasLegacyLook_NothingIsAdded()
        {
            var source = MakeSourceBook();
            Write(source, "customBookStyles2.css", Rule("night-sky", kNightSky));
            var destination = MakeDestinationBook();
            destination.BookInfo.AppearanceSettings.CssThemeName = "legacy-5-6";

            var page = CopyPage(source, destination);

            Assert.That(ThemeOf(page), Is.EqualTo("game-theme-night-sky"));
            Assert.That(
                File.Exists(Path.Combine(destination.FolderPath, "customBookStyles2.css")),
                Is.False
            );
        }

        [Test]
        public void Script_ChangedSinceAnEarlierPageOfTheGameWasCopied_PageGetsItsOwnGame()
        {
            var source = MakeSourceBook();
            // Bloom does this when it opens a book.
            GamesOfBook.PutPagesInGames(source.OurHtmlDom, source.BookData);
            Write(source, "my-game.js", "one");
            var destination = MakeDestinationBook();
            Bloom.SafeXml.SafeXmlElement Copy() =>
                destination
                    .GetPage(
                        destination.InsertPageAfter(
                            destination.GetPages().First(),
                            source.GetPages().First()
                        )
                    )
                    .GetDivNodeForThisPage();
            var page = Copy();
            Write(source, "my-game.js", "two");

            var laterPage = Copy();

            Assert.That(ScriptOf(page, destination), Is.EqualTo("my-game.js"));
            Assert.That(ScriptOf(laterPage, destination), Is.EqualTo("my-game-2.js"));
            Assert.That(Read(destination, "my-game-2.js"), Is.EqualTo("two"));
        }
    }
}
