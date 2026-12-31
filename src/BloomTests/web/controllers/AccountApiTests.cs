using Bloom.Api;
using Bloom.Properties;
using Bloom.TeamCollection;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using Moq;
using Newtonsoft.Json.Linq;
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
        /// Makes an AccountApi whose collection is (or is not) a Team Collection and whose user is
        /// (or is not) signed in.
        /// </summary>
        private AccountApi MakeApi(bool isTeamCollection, bool loggedIn) =>
            MakeApi(isTeamCollection, loggedIn ? "someSessionToken" : null);

        /// <summary>
        /// Makes an AccountApi whose collection is (or is not) a Team Collection and whose user is
        /// signed in with this session token, or not signed in when it is null.
        /// </summary>
        private AccountApi MakeApi(bool isTeamCollection, string sessionToken)
        {
            var client =
                sessionToken == null
                    ? new BloomLibraryBookApiClient()
                    : new SignedInClient(sessionToken);
            Assert.That(
                client.LoggedIn,
                Is.EqualTo(sessionToken != null),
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

        // The loginId that account/status reports for a user logged in with this session token,
        // or not logged in at all when the token is null.
        private string LoginIdFor(string sessionToken)
        {
            var api = MakeApi(isTeamCollection: false, sessionToken);
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/account/status"
            );
            api.HandleStatus(new ApiRequest(info, null, null));
            Assert.That(info.StatusCode, Is.EqualTo(0), "the request should not fail");
            return (string)JObject.Parse(info.ReplyContents)["loginId"];
        }

        [Test]
        public void Status_LoginId_NamesEachLoginWithoutGivingAwayItsToken()
        {
            var first = LoginIdFor("r:firstLogin");

            Assert.That(first, Is.Not.Empty);
            Assert.That(first, Does.Not.Contain("firstLogin"));
            Assert.That(LoginIdFor("r:firstLogin"), Is.EqualTo(first), "same login, same id");
            Assert.That(
                LoginIdFor("r:secondLogin"),
                Is.Not.EqualTo(first),
                "logging in again, even as the same person, gives a new session token and so a new id"
            );
        }

        [TestCase("r:firstLogin")]
        [TestCase(null)]
        public void SaveLogin_SavesTheLoginThatBloomHas_AndNeverTellsTheToken(string sessionToken)
        {
            var tokenBefore = Settings.Default.LastLoginSessionToken;
            var userBefore = Settings.Default.LastLoginUserId;
            var emailBefore = Settings.Default.WebUserId;
            var destinationBefore = Settings.Default.LastLoginDest;
            try
            {
                Settings.Default.LastLoginSessionToken = "";
                var api = MakeApi(isTeamCollection: false, sessionToken);
                var info = new PretendRequestInfo(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/account/saveLogin"
                );

                api.HandleSaveLogin(new ApiRequest(info, null, null));

                Assert.That(Settings.Default.LastLoginSessionToken, Is.EqualTo(sessionToken ?? ""));
                Assert.That(info.ReplyContents, Does.Not.Contain("firstLogin"));
                Assert.That(
                    (string)JObject.Parse(info.ReplyContents)["destination"],
                    Is.EqualTo(BookUpload.Destination)
                );
            }
            finally
            {
                Settings.Default.LastLoginSessionToken = tokenBefore;
                Settings.Default.LastLoginUserId = userBefore;
                Settings.Default.WebUserId = emailBefore;
                Settings.Default.LastLoginDest = destinationBefore;
                Settings.Default.Save();
            }
        }

        [Test]
        public void Status_NotLoggedIn_HasNoLoginId()
        {
            Assert.That(LoginIdFor(null), Is.Empty);
        }
    }
}
