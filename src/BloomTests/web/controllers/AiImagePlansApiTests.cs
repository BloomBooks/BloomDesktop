using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using Bloom;
using Bloom.AiImagePlans;
using Bloom.Api;
using Bloom.Book;
using Bloom.web.controllers;
using BloomTests.AiImagePlans;
using BloomTests.Book;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// The calls about plans over the real HTTP surface, from the launch of the AI Image Editor on, with stand-ins for the
    /// companies' programs (see StandInComputer).
    /// </summary>
    [TestFixture]
    public class AiImagePlansApiTests : BookTestsBase
    {
        private static readonly HttpClient kClient = new HttpClient();
        private BookSelection _bookSelection;
        private Bloom.Book.Book _book;
        private BloomServer _server;
        private StandInComputer _computer;
        private AiImagePlansApi _api;
        private string _earlierEditorUrl;

        // This runs after the first request has been let in, and before it is answered.
        private Action _whenServiceIsMade;

        [SetUp]
        public override void Setup()
        {
            base.Setup();
            // Share the same monitor as the other server tests so we never run two servers on the fixed test port at once.
            Monitor.Enter(EndpointHandlerTests._portMonitor);
            _whenServiceIsMade = null;
            // So that a launch does not need the front end to have been built.
            _earlierEditorUrl = Environment.GetEnvironmentVariable(
                AiImageEditorApi.kLinkedEditorUrlEnvironmentVariable
            );
            Environment.SetEnvironmentVariable(
                AiImageEditorApi.kLinkedEditorUrlEnvironmentVariable,
                "http://localhost:3000/"
            );
            _book = CreateBook();
            _bookSelection = new BookSelection();
            _bookSelection.SelectBook(_book);
            _server = new BloomServer(_bookSelection);
            _computer = new StandInComputer("AiImagePlansApiTests");
            var editorApi = new AiImageEditorApi(_bookSelection);
            editorApi.RegisterWithApiHandler(_server.ApiHandler);
            _api = new AiImagePlansApi(
                editorApi,
                () =>
                {
                    _whenServiceIsMade?.Invoke();
                    return new PlanService(_computer.MakeCodex(), _computer.MakeAntigravity());
                }
            );
            _api.RegisterWithApiHandler(_server.ApiHandler);
            _server.EnsureListening();
        }

        [TearDown]
        public override void TearDown()
        {
            _api.Dispose();
            _computer.Dispose();
            RetiredTestServers.Retire(_server);
            Environment.SetEnvironmentVariable(
                AiImageEditorApi.kLinkedEditorUrlEnvironmentVariable,
                _earlierEditorUrl
            );
            Monitor.Exit(EndpointHandlerTests._portMonitor);
            base.TearDown();
        }

        private static (HttpStatusCode code, string body) Send(HttpRequestMessage request)
        {
            using var response = kClient.Send(request);
            using var reader = new System.IO.StreamReader(response.Content.ReadAsStream());
            return (response.StatusCode, reader.ReadToEnd());
        }

        private static JObject Launch()
        {
            var (code, body) = Send(
                new HttpRequestMessage(
                    HttpMethod.Post,
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiImageEditor/launch"
                )
            );
            Assert.That(code, Is.EqualTo(HttpStatusCode.OK), "setup: " + body);
            return JObject.Parse(body);
        }

        private static Dictionary<string, string> MakeHeaders(string session) =>
            new Dictionary<string, string>
            {
                ["Origin"] = BloomServer.ServerUrl,
                [AiImagePlansApi.kPlansHeader] = "1",
                [AiImagePlansApi.kSessionHeader] = session,
            };

        private static (HttpStatusCode code, JObject answer) Call(
            string call,
            object body,
            Dictionary<string, string> headers
        )
        {
            var request = new HttpRequestMessage(HttpMethod.Post, AiImagePlansApi.Url + "/" + call)
            {
                Content = new StringContent(
                    PlanJson.Write(body),
                    Encoding.UTF8,
                    "application/json"
                ),
            };
            foreach (var (name, value) in headers)
                request.Headers.Add(name, value);
            var (code, text) = Send(request);
            return (code, JObject.Parse(text));
        }

        private static JObject CallOrFail(string session, string call, object body)
        {
            var (code, answer) = Call(call, body, MakeHeaders(session));
            Assert.That(code, Is.EqualTo(HttpStatusCode.OK), answer.ToString());
            return answer;
        }

        private static JToken WaitForState(string session, string plan, string state)
        {
            JToken status = null;
            StandInComputer.WaitUntil(
                () =>
                    (string)
                        (
                            status = CallOrFail(session, "status", new { })["statuses"]
                                .Single(s => (string)s["providerId"] == plan)
                        )["state"] == state,
                $"{plan} is {state}"
            );
            return status;
        }

        [Test]
        public void TheSevenCalls_FromInstallingToAnImage()
        {
            var launch = Launch();
            Assert.That((string)launch["subscriptionsUrl"], Is.EqualTo(AiImagePlansApi.Url));
            var session = (string)launch["sessionToken"];
            var google = new { providerId = PlanId.Google };
            WaitForState(session, PlanId.Google, PlanState.NotInstalled);

            // An install that is cancelled.
            _computer.Put("installer-waits");
            CallOrFail(session, "install", google);
            CallOrFail(session, "cancel-setup", google);
            WaitForState(session, PlanId.Google, PlanState.NotInstalled);
            _computer.Remove("installer-waits");

            CallOrFail(session, "install", google);
            WaitForState(session, PlanId.Google, PlanState.SignedOut);
            CallOrFail(session, "sign-in", google);
            var ready = (JObject)WaitForState(session, PlanId.Google, PlanState.Ready);
            Assert.That((string)ready["account"]["email"], Is.EqualTo("someone@example.com"));
            Assert.That(ready.ContainsKey("error"), Is.False, "what there is not is left out");

            var (code, refusal) = Call(
                "images",
                new
                {
                    providerId = PlanId.Google,
                    prompt = "",
                    images = Array.Empty<string>(),
                },
                MakeHeaders(session)
            );
            Assert.That(code, Is.EqualTo(HttpStatusCode.BadRequest));
            Assert.That((string)refusal["error"]["code"], Is.EqualTo(PlanErrorCode.BadInput));

            const string prompt = "50% + %41 é 2027-01-01T00:00:00Z";
            var jobId = (string)
                CallOrFail(
                    session,
                    "images",
                    new
                    {
                        providerId = PlanId.Google,
                        prompt,
                        images = new[] { StandInComputer.MakePngUrl() },
                    }
                )["jobId"];
            JObject image = null;
            StandInComputer.WaitUntil(
                () =>
                    (string)(image = CallOrFail(session, "images/status", new { jobId }))["state"]
                    != PlanImageAnswer.Running,
                "the image is there"
            );
            Assert.That((string)image["state"], Is.EqualTo(PlanImageAnswer.Done), image.ToString());
            Assert.That((string)image["image"], Does.StartWith("data:image/png;base64,"));
            Assert.That((string)_computer.AgyCalls.Single()["prompt"], Is.EqualTo(prompt));
        }

        /// <summary>Say what the overlay says when it is gone.</summary>
        private static void Close(string session) =>
            Assert.That(Post("closed?session=" + session, "").code, Is.EqualTo(HttpStatusCode.OK));

        private static (HttpStatusCode code, string body) Post(string call, string json) =>
            Send(
                new HttpRequestMessage(
                    HttpMethod.Post,
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/aiImageEditor/" + call
                )
                {
                    Content = new StringContent(json, Encoding.UTF8, "application/json"),
                }
            );

        private static readonly object kImageRequest = new
        {
            providerId = PlanId.Google,
            prompt = "a fox",
            images = Array.Empty<string>(),
        };

        [Test]
        public void AfterTheEditorHasClosed_PlansAreRefused_ButACommitWorks()
        {
            var session = (string)Launch()["sessionToken"];
            CallOrFail(session, "status", new { });
            Close(session);

            Assert.That(
                Call("images", kImageRequest, MakeHeaders(session)).code,
                Is.EqualTo(HttpStatusCode.Forbidden)
            );
            var (code, body) = Post("commit?session=" + session, "{\"replacements\":[]}");
            Assert.That(code, Is.EqualTo(HttpStatusCode.OK), body);

            // The next one is not affected.
            CallOrFail((string)Launch()["sessionToken"], "status", new { });
        }

        [Test]
        public void AnImageThatIsAskedFor_WhileTheEditorCloses_IsNotStarted()
        {
            _computer.Put("installed-agy");
            _computer.Put("signed-in");
            var session = (string)Launch()["sessionToken"];
            _whenServiceIsMade = () => Close(session);

            var (code, answer) = Call("images", kImageRequest, MakeHeaders(session));

            Assert.That(code, Is.EqualTo(HttpStatusCode.BadRequest), answer.ToString());
            Assert.That((string)answer["error"]["message"], Does.Contain("has closed"));
            Assert.That(_computer.Starts, Is.Empty);
        }

        [TestCase("images/cancel")]
        [TestCase("closed")]
        [TestCase("a new launch")]
        public void AnImageThatNobodyWantsAnyMore_IsStopped(string how)
        {
            _computer.Put("installed-agy");
            _computer.Put("signed-in");
            _computer.Put("agy-behavior.json", "{\"image\":\"never\"}");
            var session = (string)Launch()["sessionToken"];
            var jobId = (string)
                CallOrFail(
                    session,
                    "images",
                    new
                    {
                        providerId = PlanId.Google,
                        prompt = "a fox",
                        images = Array.Empty<string>(),
                    }
                )["jobId"];
            StandInComputer.WaitUntil(() => _computer.AgyCalls.Any(), "it was asked for an image");
            var running = _computer.Starts.Last();
            Close("an-earlier-session");
            Assert.That(
                (string)CallOrFail(session, "images/status", new { jobId })["state"],
                Is.EqualTo(PlanImageAnswer.Running),
                "the end of an earlier session changes nothing"
            );
            Assert.That(StandInComputer.IsRunning(running), Is.True, "setup");

            if (how == "closed")
                Close(session);
            else if (how == "a new launch")
                Launch();
            else
                CallOrFail(session, how, new { jobId });

            StandInComputer.WaitUntil(
                () => !StandInComputer.IsRunning(running),
                "the program is stopped"
            );
        }

        [Test]
        public void ARequest_ThatIsNotFromTheOpenEditor_IsRefused_AndStartsNothing()
        {
            _computer.Put("installed-agy");
            _computer.Put("installed-codex");
            var earlierSession = (string)Launch()["sessionToken"];
            var session = (string)Launch()["sessionToken"];

            void AssertRefused(string what, Action<Dictionary<string, string>> change)
            {
                var headers = MakeHeaders(session);
                change(headers);
                var (code, answer) = Call("status", new { recheck = true }, headers);
                Assert.That(code, Is.EqualTo(HttpStatusCode.Forbidden), what);
                Assert.That(
                    (string)answer["error"]["code"],
                    Is.EqualTo(PlanErrorCode.Failed),
                    what
                );
            }

            AssertRefused("no session", h => h.Remove(AiImagePlansApi.kSessionHeader));
            AssertRefused("a wrong session", h => h[AiImagePlansApi.kSessionHeader] = "x");
            AssertRefused(
                "an earlier session",
                h => h[AiImagePlansApi.kSessionHeader] = earlierSession
            );
            AssertRefused("another site", h => h["Origin"] = "https://evil.example");
            AssertRefused("no origin", h => h.Remove("Origin"));
            AssertRefused("no custom header", h => h.Remove(AiImagePlansApi.kPlansHeader));

            _book.BookInfo.BookLineage = "aeb176bc-76fa-44e2-bb9d-6350698fce47";
            Assert.That(_book.IsPlayground, Is.True, "setup");
            AssertRefused("a Playground book", _ => { });
            Assert.That(Launch()["subscriptionsUrl"].Type, Is.EqualTo(JTokenType.Null));

            _book.BookInfo.BookLineage = "";
            var (accepted, _) = Call(
                "cancel-setup",
                new { providerId = PlanId.Google },
                MakeHeaders((string)Launch()["sessionToken"])
            );
            Assert.That(
                accepted,
                Is.EqualTo(HttpStatusCode.OK),
                "setup: the book is a usual one again"
            );
            session = (string)Launch()["sessionToken"];
            var otherBook = new Moq.Mock<Bloom.Book.Book>();
            otherBook.Setup(b => b.FolderPath).Returns(_computer.PathTo("other book"));
            otherBook.Setup(b => b.BookInfo).Returns(_book.BookInfo);
            _bookSelection.SelectBook(otherBook.Object);
            AssertRefused("another book", _ => { });
            _bookSelection.SelectBook(null);
            AssertRefused("no book", _ => { });

            Assert.That(_computer.Starts, Is.Empty);
        }

        [Test]
        public void Launch_InAnEndToEndTest_OffersPlansOnlyWithStandIns()
        {
            var earlier = Program.RunningE2eTests;
            Program.RunningE2eTests = true;
            try
            {
                Assert.That(
                    Environment.GetEnvironmentVariable(PlanProviders.kStandInsVariable),
                    Is.Null,
                    "setup"
                );
                Assert.That(Launch()["subscriptionsUrl"].Type, Is.EqualTo(JTokenType.Null));
            }
            finally
            {
                Program.RunningE2eTests = earlier;
            }
        }

        private const string kServer = "http://localhost:8089";

        [TestCase("http://localhost:8089", "same-origin", null, true)]
        [TestCase("http://localhost:3000", "same-site", "http://localhost:3000/", true)]
        [TestCase("http://localhost:3000", "same-site", null, false)]
        [TestCase("http://localhost:8089.evil.example", "cross-site", null, false)]
        [TestCase("http://localhost:8089", "cross-site", null, false)]
        [TestCase("null", "cross-site", null, false)]
        [TestCase(null, null, null, false)]
        public void FindReasonToRefuse_LooksAtWhereTheRequestIsFrom(
            string origin,
            string fetchSite,
            string linkedEditorUrl,
            bool isAccepted
        )
        {
            var headers = new Dictionary<string, string>
            {
                ["Origin"] = origin,
                ["Sec-Fetch-Site"] = fetchSite,
                ["Content-Type"] = "application/json",
                [AiImagePlansApi.kPlansHeader] = "1",
            };
            Assert.That(
                AiImagePlansApi.FindReasonToRefuse(
                    headers.GetValueOrDefault,
                    HttpMethods.Post,
                    kServer,
                    linkedEditorUrl
                ),
                isAccepted ? Is.Null : Is.Not.Null
            );
        }

        [TestCase(HttpMethods.Get, "application/json")]
        [TestCase(HttpMethods.Post, "text/plain")]
        [TestCase(HttpMethods.Post, null)]
        public void FindReasonToRefuse_AcceptsOnlyAPostOfJson(
            HttpMethods method,
            string contentType
        )
        {
            var headers = new Dictionary<string, string>
            {
                ["Origin"] = kServer,
                ["Content-Type"] = contentType,
                [AiImagePlansApi.kPlansHeader] = "1",
            };
            Assert.That(
                AiImagePlansApi.FindReasonToRefuse(
                    headers.GetValueOrDefault,
                    method,
                    kServer,
                    null
                ),
                Is.Not.Null
            );
        }
    }
}
