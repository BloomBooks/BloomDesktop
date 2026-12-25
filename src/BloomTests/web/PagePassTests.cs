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

        [TestCase(null, true)]
        [TestCase("same-origin", true)]
        // The browser sends the cookie with these too, when they ask from inside one of Bloom's pages.
        [TestCase("cross-site", false)]
        public void APageOfBloom_IsLetIn_ButNotAnotherSite(string fetchSite, bool expected)
        {
            var headers = new Dictionary<string, string> { ["Cookie"] = "a=1; " + PagePass.Header };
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
