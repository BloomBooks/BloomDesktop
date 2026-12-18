using System;
using System.Net.Http;
using System.Threading;
using Bloom.Api;
using Bloom.Book;
using Bloom.web.controllers;
using BloomTests.web;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    [TestFixture]
    public class CopyrightAndLicenseApiTests
    {
        private BloomServer _server;

        [SetUp]
        public void Setup()
        {
            // BloomServer uses one fixed port, so tests that start one must not run in parallel.
            Monitor.Enter(EndpointHandlerTests._portMonitor);
            _server = new BloomServer(new BookSelection());
            new CopyrightAndLicenseApi().RegisterWithApiHandler(_server.ApiHandler);
        }

        [TearDown]
        public void Teardown()
        {
            RetiredTestServers.Retire(_server);
            _server = null;
            Monitor.Exit(EndpointHandlerTests._portMonitor);
        }

        [TestCase("cc-by-nd")]
        [TestCase("cc0")]
        public void GetCCImage_Token_RepliesWithThatLicensesBadge(string token)
        {
            _server.EnsureListening();
            using (var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) })
            using (
                var response = client
                    .GetAsync(
                        BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                            + "api/copyrightAndLicense/ccImage?token="
                            + token
                    )
                    .Result
            )
            {
                Assert.That(response.IsSuccessStatusCode, Is.True, response.ToString());
                Assert.That(
                    response.Content.Headers.ContentType.MediaType,
                    Is.EqualTo("image/png")
                );
                Assert.That(
                    response.Content.ReadAsByteArrayAsync().Result,
                    Is.EqualTo(LicenseBadges.GetBadge(token))
                );
            }
        }
    }
}
