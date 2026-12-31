using System.Linq;
using Bloom.Book;
using Bloom.Collection;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.Book
{
    [TestFixture]
    public class GamesOfBookTests
    {
        private static HtmlDom MakeBook(params string[] gameOfEachPage)
        {
            return new HtmlDom(
                "<html><head></head><body><div id='bloomDataDiv'></div>"
                    + string.Concat(
                        gameOfEachPage.Select(game =>
                            $"<div class='bloom-page' data-game='{game}'></div>"
                        )
                    )
                    + "</body></html>"
            );
        }

        private static BookData OpenBook(HtmlDom dom) =>
            new BookData(dom, new CollectionSettings(), null);

        [Test]
        public void Write_ThenOpenTheBookAgain_HasTheGames()
        {
            var dom = MakeBook("a");
            GamesOfBook.Write(
                OpenBook(dom),
                JObject.Parse(@"{'a':{'name':'Cats & <dogs>','settings':{'scoring':'firstTry'}}}")
            );

            var games = GamesOfBook.Read(OpenBook(dom));

            Assert.That((string)games["a"]["name"], Is.EqualTo("Cats & <dogs>"));
            Assert.That((string)games["a"]["settings"]["scoring"], Is.EqualTo("firstTry"));
        }

        [Test]
        public void RemoveGamesWithoutPages_KeepsOnlyThoseWithAPage()
        {
            var dom = MakeBook("a");
            var data = OpenBook(dom);
            GamesOfBook.Write(data, JObject.Parse("{'a':{'name':'A'},'b':{'name':'B'}}"));

            GamesOfBook.RemoveGamesWithoutPages(dom, data);

            Assert.That(
                GamesOfBook.Read(OpenBook(dom)).Properties().Select(game => game.Name),
                Is.EqualTo(new[] { "a" })
            );
        }

        private const string kRounds = "[{&quot;values&quot;:{&quot;howMany&quot;:3}}]";

        private static string MakeLevelPage(string id, string settings = "") =>
            $@"<div class='bloom-page game-theme-blue' id='{id}' data-activity='drag-image-to-target' data-game-script='count.js'
                data-game-script-uses='rounds' data-game-tasks='{kRounds}'
                data-game-settings='{{&quot;scoring&quot;:&quot;firstTry&quot;,&quot;goToPageWhenFinished&quot;:&quot;score&quot;,&quot;stopAfterTasks&quot;:2{settings}}}'></div>";

        private static HtmlDom MakeBookFromBeforeGames() =>
            new HtmlDom(
                @"<html><head></head><body><div id='bloomDataDiv'></div>
                <div class='bloom-page' id='story'></div>
                <div class='bloom-page' id='contents'><div data-href='#story'></div><div data-href='#one'></div></div>
                <div class='bloom-page' id='menu'>
                    <div data-href='#one'><p class='bloom-visibility-code-on'>Easy</p></div><div data-href='#two'></div>
                </div>"
                    + MakeLevelPage("one")
                    + MakeLevelPage("two")
                    + @"<div class='bloom-page' id='score'><div data-href='#menu'></div></div>
                <div class='bloom-page' id='quiz' data-activity='multiple-choice'></div>
                </body></html>"
            );

        [Test]
        public void PutPagesInGames_MenuWithLevels_IsOneGameThatHoldsWhatThePagesHad()
        {
            var dom = MakeBookFromBeforeGames();
            var data = OpenBook(dom);

            GamesOfBook.PutPagesInGames(dom, data);

            var games = GamesOfBook.Read(OpenBook(dom));
            Assert.That(
                games.Count,
                Is.EqualTo(2),
                "the levels are one game, and the quiz another"
            );
            string GameOf(string id) =>
                dom.GetPageElements()
                    .First(p => p.GetAttribute("id") == id)
                    .GetAttribute("data-game");
            Assert.That(
                new[] { "menu", "two", "score" }.Select(GameOf),
                Is.All.EqualTo(GameOf("one"))
            );
            Assert.That(GameOf("story") + GameOf("contents"), Is.Empty);
            Assert.That(GameOf("quiz"), Is.Not.EqualTo(GameOf("one")).And.Not.Empty);

            var game = games[GameOf("one")];
            Assert.That((string)game["script"], Is.EqualTo("count.js"));
            Assert.That((string)game["theme"], Is.EqualTo("blue"));
            Assert.That((string)game["settings"]["scoring"], Is.EqualTo("firstTry"));
            Assert.That(game["levels"].Count(), Is.EqualTo(2));
            Assert.That((int)game["levels"][0]["rounds"][0]["values"]["howMany"], Is.EqualTo(3));
            Assert.That((int)game["levels"][0]["stopAfterRounds"], Is.EqualTo(2));

            var page = dom.GetPageElements().First(p => p.GetAttribute("id") == "one");
            Assert.That(page.HasAttribute("data-game-script"), Is.False);
            Assert.That(page.HasAttribute("data-game-tasks"), Is.False);
            Assert.That(
                page.GetAttribute("data-game-settings"),
                Is.EqualTo("{\"goToPageWhenFinished\":\"score\"}")
            );
            Assert.That(page.GetAttribute("data-played-by-script"), Is.EqualTo("true"));
            Assert.That(
                page.GetAttribute("data-game-level"),
                Is.EqualTo((string)game["levels"][0]["id"])
            );
            Assert.That(
                dom.SelectSingleNode("//div[@id='menu']/div").GetAttribute("data-href"),
                Is.EqualTo("#one"),
                "a button that names no level starts the page's own"
            );
        }

        [Test]
        public void PutPagesInGames_LevelsThatScoreInDifferentWays_StayDifferentGames()
        {
            var dom = new HtmlDom(
                "<html><head></head><body><div id='bloomDataDiv'></div>"
                    + "<div class='bloom-page' id='menu'><div data-href='#one'></div><div data-href='#two'></div></div>"
                    + MakeLevelPage("one")
                    + MakeLevelPage("two", ",&quot;offerShowAnswer&quot;:false")
                    + "</body></html>"
            );
            var data = OpenBook(dom);

            GamesOfBook.PutPagesInGames(dom, data);

            Assert.That(GamesOfBook.Read(data).Count, Is.EqualTo(2));
        }

        [Test]
        public void PreparePageForEditing_ThenRemoveWhatGameHolds_LeavesThePageAsItWas()
        {
            var dom = MakeBookFromBeforeGames();
            var data = OpenBook(dom);
            GamesOfBook.PutPagesInGames(dom, data);
            var page = dom.GetPageElements().First(p => p.GetAttribute("id") == "one");
            var before = page.OuterXml;

            GamesOfBook.PreparePageForEditing(page, data);
            Assert.That(page.GetAttribute("data-game-script"), Is.EqualTo("count.js"));

            GamesOfBook.RemoveWhatGameHolds(page);
            Assert.That(page.OuterXml, Is.EqualTo(before));
        }

        [Test]
        public void PageWasCopied_ToAnotherBook_BringsTheGameWithItsLevels()
        {
            var fromDom = MakeBookFromBeforeGames();
            var from = OpenBook(fromDom);
            GamesOfBook.PutPagesInGames(fromDom, from);
            var original = fromDom.GetPageElements().First(p => p.GetAttribute("id") == "one");
            var toDom = new HtmlDom(
                "<html><head></head><body><div id='bloomDataDiv'></div>"
                    + original.OuterXml.Replace("id=\"one\"", "id=\"copy\"")
                    + "</body></html>"
            );
            var to = OpenBook(toDom);
            var copy = toDom.GetPageElements().First();

            GamesOfBook.PageWasCopied(copy, from, to, name => "renamed-" + name);

            var game = GamesOfBook.Read(to)[original.GetAttribute("data-game")];
            Assert.That((string)game["script"], Is.EqualTo("renamed-count.js"));
            Assert.That(
                game["levels"].Select(level => (string)level["id"]),
                Has.Member(copy.GetAttribute("data-game-level"))
            );
        }

        // The pages of the book: the letter of the game that each is in, "-" for none, and "S" for the added page.
        [TestCase("aS", "a")]
        [TestCase("a-Sb", "a")]
        [TestCase("-Sb", "b")]
        [TestCase("-S", "")]
        public void JoinGameOfNearestPage_ScorePage_GetsItsGameAndTheme(
            string pages,
            string expected
        )
        {
            var dom = new HtmlDom(
                "<html><head></head><body><div id='bloomDataDiv'></div>"
                    + string.Concat(
                        pages.Select(page =>
                            page == 'S'
                                ? "<div class='bloom-page game-theme-old' id='S' data-tool-id='game'></div>"
                                : $"<div class='bloom-page' id='{page}' data-game='{page}'></div>".Replace(
                                    "data-game='-'",
                                    ""
                                )
                        )
                    )
                    + "</body></html>"
            );
            var data = OpenBook(dom);
            GamesOfBook.Write(
                data,
                JObject.Parse(
                    "{'a':{'name':'A','theme':'theme-a'},'b':{'name':'B','theme':'theme-b'}}"
                )
            );
            var added = dom.GetPageElements().First(p => p.GetAttribute("id") == "S");

            GamesOfBook.JoinGameOfNearestPage(added, dom, data);

            Assert.That(added.GetAttribute("data-game"), Is.EqualTo(expected));
            var theme = expected == "" ? "old" : "theme-" + expected;
            Assert.That(added.GetClasses(), Has.Member("game-theme-" + theme));
        }

        [TestCase("", "", "g", TestName = "ChangeLayout_PageThatIsNotPlayed_StaysInItsGame")]
        [TestCase("quiz", "", "", TestName = "ChangeLayout_PageThatWasPlayed_LeavesItsGame")]
        [TestCase("", "quiz", "", TestName = "ChangeLayout_ToAPageThatIsPlayed_LeavesItsGame")]
        public void ChangeLayout(string oldActivity, string newActivity, string expectedGame)
        {
            var dom = new HtmlDom(
                $"<html><head></head><body><div class='bloom-page A5Portrait game-theme-blue' id='p' data-game='g' data-activity='{oldActivity}'></div></body></html>"
            );
            var template = new HtmlDom(
                $"<html><head></head><body><div class='bloom-page A5Portrait' id='t' data-activity='{newActivity}'></div></body></html>"
            );

            dom.MigrateEditableData(
                dom.GetPageElements().First(),
                template.GetPageElements().First(),
                "t",
                true,
                out var didChange
            );

            Assert.That(didChange, Is.True);
            var page = dom.GetPageElements().Single();
            Assert.That(page.GetAttribute("data-game"), Is.EqualTo(expectedGame));
            Assert.That(
                page.GetClasses().Contains("game-theme-blue"),
                Is.EqualTo(expectedGame == "g")
            );
        }

        [TestCase("", TestName = "OrdinaryPage")]
        [TestCase("data-tool-id='game' data-activity='simple-dom-choice'", TestName = "PlayedPage")]
        public void JoinGameOfNearestPage_PageThatDoesNotAskForIt_StaysInNoGame(string attributes)
        {
            var dom = new HtmlDom(
                $@"<html><head></head><body><div id='bloomDataDiv'></div>
                <div class='bloom-page' data-game='g' data-activity='multiple-choice'></div>
                <div class='bloom-page' {attributes}></div></body></html>"
            );
            var data = OpenBook(dom);
            GamesOfBook.Write(data, JObject.Parse("{'g':{'name':'G'}}"));
            var added = dom.GetPageElements().Last();

            GamesOfBook.JoinGameOfNearestPage(added, dom, data);

            Assert.That(added.HasAttribute("data-game"), Is.False);
        }

        [TestCase(0, new[] { "" })]
        [TestCase(3, new[] { "l1", "l2", "l3" })]
        [TestCase(14, null)]
        public void JoinGameOfNearestPage_Menu_GetsAButtonForEachLevelOfTheGameAfterIt(
            int count,
            string[] expected
        )
        {
            var dom = new HtmlDom(
                @"<html><head></head><body><div id='bloomDataDiv'></div>
                <div class='bloom-page' id='other' data-game='other' data-activity='drag-image-to-target'></div>
                <div class='bloom-page' id='menu' data-tool-id='game' data-initial-page-orientation='landscape'><div class='bloom-canvas'><div data-level-number='1' data-bubble='{`level`:4}'></div></div></div>
                <div class='bloom-page' id='quiz' data-game='g' data-activity='multiple-choice'></div>
                <div class='bloom-page' id='play' data-game='g' data-activity='drag-image-to-target' data-played-by-script='true'></div>
                </body></html>"
            );
            var data = OpenBook(dom);
            var ids = Enumerable.Range(1, count).Select(n => "l" + n).ToArray();
            var game = new JObject { ["name"] = "G" };
            if (count > 0)
                game["levels"] = new JArray(
                    ids.Select(id => new JObject { ["id"] = id, ["rounds"] = new JArray() })
                );
            GamesOfBook.Write(
                data,
                new JObject
                {
                    ["g"] = game,
                    ["other"] = new JObject { ["name"] = "O" },
                }
            );
            var menu = dom.GetPageElements().First(p => p.GetAttribute("id") == "menu");

            GamesOfBook.JoinGameOfNearestPage(menu, dom, data);

            Assert.That(menu.GetAttribute("data-game"), Is.EqualTo("g"));
            var buttons = menu.SafeSelectNodes(".//div[@data-level-number]")
                .Cast<Bloom.SafeXml.SafeXmlElement>()
                .ToList();
            Assert.That(
                buttons.Select(b => b.GetAttribute("data-game-level")),
                Is.EqualTo(expected ?? ids)
            );
            var page = count > 0 ? "#play" : "#quiz";
            Assert.That(buttons.Select(b => b.GetAttribute("data-href")), Has.All.EqualTo(page));
            Assert.That(buttons.Select(b => b.GetAttribute("data-bubble")), Is.Unique);
            // All are on the canvas, and none covers another.
            var places = buttons
                .Select(b =>
                    System
                        .Text.RegularExpressions.Regex.Matches(b.GetAttribute("style"), "[0-9]+")
                        .Select(m => int.Parse(m.Value))
                        .ToArray()
                )
                .Select(n => new System.Drawing.Rectangle(n[0], n[1], n[2], n[3]))
                .ToList();
            var canvas = new System.Drawing.Rectangle(0, 100, 672, 278);
            Assert.That(places, Has.All.Matches<System.Drawing.Rectangle>(canvas.Contains));
            for (var i = 0; i < places.Count; i++)
                Assert.That(places.Skip(i + 1).Any(places[i].IntersectsWith), Is.False);
        }

        [Test]
        public void JoinGameOfNearestPage_MenuInABookWithoutGames_HasNoButton()
        {
            var dom = new HtmlDom(
                "<html><head></head><body><div id='bloomDataDiv'></div><div class='bloom-page' data-tool-id='game'><div data-level-number='1'></div></div></body></html>"
            );
            var menu = dom.GetPageElements().First();

            GamesOfBook.JoinGameOfNearestPage(menu, dom, OpenBook(dom));

            Assert.That(menu.SafeSelectNodes(".//div[@data-level-number]").Length, Is.EqualTo(0));
            Assert.That(menu.GetAttribute("data-game"), Is.Empty);
        }

        [Test]
        public void PageWasCopied_InTheSameBook_LeavesTheLevelsAlone()
        {
            var dom = MakeBookFromBeforeGames();
            var data = OpenBook(dom);
            GamesOfBook.PutPagesInGames(dom, data);
            var before = GamesOfBook.Read(data).ToString();
            var original = dom.GetPageElements().First(p => p.GetAttribute("id") == "one");
            var copy = (Bloom.SafeXml.SafeXmlElement)original.CloneNode(true);
            copy.SetAttribute("id", "copy");

            GamesOfBook.PageWasCopied(copy, data, data, name => name);

            Assert.That(GamesOfBook.Read(data).ToString(), Is.EqualTo(before));
        }

        private const string kGameInTwoBooks =
            @"{'name':'G','script':'count.js','theme':'blue','settings':{'scoring':'firstTry'},'levels':[
                {'id':'l1','rounds':[{'values':{'howMany':1}}]},{'id':'l2','rounds':[{'values':{'howMany':2}}]}]}";

        /// <summary>
        /// Copy a page of the game "g" from a book that has it as kGameInTwoBooks to a book that has it as given.
        /// </summary>
        private static (
            Bloom.SafeXml.SafeXmlElement copy,
            BookData from,
            BookData to
        ) CopyToBookWithGame(string gameThere, string copiedPage)
        {
            var from = OpenBook(MakeBook("g"));
            GamesOfBook.Write(from, new JObject { ["g"] = JObject.Parse(kGameInTwoBooks) });
            var toDom = new HtmlDom(
                $"<html><head></head><body><div id='bloomDataDiv'></div>{copiedPage}</body></html>"
            );
            var to = OpenBook(toDom);
            GamesOfBook.Write(to, new JObject { ["g"] = JObject.Parse(gameThere) });
            var copy = toDom.GetPageElements().First();
            GamesOfBook.PageWasCopied(copy, from, to, name => name);
            return (copy, from, to);
        }

        private const string kPageOfLevel2 =
            "<div class='bloom-page game-theme-blue' data-game='g' data-played-by-script='true' data-game-level='l2'></div>";

        [TestCase("'howMany':2", "'howMany':20", TestName = "OtherRounds")]
        [TestCase("'firstTry'", "'everyTry'", TestName = "OtherSettings")]
        [TestCase("'count.js'", "'count-2.js'", TestName = "OtherScript")]
        public void PageWasCopied_GameOfThatIdPlaysDifferentlyThere_PagesGetOneGameOfTheirOwn(
            string old,
            string changed
        )
        {
            var gameThere = kGameInTwoBooks.Replace(old, changed);
            Assert.That(gameThere, Is.Not.EqualTo(kGameInTwoBooks), "sanity check");

            var (copy, from, to) = CopyToBookWithGame(gameThere, kPageOfLevel2);
            var secondCopy = (Bloom.SafeXml.SafeXmlElement)copy.CloneNode(true);
            secondCopy.SetAttribute("data-game", "g");
            GamesOfBook.PageWasCopied(secondCopy, from, to, name => name);

            var games = GamesOfBook.Read(to);
            Assert.That(games.Count, Is.EqualTo(2));
            Assert.That(games["g"], Is.EqualTo(JObject.Parse(gameThere)));
            var id = copy.GetAttribute("data-game");
            Assert.That(id, Is.Not.EqualTo("g"));
            Assert.That(secondCopy.GetAttribute("data-game"), Is.EqualTo(id));
            var original = JObject.Parse(kGameInTwoBooks);
            foreach (var part in new[] { "script", "settings", "levels" })
                Assert.That(games[id][part], Is.EqualTo(original[part]), part);
        }

        [TestCase(kPageOfLevel2, "l2")]
        [TestCase(
            "<div class='bloom-page' data-game='g'><div data-game-level='l1'></div><div data-game-level='l2'></div></div>",
            "l2"
        )]
        // This plays the first level of its game, which is another one here.
        [TestCase(
            "<div class='bloom-page' data-game='g' data-played-by-script='true'></div>",
            "l1"
        )]
        public void PageWasCopied_GameThereLacksALevelThatThePageStarts_GetsIt(
            string page,
            string missing
        )
        {
            var gameThere = JObject.Parse(kGameInTwoBooks);
            gameThere["name"] = "Renamed";
            gameThere["theme"] = "green";
            var missingLevel = gameThere["levels"].First(level => (string)level["id"] == missing);
            missingLevel.Remove();

            var (copy, _, to) = CopyToBookWithGame(gameThere.ToString(), page);

            var games = GamesOfBook.Read(to);
            Assert.That(games.Count, Is.EqualTo(1));
            Assert.That(copy.GetAttribute("data-game"), Is.EqualTo("g"));
            ((JArray)gameThere["levels"]).Add(missingLevel);
            Assert.That(games["g"], Is.EqualTo(gameThere));
            Assert.That(copy.GetClasses(), Has.Member("game-theme-green"));
            if (copy.HasAttribute("data-played-by-script"))
                Assert.That(copy.GetAttribute("data-game-level"), Is.EqualTo(missing));
        }

        [TestCase("", new string[0])]
        [TestCase("<div data-level-number='1' data-href='#x'></div>", new[] { "#x" })]
        [TestCase(
            "<div data-level-number='1' data-href='#x'></div><div data-level-number='2' data-href='#y'></div>",
            new[] { "#x", "#y" }
        )]
        public void JoinGameOfNearestPage_CopyOfAMenuInNoGame_KeepsItsButtons(
            string buttons,
            string[] links
        )
        {
            var dom = new HtmlDom(
                $@"<html><head></head><body><div id='bloomDataDiv'></div>
                <div class='bloom-page' id='menu' data-tool-id='game'>{buttons}</div>
                <div class='bloom-page' id='quiz' data-game='g' data-activity='multiple-choice'></div></body></html>"
            );
            var data = OpenBook(dom);
            GamesOfBook.Write(data, JObject.Parse("{'g':{'name':'G'}}"));
            var menu = dom.GetPageElements().First();

            GamesOfBook.JoinGameOfNearestPage(menu, dom, data);

            Assert.That(menu.GetAttribute("data-game"), Is.EqualTo("g"));
            Assert.That(
                menu.SafeSelectNodes(".//div[@data-level-number]")
                    .Cast<Bloom.SafeXml.SafeXmlElement>()
                    .Select(b => b.GetAttribute("data-href")),
                Is.EqualTo(links)
            );
        }
    }
}
