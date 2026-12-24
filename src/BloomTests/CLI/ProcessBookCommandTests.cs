using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.CLI;
using Bloom.Collection;
using Bloom.SubscriptionAndFeatures;
using Bloom.web;
using Bloom.web.controllers;
using Bloom.Workspace;
using BloomTemp;
using Moq;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.CLI
{
    /// <summary>
    /// Tests the parts of the processBook command, and of the external/ API that does the same job, that
    /// need no browser.
    /// </summary>
    [TestFixture]
    public class ProcessBookCommandTests
    {
        private TemporaryFolder _root;

        [SetUp]
        public void Setup()
        {
            _root = new TemporaryFolder("ProcessBookCommandTests");
        }

        [TearDown]
        public void TearDown()
        {
            _root.Dispose();
        }

        // Make a folder that looks like a collection with these books in it. Returns its path.
        private string MakeCollection(string name, bool isTeamCollection, params string[] books)
        {
            var folder = Path.Combine(_root.FolderPath, name);
            Directory.CreateDirectory(folder);
            RobustFile.WriteAllText(
                Path.Combine(folder, name + ".bloomCollection"),
                "<Collection/>"
            );
            if (isTeamCollection)
                RobustFile.WriteAllText(
                    Path.Combine(folder, "TeamCollectionLink.txt"),
                    "somewhere"
                );
            foreach (var book in books)
                MakeBook(folder, book);
            return folder;
        }

        private static string MakeBook(string parent, string name)
        {
            var folder = Path.Combine(parent, name);
            Directory.CreateDirectory(folder);
            RobustFile.WriteAllText(Path.Combine(folder, "meta.json"), "{}");
            RobustFile.WriteAllText(Path.Combine(folder, name + ".htm"), "<html/>");
            return folder;
        }

        [Test]
        public void FindBooks_CollectionFolderAndOneOfItsBooks_FindsEachBookOnce()
        {
            var collection = MakeCollection("Mine", false, "One", "Two");
            Directory.CreateDirectory(Path.Combine(collection, "Not a book"));
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[] { Path.Combine(collection, "Two") + "\\", collection },
                null,
                failures
            );

            Assert.That(failures, Is.Empty);
            Assert.That(
                found.Keys.Single(),
                Is.EqualTo(Path.Combine(collection, "Mine.bloomCollection"))
            );
            Assert.That(
                found.Values.Single().Select(Path.GetFileName),
                Is.EquivalentTo(new[] { "One", "Two" })
            );
        }

        [Test]
        public void FindBooks_BookInTeamCollection_RefusesItAndKeepsTheOthers()
        {
            var team = MakeCollection("Team", true, "Shared");
            var mine = MakeCollection("Mine", false, "One");
            var failures = new List<ProcessBookCommand.BookResult>();

            var found = ProcessBookCommand.FindBooks(
                new[] { Path.Combine(team, "Shared"), Path.Combine(mine, "One") },
                null,
                failures
            );

            Assert.That(failures.Single().Error, Does.Contain("Team Collection"));
            Assert.That(failures.Single().Ok, Is.False);
            Assert.That(found.Values.Single().Single(), Does.EndWith("One"));
        }

        [Test]
        public void FindBooks_BookOutsideAnyCollection_NeedsCollectionPath()
        {
            var staging = MakeBook(_root.FolderPath, "Staging");
            var mine = MakeCollection("Mine", false);
            var settings = Path.Combine(mine, "Mine.bloomCollection");
            var failures = new List<ProcessBookCommand.BookResult>();

            Assert.That(ProcessBookCommand.FindBooks(new[] { staging }, null, failures), Is.Empty);
            Assert.That(failures.Single().Error, Does.Contain("--collectionPath"));

            failures.Clear();
            var found = ProcessBookCommand.FindBooks(new[] { staging }, settings, failures);
            Assert.That(failures, Is.Empty);
            Assert.That(found[settings], Is.EqualTo(new[] { staging }));
        }

        [Test]
        public void IsOpenInAnotherBloom_TrueOnlyWhileSomebodyHasTheFileLocked()
        {
            var settings = Path.Combine(MakeCollection("Mine", false), "Mine.bloomCollection");
            Assert.That(
                CollectionLock.IsOpenInAnotherBloom(settings),
                Is.False,
                "nobody has it yet"
            );
            var otherBloom = new CollectionLock(settings);
            otherBloom.Lock();
            try
            {
                Assert.That(CollectionLock.IsOpenInAnotherBloom(settings), Is.True);
            }
            finally
            {
                otherBloom.Unlock();
            }
            Assert.That(CollectionLock.IsOpenInAnotherBloom(settings), Is.False);
        }

        [Test]
        public void PageTextFit_FromCapturedContent_ReportsOnlyPagesWithSomethingToSay()
        {
            var page = new PageIdentity { Name = "3", Position = 5 };
            var fits = PageTextFit.FromCapturedContent(
                page,
                "<div/><SPLIT-DATA>.a{}<SPLIT-DATA>{\"readerCanScroll\":true,\"boxes\":[]}",
                out var content
            );
            Assert.That(content, Is.EqualTo("<div/><SPLIT-DATA>.a{}"));
            Assert.That(fits.IsWorthReporting, Is.False);
            Assert.That(fits.ReaderCanScroll, Is.False);

            var tooLong = PageTextFit.FromCapturedContent(
                page,
                "<div/><SPLIT-DATA><SPLIT-DATA>{\"readerCanScroll\":true,\"boxes\":[{\"lang\":\"fr\",\"textStart\":\"Il\"}]}",
                out content
            );
            Assert.That(content, Is.EqualTo("<div/><SPLIT-DATA>"), "a page with no user styles");
            Assert.That(tooLong.IsWorthReporting, Is.True);
            Assert.That(tooLong.ReaderCanScroll, Is.True);
            Assert.That(tooLong.Boxes.Single().Lang, Is.EqualTo("fr"));
            Assert.That(tooLong.Page, Is.SameAs(page));
        }

        [Test]
        public void PageTextFit_FromCapturedContent_WithoutTextFit_Throws()
        {
            Assert.Throws<System.ApplicationException>(() =>
                PageTextFit.FromCapturedContent(new PageIdentity(), "<div/><SPLIT-DATA>", out _)
            );
        }

        [TestCase(WorkspaceTab.edit, true, null, false, "Edit tab")]
        [TestCase(WorkspaceTab.publish, true, null, false, "Publish tab")]
        [TestCase(WorkspaceTab.publish, false, "making an ePUB", false, "making an ePUB")]
        [TestCase(WorkspaceTab.publish, false, null, true, "Try again")]
        [TestCase(WorkspaceTab.collection, true, null, false, null)]
        [TestCase(WorkspaceTab.edit, false, null, false, null)]
        [TestCase(WorkspaceTab.publish, false, null, false, null)]
        public void WhyNotProcessBookNow_RefusesOnlyWhatIsUnsafe(
            WorkspaceTab tab,
            bool isSelectedBook,
            string otherWork,
            bool busy,
            string expected
        )
        {
            var whyNot = ExternalApi.WhyNotProcessBookNow(tab, isSelectedBook, otherWork, busy);
            Assert.That(whyNot, expected == null ? Is.Null : Does.Contain(expected));
        }

        [Test]
        public void CheckBook_Compare_SaysWhatShowsAndWhyPagesAreDropped()
        {
            string Page(string id, string content, string moreClasses = "") =>
                $"<div class='bloom-page {moreClasses}' id='{id}' data-page-number='{id}'>{content}</div>";
            string Box(string lang, string text, bool visible) =>
                $"<div class='bloom-editable {(visible ? "bloom-visibility-code-on" : "")}' lang='{lang}'><p>{text}</p></div>";
            HtmlDom Book(params string[] pages) =>
                new HtmlDom(
                    "<html><body><div class='bloom-page' id='cover' data-xmatter-page='frontCover'>"
                        + Box("es", "cover", true)
                        + "</div>"
                        + string.Join("", pages)
                        + "</body></html>"
                );
            var both = Page(
                "1",
                Box("en", "Hi", true) + Box("fr", "Salut", false) + Box("z", "", false)
            );
            var source = Book(
                both,
                Page("2", Box("fr", "Salut", true) + Box("en", "", false)),
                Page("3", ""),
                Page("4", Box("en", "Translate this", true), "bloom-noreader")
            );

            var report = CheckBookCommand.Compare(
                source,
                Book(both),
                Subscription.CreateTempSubscriptionForTier(SubscriptionTier.Basic),
                false
            );

            Assert.That(report.Pages.Select(p => p.Number), Is.EqualTo(new[] { "1" }));
            Assert.That(report.Pages[0].Shows, Is.EqualTo(new[] { "en" }));
            Assert.That(report.Pages[0].LanguagesWithText, Is.EqualTo(new[] { "en", "fr" }));
            Assert.That(report.Dropped.Select(p => p.Number), Is.EqualTo(new[] { "2", "3", "4" }));
            Assert.That(report.Dropped[0].WhyDropped, Does.Contain("only in fr"));
            Assert.That(report.Dropped[1].WhyDropped, Does.Contain("no text"));
            Assert.That(report.Dropped[2].WhyDropped, Does.Contain("not for readers"));
            Assert.That(report.LanguagesPublished, Is.EqualTo(new[] { "en", "fr" }));
        }

        [TestCase(null, "use the one on this computer")]
        [TestCase(@"C:\Bloom\node.exe", @"C:\Bloom\node.exe")]
        public void ConnectMyAi_MakeWordsToPaste_HoldsWhatTheAiNeeds(string node, string expected)
        {
            var words = ConnectMyAi.MakeWordsToPaste(
                @"C:\Bloom\connect-my-ai\SKILL.md",
                @"C:\Books\Mine",
                node,
                "6.7.1",
                "http://localhost:8092"
            );
            Assert.That(words, Does.Contain(@"C:\Bloom\connect-my-ai\SKILL.md"));
            Assert.That(words, Does.Contain(@"C:\Books\Mine"));
            Assert.That(words, Does.Contain(expected));
            Assert.That(words, Does.Contain("6.7.1"));
            Assert.That(words, Does.Contain("http://localhost:8092"));
            // Nothing is waiting to hear from the AI, so do not ask it to call.
            Assert.That(words, Does.Not.Contain("connected"));
        }

        [TestCase(null, "\nnode")]
        [TestCase(@"C:\Bloom\node.exe", "\n\"C:\\Bloom\\node.exe\"")]
        public void ConnectMyAi_MakeWordsToPaste_WithToken_SaysHowToTellBloom(
            string node,
            string expectedNode
        )
        {
            var words = ConnectMyAi.MakeWordsToPaste(
                @"C:\Bloom\connect-my-ai\SKILL.md",
                @"C:\Books\Mine",
                node,
                "6.7.1",
                "http://localhost:8092",
                "abc123"
            );
            Assert.That(
                words,
                Does.Contain(
                    expectedNode
                        + " \"C:\\Bloom\\connect-my-ai\\tools\\bloom\\bloom.mjs\" connected abc123 http://localhost:8092\n"
                )
            );
            Assert.That(
                words,
                Does.Contain(
                    "GET http://localhost:8092/bloom/api/external/ai-connected?token=abc123\n"
                )
            );
        }

        // Send a request to the endpoints of an ExternalApi for the collection C:\Books\Mine.
        private static async Task<PretendRequestInfo> AskConnectMyAi(
            BloomApiHandler handler,
            string endpoint,
            string postJson = null
        )
        {
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/" + endpoint,
                postJson == null ? HttpMethods.Get : HttpMethods.Post
            );
            if (postJson != null)
                request.SetPostJson(postJson);
            await handler.ProcessRequestAsync(request, "api/" + endpoint.Split('?')[0]);
            return request;
        }

        // Do what the dialog does when it opens, and return the token that it gets.
        private static async Task<string> OpenDialog(BloomApiHandler handler)
        {
            var request = await AskConnectMyAi(handler, "external/connect-my-ai?waiting=true");
            var reply = JObject.Parse(request.ReplyContents);
            var token = (string)reply["token"];
            Assert.That(token, Is.Not.Null.And.Not.Empty);
            Assert.That((string)reply["words"], Does.Contain("connected " + token));
            return token;
        }

        [Test]
        public async Task ConnectMyAi_AiConnected_AcceptsOnlyTheTokenOfTheOpenDialog_Once()
        {
            var handler = new BloomApiHandler(new BookSelection());
            new ExternalApi(
                null,
                null,
                null,
                null,
                null,
                new CollectionSettings(
                    Path.Combine(_root.FolderPath, "Mine", "Mine.bloomCollection")
                ),
                null
            ).RegisterWithApiHandler(handler);
            var webSocket = new Mock<IBloomWebSocketServer>();
            var previousWebSocketServer = BloomWebSocketServer.Instance;
            BloomWebSocketServer.Instance = webSocket.Object;
            NonFatalProblem.LastNonFatalProblemReported = null;
            // How many times the dialog has been told to close.
            var announced = 0;
            webSocket
                .Setup(s => s.SendEvent("connectMyAi", "aiConnected"))
                .Callback(() => announced++);

            // Make the AI's call, and check that it is refused without a word to the user.
            async Task ExpectRefused(string query, string why)
            {
                var before = announced;
                var refused = await AskConnectMyAi(handler, "external/ai-connected" + query);
                Assert.That(refused.StatusCode, Is.EqualTo(409), why);
                Assert.That(refused.ReplyContents, Does.Contain("carry on"), why);
                Assert.That(announced, Is.EqualTo(before), why);
            }

            try
            {
                await ExpectRefused("", "no token, and no dialog has opened");

                var firstToken = await OpenDialog(handler);
                await ExpectRefused("", "no token");
                await ExpectRefused("?token=wrong", "wrong token");

                var secondToken = await OpenDialog(handler);
                Assert.That(secondToken, Is.Not.EqualTo(firstToken));
                await ExpectRefused("?token=" + firstToken, "token of an earlier dialog");

                // The words for something that is not waiting leave the dialog's token alone.
                var plain = JObject.Parse(
                    (await AskConnectMyAi(handler, "external/connect-my-ai")).ReplyContents
                );
                Assert.That((string)plain["token"], Is.Null);
                Assert.That((string)plain["words"], Does.Not.Contain("ai-connected"));
                // So does an earlier dialog that is late to say that it closed.
                await AskConnectMyAi(
                    handler,
                    "external/connect-my-ai",
                    $"{{\"stopWaitingFor\":\"{firstToken}\"}}"
                );

                var accepted = await AskConnectMyAi(
                    handler,
                    "external/ai-connected?token=" + secondToken
                );
                Assert.That(accepted.StatusCode, Is.Not.EqualTo(409));
                var reply = JObject.Parse(accepted.ReplyContents);
                Assert.That((bool)reply["connected"], Is.True);
                Assert.That((string)reply["collectionFolder"], Does.EndWith("Mine"));
                Assert.That((string)reply["bloomVersion"], Is.Not.Empty);
                Assert.That(announced, Is.EqualTo(1));
                await ExpectRefused("?token=" + secondToken, "token already used");

                var cancelledToken = await OpenDialog(handler);
                await AskConnectMyAi(
                    handler,
                    "external/connect-my-ai",
                    $"{{\"stopWaitingFor\":\"{cancelledToken}\"}}"
                );
                await ExpectRefused("?token=" + cancelledToken, "the dialog was cancelled");

                Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            }
            finally
            {
                BloomWebSocketServer.Instance = previousWebSocketServer;
                ConnectMyAi.StopWaitingForAnyAi();
            }
        }

        [Test]
        public async Task MissingExternalEndpoint_Answers404WithJson_AndReportsNothing()
        {
            var handler = new BloomApiHandler(new BookSelection());
            handler.RegisterEndpointHandler("external/real", r => r.PostSucceeded(), false);
            handler.RegisterEndpointHandler("other", r => r.PostSucceeded(), false);
            NonFatalProblem.LastNonFatalProblemReported = null;
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/guess"
            );

            await handler.ProcessRequestAsync(request, "api/external/guess");

            Assert.That(request.StatusCode, Is.EqualTo(404));
            Assert.That(request.StatusDescription, Does.Contain("\"endpoint\":\"external/guess\""));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            Assert.That(
                handler.GetRegisteredEndpoints("external/"),
                Is.EqualTo(new[] { "external/real" })
            );
        }
    }
}
