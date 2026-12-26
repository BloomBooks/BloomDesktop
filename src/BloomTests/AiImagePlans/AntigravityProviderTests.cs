using System;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.AiImagePlans;
using NUnit.Framework;
using SIL.TestUtilities;

namespace BloomTests.AiImagePlans
{
    // How it installs, signs in and makes images is tested in PlanServiceWithStandInsTests.
    [TestFixture]
    public class AntigravityProviderTests
    {
        [TestCase(
            "gemini-4-neon-low  Neon\r\ngemini-4-hydrogen-low  H\r\ngemini-4-argon-high  A",
            "gemini-4-hydrogen-low"
        )]
        [TestCase(
            "gemini-5-xenon-low  Xenon\ngemini-5-krypton-low  Krypton",
            "gemini-5-krypton-low"
        )]
        [TestCase(
            "gemini-3.8-flash-high  Flash\ngemini-3.1-pro-high  Pro",
            "gemini-3.8-flash-high"
        )]
        [TestCase("", null)]
        [TestCase("Error: could not list the models", null)]
        [TestCase("gemini-pro-orchestrator-low  Orchestrator", null)]
        public void ChooseTextModel_TakesASmallOne(string output, string expected)
        {
            Assert.That(AntigravityProvider.ChooseTextModel(output), Is.EqualTo(expected));
        }

        private static string MakeUsage(string groups) =>
            "{\"command\":{\"name\":\"usage\",\"data\":{\"groups\":" + groups + "}}}";

