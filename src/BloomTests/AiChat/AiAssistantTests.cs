using System.Collections.Generic;
using System.Linq;
using Bloom.AiChat;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests what we make of the lines that the AI programs write. The lines are cut-down copies of real
    /// ones. No program runs.
    /// </summary>
    [TestFixture]
    public class AiAssistantTests
    {
        private Listener _listener;
        private ClaudeForTest _claude;
        private CodexForTest _codex;

        /// <summary>Notes what an assistant tells the chat.</summary>
        private class Listener : IAiAssistantListener
        {
            public readonly List<(string id, string text)> Texts =
                new List<(string id, string text)>();
            public readonly List<(string id, string what, string details)> Permissions =
                new List<(string id, string what, string details)>();

            // One for each finished turn; null when nothing went wrong.
            public readonly List<string> Problems = new List<string>();
            public List<AiModel> Models;
            public List<AiUsageLimit> Usage;

            public void OnText(AiAssistant from, string textId, string textSoFar) =>
                Texts.Add((textId, textSoFar));

            public void OnPermissionNeeded(
                AiAssistant from,
                string id,
                string what,
                string details
            ) => Permissions.Add((id, what, details));

            public void OnTurnEnded(AiAssistant from, string problem) => Problems.Add(problem);

            public void OnModels(AiAssistant from, List<AiModel> models) => Models = models;

            public void OnUsage(AiAssistant from, List<AiUsageLimit> limits) => Usage = limits;

            // Null when the test expects none.
            public List<string> Exits;

            public void OnExited(AiAssistant from, string problem)
            {
                Assert.That(Exits, Is.Not.Null, "No program was running");
                Exits.Add(problem);
            }
        }

        private class ClaudeForTest : ClaudeAssistant
        {
            public ClaudeForTest(IAiAssistantListener listener)
                : base(listener) { }

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            public string[] Arguments => GetArguments(@"C:\work").ToArray();
        }

        private class CodexForTest : CodexAssistant
        {
            public CodexForTest(IAiAssistantListener listener)
                : base(listener) { }

            // What it would write to the program.
            public readonly List<JObject> Written = new List<JObject>();

            protected override void Write(JObject message) => Written.Add(message);

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            public Dictionary<string, string> Environment
            {
                get
                {
                    var environment = new Dictionary<string, string>();
                    AdjustEnvironment(environment);
                    return environment;
                }
            }
        }

        [SetUp]
        public void Setup()
        {
            _listener = new Listener();
            _claude = new ClaudeForTest(_listener);
            _codex = new CodexForTest(_listener);
        }

        [TearDown]
        public void TearDown()
        {
            _claude.Dispose();
            _codex.Dispose();
        }

        private void ReceivePieceOfText(string text) =>
            _claude.Receive(
                "{type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'"
                    + text
                    + "'}}}"
            );

        [Test]
        public void Claude_TextInPieces_IsOneGrowingMessage()
        {
            _claude.Receive(
                "{type:'stream_event',event:{type:'content_block_start',content_block:{type:'text'}}}"
            );
            ReceivePieceOfText("Hel");
            ReceivePieceOfText("lo");
            _claude.Receive("{type:'assistant',message:{content:[{type:'text',text:'Hello'}]}}");

            Assert.That(
                _listener.Texts.Select(t => t.text),
                Is.EqualTo(new[] { "Hel", "Hello", "Hello" })
            );
            Assert.That(_listener.Texts.Select(t => t.id).Distinct().Count(), Is.EqualTo(1));
        }

        [Test]
        public void Claude_WhatItsHelperSays_IsNotShown()
        {
            _claude.Receive(
                "{type:'assistant',parent_tool_use_id:'t1',message:{content:[{type:'text',text:'x'}]}}"
            );
            Assert.That(_listener.Texts, Is.Empty);
        }

        [TestCase("{type:'result',is_error:false,result:'Done'}", null)]
        [TestCase("{type:'result',is_error:true,result:'No credit'}", "No credit")]
        [TestCase("{type:'result',is_error:true,errors:['one','two']}", "one\ntwo")]
        public void Claude_EndOfTurn_TellsProblem(string line, string expectedProblem)
        {
            _claude.Receive(line);
            Assert.That(_listener.Problems, Is.EqualTo(new[] { expectedProblem }));
        }

        [Test]
        public void Claude_AsksPermission_TellsWhatAndDetails()
        {
            _claude.Receive(
                "{type:'control_request',request_id:'r1',request:{subtype:'can_use_tool',"
                    + "tool_name:'Bash',input:{command:'del x',description:'Delete x'}}}"
            );
            Assert.That(
                _listener.Permissions,
                Is.EqualTo(new[] { (id: "r1", what: "Delete x", details: "del x") })
            );
        }

        [Test]
        public void Claude_Models_LeavesOutHaikuOlderOnesAndDefault()
        {
            string Model(string id, string more = "") =>
                $"{{value:'{id}',displayName:'{id}!',description:'d',supportedEffortLevels:['low','max']{more}}}";
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'initialize1',"
                    + "response:{models:["
                    + string.Join(
                        ",",
                        Model("default"),
                        Model("opus"),
                        Model("haiku"),
                        Model("claude-opus-5", ",overflow:true"),
                        Model("sonnet")
                    )
                    + "]}}}"
            );
            Assert.That(_listener.Models.Select(m => m.id), Is.EqualTo(new[] { "opus", "sonnet" }));
            Assert.That(_listener.Models[0].name, Is.EqualTo("opus!"));
            Assert.That(_listener.Models[0].thinkingLevels, Is.EqualTo(new[] { "low", "max" }));
        }

        [Test]
        public void Claude_TellsPlanAndExactModel()
        {
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'initialize1',"
                    + "response:{account:{email:'ann@example.com',subscriptionType:'Claude Team'},"
                    + "models:[{value:'opus',resolvedModel:'claude-opus-5-6'}]}}}"
            );
            Assert.That(_claude.Plan, Is.EqualTo("Claude Team"));
            Assert.That(_listener.Models.Single().exactId, Is.EqualTo("claude-opus-5-6"));
        }

        [Test]
        public void Codex_GetsOurAddress_SoThatWeRunWhatItCannot()
        {
            Assert.That(
                _codex.Environment["CONNECT_MY_AI_BLOOM"],
                Is.EqualTo(Bloom.Api.BloomServer.ServerUrl)
            );
        }

        [Test]
        public void Codex_Usage_TellsPlan()
        {
            _codex.Receive(
                "{id:3,result:{rateLimits:{primary:null,secondary:null,planType:'plus'}}}"
            );
            Assert.That(_codex.Plan, Is.EqualTo("plus"));
        }

        [Test]
        public void Claude_UseBeforeStart_StartsWithThatModel()
        {
            Assert.That(_claude.Arguments, Does.Contain("opus"), "sanity check");
            _claude.Use("sonnet", "low");
            var arguments = _claude.Arguments;
            Assert.That(
                arguments.SkipWhile(a => a != "--model").ElementAt(1),
                Is.EqualTo("sonnet")
            );
            Assert.That(arguments.SkipWhile(a => a != "--effort").ElementAt(1), Is.EqualTo("low"));
        }

        [Test]
        public void Claude_Usage_GivesTheLimitsThatThereAre()
        {
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'get_usage2',"
                    + "response:{rate_limits:{five_hour:{utilization:43,"
                    + "resets_at:'2026-12-24T23:20:00+00:00'},seven_day:null}}}}"
            );
            var limit = _listener.Usage.Single();
            Assert.That(limit.minutes, Is.EqualTo(300));
            Assert.That(limit.percentUsed, Is.EqualTo(43));
            Assert.That(limit.resetsAt, Is.EqualTo(1798154400000));
        }

        [Test]
        public void Claude_UsageOfAccountThatPaysByUse_IsEmpty()
        {
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'get_usage2',"
                    + "response:{rate_limits:null}}}"
            );
            Assert.That(_listener.Usage, Is.Empty);
        }

        [Test]
        public void Codex_TextInPieces_IsOneGrowingMessage()
        {
            _codex.Receive("{method:'item/agentMessage/delta',params:{itemId:'a',delta:'Hel'}}");
            _codex.Receive("{method:'item/agentMessage/delta',params:{itemId:'a',delta:'lo'}}");
            _codex.Receive(
                "{method:'item/completed',params:{item:{type:'agentMessage',id:'a',text:'Hello'}}}"
            );
            Assert.That(
                _listener.Texts,
                Is.EqualTo(
                    new[]
                    {
                        (id: "a", text: "Hel"),
                        (id: "a", text: "Hello"),
                        (id: "a", text: "Hello"),
                    }
                )
            );
        }

        [TestCase("{status:'completed'}", null)]
        [TestCase("{status:'interrupted'}", null)]
        [TestCase("{status:'failed',error:{message:'No credit'}}", "No credit")]
        public void Codex_EndOfTurn_TellsProblem(string turn, string expectedProblem)
        {
            _codex.Receive("{method:'turn/completed',params:{turn:" + turn + "}}");
            Assert.That(_listener.Problems, Is.EqualTo(new[] { expectedProblem }));
        }

        [TestCase(true)]
        [TestCase(false)]
        public void Codex_StoppedBeforeItsTurnHasAnId_StopsThatTurnButNotTheNext(bool threadIsOpen)
        {
            const string kThreadIsOpen = "{id:1,result:{thread:{id:'t'}}}";
            if (threadIsOpen)
                _codex.Receive(kThreadIsOpen);
            _codex.Send("do it", new string[0]);
            _codex.Interrupt();
            if (!threadIsOpen)
                _codex.Receive(kThreadIsOpen);
            Assert.That(
                _codex.Written.Select(w => (string)w["method"]),
                Is.EqualTo(new[] { "turn/start" }),
                "sanity check"
            );

            _codex.Receive("{method:'turn/started',params:{turn:{id:'one'}}}");

            var interrupt = _codex.Written.Last();
            Assert.That((string)interrupt["method"], Is.EqualTo("turn/interrupt"));
            Assert.That((string)interrupt["params"]["turnId"], Is.EqualTo("one"));

            _codex.Receive("{method:'turn/completed',params:{turn:{status:'interrupted'}}}");
            // The person can press Stop when nothing is going on, too.
            _codex.Interrupt();
            _codex.Send("something else", new string[0]);
            _codex.Receive("{method:'turn/started',params:{turn:{id:'two'}}}");
            Assert.That((string)_codex.Written.Last()["method"], Is.EqualTo("turn/start"));
        }

        [Test]
        public void DescribeFailure_TellsTheKindOfLineAndOfError_ButNothingThatWasSaid()
        {
            var description = AiAssistant.DescribeFailure(
                "{\"type\":\"assistant\",\"text\":\"secret words\"}",
                new System.FormatException("Could not convert string to double: secret words")
            );
            Assert.That(description, Does.Contain("assistant").And.Contain("FormatException"));
            Assert.That(description, Does.Not.Contain("secret"));
        }

        [TestCase(1, TestName = "Codex_RefusesToOpenTheConversation_HasExited")]
        [TestCase(2, TestName = "Codex_RefusesToListItsModels_HasExited")]
        public void Codex_StartFails_HasExited(int request)
        {
            _listener.Exits = new List<string>();
            _codex.Receive($"{{id:{request},error:{{message:'not today'}}}}");
            Assert.That(_listener.Exits, Is.EqualTo(new[] { "not today" }));
            Assert.That(_listener.Problems, Is.Empty, "no turn has ended");
        }

        [Test]
        public void Codex_Usage_GivesTheLimitsThatThereAre()
        {
            _codex.Receive(
                "{id:3,result:{rateLimits:{primary:{usedPercent:22,windowDurationMins:10080,"
                    + "resetsAt:1798484259},secondary:null}}}"
            );
            var limit = _listener.Usage.Single();
            Assert.That(limit.minutes, Is.EqualTo(10080));
            Assert.That(limit.percentUsed, Is.EqualTo(22));
            Assert.That(limit.resetsAt, Is.EqualTo(1798484259000));
        }

        [Test]
        public void Codex_RefusesToTellUsage_IsNotAProblemForThePerson()
        {
            _codex.Receive("{id:3,error:{message:'no limits'}}");
            Assert.That(_listener.Problems, Is.Empty);

            _codex.Receive("{id:7,error:{message:'a real one'}}");
            Assert.That(_listener.Problems, Is.EqualTo(new[] { "a real one" }));
        }
    }
}
