using System.Collections.Generic;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.web;
using Bloom.web.controllers;
using NUnit.Framework;

namespace BloomTests.web
{
    /// <summary>
    /// What another program on this computer, such as a command that an AI runs in a sandbox, cannot have Bloom do for it.
    /// </summary>
    [TestFixture]
    public class PagePassTests
    {
        private BloomServer _server;

        [SetUp]
        public void Setup()
        {
            _server = new BloomServer(new BookSelection());
            new FileIOApi(new BookSelection(), new BloomWebSocketServer()).RegisterWithApiHandler(
                _server.ApiHandler
            );
            ExternalLinkController.RegisterWithApiHandler(_server.ApiHandler);
            new GatewayApi(null).RegisterWithApiHandler(_server.ApiHandler);
            PagePass.IsNeeded = true;
        }

        [TearDown]
        public void TearDown()
        {
            PagePass.IsNeeded = false;
            _server.Dispose();
        }

        private async Task<long> GetStatus(string endpoint, Dictionary<string, string> headers)
        {
            var path = "api/" + endpoint;
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + path,
                headers: headers
            );
            await _server.ApiHandler.ProcessRequestAsync(request, path.ToLowerInvariant());
            return request.StatusCode;
        }

        [TestCase("fileIO/writeFile")]
        [TestCase("fileIO/copyFile")]
        [TestCase("fileIO/openFileInDefaultEditor")]
        [TestCase("link")]
        [TestCase("gateway/pixabay")]
        public async Task AnotherProgram_IsRefused(string endpoint)
        {
            Assert.That(
                await GetStatus(endpoint, new Dictionary<string, string>()),
                Is.EqualTo(403)
            );
        }

        // A GET from one of Bloom's own pages carries no Origin; one from the Vite dev server,
        // which serves Bloom's pages during development, carries a localhost origin.
        [TestCase(null, null, true)]
        [TestCase(null, "same-origin", true)]
        [TestCase("http://localhost:5173", null, true)]
        [TestCase("http://localhost:5173", "same-site", true)]
        [TestCase("http://127.0.0.1:8089", null, true)]
        // The browser sends the cookie with these too, when they ask from inside one of Bloom's pages.
        [TestCase("https://example.org", null, false)]
        [TestCase("https://bloomlibrary.org", null, false)]
        [TestCase("http://localhost.example.org", null, false)]
        [TestCase("https://localhost:5173", null, false)]
        [TestCase("null", null, false)]
        // Another site's page can load the URL with a plain script tag, which sends no Origin.
        [TestCase(null, "cross-site", false)]
        public void APageOfBloom_IsLetIn_ButNotAnotherSite(
            string origin,
            string fetchSite,
            bool expected
        )
        {
            var headers = new Dictionary<string, string> { ["Cookie"] = "a=1; " + PagePass.Header };
            if (origin != null)
                headers["Origin"] = origin;
            if (fetchSite != null)
                headers["Sec-Fetch-Site"] = fetchSite;
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/link",
                headers: headers
            );

            Assert.That(PagePass.IsFromBloomsPage(request), Is.EqualTo(expected));
        }
    }
}
