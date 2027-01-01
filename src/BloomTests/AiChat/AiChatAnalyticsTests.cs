using System.Collections.Generic;
using System.Linq;
using Bloom;
using Bloom.AiChat;
using Bloom.SubscriptionAndFeatures;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>Tests what analytics may say about the Assistant. See also AiChatApiTests.</summary>
    [TestFixture]
    public class AiChatAnalyticsTests
    {
        [TestCase("Done.\n\n<!--helped:yes-->", "Done.", "yes")]
        [TestCase("Which book?\n<!-- Helped: not-a-request -->\n", "Which book?", "not-a-request")]
        [TestCase("Done.\n`<!--helped:partly-->`", "Done.", "partly")]
        [TestCase("<!--helped:no-->", "", "no")]
        [TestCase("I can't.\n<!--helped:no-->\nSorry.", "I can't.\nSorry.", "no")]
        [TestCase("a\n<!--helped:no-->\nb\n<!--helped:yes-->", "a\nb", "yes")]
        // What the AI may not say to analytics.
        [TestCase("Done.\n<!--helped:I changed C:\\cat for Ann-->", "Done.", "unknown")]
        [TestCase("Done.\n<!--helped:yes, Ann-->", "Done.", "unknown")]
        [TestCase("Done.\n<!--helped-->", "Done.", "unknown")]
        // Text without a report stays as it is.
        [TestCase("Is 2 < 3?\n", "Is 2 < 3?\n", null)]
        [TestCase("I put in <!-- a comment -->", "I put in <!-- a comment -->", null)]
        // The sidebar reads this line.
        [TestCase(
            "Which?\n<!--choose-->\n- ![Sky](<C:/a/sky.png>)\n- Sea\n<!--helped:not-a-request-->",
            "Which?\n<!--choose-->\n- ![Sky](<C:/a/sky.png>)\n- Sea",
            "not-a-request"
        )]
        public void RemoveLinesForBloom_GivesTheRestAndAFixedValue(
            string text,
            string expectedText,
            string expectedHelped
        )
        {
            Assert.That(
                AiChatAnalytics.RemoveLinesForBloom(text, out var helped, out _),
                Is.EqualTo(expectedText)
            );
            Assert.That(helped, Is.EqualTo(expectedHelped));
        }

        [TestCase("Done.\n\n<!--helped:not-a-request-->")]
        [TestCase("Done.\n\n<!-- helped: yes -->")]
        [TestCase("Done.\n\n<!--name:Los gatos-->")]
        [TestCase("Done.\n<!--choose-->")]
        [TestCase("Done.\n<!-- check -->")]
        public void RemoveLinesForBloom_WhileTheTextArrives_NeverShowsAnyOfIt(string text)
        {
            for (var length = "Done.".Length; length <= text.Length; length++)
                Assert.That(
                    AiChatAnalytics
                        .RemoveLinesForBloom(text.Substring(0, length), out _, out _)
                        .TrimEnd(),
                    Is.EqualTo("Done."),
                    "after " + length
                );
        }

        [TestCase("I read.\n<!--name:Más grande, 2 < 3-->", "I read.", "Más grande, 2 < 3", null)]
        [TestCase("Done.\n<!--Name: Cats -->\n<!--helped:yes-->", "Done.", "Cats", "yes")]
        [TestCase("Done.\n<!--name:-->", "Done.", null, null)]
        public void RemoveLinesForBloom_GivesTheNameOfTheChat(
            string text,
            string expectedText,
            string expectedName,
            string expectedHelped
        )
        {
            Assert.That(
                AiChatAnalytics.RemoveLinesForBloom(text, out var helped, out var name),
                Is.EqualTo(expectedText)
            );
            Assert.That(name, Is.EqualTo(expectedName));
            Assert.That(helped, Is.EqualTo(expectedHelped));
        }

        [TestCase("You've hit your session limit · resets 3pm", "usage-limit")]
        [TestCase("Credit balance is too low", "usage-limit")]
        [TestCase("Not logged in · Please run /login", "not-signed-in")]
        [TestCase("API Error: 529 Overloaded", "ai-service")]
        [TestCase("Unable to connect to API (ENOTFOUND)", "no-connection")]
        [TestCase(@"Cannot read C:\Users\Ann\cat.htm", "other")]
        public void CategorizeProblem_GivesAFixedValue(string problem, string expected)
        {
            Assert.That(AiChatAnalytics.CategorizeProblem(problem), Is.EqualTo(expected));
        }

        [TestCase("gpt-5.2-codex", "gpt-5.2-codex")]
        [TestCase("claude-opus-5-6[1m]", "claude-opus-5-6[1m]")]
        [TestCase(@"C:\models\ann", "other")]
        [TestCase("arn:aws:bedrock:us-east-1:123456789012:profile/x", "other")]
        [TestCase("ann@example.com", "other")]
        [TestCase(null, "unknown")]
        public void Model_OnlyWhatLooksLikeOneIsSent(string model, string expected)
        {
            Assert.That(GetProperties(model, null)["model"], Is.EqualTo(expected));
        }

        [TestCase("Claude Max", "max")]
        [TestCase("plus", "plus")]
        [TestCase("free", "free")]
        [TestCase("ultra", "ultra")]
        [TestCase("Ann's organization", "other")]
        [TestCase(null, "unknown")]
        public void Plan_IsAFixedValue(string plan, string expected)
        {
            Assert.That(GetProperties("opus", plan)["aiPlan"], Is.EqualTo(expected));
        }

        [TestCase("claude", "claude")]
        [TestCase("codex", "chatgpt")]
        [TestCase("gemini", "gemini")]
        public void App_IsAFixedValue(string id, string expected)
        {
            Assert.That(AiProgram.Get(id).AnalyticsName, Is.EqualTo(expected));
        }

        private class AssistantWithPlan : ClaudeAssistant
        {
            public AssistantWithPlan(string plan)
                : base(AiProgram.Get("claude"), null)
            {
                Plan = plan;
            }
        }

        private static Dictionary<string, string> GetProperties(string model, string plan) =>
            AiChatAnalytics.GetPropertiesOfWork(
                new AiWork(new AssistantWithPlan(plan), "claude", model, "c"),
                new Subscription(null)
            );

        private static Dictionary<string, string> GetPropertiesOfRequest(
            string typed,
            int pictureCount = 0
        ) =>
            AiChatAnalytics.GetRequestProperties(
                "finished",
                null,
                "yes",
                new AiWork(new AssistantWithPlan(null), "claude", "opus", "c", typed, pictureCount),
                new Subscription(null)
            );

        [Test]
        public void Request_LosesPersonalDetails()
        {
            var properties = GetPropertiesOfRequest(
                @"Send C:\Users\Ann Lee\cat.htm to ann.lee@example.com",
                2
            );
            Assert.That(
                properties["request"],
                Is.EqualTo(@"Send C:\Users\[user]\cat.htm to [email]")
            );
            Assert.That(properties["pictureCount"], Is.EqualTo("2"));
        }

        // expectedCounts has how many of the letters each property gets.
        [TestCase("x", 255, new[] { 255 })]
        [TestCase("x", 256, new[] { 255, 1 })]
        [TestCase("ก", 200, new[] { 85, 85, 30 })] // 3 bytes each
        [TestCase("👍🏽", 32, new[] { 31, 1 })] // 8 bytes each
        [TestCase("ก", 1000, new[] { 85, 85, 85, 85 })]
        public void Request_IsSplitBetweenLetters_AndStaysOutOfTheLog(
            string letter,
            int count,
            int[] expectedCounts
        )
        {
            var typed = string.Concat(Enumerable.Repeat(letter, count));
            var properties = GetPropertiesOfRequest(typed);

            Assert.That(
                AiChatAnalytics
                    .RequestTextProperties.Where(properties.ContainsKey)
                    .Select(name => properties[name]),
                Is.EqualTo(expectedCounts.Select(n => string.Concat(Enumerable.Repeat(letter, n))))
            );
            Assert.That(properties["requestLength"], Is.EqualTo(typed.Length.ToString()));
            Assert.That(
                BloomAnalytics.FormatForLog(
                    "Assistant Request",
                    properties,
                    true,
                    AiChatAnalytics.RequestTextProperties
                ),
                Does.Not.Contain(letter + letter).And.Not.Contain("=" + letter)
            );
        }

        [Test]
        public void Request_WithAnEmailAddressWhereItIsSplit_LosesIt()
        {
            var properties = GetPropertiesOfRequest(new string('a', 249) + " ann@example.com");
            Assert.That(
                properties["request"] + properties["request2"],
                Is.EqualTo(new string('a', 249) + " [email]")
            );
        }

        // installed and signedOut are the ids of AIs, with a space between them.
        [TestCase("off", "", "", "", "not-installed")]
        [TestCase("off", "codex", "claude", "", "not-installed")]
        [TestCase("off", "", "claude codex", "claude", "not-chosen")]
        [TestCase("off", "", "claude", "claude", "not-signed-in")]
        [TestCase("idle", "claude", "claude", "claude", "not-signed-in")]
        [TestCase("off", "claude", "claude", "codex", "installed")]
        [TestCase("starting", "claude", "claude", "", "installed")]
        [TestCase("idle", "claude", "claude", "", "ready")]
        [TestCase("working", "claude", "claude", "", "ready")]
        public void DescribeReadiness_SaysWhatIsMissing(
            string status,
            string chosen,
            string installed,
            string signedOut,
            string expected
        )
        {
            string Describe(bool inTeamCollection, bool subscriptionIncludesIt) =>
                AiChatAnalytics.DescribeReadiness(
                    inTeamCollection,
                    subscriptionIncludesIt,
                    status,
                    chosen,
                    id => installed.Split(' ').Contains(id),
                    signedOut.Split(' '),
                    new string[0]
                );
            Assert.That(Describe(false, true), Is.EqualTo(expected));
            Assert.That(Describe(false, false), Is.EqualTo("no-subscription"));
            Assert.That(Describe(true, false), Is.EqualTo("team-collection"));
        }

        [TestCase("codex", "", "codex", "no-good-model")]
        [TestCase("claude codex", "claude", "codex", "no-good-model")]
        [TestCase("claude codex", "", "codex", "not-chosen")]
        [TestCase("codex", "codex", "", "not-signed-in")]
        public void DescribeReadiness_AccountsHaveOnlyWeakModels(
            string installed,
            string signedOut,
            string withoutGoodModel,
            string expected
        )
        {
            Assert.That(
                AiChatAnalytics.DescribeReadiness(
                    false,
                    true,
                    "off",
                    "",
                    id => installed.Split(' ').Contains(id),
                    signedOut.Split(' '),
                    withoutGoodModel.Split(' ')
                ),
                Is.EqualTo(expected)
            );
        }
    }
}
