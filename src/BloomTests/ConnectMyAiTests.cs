using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Properties;
using Bloom.SubscriptionAndFeatures;
using Bloom.web.controllers;
using NUnit.Framework;

namespace BloomTests
{
    /// <summary>
    /// Tests the words that a person pastes into their own AI, and who can get them.
    /// </summary>
    [TestFixture]
    public class ConnectMyAiTests
    {
        private string _featuresBefore;

        [SetUp]
        public void Setup() => _featuresBefore = Settings.Default.EnabledExperimentalFeatures;

        [TearDown]
        public void TearDown()
        {
            Settings.Default.EnabledExperimentalFeatures = _featuresBefore;
            Settings.Default.Save();
        }

        [TestCase(null, "use the one on this computer")]
        [TestCase(@"C:\Bloom\node.exe", @"C:\Bloom\node.exe")]
        public void MakeWordsToPaste_HoldsWhatTheAiNeeds(string node, string expected)
        {
            var words = ConnectMyAi.MakeWordsToPaste(
                @"C:\Bloom\connect-my-ai\SKILL.md",
                @"C:\Books\Mine",
                node,
                "6.6.1",
                "http://localhost:8092"
            );
            Assert.That(words, Does.Contain(@"C:\Bloom\connect-my-ai\SKILL.md"));
            Assert.That(words, Does.Contain(@"C:\Books\Mine"));
            Assert.That(words, Does.Contain(expected));
            Assert.That(words, Does.Contain("6.6.1"));
            Assert.That(words, Does.Contain("http://localhost:8092"));
        }

        [Test]
        public void MakeWordsToPaste_SaysWhatTheChatCanDoOnlyWhenWeKnowIt()
        {
            string MakeWords(string aboutTheChat) =>
                ConnectMyAi.MakeWordsToPaste(
                    @"C:\Bloom\connect-my-ai\SKILL.md",
                    @"C:\Books\Mine",
                    null,
                    "6.6.1",
                    "http://localhost:8092",
                    aboutTheChat: aboutTheChat
                );
            var plain = MakeWords(null);
            const string about = "The panel shows pictures.";
            Assert.That(plain, Does.Not.Contain(about));
            // Nothing else may differ, since the AI should behave the same everywhere.
            Assert.That(MakeWords(about).Replace(about + "\n\n", ""), Is.EqualTo(plain));
        }

        [TestCase(true, SubscriptionTier.Basic, false, "Pro tier")]
        [TestCase(true, SubscriptionTier.Pro, false, null)]
        [TestCase(true, SubscriptionTier.Pro, true, "Team Collection")]
        [TestCase(true, SubscriptionTier.Basic, true, "Team Collection")]
        [TestCase(false, SubscriptionTier.Pro, false, "tick AI Helper")]
        public async Task HandleConnectMyAi_NeedsTheFeatureOn_ASubscriptionAndNoTeamCollection(
            bool isTurnedOn,
            SubscriptionTier tier,
            bool inTeamCollection,
            string expectedRefusal
        )
        {
            ExperimentalFeatures.SetValue(ExperimentalFeatures.kAiHelper, isTurnedOn);
            var settings = new CollectionSettings
            {
                Subscription = Subscription.CreateTempSubscriptionForTier(tier),
            };
            var handler = new BloomApiHandler(new BookSelection());
            handler.RegisterEndpointHandler(
                "external/connect-my-ai",
                r => ExternalApi.HandleConnectMyAi(r, settings, inTeamCollection),
                handleOnUiThread: false,
                requiresSync: false
            );
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/connect-my-ai"
            );

            await handler.ProcessRequestAsync(request, "api/external/connect-my-ai");

            if (expectedRefusal == null)
                Assert.That(request.ReplyContents, Does.Contain("SKILL.md"));
            else
            {
                Assert.That(request.ReplyContents, Is.Null.Or.Not.Contains("SKILL.md"));
                Assert.That(request.StatusDescription, Does.Contain(expectedRefusal));
            }
        }
    }
}
