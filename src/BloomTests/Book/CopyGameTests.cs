using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.SafeXml;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.Book
{
    /// <summary>
    /// Copies of a game with a menu, a page to play, a page of Game Media and an ending: all of it (Paste Game), or one of
    /// its pages (Paste Page), in the same book and in another.
    /// </summary>
    [TestFixture]
    public class CopyGameTests : BookTestsBase
    {
        private const string kLevelButtons =
            @"<div data-level-number='1' data-game-level='l1' data-href='#play'></div>
            <div data-level-number='2' data-game-level='l2' data-href='#play'></div>";

        private const string kPagesOfGame =
            @"<div class='bloom-page game-theme-blue' id='menu' data-tool-id='game' data-game='g'><div class='marginBox'>"
            + kLevelButtons
            + @"<div id='away' data-href='#elsewhere'></div></div></div>
            <div class='bloom-page numberedPage game-theme-blue' id='play' data-tool-id='game' data-game='g' data-activity='drag-image-to-target' data-played-by-script='true' data-game-level='l1'
                data-game-settings='{""addScoreTo"":""fruit"",""goToPageWhenFinished"":""end""}'><div class='marginBox'></div></div>
            <div class='bloom-page bloom-hide-in-player bloom-game-media-page bloom-nonprinting' id='media' data-tool-id='game' data-game='g'><div class='marginBox'>
                <div data-game-media-id='row1'><div data-sound='moo.mp3'><img src='cow.png'/></div></div></div></div>
            <div class='bloom-page game-theme-blue' id='end' data-tool-id='game' data-game='g'><div class='marginBox'><a href='#menu'>again</a></div></div>";

        private const string kGame =
            @"{'name':'Fruit','script':'count.js','theme':'blue','settings':{'scoring':'firstTry'},'levels':[
                {'id':'l1','mediaPage':'media','rounds':[{'media':'row1','values':{'howMany':1}}]},
                {'id':'l2','mediaPage':'media','rounds':[{'values':{'howMany':2}}]}]}";

        private const string kOrdinaryPage =
            "<div class='bloom-page numberedPage' id='ordinary'><div class='marginBox'></div></div>";

        // A game of another book, with one level.
        private const string kOtherGamePage =
            "<div class='bloom-page numberedPage game-theme-red' id='other' data-tool-id='game' data-game='o' data-activity='drag-image-to-target' data-played-by-script='true' data-game-level='x1'><div class='marginBox'></div></div>";
        private const string kOtherGame =
            "{'name':'Fruit','script':'other.js','theme':'red','settings':{},'levels':[{'id':'x1','rounds':[{}]}]}";

        private TemporaryFolder _collections;

        public override void Setup()
        {
            base.Setup();
            _collections = new TemporaryFolder("CopyGameTests");
        }

        public override void TearDown()
        {
            _collections.Dispose();
            base.TearDown();
        }

        private Bloom.Book.Book MakeBook(string name, string pages, string games)
        {
            var book = CreateBookInFolder(Path.Combine(_collections.FolderPath, name), pages);
            GamesOfBook.Write(book.BookData, JObject.Parse(games));
            return book;
        }

        private Bloom.Book.Book MakeSource()
        {
            var book = MakeBook("source", kPagesOfGame + kOrdinaryPage, "{'g':" + kGame + "}");
            foreach (var file in new[] { "count.js", "cow.png", "moo.mp3" })
            {
                // CopySounds looks for them in the audio folder.
                var folder = file.EndsWith("mp3", System.StringComparison.Ordinal)
                    ? Path.Combine(book.FolderPath, "audio")
                    : book.FolderPath;
                Directory.CreateDirectory(folder);
                File.WriteAllText(Path.Combine(folder, file), file);
            }
            return book;
        }

        private static List<SafeXmlElement> Pages(Bloom.Book.Book book) =>
            book.OurHtmlDom.GetPageElements().ToList();

        private static string IdOf(SafeXmlElement page) => page.GetAttribute("id");

        private static string GameOf(SafeXmlElement page) => page.GetAttribute("data-game");

        private static string[] LinksOf(SafeXmlElement page) =>
            page.SafeSelectNodes(".//*[@data-href or @href]")
                .Cast<SafeXmlElement>()
                .Select(e => e.GetAttribute("data-href") + e.GetAttribute("href"))
                .ToArray();

        private static List<SafeXmlElement> PasteGame(
            Bloom.Book.Book source,
            Bloom.Book.Book destination,
            string after
        )
        {
            var before = Pages(destination).Select(IdOf).ToHashSet();
            var page = source.GetPages().First(p => GamesOfBook.GetGameId(p) == "g");
            var firstId = destination.InsertGameAfter(
                destination.GetPage(after),
                GamesOfBook.GetPagesToCopyWithGame(page),
                GamesOfBook.GetGame(page)
            );
            var added = Pages(destination).Where(p => !before.Contains(IdOf(p))).ToList();
            Assert.That(firstId, Is.EqualTo(IdOf(added[0])));
            return added;
        }

        private static List<SafeXmlElement> PastePage(
            Bloom.Book.Book source,
            string id,
            Bloom.Book.Book destination,
            string after
        )
        {
            var before = Pages(destination).Select(IdOf).ToHashSet();
            destination.InsertPageAfter(destination.GetPage(after), source.GetPage(id));
            return Pages(destination).Where(p => !before.Contains(IdOf(p))).ToList();
        }

        // The pages of a pasted game lead to each other, and its levels take their images from the media page among them.
        private static void CheckPagesBelongTogether(
            List<SafeXmlElement> copies,
            Bloom.Book.Book book
        )
        {
            Assert.That(copies.Count, Is.EqualTo(4));
            var (menu, play, media, end) = (copies[0], copies[1], copies[2], copies[3]);
            Assert.That(copies.Select(GameOf).Distinct().Count(), Is.EqualTo(1));
            Assert.That(
                LinksOf(menu),
                Is.EqualTo(new[] { "#" + IdOf(play), "#" + IdOf(play), "#elsewhere" })
            );
            Assert.That(LinksOf(end), Is.EqualTo(new[] { "#" + IdOf(menu) }));
            var settings = JObject.Parse(play.GetAttribute("data-game-settings"));
            Assert.That((string)settings["goToPageWhenFinished"], Is.EqualTo(IdOf(end)));
            var game = GamesOfBook.Read(book.BookData)[GameOf(menu)];
            Assert.That(
                game["levels"].Select(level => (string)level["mediaPage"]),
                Is.EqualTo(new[] { IdOf(media), IdOf(media) })
            );
            // What does not name a page is as it was.
            Assert.That((string)game["levels"][0]["rounds"][0]["media"], Is.EqualTo("row1"));
        }

        /// <summary>A game that was split from another still takes its images from the media page in that one.</summary>
        [Test]
        public void GetPagesToCopyWithGame_IncludesMediaPageOfAnotherGame()
        {
            var book = MakeBook(
                "split",
                kPagesOfGame + kOrdinaryPage + kOtherGamePage,
                "{'g':"
                    + kGame
                    + ",'o':"
                    + kOtherGame.Replace("'id':'x1',", "'id':'x1','mediaPage':'media',")
                    + "}"
            );

            List<string> PagesCopiedFrom(string id) =>
                GamesOfBook.GetPagesToCopyWithGame(book.GetPage(id)).Select(p => p.Id).ToList();

            Assert.That(PagesCopiedFrom("other"), Is.EqualTo(new[] { "media", "other" }));
            Assert.That(
                PagesCopiedFrom("end"),
                Is.EqualTo(new[] { "menu", "play", "media", "end" })
            );
            Assert.That(PagesCopiedFrom("ordinary"), Is.Empty);
        }

        /// <summary>What is pasted is the page as it was when it was copied.</summary>
        [Test]
        public void CopiedPages_OriginalChangesAfterCopy_CopyDoesNot()
        {
            var book = MakeSource();
            var page = book.GetPage("play");
            var copied = new CopiedPages(new[] { page });

            page.GetDivNodeForThisPage().SetAttribute("data-game-level", "changed");

            // From the same book, so it needs nothing to find the book with.
            var toInsert = copied.GetPagesToInsert(book, null).Single().GetDivNodeForThisPage();
            Assert.That(toInsert.GetAttribute("data-game-level"), Is.EqualTo("l1"));
            Assert.That(copied.Game, Is.Null);
        }

        /// <summary>A PDF shows the pages of a game, but not its Game Media, which no reader sees.</summary>
        [Test]
        public void GetDomForPrinting_LeavesOutOnlyTheGameMediaPage()
        {
            var book = MakeSource();
            book.CollectionSettings.Subscription =
                Bloom.SubscriptionAndFeatures.Subscription.CreateTempSubscriptionForTier(
                    Bloom.SubscriptionAndFeatures.SubscriptionTier.Pro
                );

            var dom = book.GetDomForPrinting(
                Bloom.Publish.PublishModel.BookletPortions.AllPagesNoBooklet,
                null,
                null,
                book.GetLayout()
            );

            var ids = dom.GetPageElements().Select(IdOf).ToList();
            Assert.That(ids, Is.SupersetOf(new[] { "menu", "play", "end", "ordinary" }));
            Assert.That(ids, Has.No.Member("media"));
        }

        /// <summary>The copy shares nothing with the original, also when it is pasted in the middle of it.</summary>
        [TestCase("menu")]
        [TestCase("play")]
        public void PasteGame_SameBook_MakesAnIndependentGameAfterTheLastPageOfTheOriginal(
            string after
        )
        {
            var book = MakeSource();
            var original = GamesOfBook.Read(book.BookData)["g"].ToString();

            var copies = PasteGame(book, book, after);

            CheckPagesBelongTogether(copies, book);
            var all = Pages(book);
            Assert.That(
                all.Take(4).Select(IdOf),
                Is.EqualTo(new[] { "menu", "play", "media", "end" })
            );
            Assert.That(all.Skip(4).Take(4), Is.EqualTo(copies));
            Assert.That(IdOf(all[8]), Is.EqualTo("ordinary"));

            var games = GamesOfBook.Read(book.BookData);
            Assert.That(games.Count, Is.EqualTo(2));
            Assert.That(games["g"].ToString(), Is.EqualTo(original));
            Assert.That((string)games[GameOf(copies[0])]["name"], Is.EqualTo("Fruit 2"));
            string LinksAndSettings(SafeXmlElement p) =>
                string.Join(",", LinksOf(p)) + p.GetAttribute("data-game-settings");
            Assert.That(LinksAndSettings(all[0]), Does.Contain("#play"));
            Assert.That(LinksAndSettings(all[1]), Does.Contain("\"fruit\"").And.Contain("\"end\""));
            // Otherwise the points of each would count in the other.
            Assert.That(
                copies[1].GetAttribute("data-game-settings"),
                Does.Contain("\"addScoreTo\":\"fruit-2\"")
            );
        }

        /// <summary>The script, the images and the sounds come along.</summary>
        [Test]
        public void PasteGame_OtherBook_BringsAllThatItNeeds_EachTimeAGameOfItsOwn()
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOtherGamePage, "{'o':" + kOtherGame + "}");

            var first = PasteGame(source, destination, "other");
            var second = PasteGame(source, destination, "other");

            CheckPagesBelongTogether(first, destination);
            CheckPagesBelongTogether(second, destination);
            var games = GamesOfBook.Read(destination.BookData);
            Assert.That(games.Count, Is.EqualTo(3));
            Assert.That(
                games.Properties().Select(g => (string)g.Value["name"]),
                Is.EquivalentTo(new[] { "Fruit", "Fruit 2", "Fruit 3" })
            );
            Assert.That(
                (string)games[GameOf(first[0])]["script"],
                Is.EqualTo("count.js"),
                "the script"
            );
            foreach (var file in new[] { "count.js", "cow.png", "audio/moo.mp3" })
                Assert.That(File.Exists(Path.Combine(destination.FolderPath, file)), Is.True, file);
            Assert.That(
                first[1].GetAttribute("data-game-settings"),
                Does.Contain("\"addScoreTo\":\"fruit\"")
            );
        }

        /// <summary>The rounds of the page take their images from that page.</summary>
        [Test]
        public void PastePage_PlayedPage_OtherBook_BringsItsMediaPageOnce()
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOrdinaryPage, "{}");

            var first = PastePage(source, "play", destination, "ordinary");
            var second = PastePage(source, "play", destination, "ordinary");

            Assert.That(first.Count, Is.EqualTo(2), "the page and the media page");
            Assert.That(first[1].HasClass("bloom-game-media-page"), Is.True);
            Assert.That(second.Count, Is.EqualTo(1), "the book has the media page already");
            var games = GamesOfBook.Read(destination.BookData);
            Assert.That(games.Count, Is.EqualTo(1));
            Assert.That(first.Concat(second).Select(GameOf), Has.All.EqualTo("g"));
            Assert.That(
                games["g"]["levels"].Select(level => (string)level["mediaPage"]),
                Has.All.EqualTo(IdOf(first[1]))
            );
            Assert.That(File.Exists(Path.Combine(destination.FolderPath, "cow.png")), Is.True);
        }

        /// <summary>The pages of a game can be pasted one by one, in any order.</summary>
        [TestCase("media", "play")]
        [TestCase("menu", "play")]
        public void PastePage_OneAfterAnother_BookWithoutGames_MakesOneGame(
            string firstPage,
            string secondPage
        )
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOrdinaryPage, "{}");

            var added = PastePage(source, firstPage, destination, "ordinary");
            Assert.That(added.Count, Is.EqualTo(1), "only a page that is played needs the media");
            added.AddRange(PastePage(source, secondPage, destination, "ordinary"));

            var media = added.Where(p => p.HasClass("bloom-game-media-page")).ToList();
            Assert.That(media.Count, Is.EqualTo(1));
            Assert.That(added.Select(GameOf), Has.All.EqualTo("g"));
            Assert.That(
                GamesOfBook
                    .Read(destination.BookData)["g"]["levels"]
                    .Select(level => (string)level["mediaPage"]),
                Has.All.EqualTo(IdOf(media[0]))
            );
        }

        /// <summary>The same, for the buttons of a menu.</summary>
        [TestCase("menu", "play")]
        [TestCase("play", "menu")]
        public void PastePage_OneAfterAnother_OtherBook_MenuLeadsToTheCopyOfItsPage(
            string firstPage,
            string secondPage
        )
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOrdinaryPage, "{}");

            PastePage(source, firstPage, destination, "ordinary");
            PastePage(source, secondPage, destination, "ordinary");

            var pages = Pages(destination);
            var play = pages.Single(p => p.HasAttribute("data-played-by-script"));
            var menu = pages.Single(p =>
                p.SafeSelectNodes(".//div[@data-level-number]").Length > 0
            );
            Assert.That(
                LinksOf(menu),
                Is.EqualTo(new[] { "#" + IdOf(play), "#" + IdOf(play), "#elsewhere" })
            );
        }

        /// <summary>An image can be a background, as on pages of older books. The rest of its style stays.</summary>
        [TestCase("background-image:url('a%20(1).png')")]
        [TestCase("background-image : URL('a%20(1).png')")]
        public void PastePage_BackgroundImageGetsANewName_KeepsTheRestOfItsStyle(string background)
        {
            var source = MakeBook(
                "source",
                "<div class='bloom-page' id='old'><div class='marginBox'><div class='bloom-imageContainer' style=\"width: 50%; "
                    + background
                    + "; height: 9px\"></div></div></div>",
                "{}"
            );
            var destination = MakeBook("destination", kOrdinaryPage, "{}");
            File.WriteAllText(Path.Combine(source.FolderPath, "a (1).png"), "one");
            File.WriteAllText(Path.Combine(destination.FolderPath, "a (1).png"), "another");

            var page = PastePage(source, "old", destination, "ordinary").Single();

            Assert.That(
                page.SafeSelectNodes(".//div[@style]")
                    .Cast<SafeXmlElement>()
                    .Single()
                    .GetAttribute("style"),
                Is.EqualTo("width: 50%; background-image:url('a%20(1)-2.png'); height: 9px")
            );
        }

        /// <summary>
        /// Every book can have an "image1.png". A page from another book goes on showing its own.
        /// </summary>
        [Test]
        public void PastePage_OtherBookHasAnotherImageOfThatName_ThePageKeepsItsOwnImage()
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOrdinaryPage, "{}");
            string PathOf(string file) => Path.Combine(destination.FolderPath, file);
            File.WriteAllText(PathOf("cow.png"), "a house");

            var media = PastePage(source, "play", destination, "ordinary")[1];
            var again = PastePage(source, "media", destination, "ordinary").Single();

            foreach (var page in new[] { media, again })
                Assert.That(
                    page.SafeSelectNodes(".//img")
                        .Cast<SafeXmlElement>()
                        .Single()
                        .GetAttribute("src"),
                    Is.EqualTo("cow-2.png")
                );
            Assert.That(File.ReadAllText(PathOf("cow-2.png")), Is.EqualTo("cow.png"));
            Assert.That(File.ReadAllText(PathOf("cow.png")), Is.EqualTo("a house"));
            Assert.That(
                Directory.GetFiles(destination.FolderPath, "cow*").Length,
                Is.EqualTo(2),
                "the same image is not copied twice"
            );
        }

        /// <summary>As for an image.</summary>
        [Test]
        public void PastePage_OtherBookHasAnotherSoundOfThatName_ThePageKeepsItsOwnSound()
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOrdinaryPage, "{}");
            string PathOf(string file) => Path.Combine(destination.FolderPath, "audio", file);
            Directory.CreateDirectory(Path.GetDirectoryName(PathOf("moo.mp3")));
            File.WriteAllText(PathOf("moo.mp3"), "a door");

            var media = PastePage(source, "media", destination, "ordinary").Single();

            Assert.That(
                media
                    .SafeSelectNodes(".//div[@data-sound]")
                    .Cast<SafeXmlElement>()
                    .Single()
                    .GetAttribute("data-sound"),
                Is.EqualTo("moo-2.mp3")
            );
            Assert.That(File.ReadAllText(PathOf("moo-2.mp3")), Is.EqualTo("moo.mp3"));
            Assert.That(File.ReadAllText(PathOf("moo.mp3")), Is.EqualTo("a door"));
        }

        /// <summary>A new name for one score must not be that of another.</summary>
        [Test]
        public void PasteGame_ScoresThatTheOriginalKeepsApart_StayApart()
        {
            string Page(string id, string score) =>
                $"<div class='bloom-page' id='{id}' data-tool-id='game' data-game='g' data-activity='multiple-choice' data-game-settings='{{\"addScoreTo\":\"{score}\"}}'><div class='marginBox'></div></div>";
            var book = MakeBook(
                "source",
                Page("a", "fruit") + Page("b", "fruit-2") + Page("c", "fruit"),
                "{'g':{'name':'Fruit','settings':{}}}"
            );

            var scores = PasteGame(book, book, "c")
                .Select(page =>
                    (string)JObject.Parse(page.GetAttribute("data-game-settings"))["addScoreTo"]
                )
                .ToList();

            Assert.That(scores[2], Is.EqualTo(scores[0]));
            Assert.That(
                new[] { scores[0], scores[1], "fruit", "fruit-2" },
                Is.Unique,
                "each score is one of its own"
            );
        }

        /// <summary>Each game keeps its own Game Media page, because the author of one can change it.</summary>
        [TestCase("PasteGame")]
        [TestCase("PasteMediaPage")]
        public void PastePage_PlayedPage_MediaPageIsInAnotherGameThere_BringsItsOwn(string before)
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOtherGamePage, "{'o':" + kOtherGame + "}");
            if (before == "PasteGame")
                PasteGame(source, destination, "other");
            else
                PastePage(source, "media", destination, "other");

            var added = PastePage(source, "play", destination, "other");

            Assert.That(added.Count, Is.EqualTo(2));
            CheckMediaPageIsInItsGame(added, destination);
        }

        /// <summary>The ids of the pages are the same in both books.</summary>
        [Test]
        public void PastePage_PlayedPage_CopyOfTheBookWhoseGameDiffers_BringsItsMediaPage()
        {
            var source = MakeSource();
            var destination = MakeBook(
                "destination",
                kPagesOfGame,
                "{'g':" + kGame.Replace("'howMany':1", "'howMany':9") + "}"
            );

            var added = PastePage(source, "play", destination, "end");

            Assert.That(added.Count, Is.EqualTo(2));
            Assert.That(GameOf(added[0]), Is.Not.EqualTo("g"));
            CheckMediaPageIsInItsGame(added, destination);
        }

        private static void CheckMediaPageIsInItsGame(
            List<SafeXmlElement> playedAndMedia,
            Bloom.Book.Book book
        )
        {
            Assert.That(GameOf(playedAndMedia[1]), Is.EqualTo(GameOf(playedAndMedia[0])));
            Assert.That(
                GamesOfBook
                    .Read(book.BookData)[GameOf(playedAndMedia[0])]["levels"]
                    .Select(level => (string)level["mediaPage"]),
                Has.All.EqualTo(IdOf(playedAndMedia[1]))
            );
        }

        /// <summary>A duplicate must not count as a copy of its original.</summary>
        [Test]
        public void PastePage_PlayedPage_TwoMediaPagesOfWhichOneWasDuplicated_EachLevelKeepsItsOwn()
        {
            // "media2" was made with Duplicate Page.
            var source = MakeBook(
                "source",
                kPagesOfGame
                    + "<div class='bloom-page bloom-game-media-page' id='media2' data-pagelineage='media' data-tool-id='game' data-game='g'><div class='marginBox'></div></div>",
                "{'g':"
                    + kGame.Replace("'l1','mediaPage':'media'", "'l1','mediaPage':'media2'")
                    + "}"
            );
            var destination = MakeBook("destination", kOrdinaryPage, "{}");

            var first = PastePage(source, "play", destination, "ordinary");
            var second = PastePage(source, "play", destination, "ordinary");

            Assert.That(first.Count, Is.EqualTo(3));
            Assert.That(second.Count, Is.EqualTo(1));
            var games = GamesOfBook.Read(destination.BookData);
            Assert.That(games.Count, Is.EqualTo(1));
            string OriginalOf(string id) =>
                Pages(destination)
                    .Single(p => IdOf(p) == id)
                    .GetAttribute("data-pagelineage")
                    .Split(';')
                    .Last();
            Assert.That(
                games["g"]["levels"].Select(level => OriginalOf((string)level["mediaPage"])),
                Is.EqualTo(new[] { "media2", "media" })
            );
        }

        /// <summary>The author wants the menu or the ending for the game that is there.</summary>
        [TestCase("menu")]
        [TestCase("media")]
        [TestCase("end")]
        public void PastePage_PageThatIsNotPlayed_BookWithAnotherGame_JoinsThatGame(string id)
        {
            var source = MakeSource();
            var destination = MakeBook("destination", kOtherGamePage, "{'o':" + kOtherGame + "}");

            var added = PastePage(source, id, destination, "other").Single();

            Assert.That(GameOf(added), Is.EqualTo("o"));
            var games = GamesOfBook.Read(destination.BookData);
            Assert.That(games.Count, Is.EqualTo(1));
            Assert.That(games["o"].ToString(), Is.EqualTo(JObject.Parse(kOtherGame).ToString()));
            if (id != "menu")
                return;
            // That game has one level.
            var button = added
                .SafeSelectNodes(".//div[@data-level-number]")
                .Cast<SafeXmlElement>()
                .Single();
            Assert.That(button.GetAttribute("data-href"), Is.EqualTo("#other"));
            Assert.That(button.GetAttribute("data-game-level"), Is.EqualTo("x1"));
        }

        /// <summary>Only Paste Game makes another game.</summary>
        [TestCase("menu")]
        [TestCase("play")]
        [TestCase("media")]
        public void PastePage_SameBook_StaysInItsGame(string id)
        {
            var book = MakeSource();
            var game = GamesOfBook.Read(book.BookData).ToString();

            var added = PastePage(book, id, book, id).Single();

            Assert.That(GameOf(added), Is.EqualTo("g"));
            Assert.That(GamesOfBook.Read(book.BookData).ToString(), Is.EqualTo(game));
            Assert.That(LinksOf(added), Is.EqualTo(LinksOf(Pages(book).First(p => IdOf(p) == id))));
        }
    }
}
