using System;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.CLI;
using Bloom.Properties;
using Bloom.WebLibraryIntegration;
using BloomTests.web;
using NUnit.Framework;

namespace BloomTests.CLI
{
    /// <summary>
    /// Tests of how the "login" command waits for the website to post a login to Bloom. The tests
    /// play the part of the website.
    /// </summary>
    [TestFixture]
    public class LoginCommandTests
    {
        private BloomServer _server;
        private BloomLibraryBookApiClient _client;

        // SetLoginData saves these, so put them back as they were.
        private string _origWebUserId;
        private string _origLastLoginSessionToken;
        private string _origLastLoginUserId;
        private string _origLastLoginDest;

        /// <summary>
        /// Save the login settings, and make a server to wait for the login.
        /// </summary>
        [SetUp]
        public void Setup()
        {
            // Never run two servers on the test port at once.
            Monitor.Enter(EndpointHandlerTests._portMonitor);
            _origWebUserId = Settings.Default.WebUserId;
            _origLastLoginSessionToken = Settings.Default.LastLoginSessionToken;
            _origLastLoginUserId = Settings.Default.LastLoginUserId;
            _origLastLoginDest = Settings.Default.LastLoginDest;
            _server = new BloomServer(new BookSelection());
            _client = new BloomLibraryBookApiClient();
        }

        /// <summary>
        /// Put the login settings back.
        /// </summary>
        [TearDown]
        public void TearDown()
        {
            RetiredTestServers.Retire(_server);
            Settings.Default.WebUserId = _origWebUserId;
            Settings.Default.LastLoginSessionToken = _origLastLoginSessionToken;
            Settings.Default.LastLoginUserId = _origLastLoginUserId;
            Settings.Default.LastLoginDest = _origLastLoginDest;
            Settings.Default.Save();
            Monitor.Exit(EndpointHandlerTests._portMonitor);
        }

        private static HttpResponseMessage Send(HttpMethod method, string body = null)
        {
            using (var http = new HttpClient())
            {
                var request = new HttpRequestMessage(
                    method,
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/login"
                );
                if (body != null)
                    request.Content = new StringContent(body, Encoding.UTF8, "application/json");
                return Task.Run(() => http.SendAsync(request)).Result;
            }
        }

        /// <summary>
        /// The login that the site posts is saved where the upload command reads it.
        /// </summary>
        [Test]
        public void WaitForLogin_SitePostsLogin_SavesItForUpload()
        {
            HttpResponseMessage optionsReply = null;
            HttpResponseMessage loginReply = null;
            var loggedInAfterOptions = true;

            var signedIn = LoginCommand
                .WaitForLogin(
                    _server,
                    _client,
                    () =>
                    {
                        // The browser asks whether it may post before it does so.
                        optionsReply = Send(HttpMethod.Options);
                        loggedInAfterOptions = _client.LoggedIn;
                        loginReply = Send(
                            HttpMethod.Post,
                            "{\"sessionToken\":\"t\",\"email\":\"user@example.com\",\"userId\":\"u\",\"photoUrl\":\"https://photos.example/pic.jpg\"}"
                        );
                    },
                    TimeSpan.FromSeconds(30)
                )
                .Result;

            Assert.That(optionsReply.IsSuccessStatusCode, Is.True);
            Assert.That(loggedInAfterOptions, Is.False);
            Assert.That(loginReply.IsSuccessStatusCode, Is.True);
            Assert.That(signedIn, Is.True);
            Assert.That(_client.Account, Is.EqualTo("user@example.com"));
            // A new client, as the upload command has, can use the login.
            Assert.That(
                new BloomLibraryBookApiClient().TryRestoreSavedLogin(BookUpload.Destination),
                Is.True
            );
        }

        /// <summary>
        /// The command does not wait forever.
        /// </summary>
        [Test]
        public void WaitForLogin_NobodySignsIn_GivesUp()
        {
            var asked = false;

            var signedIn = LoginCommand
                .WaitForLogin(_server, _client, () => asked = true, TimeSpan.FromMilliseconds(100))
                .Result;

            Assert.That(asked, Is.True);
            Assert.That(signedIn, Is.False);
            Assert.That(_client.LoggedIn, Is.False);
        }
    }
}
