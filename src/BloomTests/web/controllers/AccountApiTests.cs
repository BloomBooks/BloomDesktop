using Bloom;
using Bloom.Api;
using Bloom.TeamCollection;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using Moq;
using NUnit.Framework;

namespace BloomTests.web.controllers
{
    /// <summary>
    /// Tests for the "please sign in" invitation that AccountApi offers a Team Collection user who
    /// is not signed in to BloomLibrary.org (BL-16692). The front end asks for this as the
    /// collection tab mounts and reports back once it has shown the dialog; see
    /// AccountApi.HandleSignInInvitationNeeded.
    /// </summary>
    [TestFixture]
    public class AccountApiTests
    {
        /// <summary>
        /// A client that reports being signed in without touching the real login settings (which
        /// live in the developer's persisted configuration). The session token is all
        /// BloomLibraryBookApiClient.LoggedIn looks at.
        /// </summary>
        private class SignedInClient : BloomLibraryBookApiClient
        {
            public SignedInClient()
            {
                _authenticationToken = "someSessionToken";
            }
        }

        /// <summary>
        /// Makes an AccountApi whose collection is (or is not) a Team Collection and whose user is
        /// (or is not) signed in.
        /// </summary>
        private AccountApi MakeApi(bool isTeamCollection, bool loggedIn)
        {
            var client = loggedIn ? new SignedInClient() : new BloomLibraryBookApiClient();
            Assert.That(
                client.LoggedIn,
                Is.EqualTo(loggedIn),
                "test setup failed to set the login state"
            );

            var tcManager = new Mock<ITeamCollectionManager>();
            if (isTeamCollection)
            {
                // The API only checks that there IS a current collection, so a mock (which is what
                // TeamCollection's parameterless constructor exists for) tells it all it needs.
                tcManager
                    .Setup(m => m.CurrentCollectionEvenIfDisconnected)
                    .Returns(new Mock<Bloom.TeamCollection.TeamCollection>().Object);
            }

            return new AccountApi(
                client,
                new BloomWebSocketServer(),
                new Bloom.web.AvatarCache(),
                tcManager.Object
            );
        }

        [Test]
        public void SignInInvitationNeeded_TeamCollectionAndNotSignedIn_IsTrueUntilTheDialogIsShown()
        {
            var api = MakeApi(isTeamCollection: true, loggedIn: false);

            Assert.That(api.SignInInvitationNeeded, Is.True, "should invite the user");
            Assert.That(
                api.SignInInvitationNeeded,
                Is.True,
                "merely asking must not use up the invitation: the page could reload before the "
                    + "dialog appears"
            );

            api.NoteSignInInvitationShown();

            Assert.That(
                api.SignInInvitationNeeded,
                Is.False,
                "once the user has seen it, this run is done inviting"
            );
        }

        [Test]
        public void SignInInvitationNeeded_NotATeamCollection_IsFalse()
        {
            var api = MakeApi(isTeamCollection: false, loggedIn: false);

            Assert.That(api.SignInInvitationNeeded, Is.False);
        }

        [Test]
        public void SignInInvitationNeeded_AlreadySignedIn_IsFalse()
        {
            var api = MakeApi(isTeamCollection: true, loggedIn: true);

            Assert.That(api.SignInInvitationNeeded, Is.False);
        }

        // Asks account/sessionToken as a request with the given Origin and Sec-Fetch-Site
        // headers would.
        private static PretendRequestInfo AskForSessionToken(
            AccountApi api,
            string origin,
            string fetchSite = null
        )
        {
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/account/sessionToken",
                origin: origin,
                fetchSite: fetchSite
            );
            api.HandleSessionToken(new ApiRequest(info, null, null));
            return info;
        }

        // A GET from one of Bloom's own pages carries no Origin; one from the Vite dev server,
        // which serves Bloom's pages during development, carries a localhost origin.
        [TestCase(null, null)]
        [TestCase(null, "same-origin")]
        [TestCase("http://localhost:5173", null)]
        [TestCase("http://localhost:5173", "same-site")]
        [TestCase("http://127.0.0.1:8089", null)]
        public void SessionToken_FromBloomsOwnPage_IsTheLoginToken(string origin, string fetchSite)
        {
            var api = MakeApi(isTeamCollection: false, loggedIn: true);

            var info = AskForSessionToken(api, origin, fetchSite);

            Assert.That(info.StatusCode, Is.EqualTo(0), "the request should not fail");
            Assert.That(info.ReplyContents, Is.EqualTo("someSessionToken"));
        }

        [Test]
        public void SessionToken_NotLoggedIn_IsEmpty()
        {
            var api = MakeApi(isTeamCollection: false, loggedIn: false);

            var info = AskForSessionToken(api, null);

            Assert.That(info.StatusCode, Is.EqualTo(0), "the request should not fail");
            Assert.That(info.ReplyContents, Is.EqualTo(""));
        }

        // Any other web page open in the user's browser can call Bloom's server, and the server
        // lets every origin read its replies, so these must be refused.
        [TestCase("https://example.org")]
        [TestCase("https://bloomlibrary.org")]
        [TestCase("http://localhost.example.org")]
        [TestCase("https://localhost:5173")]
        [TestCase("null")]
        public void SessionToken_FromAnotherOrigin_IsRefused(string origin)
        {
            var api = MakeApi(isTeamCollection: false, loggedIn: true);

            var info = AskForSessionToken(api, origin);

            Assert.That(info.StatusCode, Is.EqualTo(403));
            Assert.That(info.ReplyContents, Does.Not.Contain("someSessionToken"));
        }

        // Another site's page can load the URL with a plain script tag, which sends no Origin.
        [Test]
        public void SessionToken_CrossSiteWithoutOrigin_IsRefused()
        {
            var api = MakeApi(isTeamCollection: false, loggedIn: true);

            var info = AskForSessionToken(api, null, "cross-site");

            Assert.That(info.StatusCode, Is.EqualTo(403));
            Assert.That(info.ReplyContents, Does.Not.Contain("someSessionToken"));
        }
    }
}
