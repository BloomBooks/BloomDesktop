using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.Book;
using Bloom.Utils;
using Bloom.web.controllers;
using BloomTests.AiChat;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.web
{
    /// <summary>
    /// Integration tests over the real HTTP surface of <see cref="ServiceKeysApi"/>: the two
    /// endpoints the front end uses to read and write the user's service API keys.
    ///
    /// <see cref="ServiceKeyStore.FolderForTests"/> points the store at a TemporaryFolder, so
    /// nothing here can read or overwrite the developer's own keys.
    /// </summary>
    [TestFixture]
    public class ServiceKeysApiTests
    {
        private BloomServer _server;
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            // Share the same monitor as the other server tests so we never run two servers on
            // the fixed test port at once.
            Monitor.Enter(EndpointHandlerTests._portMonitor);

            _folder = new TemporaryFolder("ServiceKeysApiTests");
            ServiceKeyStore.FolderForTests = _folder.Path;
            _server = new BloomServer(new BookSelection());
            new ServiceKeysApi().RegisterWithApiHandler(_server.ApiHandler);
        }

        [TearDown]
        public void TearDown()
        {
            RetiredTestServers.Retire(_server);
            _server = null;
            ServiceKeyStore.FolderForTests = null;
            _folder.Dispose();

            Monitor.Exit(EndpointHandlerTests._portMonitor);
        }

        [TestCase("serviceKeys/key?name=OR", true)]
        [TestCase("serviceKeys/key?name=OR", false)]
        [TestCase("serviceKeys/keys?prefix=O", true)]
        [TestCase("serviceKeys/keys?prefix=O", false)]
        public async Task Keys_AreOnlyForBloomsPages(string endpoint, bool isPage)
        {
            ServiceKeyStore.Set("OR", "my key");
            try
            {
                PagePass.IsNeeded = true;
                var request = new PretendRequestInfo(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/" + endpoint,
                    headers: new Dictionary<string, string>
                    {
                        ["Cookie"] = isPage ? "other=1; " + PagePass.Header : "other=1",
                    }
                );
                await _server.ApiHandler.ProcessRequestAsync(
                    request,
                    "api/" + endpoint.Split('?')[0]
                );

                Assert.That((request.ReplyContents ?? "").Contains("my key"), Is.EqualTo(isPage));
                if (!isPage)
                    Assert.That(request.StatusCode, Is.EqualTo(403));
            }
            finally
            {
                PagePass.IsNeeded = false;
            }
        }

        [TestCase(true)]
        [TestCase(false)]
        public void ProblemReportAboutARequest_LeavesOutWhatIsPrivate(bool isPrivate)
        {
            var registration = new EndpointRegistration { PostIsPrivate = isPrivate };
            var info = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/serviceKeys/key",
                HttpMethods.Post
            )
            {
                RequestContentType = "application/json",
            };
            info.SetPostJson("{\"key\":\"secret\"}");
            var exception = new System.ApplicationException("disk full");

            ApiRequest.AddDetails(exception, registration, new ApiRequest(info, null, null));

            Assert.That(exception.Data.Contains("Raw Url"), Is.True, "sanity check");
            Assert.That(
                exception.Data.Values.Cast<object>().Any(v => v.ToString().Contains("secret")),
                Is.EqualTo(!isPrivate)
            );
        }

        private JToken GetConnectedServices() =>
            new JArray(
                JArray
                    .Parse(ApiTest.GetString(_server, "serviceKeys/services"))
                    .Where(service => (bool)service["isConnected"])
                    .Select(service => service["id"])
            );

        private JObject Connect(string key) =>
            JObject.Parse(
                ApiTest.PostString(
                    _server,
                    "serviceKeys/connect",
                    new JObject { ["service"] = "OpenRouter", ["key"] = key }.ToString(),
                    ApiTest.ContentType.JSON
                )
            );

        [Test]
        public void Connect_KeepsTheKeyOnlyIfTheServiceAcceptsIt_AndNeverSendsItBack()
        {
            using var openRouter = new FakeOpenRouter { GoodKey = "good-key" };
            var changed = new List<string>();
            void NoteChange(string name) => changed.Add(name);
            ServiceKeyStore.KeyChanged += NoteChange;
            try
            {
                Assert.That((string)Connect("bad-key")["problem"], Is.EqualTo("wrongKey"));
                Assert.That(ServiceKeyStore.Get("OR"), Is.Null);
                Assert.That(GetConnectedServices(), Is.Empty);
                Assert.That(changed, Is.Empty);

                // People often copy a space or a line end with it.
                var reply = Connect(" good-key\n");
                Assert.That(reply["problem"].Type, Is.EqualTo(JTokenType.Null));
                Assert.That(reply.ToString(), Does.Not.Contain("good-key"));
                Assert.That(ServiceKeyStore.Get("OR"), Is.EqualTo("good-key"));
                Assert.That(
                    GetConnectedServices().Select(id => (string)id),
                    Is.EqualTo(new[] { "OpenRouter" })
                );
                Assert.That(
                    ApiTest.GetString(_server, "serviceKeys/services"),
                    Does.Not.Contain("good-key")
                );
                Assert.That(changed, Is.EqualTo(new[] { "OR" }));

                // A bad key does not take the place of a good one.
                Connect("bad-key");
                Assert.That(ServiceKeyStore.Get("OR"), Is.EqualTo("good-key"));

                ApiTest.PostString(
                    _server,
                    "serviceKeys/disconnect",
                    "OpenRouter",
                    ApiTest.ContentType.Text
                );
                Assert.That(ServiceKeyStore.GetNames(), Is.Empty);
                Assert.That(GetConnectedServices(), Is.Empty);
                Assert.That(changed, Is.EqualTo(new[] { "OR", "OR" }));
            }
            finally
            {
                ServiceKeyStore.KeyChanged -= NoteChange;
            }
        }

        [TestCase("good-key", null)]
        [TestCase("expired-key", "wrongKey")]
        public void Check_AsksAboutTheStoredKey(string storedKey, string expectedProblem)
        {
            using var openRouter = new FakeOpenRouter { GoodKey = "good-key" };
            ServiceKeyStore.Set("OR", storedKey);
            var reply = ApiTest.GetString(_server, "serviceKeys/check", "service=OpenRouter");
            Assert.That((string)JObject.Parse(reply)["problem"], Is.EqualTo(expectedProblem));
        }

        [Test]
        public void Services_KeyThatThisComputerCannotRead_IsNotConnected()
        {
            ServiceKeyStore.Set("OR", "my key");
            Assert.That(GetConnectedServices(), Is.Not.Empty, "sanity check");
            var file = JObject.Parse(RobustFile.ReadAllText(ServiceKeyStore.FilePath));
            // As Windows would encrypt it for somebody else, as far as we can tell.
            file["services"]["OR"]["value"] = "AAAA";
            RobustFile.WriteAllText(ServiceKeyStore.FilePath, file.ToString());

            Assert.That(GetConnectedServices(), Is.Empty);
            Assert.That(ServiceKeyStore.GetNames(), Is.Not.Empty, "it is still there");
        }

        // Another program must not be able to have Bloom send a key somewhere, or put one in place of the person's own.
        [TestCase("services")]
        [TestCase("check")]
        [TestCase("connect")]
        [TestCase("disconnect")]
        public void EndpointsAboutAService_AreOnlyForBloomsPages_AndPrivate(string name)
        {
            var registration = _server.ApiHandler.GetRegistrationForTests("servicekeys/" + name);
            Assert.That(
                (registration.OnlyForBloomsPages, registration.PostIsPrivate),
                Is.EqualTo((true, true))
            );
        }

        [Test]
        public void GetKey_WhenThereIsNone_RepliesWithNothing()
        {
            Assert.That(ApiTest.GetString(_server, "serviceKeys/key", "name=openRouter"), Is.Empty);
        }

        [Test]
        public void PostKey_ThenGet_RoundTripsCharactersUrlEscapingWouldChange()
        {
            // A real key can hold any of these, and each is something the default unescaping
            // would rewrite: "+" would become a space, and "%2B" a "+".
            const string key = "sk-a+b%2Bc d/e=";

            ApiTest.PostString(
                _server,
                "serviceKeys/key?name=openRouter",
                key,
                ApiTest.ContentType.Text
            );

            Assert.That(
                ServiceKeyStore.Get("openRouter"),
                Is.EqualTo(key),
                "the store must hold exactly what was posted"
            );
            Assert.That(
                ApiTest.GetString(_server, "serviceKeys/key", "name=openRouter"),
                Is.EqualTo(key),
                "the GET must give back the bare string that was posted"
            );
        }

        [Test]
        public void PostKey_EmptyBody_RemovesTheKey()
        {
            ServiceKeyStore.Set("openRouter", "a key");
            Assert.That(
                ServiceKeyStore.Get("openRouter"),
                Is.EqualTo("a key"),
                "setup: the key must really be there, or this proves nothing"
            );

            ApiTest.PostString(
                _server,
                "serviceKeys/key?name=openRouter",
                "",
                ApiTest.ContentType.Text
            );

            Assert.That(ServiceKeyStore.Get("openRouter"), Is.Null);
        }

        [Test]
        public void GetNamespace_ReturnsTheVersionAndTheNamesWithThePrefixStripped()
        {
            ServiceKeyStore.Set("imageGallery.pixabay", "pix");
            ServiceKeyStore.Set("imageGallery.other", "oth");
            // Outside the namespace, so it must not appear.
            ServiceKeyStore.Set("openRouter", "or");

            var reply = JObject.Parse(
                ApiTest.GetString(_server, "serviceKeys/keys", "prefix=imageGallery.")
            );

            Assert.That((int)reply["version"], Is.EqualTo(1));
            Assert.That((string)reply["pixabay"], Is.EqualTo("pix"));
            Assert.That((string)reply["other"], Is.EqualTo("oth"));
            Assert.That(reply.Properties().Count(), Is.EqualTo(3), reply.ToString());
        }

        [Test]
        public void PostNamespace_StoresWhatIsPostedAndRemovesWhatIsNot()
        {
            ServiceKeyStore.Set("imageGallery.pixabay", "old");
            ServiceKeyStore.Set("imageGallery.goneNow", "bye");
            // Outside the namespace: the post says nothing about it, so it must survive.
            ServiceKeyStore.Set("openRouter", "or");

            ApiTest.PostString(
                _server,
                "serviceKeys/keys?prefix=imageGallery.",
                "{\"version\":1,\"pixabay\":\"new\"}",
                ApiTest.ContentType.JSON
            );

            Assert.That(ServiceKeyStore.Get("imageGallery.pixabay"), Is.EqualTo("new"));
            Assert.That(ServiceKeyStore.Get("imageGallery.goneNow"), Is.Null);
            Assert.That(ServiceKeyStore.Get("openRouter"), Is.EqualTo("or"));
        }

        /// <summary>
        /// The user can only clear a read-only or locked file if we tell them which file it is,
        /// so the failure reply must name the path rather than leaving the front end to say
        /// "Error in /bloom/api/serviceKeys/keys?prefix=..." (BL-16820).
        /// </summary>
        [Test]
        public void PostNamespace_WhenTheFileCannotBeWritten_FailsWithAMessageNamingTheFile()
        {
            ServiceKeyStore.Set("imageGallery.pixabay", "old");
            // Absent from the post below, so a successful save would remove it: it is here so
            // the assertions cover what a failed save must not delete, not only what it must
            // not store.
            ServiceKeyStore.Set("imageGallery.goneNow", "bye");
            Assert.That(
                RobustFile.Exists(ServiceKeyStore.FilePath),
                Is.True,
                "setup: there must be a file to make read-only"
            );
            RobustFile.SetAttributes(ServiceKeyStore.FilePath, FileAttributes.ReadOnly);
            try
            {
                // Read the body rather than the status description: RequestInfo.WriteError
                // sends the message both ways, but the description is squeezed into ASCII
                // (so a path under a non-ASCII Windows user name arrives full of "?"), and
                // the body is the UTF-8 copy that client code actually reads.
                _server.EnsureListening();
                var url =
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash
                    + "api/serviceKeys/keys?prefix=imageGallery.";
                HttpStatusCode status;
                string body;
                using (var client = new HttpClient())
                using (
                    var content = new StringContent(
                        "{\"version\":1,\"pixabay\":\"new\"}",
                        Encoding.UTF8,
                        "application/json"
                    )
                )
                using (var response = AsyncUtil.RunSync(() => client.PostAsync(url, content)))
                {
                    status = response.StatusCode;
                    body = AsyncUtil.RunSync(() => response.Content.ReadAsStringAsync());
                }

                Assert.That(
                    status,
                    Is.EqualTo(HttpStatusCode.ServiceUnavailable),
                    "the save must be reported as failed, not quietly succeed"
                );
                Assert.That(
                    body,
                    Does.Contain(ServiceKeyStore.FilePath),
                    "the message the user sees must name the file that could not be updated"
                );
                Assert.That(
                    ServiceKeyStore.Get("imageGallery.pixabay"),
                    Is.EqualTo("old"),
                    "nothing should have changed on disk"
                );
                Assert.That(
                    ServiceKeyStore.Get("imageGallery.goneNow"),
                    Is.EqualTo("bye"),
                    "a failed save must not remove keys either"
                );
            }
            finally
            {
                // Leave it writable, or the TemporaryFolder cannot be deleted.
                RobustFile.SetAttributes(ServiceKeyStore.FilePath, FileAttributes.Normal);
            }
        }
    }
}
