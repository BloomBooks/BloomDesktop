using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Tests that GatewayApi passes a page's request on to Bloom's API gateway with the user's
    /// Bloom Library login, and passes the gateway's answer back as it was sent.
    /// </summary>
    [TestFixture]
    public class GatewayApiTests
    {
        private const string kToken = "r:someSessionToken";

        // Stands in for the gateway: records each request and answers with whatever the test set.
        private class FakeGateway : HttpMessageHandler
        {
            public readonly List<HttpRequestMessage> Requests = new List<HttpRequestMessage>();
            public Func<HttpResponseMessage> Answer = () =>
                Json(HttpStatusCode.OK, "{\"hits\":[]}");

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken
            )
            {
                Requests.Add(request);
                return Task.FromResult(Answer());
            }
        }

        private static HttpResponseMessage Json(HttpStatusCode status, string json) =>
            new HttpResponseMessage(status)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json"),
            };

        private FakeGateway _gateway;

        [SetUp]
        public void SetUp()
        {
            _gateway = new FakeGateway();
        }

        // Asks gateway/pixabay with the given query, as a page would, and returns what it replied.
        // The origin and fetchSite are the request's Origin and Sec-Fetch-Site headers; a GET from
        // one of Bloom's own pages has neither.
        private PretendRequestInfo Search(
            string query,
            bool loggedIn = true,
            bool useSandbox = false,
            string origin = null,
            string fetchSite = null
        )
        {
            var client = loggedIn ? new SignedInClient(kToken) : new BloomLibraryBookApiClient();
            Assert.That(
                client.LoggedIn,
                Is.EqualTo(loggedIn),
                "test setup failed to set the login"
            );
            var api = new GatewayApi(client, new HttpClient(_gateway), () => useSandbox);
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/gateway/pixabay?" + query,
                origin: origin,
                fetchSite: fetchSite
            );
            api.PassOnToGateway(new ApiRequest(info, null, null), "pixabay")
                .GetAwaiter()
                .GetResult();
            return info;
        }

        [Test]
        public void Search_LoggedIn_GoesToTheGatewayWithTheQueryAndTheLogin()
        {
            var info = Search("q=red%20bus&page=2&lang=fr");

            Assert.That(_gateway.Requests, Has.Count.EqualTo(1));
            var sent = _gateway.Requests[0];
            Assert.That(sent.Method, Is.EqualTo(HttpMethod.Get));
            Assert.That(
                sent.RequestUri.GetLeftPart(UriPartial.Path),
                Is.EqualTo("https://api.bloomlibrary.org/v1/gateway/pixabay")
            );
            var query = System.Web.HttpUtility.ParseQueryString(sent.RequestUri.Query);
            Assert.That(query["q"], Is.EqualTo("red bus"));
            Assert.That(query["page"], Is.EqualTo("2"));
            Assert.That(query["lang"], Is.EqualTo("fr"));
            Assert.That(
                sent.Headers.GetValues(GatewayApi.kSessionTokenHeader),
                Is.EqualTo(new[] { kToken })
            );
            Assert.That(
                sent.Headers.GetValues(GatewayApi.kParseEnvHeader),
                Is.EqualTo(new[] { "prod" })
            );
            Assert.That(info.StatusCode, Is.EqualTo(0), "the request should not fail");
            Assert.That(info.ReplyContents, Is.EqualTo("{\"hits\":[]}"));
        }

        // A login to the sandbox (dev.bloomlibrary.org) is only good on the dev Parse server.
        [Test]
        public void Search_LoggedInToTheSandbox_TellsTheGatewayTheLoginIsForDev()
        {
            Search("q=cat", useSandbox: true);

            Assert.That(_gateway.Requests, Has.Count.EqualTo(1));
            Assert.That(
                _gateway.Requests[0].Headers.GetValues(GatewayApi.kSessionTokenHeader),
                Is.EqualTo(new[] { kToken })
            );
            Assert.That(
                _gateway.Requests[0].Headers.GetValues(GatewayApi.kParseEnvHeader),
                Is.EqualTo(new[] { "dev" })
            );
        }

        [Test]
        public void Search_NotLoggedIn_GoesToTheGatewayWithNoLogin()
        {
            Search("q=cat", loggedIn: false);

            Assert.That(_gateway.Requests, Has.Count.EqualTo(1));
            Assert.That(
                _gateway.Requests[0].Headers.Contains(GatewayApi.kSessionTokenHeader),
                Is.False
            );
            Assert.That(
                _gateway.Requests[0].Headers.Contains(GatewayApi.kParseEnvHeader),
                Is.False
            );
        }

        // A GET from one of Bloom's own pages carries no Origin; one from the Vite dev server,
        // which serves Bloom's pages during development, carries a localhost origin.
        [TestCase(null, null)]
        [TestCase(null, "same-origin")]
        [TestCase("http://localhost:5173", null)]
        [TestCase("http://localhost:5173", "same-site")]
        [TestCase("http://127.0.0.1:8089", null)]
        public void Search_FromBloomsOwnPage_GoesToTheGateway(string origin, string fetchSite)
        {
            var info = Search("q=cat", origin: origin, fetchSite: fetchSite);

            Assert.That(_gateway.Requests, Has.Count.EqualTo(1));
            Assert.That(info.StatusCode, Is.EqualTo(0), "the request should not fail");
        }

        // Any other web page open in the user's browser can call Bloom's server, and the server
        // lets every origin read its replies, so these must be refused before the login is added.
        [TestCase("https://example.org", null)]
        [TestCase("https://bloomlibrary.org", null)]
        [TestCase("http://localhost.example.org", null)]
        [TestCase("https://localhost:5173", null)]
        [TestCase("null", null)]
        // Another site's page can load the URL with a plain script tag, which sends no Origin.
        [TestCase(null, "cross-site")]
        public void Search_FromAnotherSite_IsRefused(string origin, string fetchSite)
        {
            var info = Search("q=cat", origin: origin, fetchSite: fetchSite);

            Assert.That(info.StatusCode, Is.EqualTo(403));
            Assert.That(_gateway.Requests, Is.Empty, "nothing should reach the gateway");
        }

        // The pages read the gateway's JSON to tell a login that is needed (401), an account that
        // is refused (403) and a busy source (429, with how long to wait) apart.
        [TestCase(HttpStatusCode.Unauthorized, "{\"code\":\"loginRequired\"}")]
        [TestCase(HttpStatusCode.Forbidden, "{\"code\":\"blocked\"}")]
        [TestCase((HttpStatusCode)429, "{\"code\":\"busy\",\"retryAfterSeconds\":12}")]
        [TestCase(HttpStatusCode.ServiceUnavailable, "{\"code\":\"unavailable\"}")]
        public void Search_GatewayRefuses_PassesItsStatusAndBodyBack(
            HttpStatusCode status,
            string body
        )
        {
            _gateway.Answer = () => Json(status, body);

            var info = Search("q=cat");

            Assert.That(info.StatusCode, Is.EqualTo((int)status));
            Assert.That(info.ReplyContents, Is.EqualTo(body));
        }

        // A failed DNS lookup or connection, and a timeout, are what being offline looks like.
        [TestCase("no connection")]
        [TestCase("timeout")]
        public void Search_GatewayOutOfReach_SaysItIsUnreachable(string failure)
        {
            _gateway.Answer = () =>
                failure == "timeout"
                    ? throw new TaskCanceledException()
                    : throw new HttpRequestException("No such host is known.");

            var info = Search("q=cat");

            Assert.That(info.StatusCode, Is.EqualTo(502));
            Assert.That(info.ReplyContents, Is.EqualTo("{\"code\":\"unreachable\"}"));
        }
    }
}
