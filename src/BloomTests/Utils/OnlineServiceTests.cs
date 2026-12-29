using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using System.Xml.Linq;
using Bloom;
using Bloom.Utils;
using BloomTests.AiChat;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>Stands in for the internet: gives every request the same answer, and remembers the last request.</summary>
    internal sealed class FakeInternet : HttpMessageHandler
    {
        private readonly HttpClient _original = OnlineService.HttpClient;

        public HttpStatusCode Status = HttpStatusCode.OK;
        public string Reply = "{}";
        public Exception Failure;
        public HttpRequestMessage LastRequest;

        public FakeInternet() => OnlineService.HttpClient = new HttpClient(this);

        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancel
        )
        {
            LastRequest = request;
            if (Failure != null)
                throw Failure;
            return Task.FromResult(
                new HttpResponseMessage(Status) { Content = new StringContent(Reply) }
            );
        }

        protected override void Dispose(bool disposing)
        {
            OnlineService.HttpClient = _original;
            base.Dispose(disposing);
        }
    }

    [TestFixture]
    public class OnlineServiceTests
    {
        private FakeInternet _internet;

        [SetUp]
        public void Setup() => _internet = new FakeInternet();

        [TearDown]
        public void TearDown() => _internet.Dispose();

        private static OnlineService Get(string id) => OnlineService.All.Single(s => s.id == id);

        [TestCase("abc:fx", "https://api-free.deepl.com/v2/usage")]
        [TestCase("abc", "https://api.deepl.com/v2/usage")]
        public async Task DeepL_AsksTheServerForThatKindOfKey(string key, string expectedUrl)
        {
            _internet.Reply = "{character_count:1000,character_limit:500000}";
            var check = await Get("DeepL").Check(key);

            Assert.That(_internet.LastRequest.RequestUri.ToString(), Is.EqualTo(expectedUrl));
            Assert.That(
                _internet.LastRequest.Headers.GetValues("Authorization").Single(),
                Is.EqualTo("DeepL-Auth-Key " + key)
            );
            Assert.That(check.problem, Is.Null);
            Assert.That(check.amountLeft, Is.EqualTo(499000.ToString("N0", UserCulture.Current)));
        }

        [Test]
        public async Task ElevenLabs_MoreUsedThanTheLimit_NothingIsLeft()
        {
            _internet.Reply = "{character_count:12,character_limit:10}";
            var check = await Get("ElevenLabs").Check("abc");

            Assert.That(
                _internet.LastRequest.Headers.GetValues("xi-api-key").Single(),
                Is.EqualTo("abc")
            );
            Assert.That((check.problem, check.amountLeft), Is.EqualTo(((string)null, "0")));
        }

        [TestCase(401, "{detail:{status:'missing_permissions'}}")]
        [TestCase(403, "{detail:{code:'insufficient_permissions'}}")]
        public async Task ElevenLabs_KeyMayNotSeeTheAccount_IsStillGood(int status, string reply)
        {
            _internet.Status = (HttpStatusCode)status;
            _internet.Reply = reply;
            var check = await Get("ElevenLabs").Check("abc");
            Assert.That(
                (check.problem, check.amountLeft),
                Is.EqualTo(((string)null, (string)null))
            );
        }

        [TestCase("ElevenLabs", 401, "{detail:{status:'invalid_api_key'}}", "wrongKey")]
        [TestCase("DeepL", 403, "", "wrongKey")]
        [TestCase("DeepL", 500, "<html>", "unreachable")]
        [TestCase("DeepL", 200, "<html>Log in to the hotel's network</html>", "unreachable")]
        public async Task Check_Refused_BlamesTheKeyOnlyIfTheServiceDoes(
            string service,
            int status,
            string reply,
            string expectedProblem
        )
        {
            _internet.Status = (HttpStatusCode)status;
            _internet.Reply = reply;
            Assert.That((await Get(service).Check("abc")).problem, Is.EqualTo(expectedProblem));
        }

        [Test]
        public async Task Check_NoInternet_IsUnreachable()
        {
            _internet.Failure = new HttpRequestException();
            Assert.That((await Get("DeepL").Check("abc")).problem, Is.EqualTo("unreachable"));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("some words that I copied")]
        [TestCase("clé")]
        [TestCase("abc,def")]
        public async Task Check_CannotBeAKey_SendsNothing(string key)
        {
            Assert.That((await Get("DeepL").Check(key)).problem, Is.EqualTo("wrongKey"));
            Assert.That(_internet.LastRequest, Is.Null);
        }

        // What runs out first is what counts.
        [TestCase("{data:{limit:5,limit_remaining:1.5}}", 1.5)]
        [TestCase("{data:{limit:50,limit_remaining:40}}", 8)]
        public async Task OpenRouter_TellsWhatIsLeft(string keyReply, double expected)
        {
            using var openRouter = new FakeOpenRouter
            {
                Key = keyReply,
                Account = "{data:{total_credits:20,total_usage:12}}",
            };
            var check = await Get("OpenRouter").Check("good");
            Assert.That(
                (check.problem, check.amountLeft),
                Is.EqualTo(((string)null, "US$" + expected.ToString("N2", UserCulture.Current)))
            );
            Assert.That((await Get("OpenRouter").Check("bad")).problem, Is.EqualTo("wrongKey"));
        }

        [Test]
        public void GetOffered_ServicesThatNothingUsesYet_AreOnlyInDeveloperBuilds()
        {
            Assert.That(OnlineService.All.Any(s => s.IsOnlyForDevelopers), "sanity check");
            Assert.That(
                OnlineService.GetOffered(false),
                Is.EqualTo(OnlineService.All.Where(s => !s.IsOnlyForDevelopers))
            );
            Assert.That(OnlineService.GetOffered(true), Is.EqualTo(OnlineService.All));
        }

        /// <summary>The English of these texts is nowhere else.</summary>
        [Test]
        public void EveryTextOfAService_IsInTheXlf()
        {
            var path = SIL.IO.FileLocationUtilities.GetFileDistributedWithApplication(
                "localization/en/BloomMediumPriority.xlf"
            );
            XNamespace ns = "urn:oasis:names:tc:xliff:document:1.2";
            var inXlf = XDocument
                .Load(path)
                .Descendants(ns + "trans-unit")
                .ToDictionary(
                    u => (string)u.Attribute("id"),
                    u => (string)u.Element(ns + "source")
                );
            foreach (var service in OnlineService.All)
            {
                var prefix = $"OnlineServices.{service.id}.";
                Assert.That(inXlf.Keys, Does.Contain(prefix + "Purpose"));
                Assert.That(inXlf[prefix + "CreditLeft"], Does.Contain("{0}"));
                Assert.That(service.stepUrls, Is.Not.Empty);
                for (var step = 1; step <= service.stepUrls.Length; step++)
                    Assert.That(inXlf[$"{prefix}Step{step}"], Does.Match(@"\[.+\]"), "the link");
                Assert.That(
                    inXlf.Keys,
                    Does.Not.Contain($"{prefix}Step{service.stepUrls.Length + 1}")
                );
            }
        }
    }
}
