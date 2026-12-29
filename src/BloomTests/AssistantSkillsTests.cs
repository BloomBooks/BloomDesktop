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
    public class AssistantSkillsTests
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

        [Test]
        public void MakeWordsToPaste_HoldsWhatTheAiNeeds()
        {
            var words = AssistantSkills.MakeWordsToPaste(
                @"C:\Bloom\assistant-skills\SKILL.md",
                @"C:\Books\Mine",
                @"C:\Bloom\node.exe",
                "6.6.1",
                "http://localhost:8092"
            );
            Assert.That(words, Does.Contain(@"C:\Bloom\assistant-skills\SKILL.md"));
            Assert.That(words, Does.Contain(@"C:\Books\Mine"));
            Assert.That(words, Does.Contain(@"C:\Bloom\node.exe"));
            Assert.That(words, Does.Contain("6.6.1"));
            Assert.That(words, Does.Contain("http://localhost:8092"));
        }

        [Test]
        public void MakeWordsToPaste_AsksForTheRequest_OrLeadsToTheOneThatFollows()
        {
            string MakeWords(string aboutTheChat) =>
                AssistantSkills.MakeWordsToPaste(
                    @"C:\Bloom\assistant-skills\SKILL.md",
                    @"C:\Books\Mine",
                    null,
                    "6.6.1",
                    "http://localhost:8092",
                    aboutTheChat: aboutTheChat
                );
            var plain = MakeWords(null);
            const string about = "The panel shows pictures.";
            const string question = "Then ask me what I would like to do.";
            Assert.That(plain, Does.Not.Contain(about));
            Assert.That(plain, Does.EndWith(question));
            Assert.That(plain, Does.Not.Contain(AssistantSkills.kLineBeforeRequest));

            var inTheChat = MakeWords(about);
            Assert.That(inTheChat, Does.Contain(about));
            Assert.That(inTheChat, Does.EndWith("\n\n" + AssistantSkills.kLineBeforeRequest));
            Assert.That(inTheChat, Does.Not.Contain(question));
        }

        [TestCase("fr", "French (fr)", "--ui-lang fr")]
        [TestCase("en", "English (en)", null)]
        public void DescribeLanguage_NamesThatOfTheWindow_AndHowToGetItsLabels(
            string uiLanguage,
            string expectedName,
            string expectedOption
        )
        {
            var words = AssistantSkills.DescribeLanguage(uiLanguage);
            Assert.That(words, Does.Contain(expectedName));
            if (expectedOption == null)
                Assert.That(words, Does.Not.Contain("--ui-lang"));
            else
                Assert.That(words, Does.Contain(expectedOption));
        }

        [TestCase(true, SubscriptionTier.Basic, false, true, "Pro tier")]
        [TestCase(true, SubscriptionTier.Pro, false, true, null)]
        [TestCase(true, SubscriptionTier.Pro, false, false, "Node and Git")]
        [TestCase(true, SubscriptionTier.Pro, true, true, "Team Collection")]
        [TestCase(true, SubscriptionTier.Basic, true, true, "Team Collection")]
        [TestCase(false, SubscriptionTier.Pro, false, true, "tick AI Assistant")]
        public async Task HandleAssistantPrompt_NeedsTheFeatureOn_ASubscription_ThePrograms_AndNoTeamCollection(
            bool isTurnedOn,
            SubscriptionTier tier,
            bool inTeamCollection,
            bool hasPrograms,
            string expectedRefusal
        )
        {
            ExperimentalFeatures.SetValue(ExperimentalFeatures.kAssistant, isTurnedOn);
            var settings = new CollectionSettings
            {
                Subscription = Subscription.CreateTempSubscriptionForTier(tier),
            };
            var handler = new BloomApiHandler(new BookSelection());
            handler.RegisterEndpointHandler(
                "external/assistant-prompt",
                r => ExternalApi.HandleAssistantPrompt(r, settings, inTeamCollection, hasPrograms),
                handleOnUiThread: false,
                requiresSync: false
            );
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/assistant-prompt"
            );

            await handler.ProcessRequestAsync(request, "api/external/assistant-prompt");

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