        [Test]
        public void ParseUsage_TakesTheLimitsOfGemini_AndNoOthers()
        {
            var usage = AntigravityProvider.ParseUsage(
                MakeUsage(
                    @"[{""name"":""Gemini Models"",""buckets"":[
                        {""window"":""weekly"",""remaining_fraction"":0.25,""reset_time"":""2027-01-01T15:55:02Z""},
                        {""window"":""5h"",""remaining_fraction"":1},
                        {""window"":""weekly"",""name"":""Counted, with no fraction""}]},
                    {""name"":""Claude and GPT models"",""buckets"":[{""window"":""weekly"",""remaining_fraction"":0}]}]"
                )
            );

            Assert.That(usage.Select(limit => limit.usedPercent), Is.EqualTo(new[] { 75, 0 }));
            Assert.That(
                usage.Select(limit => limit.periodMinutes),
                Is.EqualTo(new[] { 10080, 300 })
            );
            Assert.That(
                usage[0].resetsAt,
                Is.EqualTo(
                    new DateTimeOffset(
                        2027,
                        1,
                        1,
                        15,
                        55,
                        2,
                        TimeSpan.Zero
                    ).ToUnixTimeMilliseconds()
                )
            );
            Assert.That(usage[1].resetsAt, Is.Null);
        }

        [Test]
        public void ParseUsage_FindsNothingInAnAnswerOfAnotherShape()
        {
            Assert.That(AntigravityProvider.ParseUsage("Error: not available"), Is.Empty);
            Assert.That(AntigravityProvider.ParseUsage("{}"), Is.Empty);
            Assert.That(AntigravityProvider.ParseUsage(MakeUsage("\"none\"")), Is.Empty);
        }

        [TestCase(OneImageHook.kVerb, false)]
        [TestCase(@"C:\Users\Zoë\AppData\Local\Temp\bloom-agy-1a\.agents", false)]
        [TestCase(@"C:\Users\Zoë Hen\bloom-agy-1a\.agents", true)]
        [TestCase(@"C:\Users\Hen&Fox\bloom-agy-1a\.agents", true)]
        [TestCase(@"C:\Users\Hen(1)\bloom-agy-1a\.agents", true)]
        public void QuoteIfNeeded_QuotesOnlyWhatCmdWouldMisread(string argument, bool isQuoted)
        {
            Assert.That(
                AntigravityProvider.QuoteIfNeeded(argument),
                Is.EqualTo(isQuoted ? $"\"{argument}\"" : argument)
            );
        }

        [Test]
        public void SignInWindow_RunsAProgram_WhoseFolderHasCharactersThatMeanSomethingToCmd()
        {
            using var folder = new TemporaryFolder("SignInWindow & (1) %TEMP% é");
            // It says what it was asked to do, and fails.
            var agy = folder.Combine("agy.cmd");
            File.WriteAllText(agy, "@echo asked to %*\r\n@exit /b 3\r\n");
            var start = AntigravityProvider.MakeSignInWindow(new PlanProgram(agy));
            Assert.That(start.CreateNoWindow, Is.False, "the person must see it");
            // For the test, without a window, and with nobody to press a key.
            start.CreateNoWindow = true;
            start.RedirectStandardInput = true;
            start.RedirectStandardOutput = true;
            start.RedirectStandardError = true;

            using var programs = new PlanPrograms();
            var result = programs
                .Run(start, TimeSpan.FromSeconds(30), CancellationToken.None)
                .GetAwaiter()
                .GetResult();

            Assert.That(result.TimedOut, Is.False);
            Assert.That(result.Output, Does.Contain("Choose your Google account"));
            Assert.That(result.Output, Does.Contain("asked to login"));
            Assert.That(result.Output, Does.Contain("The sign-in did not finish."));
        }
    }

    [TestFixture]
    public class AntigravityTranscriptTests
    {
        private static string ToolStep(int index, string info, string state = "DONE") =>
            "{\"event\":\"step_update\",\"step_update\":{\"conversation_id\":\"c1\",\"step_index\":"
            + index
            + ",\"state\":\""
            + state
            + "\",\"step_type\":\"tool\",\"tool_name\":\"generate_image\",\"tool_info\":"
            + info
            + "}}";

        private static string Result(string fields) =>
            "{\"event\":\"result\",\"result\":{\"conversation_id\":\"c1\"," + fields + "}}";

        private static AntigravityTranscript MakeTranscript(params string[] lines)
        {
            var transcript = new AntigravityTranscript();
            foreach (var line in lines)
                transcript.AddLine(line);
            return transcript;
        }

        [Test]
        public void KnowsWhenTheImageIsMade_AndPassesOverLinesThatAreNotJson()
        {
            var transcript = MakeTranscript("warning: something", ToolStep(3, "{}", "ACTIVE"));
            Assert.That(transcript.IsImageMade, Is.False);
            transcript.AddLine(ToolStep(3, "{\"output\":\"ok\"}"));
            Assert.That(transcript.IsImageMade, Is.True);
            Assert.That(transcript.CountOfImageSteps, Is.EqualTo(1));
        }

        [Test]
        public void DoesNotTakeARefusedCallForAnImage()
        {
            Assert.That(
                MakeTranscript(ToolStep(3, "{\"error\":{\"message\":\"denied\"}}")).IsImageMade,
                Is.False
            );
        }

        [Test]
        public void FindsTheFilesThatTheOutputNames_AsAPathOrAnAddress()
        {
            var transcript = MakeTranscript(
                ToolStep(
                    3,
                    "{\"output\":\"Saved to C:\\\\some folder\\\\brain\\\\c1\\\\fox_1.jpg\"}"
                ),
                Result(
                    "\"status\":\"SUCCESS\",\"response\":\"See ![fox](file:///C:/x%20y/fox_2.png)\""
                )
            );
            Assert.That(
                transcript.GetNamedImageFiles(),
                Is.EqualTo(new[] { @"C:\some folder\brain\c1\fox_1.jpg", @"C:\x y\fox_2.png" })
            );
        }

        [Test]
        public void GivesNoConversationId_ThatWouldLeadToAnotherFolder()
        {
            var transcript = MakeTranscript(
                "{\"event\":\"init\",\"conversation_id\":\"..\\\\..\\\\secret\"}",
                "{\"event\":\"init\",\"conversation_id\":\"good-1\"}"
            );
            Assert.That(transcript.GetConversationIds(), Is.EqualTo(new[] { "good-1" }));
        }

        [TestCase("{\"event\":{},\"step_update\":[],\"result\":\"x\",\"conversation_id\":{}}")]
        [TestCase("{\"event\":\"result\",\"result\":{\"status\":{},\"response\":[1]}}")]
        [TestCase("{\"step_update\":{\"tool_name\":{},\"tool_info\":\"x\",\"state\":[]}}")]
        [TestCase(
            "{\"step_update\":{\"tool_info\":{\"name\":[]},\"subagent_info\":{\"subagents\":{}}}}"
        )]
        [TestCase(
            "{\"step_update\":{\"tool_name\":\"generate_image\",\"tool_info\":\"x\",\"state\":{}}}"
        )]
        public void ALineOfAnotherShape_DoesNoHarm(string line)
        {
            var transcript = MakeTranscript(
                line,
                ToolStep(3, "{\"output\":\"ok\"}"),
                Result("\"error\":{\"code\":\"RESOURCE_EXHAUSTED\"}")
            );
            Assert.That(transcript.IsImageMade, Is.True);
            Assert.That(
                transcript.ExplainFailure(1, "", true).Failure.code,
                Is.EqualTo(PlanErrorCode.LimitReached)
            );
        }

        [TestCase("\"status\":\"ERROR\",\"error\":\"RESOURCE_EXHAUSTED\"", "", "limit-reached")]
        [TestCase("\"status\":\"ERROR\"", "authentication required", "not-signed-in")]
        [TestCase("\"status\":\"SUCCESS\",\"response\":\"Here is your fox!\"", "", "no-image")]
        public void ExplainFailure_TellsTheReasonsApart(
            string result,
            string errors,
            string expected
        )
        {
            var failure = MakeTranscript(Result(result)).ExplainFailure(0, errors, true).Failure;
            Assert.That(failure.code, Is.EqualTo(expected));
        }
    }

    [TestFixture]
    public class PlanTextTests
    {
        [Test]
        public void Redact_RemovesEmailsTokensAndTheQueriesOfAddresses()
        {
            Assert.That(
                PlanText.Redact(
                    "\u001b[32mHi\u001b[0m me.too@example.com https://accounts.google.com/auth?code=4/abc&state=9 "
                        + "ya29.a0AfH6SMBx_1234567 Authorization: Bearer abc.def-ghi"
                ),
                Is.EqualTo(
                    "Hi [email] https://accounts.google.com/auth?[removed] [removed] Authorization: Bearer [removed]"
                )
            );
        }
    }
}
