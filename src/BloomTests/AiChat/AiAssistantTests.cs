using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bloom.AiChat;
using Bloom.Utils;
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
        private GeminiForTest _gemini;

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
            public int NoGoodModelCount;
            public List<AiUsageLimit> Usage;

            public int ReadyCount;

            public void OnReady(AiAssistant from) => ReadyCount++;

            public void OnText(AiAssistant from, string textId, string textSoFar) =>
                Texts.Add((textId, textSoFar));

            public void OnPermissionNeeded(
                AiAssistant from,
                string id,
                string what,
                string details
            ) => Permissions.Add((id, what, details));

            public readonly List<string> Activities = new List<string>();

            public void OnActivity(AiAssistant from, string words) => Activities.Add(words);

            public readonly List<(string id, AiStep step)> Steps =
                new List<(string id, AiStep step)>();

            public void OnStep(AiAssistant from, string stepId, AiStep step) =>
                Steps.Add((stepId, step));

            public readonly List<string> EndedSteps = new List<string>();

            public void OnStepEnded(AiAssistant from, string stepId) => EndedSteps.Add(stepId);

            // "tokens in, tokens out"
            public readonly List<string> Tokens = new List<string>();

            public void OnTokens(AiAssistant from, long tokensIn, long tokensOut) =>
                Tokens.Add($"{tokensIn}, {tokensOut}");

            public readonly List<string> Categories = new List<string>();

            public void OnTurnEnded(AiAssistant from, string problem, string category = null)
            {
                Categories.Add(category);
                Problems.Add(problem);
            }

            public void OnModels(AiAssistant from, List<AiModel> models) => Models = models;

            public void OnNoGoodModel(AiAssistant from) => NoGoodModelCount++;

            public int Question;

            public void OnUsage(AiAssistant from, List<AiUsageLimit> limits, int question = 0)
            {
                Usage = limits;
                Question = question;
            }

            // An assistant asks OpenRouter on another thread.
            public readonly TaskCompletionSource<OpenRouterCredit> Credit =
                new TaskCompletionSource<OpenRouterCredit>();

            public void OnCredit(AiAssistant from, OpenRouterCredit credit) =>
                Credit.TrySetResult(credit);

            // Null when the test expects none.
            public List<string> Exits;

            public void OnExited(AiAssistant from, string problem, string category = null)
            {
                Assert.That(Exits, Is.Not.Null, "No program was running");
                Categories.Add(category);
                Exits.Add(problem);
            }
        }

        private class ClaudeForTest : ClaudeAssistant
        {
            public ClaudeForTest(IAiAssistantListener listener)
                : base(AiProgram.Get("claude"), listener) { }

            // What it would write to the program.
            public readonly List<JObject> Written = new List<JObject>();

            protected override void Write(JObject message) => Written.Add(message);

            // Whether to behave as if the program ran.
            public bool Runs;

            protected override bool IsStarted => Runs;

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            public string[] Arguments => GetArguments(@"C:\work").ToArray();

            public IDictionary<string, string> Environment
            {
                get
                {
                    var environment = new Dictionary<string, string>();
                    AdjustEnvironment(environment);
                    return environment;
                }
            }
        }

        private class CodexForTest : CodexAssistant
        {
            public CodexForTest(IAiAssistantListener listener)
                : base(AiProgram.Get("codex"), listener) { }

            // What it would write to the program.
            public readonly List<JObject> Written = new List<JObject>();

            protected override void Write(JObject message) => Written.Add(message);

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            public string[] Arguments => GetArguments(@"C:\work").ToArray();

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

        private class GeminiForTest : GeminiAssistant
        {
            public GeminiForTest(IAiAssistantListener listener)
                : base(AiProgram.Get("gemini"), listener) { }

            // What it would write to the program.
            public readonly List<JObject> Written = new List<JObject>();

            // Whether the program replies at once when we change a setting.
            public bool RepliesToSettings = true;

            protected override void Write(JObject message)
            {
                Written.Add(message);
                if (
                    RepliesToSettings
                    && (string)message["method"]
                        is "session/set_config_option"
                            or "session/set_mode"
                )
                    ReplyToLatest("result:{}");
            }

            public void ReplyToLatest(string reply) =>
                Receive($"{{id:{Written.Last()["id"]},{reply}}}");

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            /// <summary>The parameters of what it wrote with this method.</summary>
            public JObject[] GetWritten(string method) =>
                Written
                    .Where(w => (string)w["method"] == method)
                    .Select(w => (JObject)w["params"])
                    .ToArray();
        }

        [SetUp]
        public void Setup()
        {
            _listener = new Listener();
            _claude = new ClaudeForTest(_listener);
            _codex = new CodexForTest(_listener);
            _gemini = new GeminiForTest(_listener);
        }

        [TearDown]
        public void TearDown()
        {
            _claude.Dispose();
            _codex.Dispose();
            _gemini.Dispose();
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

        private const string kReadsAboutPageSize = "Reading about “page size”";
        private const string kLooksAtPictures = "Looking at pictures";

        private void CheckActivity(string expected) =>
            Assert.That(
                _listener.Activities,
                Is.EqualTo(expected == null ? new string[0] : new[] { expected })
            );

        [TestCase("name:'Skill',input:{skill:'bloom:page-size'}", kReadsAboutPageSize)]
        [TestCase(
            @"name:'Read',input:{file_path:'C:\\Bloom\\assistant-skills\\skills\\page-size\\SKILL.md'}",
            kReadsAboutPageSize
        )]
        [TestCase(
            "name:'Bash',input:{command:'cat /c/Bloom/assistant-skills/skills/page-size/SKILL.md'}",
            kReadsAboutPageSize
        )]
        [TestCase(@"name:'Read',input:{file_path:'C:\\work\\page 1.PNG'}", kLooksAtPictures)]
        [TestCase("name:'Edit',input:{file_path:'C:/work/drawing.svg'}", null)]
        [TestCase("name:'Read',input:{file_path:'C:/books/Moon/Moon.htm'}", null)]
        [TestCase("name:'PowerShell',input:{command:'del a.png'}", null)]
        [TestCase("name:'WebSearch',input:{query:'moon'}", null)]
        public void Claude_UsesATool_TellsWhatItDoes_AlsoOfAHelper(string use, string expected)
        {
            foreach (var parent in new[] { "null", "'t1'" })
            {
                _listener.Activities.Clear();
                _claude.Receive(
                    $"{{type:'assistant',parent_tool_use_id:{parent},message:{{content:[{{type:'tool_use',id:'u1',{use}}}]}}}}"
                );
                CheckActivity(expected);
            }
            Assert.That(_listener.Texts, Is.Empty);
        }

        [TestCase(
            "type:'commandExecution',command:'cat C:/Bloom/assistant-skills/skills/page-size/SKILL.md'",
            kReadsAboutPageSize
        )]
        [TestCase("type:'commandExecution',command:'node a.mjs --out a.png'", null)]
        [TestCase("type:'imageView',path:'C:/work/a.png'", kLooksAtPictures)]
        [TestCase("type:'reasoning',summary:[]", null)]
        public void Codex_BeginsWithSomething_TellsWhatItDoes(string item, string expected)
        {
            _codex.Receive($"{{method:'item/started',params:{{item:{{id:'i1',{item}}}}}}}");
            CheckActivity(expected);
        }

        [TestCase(
            "kind:'execute',rawInput:{CommandLine:'cat C:/Bloom/assistant-skills/skills/page-size/SKILL.md'}",
            kReadsAboutPageSize
        )]
        [TestCase(
            "kind:'read',locations:[{path:'/C:/Bloom/assistant-skills/skills/page-size/SKILL.md'}],rawInput:{}",
            kReadsAboutPageSize
        )]
        [TestCase("kind:'read',locations:[{path:'/C:/work/a.png'}]", kLooksAtPictures)]
        [TestCase("kind:'edit',locations:[{path:'/C:/work/a.png'}]", null)]
        [TestCase("kind:'other',rawInput:{Action:'status'}", null)]
        public void Gemini_UsesATool_TellsWhatItDoes(string call, string expected)
        {
            _gemini.Receive(
                $"{{method:'session/update',params:{{update:{{sessionUpdate:'tool_call',toolCallId:'c1',{call}}}}}}}"
            );
            CheckActivity(expected);
            Assert.That(_listener.Texts, Is.Empty);
        }

        [TestCase("bloom:games-drag", "Reading about “games”")]
        [TestCase("games", "Reading about “games”")]
        [TestCase("bloom:add-or-remove-pages", "Reading about “add or remove pages”")]
        public void AiActivity_NamesTheSubjectOfASkill(string skill, string expected) =>
            Assert.That(AiActivity.Describe(skill: skill), Is.EqualTo(expected));

        [TestCase(
            "name:'Bash',input:{command:'magick a.png b.png',description:'Crop it'}",
            "Crop it",
            "magick a.png b.png",
            "",
            "ImageMagick"
        )]
        [TestCase("name:'PowerShell',input:{command:'dir'}", "Run a command", "dir", "", null)]
        [TestCase(
            "name:'Bash',input:{command:'cat skills/games/SKILL.md skills/page-size/SKILL.md',description:'Read'}",
            "Read",
            "cat skills/games/SKILL.md skills/page-size/SKILL.md",
            "games, page size",
            null
        )]
        [TestCase(
            "name:'Skill',input:{skill:'bloom:games-drag'}",
            "Read about games",
            null,
            "games",
            null
        )]
        [TestCase(
            "name:'Read',input:{file_path:'C:/work/page 1.png'}",
            "Look at page 1.png",
            "C:/work/page 1.png",
            "",
            null
        )]
        [TestCase(
            "name:'Edit',input:{file_path:'C:/books/Moon.htm',new_string:'x'}",
            "Change Moon.htm",
            "C:/books/Moon.htm",
            "",
            null
        )]
        [TestCase("name:'Grep',input:{pattern:'moon'}", "Search in files", "moon", "", null)]
        [TestCase("name:'New',input:{}", "Use the tool New", null, "", null)]
        public void Claude_UsesATool_TellsTheStep(
            string use,
            string label,
            string command,
            string skills,
            string pictureProgram
        )
        {
            _claude.Receive(
                $"{{type:'assistant',message:{{content:[{{type:'tool_use',id:'u1',{use}}}]}}}}"
            );
            var (id, step) = _listener.Steps.Single();
            Assert.That(id, Is.EqualTo("u1"));
            Assert.That(step.label, Is.EqualTo(label));
            Assert.That(step.command, Is.EqualTo(command));
            Assert.That(string.Join(", ", step.skills), Is.EqualTo(skills));
            Assert.That(step.pictureProgram, Is.EqualTo(pictureProgram));
        }

        [Test]
        public void Claude_ToolHasFinished_EndsTheStep()
        {
            // What the tool Skill sends too.
            _claude.Receive("{type:'user',message:{content:'Base directory'}}");
            _claude.Receive("{type:'user',message:{content:[{type:'text',text:'Base'}]}}");
            Assert.That(_listener.EndedSteps, Is.Empty);

            _claude.Receive(
                "{type:'user',message:{content:[{type:'tool_result',tool_use_id:'u1',content:'ok'}]}}"
            );
            Assert.That(_listener.EndedSteps, Is.EqualTo(new[] { "u1" }));
        }

        [Test]
        public void Claude_EndOfTurn_TellsTheTokensOfTheTurn_WithoutThoseItStillHad()
        {
            _claude.Receive(
                "{type:'result',is_error:false,result:'Done',usage:{input_tokens:18,"
                    + "cache_creation_input_tokens:34000,cache_read_input_tokens:250000,output_tokens:4300}}"
            );
            Assert.That(_listener.Tokens, Is.EqualTo(new[] { "34018, 4300" }));
        }

        [TestCase("cat skills/page-size/SKILL.md", "Read about page size", null)]
        [TestCase("magick a.png b.png", "Run a command", "ImageMagick")]
        public void Codex_RunsACommand_TellsTheStepWithoutTheShell(
            string script,
            string label,
            string pictureProgram
        )
        {
            foreach (
                var command in new[]
                {
                    script,
                    $"\"C:\\Program Files\\PowerShell\\7\\pwsh.exe\" -NoProfile -Command '{script}'",
                }
            )
            {
                _listener.Steps.Clear();
                var item = new JObject
                {
                    ["id"] = "i1",
                    ["type"] = "commandExecution",
                    ["command"] = command,
                };
                _codex.Receive($"{{method:'item/started',params:{{item:{item}}}}}");
                CheckStep("i1", label, script, pictureProgram);
            }
            Assert.That(_listener.EndedSteps, Is.Empty);
            _codex.Receive(
                "{method:'item/completed',params:{item:{id:'i1',type:'commandExecution'}}}"
            );
            Assert.That(_listener.EndedSteps, Is.EqualTo(new[] { "i1" }));
        }

        [TestCase(
            "rawInput:{CommandLine:'magick a.png b.png',toolSummary:'Crop it'}",
            "Crop it",
            "magick a.png b.png",
            "ImageMagick"
        )]
        [TestCase(
            "kind:'read',locations:[{path:'/C:/work/a.png'}]",
            "Look at a.png",
            "/C:/work/a.png",
            null
        )]
        public void Gemini_UsesATool_TellsTheStep(
            string call,
            string label,
            string command,
            string pictureProgram
        )
        {
            void Receive(string update) =>
                _gemini.Receive(
                    $"{{method:'session/update',params:{{update:{{toolCallId:'c1',{update}}}}}}}"
                );
            Receive("sessionUpdate:'tool_call'," + call);
            CheckStep("c1", label, command, pictureProgram);
            Receive("sessionUpdate:'tool_call_update',status:'in_progress'");
            Assert.That(_listener.EndedSteps, Is.Empty);
            Receive("sessionUpdate:'tool_call_update',status:'completed'");
            Assert.That(_listener.EndedSteps, Is.EqualTo(new[] { "c1" }));
        }

        private void CheckStep(string id, string label, string command, string pictureProgram)
        {
            var (actualId, step) = _listener.Steps.Single();
            Assert.That(
                (actualId, step.label, step.command, step.pictureProgram),
                Is.EqualTo((id, label, command, pictureProgram))
            );
        }

        [TestCase("Opus", "claude-opus-5-6", "Opus 5.6")]
        [TestCase("Opus", "claude-opus-4-5-20251101", "Opus 4.5")]
        [TestCase("Opus 5.6", "claude-opus-5-6", "Opus 5.6")]
        [TestCase("GPT-6 Sol", null, "GPT-6 Sol")]
        [TestCase("Opus", null, "Opus")]
        public void NameWithVersion_AddsWhatTheNameLacks(
            string name,
            string exactId,
            string expected
        ) =>
            Assert.That(
                new AiModel { name = name, exactId = exactId }.NameWithVersion,
                Is.EqualTo(expected)
            );

        [Test]
        public void AiStep_LongCommand_IsCutOff()
        {
            var step = new AiStep { command = new string('x', 5000) };
            Assert.That(step.command, Is.EqualTo(new string('x', 4000) + "…"));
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

        private void ReceiveModelsOfClaude(params string[] ids) =>
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'initialize1',"
                    + "response:{models:["
                    + string.Join(
                        ",",
                        ids.Select(id => $"{{value:'{id}',supportedEffortLevels:['low','medium']}}")
                    )
                    + "]}}}"
            );

        [Test]
        public void Claude_GoesOnWithAnOldConversation()
        {
            Assert.That(_claude.Arguments, Has.None.EqualTo("--resume"));
            _claude.SessionId = "s1";
            Assert.That(
                _claude.Arguments.SkipWhile(a => a != "--resume"),
                Is.EqualTo(new[] { "--resume", "s1" })
            );
        }

        [Test]
        public void Claude_GetsTheFolderOfTheSkillsAsAPlugin()
        {
            var folder = _claude.Arguments.SkipWhile(a => a != "--plugin-dir").ElementAt(1);
            Assert.That(
                System.IO.File.Exists(
                    System.IO.Path.Combine(folder, ".claude-plugin", "plugin.json")
                ),
                "Claude Code takes only a folder with this file for a plugin"
            );
            Assert.That(System.IO.Directory.Exists(System.IO.Path.Combine(folder, "skills")));
        }

        [Test]
        public void Codex_GetsBloomsSkills_AndLeavesOutThoseOfThePerson()
        {
            string PathOf(string folder, string name) =>
                System.IO.Path.Combine(folder, name, "SKILL.md");
            _codex.Receive("{id:0,result:{}}");
            var added = _codex.Written.Single(w => (string)w["method"] == "skills/extraRoots/set")[
                "params"
            ]["extraRoots"];
            var ours = (string)added.Single();
            var theirs = PathOf(@"C:\Users\Ana\.agents\skills", "cooking");
            // It starts like the folder of ours.
            var similar = PathOf(ours + "-old", "pictures");
            _codex.Receive(
                new JObject
                {
                    ["id"] = _codex.Written.Single(w => (string)w["method"] == "skills/list")["id"],
                    ["result"] = new JObject
                    {
                        ["data"] = new JArray(
                            new JObject
                            {
                                ["skills"] = new JArray(
                                    new[] { PathOf(ours, "pictures"), theirs, similar }.Select(
                                        path => new JObject { ["path"] = path, ["enabled"] = true }
                                    )
                                ),
                            }
                        ),
                    },
                }.ToString()
            );
            ReceiveModelsOfCodex("gpt-9-astra*");
            _codex.Send("hello", new string[0]);

            var leftOut = _codex.Written.Last()["params"]["config"]["skills.config"];
            Assert.That(
                leftOut.Select(s => (string)s["path"]),
                Is.EqualTo(new[] { theirs, similar })
            );
            Assert.That(leftOut.Select(s => (bool)s["enabled"]), Is.All.False);
        }

        [Test]
        public void Codex_IsTooOldForOurSkills_StillWorks()
        {
            _codex.Receive("{id:0,result:{}}");
            foreach (
                var request in _codex
                    .Written.Where(w =>
                        ((string)w["method"])?.StartsWith(
                            "skills/",
                            System.StringComparison.Ordinal
                        ) == true
                    )
                    .ToList()
            )
                _codex.Receive($"{{id:{request["id"]},error:{{code:-32601,message:'what?'}}}}");
            ReceiveModelsOfCodex("gpt-9-astra*");
            _codex.Send("hello", new string[0]);

            Assert.That(_listener.Problems, Is.Empty);
            Assert.That(MethodsWrittenByCodex.Last(), Is.EqualTo("thread/start"));
        }

        [Test]
        public void Codex_GoesOnWithAnOldConversation_OnlyWhenThereIsAMessage()
        {
            _codex.SessionId = "t1";
            _codex.Receive("{id:0,result:{}}");
            _codex.Receive("{id:4,result:{account:{type:'chatgpt',planType:'plus'}}}");
            ReceiveModelsOfCodex("gpt-9-astra*");
            Assert.That(MethodsWrittenByCodex, Has.None.StartsWith("thread/"));

            _codex.Send("hello", new string[0]);

            Assert.That(MethodsWrittenByCodex.Last(), Is.EqualTo("thread/resume"));
            Assert.That((string)_codex.Written.Last()["params"]["threadId"], Is.EqualTo("t1"));
        }

        [TestCase(null, "session/new")]
        [TestCase("s1", "session/resume")]
        public void Gemini_GoesOnWithAnOldConversation(string session, string expectedMethod)
        {
            _gemini.SessionId = session;
            _gemini.Receive("{id:0,result:{}}");
            Assert.That(
                (string)_gemini.GetWritten(expectedMethod).Single()["sessionId"],
                Is.EqualTo(session)
            );
        }

        [Test]
        public void Gemini_OpensAnOldConversation_WithoutRepeatingItsId_SendsTheMessage()
        {
            _gemini.SessionId = "s1";
            _gemini.Send("hello", new string[0]);
            _gemini.Receive(
                "{id:1,result:{models:{availableModels:[{modelId:'big-low'}]},"
                    + "configOptions:[{id:'model',currentValue:'big',options:[{value:'big',name:'Big'}]}]}}"
            );
            // The mode, the model and the level.
            for (var i = 0; i < 3; i++)
                _gemini.Receive("{id:2,result:{}}");
            Assert.That(
                (string)_gemini.GetWritten("session/prompt").Single()["sessionId"],
                Is.EqualTo("s1")
            );
            Assert.That(_gemini.SessionId, Is.EqualTo("s1"));
        }

        [Test]
        public void Claude_ModelWithoutLevelsOfThinking_StartsWithoutOne()
        {
            Assert.That(_claude.Arguments, Has.Some.EqualTo("--effort"), "sanity check");
            _claude.Use("opus", null);
            Assert.That(_claude.Arguments, Has.None.EqualTo("--effort").And.None.Null);
        }

        [Test]
        public void ProgramUsesItsIdsAgain_InAnOldConversation_TheyAreOtherMessages()
        {
            using var later = new CodexForTest(_listener);
            foreach (var codex in new[] { _codex, later })
                codex.Receive(
                    "{method:'item/completed',params:{item:{type:'agentMessage',id:'item-1',text:'Hello'}}}"
                );
            Assert.That(_listener.Texts.Select(t => t.id).Distinct().Count(), Is.EqualTo(2));
        }

        [Test]
        public void Claude_NoLongerOffersTheChosenModel_UsesTheUsualOne_FromTheFirstMessageOn()
        {
            _claude.Use("claude-opus-3", "low");
            _claude.Runs = true;
            _claude.Send("hello", new string[0]);
            Assert.That(_claude.Written, Is.Empty, "it does not know the models yet");

            ReceiveModelsOfClaude("sonnet", "opus");

            Assert.That($"{_claude.Model} {_claude.Thinking}", Is.EqualTo("opus low"));
            Assert.That((string)_claude.Written[0]["request"]["model"], Is.EqualTo("opus"));
            Assert.That((string)_claude.Written.Last()["type"], Is.EqualTo("user"));
        }

        [Test]
        public void Claude_OffersOnlyWeakModels_SaysSo_AndSendsNothing()
        {
            _claude.Send("hello", new string[0]);
            ReceiveModelsOfClaude("default", "haiku");
            Assert.That(_listener.NoGoodModelCount, Is.EqualTo(1));
            Assert.That(_listener.Models, Is.Null);
            Assert.That(_claude.Written, Is.Empty);
        }

        // What Claude Code 2.1.358 tells.
        [TestCase("tokenSource:'none',apiProvider:'firstParty'", false)]
        [TestCase(
            "email:'ann@example.com',subscriptionType:'Claude Team',apiProvider:'firstParty'",
            true
        )]
        [TestCase(
            "tokenSource:'none',apiKeySource:'ANTHROPIC_API_KEY',apiProvider:'firstParty'",
            true
        )]
        [TestCase("tokenSource:'none',apiProvider:'bedrock'", true)]
        public void Claude_Starts_SaysAtOnceIfNobodyIsSignedIn(string account, bool isSignedIn)
        {
            _listener.Exits = new List<string>();
            _claude.Receive(
                "{type:'control_response',response:{subtype:'success',request_id:'initialize1',"
                    + "response:{account:{"
                    + account
                    + "},models:[{value:'opus'}]}}}"
            );
            Assert.That(_listener.ReadyCount, Is.EqualTo(isSignedIn ? 1 : 0));
            Assert.That(_listener.Exits.Count, Is.EqualTo(isSignedIn ? 0 : 1));
            if (!isSignedIn)
            {
                Assert.That(_listener.Exits[0], Does.Contain("not signed in to Claude Code"));
                Assert.That(_listener.Categories, Is.EqualTo(new[] { "not-signed-in" }));
            }
            Assert.That(_claude.Written, Is.Empty, "a model gets nothing before the person asks");
        }

        [TestCase("subtype:'error',error:'unknown request'")]
        [TestCase("subtype:'success',response:{}")]
        public void Claude_DoesNotTellItsModels_GetsTheMessageAllTheSame(string reply)
        {
            _claude.Send("hello", new string[0]);
            _claude.Receive(
                $"{{type:'control_response',response:{{request_id:'initialize1',{reply}}}}}"
            );
            Assert.That((string)_claude.Written.Single()["type"], Is.EqualTo("user"));
        }

        [Test]
        public void Claude_StoppedBeforeItIsReady_DropsTheMessage()
        {
            _claude.Send("do it", new string[0]);
            _claude.Interrupt();
            Assert.That(_listener.Problems, Is.EqualTo(new string[] { null }));
            ReceiveModelsOfClaude("opus");
            Assert.That(_claude.Written, Is.Empty);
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
                _codex.Environment["BLOOM_ASSISTANT_BLOOM"],
                Is.EqualTo(Bloom.Api.BloomServer.ServerUrl)
            );
        }

        // The models are in the order in which Codex lists them, and * marks its own default.
        [TestCase("gpt-9-astra* gpt-9-sol gpt-9-luna", null, "gpt-9-astra medium")]
        [TestCase("gpt-9-sol gpt-9-astra* gpt-9-luna", null, "gpt-9-astra medium")]
        // Codex's default is a weak one, but the account has better ones.
        [TestCase("gpt-9-terra* gpt-9-sol gpt-8-sol", null, "gpt-9-sol medium")]
        [TestCase("gpt-9-astra* gpt-9-sol", "gpt-9-sol", "gpt-9-sol low")]
        [TestCase("gpt-9-astra* gpt-9-luna", "gpt-7-sol", "gpt-9-astra low")]
        public void Codex_Models_UsesWhatThePersonChose_OrTheBestOne(
            string offered,
            string chosen,
            string expected
        )
        {
            if (chosen != null)
                _codex.Use(chosen, "low");
            ReceiveModelsOfCodex(offered.Split(' '));
            Assert.That($"{_codex.Model} {_codex.Thinking}", Is.EqualTo(expected));
        }

        [Test]
        public void Codex_Models_DoesNotOfferThoseThatWeKnowToBeWeak()
        {
            ReceiveModelsOfCodex(
                "gpt-9-astra*",
                "gpt-9-terra",
                "gpt-9-luna",
                "gpt-9-new",
                "gpt-9-lunatic"
            );
            Assert.That(
                _listener.Models.Select(m => m.id),
                Is.EqualTo(new[] { "gpt-9-astra", "gpt-9-new", "gpt-9-lunatic" })
            );
        }

        [Test]
        public void Codex_OffersOnlyWeakModels_SaysSo_AndSendsNothing()
        {
            _codex.Send("hello", new string[0]);
            ReceiveModelsOfCodex("gpt-9-luna*", "gpt-8-luna");
            Assert.That(_listener.NoGoodModelCount, Is.EqualTo(1));
            Assert.That(_listener.Models, Is.Null);
            Assert.That(_codex.Written, Is.Empty);
        }

        /// <param name="ids">with * after that of Codex's own default</param>
        private void ReceiveModelsOfCodex(params string[] ids) =>
            _codex.Receive(
                "{id:2,result:{data:["
                    + string.Join(
                        ",",
                        ids.Select(id =>
                            $"{{id:'{id.TrimEnd('*')}',isDefault:{(id.EndsWith('*') ? "true" : "false")},"
                            + "defaultReasoningEffort:'low',supportedReasoningEfforts:"
                            + "[{reasoningEffort:'low'},{reasoningEffort:'medium'}]}"
                        )
                    )
                    + "]}}"
            );

        private string[] MethodsWrittenByCodex =>
            _codex.Written.Select(w => (string)w["method"]).ToArray();

        [Test]
        public void Codex_OpensTheConversationOnlyForAMessage_BecauseThatReachesOpenAi()
        {
            _codex.Receive("{id:0,result:{}}");
            _codex.Receive("{id:4,result:{account:{type:'chatgpt',planType:'plus'}}}");
            ReceiveModelsOfCodex("gpt-9-astra*");
            Assert.That(_listener.ReadyCount, Is.EqualTo(1));
            Assert.That(
                MethodsWrittenByCodex,
                Is.EqualTo(
                    new[]
                    {
                        "initialized",
                        "skills/extraRoots/set",
                        "skills/list",
                        "account/read",
                        "model/list",
                    }
                )
            );
            _codex.Written.Clear();

            _codex.Send("hello", new string[0]);
            Assert.That(MethodsWrittenByCodex, Is.EqualTo(new[] { "thread/start" }));
            _codex.Receive("{id:1,result:{thread:{id:'t'}}}");
            Assert.That(MethodsWrittenByCodex, Is.EqualTo(new[] { "thread/start", "turn/start" }));
            Assert.That(
                (string)_codex.Written.Last()["params"]["input"][0]["text"],
                Is.EqualTo("hello")
            );
        }

        // The first is what Codex answers when nobody is signed in.
        [TestCase("result:{account:null,requiresOpenaiAuth:true}", false)]
        [TestCase("result:{account:null,requiresOpenaiAuth:false}", true)]
        // Such as without the internet.
        [TestCase("error:{code:-32603,message:'workspace routing discovery failed'}", true)]
        public void Codex_Starts_SaysAtOnceIfNobodyIsSignedIn(string reply, bool goesOn)
        {
            _listener.Exits = new List<string>();
            _codex.Receive("{id:4," + reply + "}");
            Assert.That(MethodsWrittenByCodex.Contains("model/list"), Is.EqualTo(goesOn));
            Assert.That(_listener.Exits.Count, Is.EqualTo(goesOn ? 0 : 1));
            if (!goesOn)
                Assert.That(_listener.Categories, Is.EqualTo(new[] { "not-signed-in" }));
        }

        [Test]
        public void Codex_StoppedBeforeTheConversationIsOpen_DropsTheMessage()
        {
            ReceiveModelsOfCodex("gpt-9-astra*");
            _codex.Send("do it", new string[0]);
            _codex.Interrupt();
            Assert.That(_listener.Problems, Is.EqualTo(new string[] { null }));

            _codex.Receive("{id:1,result:{thread:{id:'t'}}}");
            Assert.That(MethodsWrittenByCodex, Does.Not.Contain("turn/start"));
            _codex.Send("something else", new string[0]);
            Assert.That(MethodsWrittenByCodex.Count(m => m == "turn/start"), Is.EqualTo(1));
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

        /// <summary>Claude whose program ends at once.</summary>
        private class EndedClaude : ClaudeAssistant
        {
            public EndedClaude(IAiAssistantListener listener)
                : base(AiProgram.Get("claude"), listener) { }

            protected override IEnumerable<string> GetArguments(string workFolder) =>
                new[] { "/c", "exit" };
        }

        [Test]
        public void Claude_UseAfterItsProgramHasEnded_IsKept()
        {
            _listener.Exits = new List<string>();
            using var claude = new EndedClaude(_listener);
            var folder = System.IO.Path.GetTempPath();
            claude.Start("cmd.exe", folder, folder);
            Assert.That(() => _listener.Exits.Count, Is.EqualTo(1).After(20000, 20));

            Assert.That(() => claude.Use("opus", "high"), Throws.Nothing);

            Assert.That((claude.Model, claude.Thinking), Is.EqualTo(("opus", "high")));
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
            Assert.That(limit.Step, Is.EqualTo(1));
            Assert.That(limit.resetsAt, Is.EqualTo(1798154400000));
        }

        [Test]
        public void Claude_Usage_IsAsExactAsClaudeTells_AndSaysWhatItIsFor()
        {
            _claude.AskForUsage(7);
            var id = (string)_claude.Written.Last()["request_id"];
            _claude.Receive(
                $"{{type:'control_response',response:{{subtype:'success',request_id:'{id}',"
                    + "response:{rate_limits:{seven_day:{utilization:61,utilization_precise:60.5,"
                    + "resets_at:'2026-12-24T23:20:00+00:00'}}}}}"
            );
            var limit = _listener.Usage.Single();
            Assert.That(limit.percentUsed, Is.EqualTo(60.5));
            Assert.That(limit.Step, Is.EqualTo(0.1));
            Assert.That(_listener.Question, Is.EqualTo(7));
        }

        [Test]
        public void Codex_Usage_SaysWhatItIsFor()
        {
            _codex.AskForUsage(7);
            var id = (int)_codex.Written.Last()["id"];
            _codex.Receive($"{{id:{id},error:{{message:'no limits'}}}}");
            Assert.That(_listener.Problems, Is.Empty);
            _codex.Receive($"{{id:{id},result:{{rateLimits:{{primary:null,secondary:null}}}}}}");
            Assert.That(_listener.Question, Is.EqualTo(7));
        }

        [TestCase(0.75, 1)]
        [TestCase(0.752, 0.1)]
        public void Gemini_Usage_IsAsExactAsGoogleTells(double fraction, double expected)
        {
            var bucket = new JObject { ["window"] = "weekly", ["remaining_fraction"] = fraction };
            var usage = JObject.Parse(
                "{command:{data:{groups:[{name:'Gemini Models',buckets:[]}]}}}"
            );
            ((JArray)usage.SelectToken("command.data.groups[0].buckets")).Add(bucket);
            Assert.That(GeminiAssistant.ReadUsage(usage).Single().Step, Is.EqualTo(expected));
        }

        // Claude tells tenths of a percent, and ChatGPT whole ones.
        [TestCase(60.5, 61.8, 0.1, "1.3%")]
        [TestCase(60.5, 60.9, 0.1, null)]
        [TestCase(60.5, 61.4, 0.1, null)]
        [TestCase(60.5, 61.5, 0.1, "1%")]
        [TestCase(60.5, 62.5, 0.1, "2%")]
        [TestCase(10.1, 22.5, 0.1, "12%")]
        [TestCase(0, 9.96, 0.1, "10%")]
        [TestCase(60.5, 60.5, 0.1, null)]
        [TestCase(22, 25, 1, "3%")]
        [TestCase(22, 22, 1, null)]
        [TestCase(60.5, 60.1, 0.1, null)]
        public void DescribeUseOfWeek_IsTheDifference_AsExactAsTheServiceTells(
            double before,
            double after,
            double step,
            string expected
        )
        {
            Assert.That(
                AiUsageLimit.DescribeUseOfWeek(MakeUsage(before, step), MakeUsage(after, step)),
                Is.EqualTo(expected)
            );
        }

        private const long kEndOfWeek = 1798154400000;

        /// <summary>A plan with a limit for five hours too, which must not count.</summary>
        private static List<AiUsageLimit> MakeUsage(
            double percent,
            double step = 0.1,
            long? resetsAt = kEndOfWeek,
            int minutes = 7 * 24 * 60
        ) =>
            new List<AiUsageLimit>
            {
                new AiUsageLimit { minutes = 300, resetsAt = resetsAt },
                new AiUsageLimit
                {
                    minutes = minutes,
                    percentUsed = percent,
                    Step = step,
                    resetsAt = resetsAt,
                },
            };

        [Test]
        public void DescribeUseOfWeek_NotTheSameWeek_IsUnknown()
        {
            string Describe(List<AiUsageLimit> after) =>
                AiUsageLimit.DescribeUseOfWeek(MakeUsage(60), after);
            Assert.That(Describe(MakeUsage(61)), Is.EqualTo("1%"), "sanity check");
            Assert.That(Describe(MakeUsage(61, resetsAt: kEndOfWeek + 1000)), Is.EqualTo("1%"));
            const long kWeek = 7L * 24 * 60 * 60 * 1000;
            Assert.That(Describe(MakeUsage(61, resetsAt: kEndOfWeek + kWeek)), Is.Null);
            Assert.That(Describe(MakeUsage(61, resetsAt: null)), Is.Null);
            Assert.That(Describe(MakeUsage(61, minutes: 30 * 24 * 60)), Is.Null);
            Assert.That(Describe(new List<AiUsageLimit>()), Is.Null);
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
        public void Codex_UsesTheIdOfAQuestionAgain_IsAnotherQuestion()
        {
            const string kQuestion =
                "{id:0,method:'item/commandExecution/requestApproval',params:{command:'del x'}}";
            _codex.Receive(kQuestion);
            _codex.AnswerPermission(_listener.Permissions.Single().id, false);
            _codex.Receive(kQuestion);

            var ids = _listener.Permissions.Select(p => p.id).ToList();
            Assert.That(ids.Distinct().Count(), Is.EqualTo(2));
            _codex.AnswerPermission(ids[1], true);
            var answer = _codex.Written.Last();
            Assert.That((int)answer["id"], Is.EqualTo(0), "Codex knows it by its own id");
            Assert.That((string)answer["result"]["decision"], Is.EqualTo("accept"));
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
                _listener.Texts.Select(t => t.text),
                Is.EqualTo(new[] { "Hel", "Hello", "Hello" })
            );
            Assert.That(_listener.Texts.Select(t => t.id).Distinct().Count(), Is.EqualTo(1));
        }

        [TestCase("{status:'completed'}", null)]
        [TestCase("{status:'interrupted'}", null)]
        [TestCase("{status:'failed',error:{message:'No credit'}}", "No credit")]
        public void Codex_EndOfTurn_TellsProblem(string turn, string expectedProblem)
        {
            _codex.Receive("{method:'turn/completed',params:{turn:" + turn + "}}");
            Assert.That(_listener.Problems, Is.EqualTo(new[] { expectedProblem }));
        }

        [Test]
        public void Codex_StoppedBeforeItsTurnHasAnId_StopsThatTurnButNotTheNext()
        {
            _codex.Receive("{id:1,result:{thread:{id:'t'}}}");
            _codex.Send("do it", new string[0]);
            _codex.Interrupt();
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
        public void Codex_RefusesToStop_TheNextTurnGoesOn()
        {
            _codex.Receive("{id:1,result:{thread:{id:'t'}}}");
            _codex.Send("do it", new string[0]);
            _codex.Receive("{method:'turn/started',params:{turn:{id:'one'}}}");
            _codex.Interrupt();
            var interrupt = _codex.Written.Last();
            Assert.That((string)interrupt["method"], Is.EqualTo("turn/interrupt"), "sanity check");
            _codex.Receive("{method:'turn/completed',params:{turn:{status:'completed'}}}");
            _codex.Send("something else", new string[0]);
            Assert.That(_listener.Problems.Count, Is.EqualTo(1), "sanity check");

            _codex.Receive($"{{id:{interrupt["id"]},error:{{code:1,message:'no such turn'}}}}");

            Assert.That(_listener.Problems.Count, Is.EqualTo(1));
        }

        private class OpenRouterForTest : OpenRouterAssistant
        {
            public OpenRouterForTest(IAiAssistantListener listener)
                : base(AiProgram.Get("openrouter"), listener)
            {
                CanHideFiles = () => true;
            }

            protected override void Write(JObject message) { }

            public void Receive(string line) => HandleOutput(JObject.Parse(line));

            public string[] Arguments => GetArguments(@"C:\work").ToArray();
        }

        [TestCase(true)]
        [TestCase(false)]
        public void Codex_HidesTheFileWithTheKeys_WhereItCan(bool canHideFiles)
        {
            using var codex = new CodexForTest(_listener) { CanHideFiles = () => canHideFiles };
            var arguments = string.Join(" ", codex.Arguments);
            codex.Receive(
                "{id:2,result:{data:[{id:'gpt-6.3-astra',isDefault:true,supportedReasoningEfforts:[]}]}}"
            );
            codex.Send("hello", new string[0]);
            codex.Receive("{id:1,result:{thread:{id:'t'}}}");
            JToken Parameter(string method, string name) =>
                codex.Written.Single(w => (string)w["method"] == method)["params"][name];

            Assert.That(
                arguments.Contains("services.blm"),
                Is.EqualTo(canHideFiles),
                "the permissions name the file"
            );
            // These would take the place of the permissions.
            Assert.That(Parameter("thread/start", "sandbox") == null, Is.EqualTo(canHideFiles));
            Assert.That(Parameter("turn/start", "sandboxPolicy") == null, Is.EqualTo(canHideFiles));
        }

        // What Codex 0.177 says when OpenRouter answers so.
        [TestCase(
            "unexpected status 401 Unauthorized: User not found., url: https://x",
            "does not accept your key",
            "not-signed-in"
        )]
        [TestCase(
            "unexpected status 403 Forbidden: Key limit exceeded (total limit). Manage it using https://x",
            "limit of your OpenRouter key is used up",
            "usage-limit"
        )]
        [TestCase(
            "unexpected status 402 Payment Required: Insufficient credits. Add more using https://x",
            "account has no credit left",
            "usage-limit"
        )]
        [TestCase(
            "stream disconnected before completion: Insufficient credits",
            "account has no credit left",
            "usage-limit"
        )]
        // It does not say which of the two is meant.
        [TestCase(
            "unexpected status 402 Payment Required: This request requires more credits, or fewer max_tokens.",
            "what is left of your key’s limit and of your account",
            "usage-limit"
        )]
        [TestCase(
            "unexpected status 402 Payment Required: In-flight budget",
            "wait a minute",
            "other"
        )]
        [TestCase("unexpected status 503: no provider", "503: no provider", "ai-service")]
        public void OpenRouter_Refuses_SaysWhatThePersonCanDo(
            string problem,
            string expected,
            string expectedCategory
        )
        {
            using var openRouter = new OpenRouterForTest(_listener);
            openRouter.Receive(
                new JObject
                {
                    ["method"] = "turn/completed",
                    ["params"] = new JObject
                    {
                        ["turn"] = new JObject
                        {
                            ["status"] = "failed",
                            ["error"] = new JObject { ["message"] = problem },
                        },
                    },
                }.ToString()
            );
            var told = _listener.Problems.Single();
            Assert.That(told, Does.Contain(expected));
            Assert.That(
                _listener.Categories.Single() ?? AiChatAnalytics.CategorizeProblem(told),
                Is.EqualTo(expectedCategory)
            );
        }

        [Test]
        public void OpenRouter_OffersOnlyTheModelsThatWeTried_WhateverItLists()
        {
            using var openRouter = new OpenRouterForTest(_listener);
            openRouter.Use("some/new-model", "medium");
            openRouter.Receive("{id:2,result:{data:[{id:'some/new-model',isDefault:true}]}}");
            Assert.That(
                _listener.Models.Select(m => m.id),
                Is.EqualTo(OpenRouterProgram.Models.Select(m => m.id))
            );
            Assert.That(openRouter.Model, Is.EqualTo(OpenRouterProgram.Models[0].id));
            Assert.That(openRouter.Thinking, Is.EqualTo("medium"));
        }

        [Test]
        public async Task OpenRouter_GetsTheKeyWhereNoOtherProgramSeesIt_AndTellsWhatIsLeft()
        {
            using var folder = new BloomTemp.TemporaryFolder("AiAssistantTests-keys");
            using var server = new FakeOpenRouter { GoodKey = "sk-or-v1-secret" };
            server.Key = "{data:{limit:5,limit_remaining:3}}";
            Bloom.Utils.ServiceKeyStore.FolderForTests = folder.FolderPath;
            try
            {
                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, "sk-or-v1-secret");
                using var openRouter = new OpenRouterForTest(_listener);
                Assert.That(string.Join(" ", openRouter.Arguments), Does.Not.Contain("secret"));
                Assert.That(
                    openRouter.Arguments,
                    Does.Contain(
                        $"shell_environment_policy.exclude=['{OpenRouterProgram.kKeyVariable}']"
                    )
                );

                openRouter.AskForUsage();

                var credit = await _listener.Credit.Task.WaitAsync(System.TimeSpan.FromSeconds(30));
                Assert.That(credit.keyLeft, Is.EqualTo(3));
            }
            finally
            {
                Bloom.Utils.ServiceKeyStore.FolderForTests = null;
            }
        }

        [TestCase("other", "limit:5,limit_remaining:3", false, "does not accept your key")]
        [TestCase(
            "good",
            "limit:5,limit_remaining:0",
            false,
            "limit of your OpenRouter key is used up"
        )]
        [TestCase("good", "limit:5,limit_remaining:3", false, null)]
        // OpenRouter's answer to the message tells it.
        [TestCase("good", "limit:5,limit_remaining:0", true, null)]
        public async Task OpenRouter_CannotBeUsed_SaysSoBeforeThePersonAsksForSomething(
            string key,
            string left,
            bool hasAsked,
            string expected
        )
        {
            using var folder = new BloomTemp.TemporaryFolder("AiAssistantTests-cannotBeUsed");
            using var server = new FakeOpenRouter
            {
                GoodKey = "good",
                Key = "{data:{" + left + "}}",
            };
            Bloom.Utils.ServiceKeyStore.FolderForTests = folder.FolderPath;
            _listener.Exits = new List<string>();
            try
            {
                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, key);
                using var openRouter = new OpenRouterForTest(_listener);
                if (hasAsked)
                    openRouter.Send("hello", new string[0]);

                await openRouter.CheckCredit();

                Assert.That(_listener.Exits.Count, Is.EqualTo(expected == null ? 0 : 1));
                if (expected != null)
                    Assert.That(_listener.Exits[0], Does.Contain(expected));
            }
            finally
            {
                Bloom.Utils.ServiceKeyStore.FolderForTests = null;
            }
        }

        [Test]
        public void OpenRouter_KeyIsReplaced_TheNextMessageUsesIt_InTheSameConversation()
        {
            using var folder = new BloomTemp.TemporaryFolder("AiAssistantTests-replacedKey");
            Bloom.Utils.ServiceKeyStore.FolderForTests = folder.FolderPath;
            // Answers each message with the key that it got when it started, and what it was told to go on with.
            var exe = AiProgramTests.MakeProgram(
                folder,
                @"(() => {
                    let resumed = ""nothing"";
                    return (m) => {
                        const reply = (result) => write({ id: m.id, result });
                        const tell = (method, params) => write({ method, params });
                        if (m.method === ""initialize"") reply({});
                        if (m.method === ""account/read"") reply({ account: null, requiresOpenaiAuth: false });
                        if (m.method === ""model/list"") reply({ data: [] });
                        if (m.method === ""thread/start"") reply({ thread: { id: ""t1"" } });
                        if (m.method === ""thread/resume"") {
                            resumed = m.params.threadId;
                            reply({ thread: { id: resumed } });
                        }
                        if (m.method === ""turn/start"") {
                            const text = `${process.env.BLOOM_OPENROUTER_KEY} ${resumed}`;
                            tell(""turn/started"", { turn: { id: ""a"" } });
                            tell(""item/completed"", { item: { type: ""agentMessage"", id: ""i"", text } });
                            tell(""turn/completed"", { turn: { status: ""completed"" } });
                        }
                    };
                })()"
            );
            try
            {
                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, "old");
                using var openRouter = new OpenRouterAssistant(
                    AiProgram.Get("openrouter"),
                    _listener
                )
                {
                    CanHideFiles = () => false,
                };
                string Ask()
                {
                    var before = _listener.Problems.Count;
                    openRouter.Send("hello", new string[0]);
                    Assert.That(
                        System.Threading.SpinWait.SpinUntil(
                            () => _listener.Problems.Count > before,
                            System.TimeSpan.FromSeconds(60)
                        ),
                        Is.True
                    );
                    Assert.That(_listener.Problems.Last(), Is.Null);
                    return _listener.Texts.Last().text;
                }
                openRouter.Start(exe, folder.FolderPath, folder.FolderPath);
                Assert.That(Ask(), Is.EqualTo("old nothing"));
                Assert.That(Ask(), Is.EqualTo("old nothing"), "the same program goes on");

                ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, "new");

                Assert.That(Ask(), Is.EqualTo("new t1"));
                Assert.That(Ask(), Is.EqualTo("new t1"));
            }
            finally
            {
                Bloom.Utils.ServiceKeyStore.FolderForTests = null;
            }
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

        [TestCase(0, TestName = "Gemini_RefusesToBegin_HasExited")]
        [TestCase(1, TestName = "Gemini_RefusesToOpenTheConversation_HasExited")]
        public void Gemini_StartFails_HasExited(int request)
        {
            _listener.Exits = new List<string>();
            _gemini.Receive($"{{id:{request},error:{{code:1,message:'not today'}}}}");
            Assert.That(_listener.Exits, Is.EqualTo(new[] { "not today" }));
            Assert.That(_listener.Problems, Is.Empty, "no turn has ended");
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

        /// <summary>Gemini has opened the conversation.</summary>
        /// <param name="modes">the ids of its ways to work</param>
        private void OpenGemini(params string[] modes)
        {
            string List(IEnumerable<string> items) => "[" + string.Join(",", items) + "]";
            _gemini.Receive(
                "{id:1,result:{sessionId:'s',models:{availableModels:"
                    + List(
                        new[] { "big-low", "big-medium", "big-xhigh", "small-high" }.Select(m =>
                            $"{{modelId:'{m}'}}"
                        )
                    )
                    + "},modes:{availableModes:"
                    + List(modes.Select(m => $"{{id:'{m}'}}"))
                    + "},configOptions:[{id:'model',currentValue:'big',options:["
                    + "{value:'big',name:'Big'},{value:'small',name:'Small'}]}],"
                    + "_meta:{antigravity:{tier:{id:'free-tier'}}}}}"
            );
        }

        [TestCase("helium,hydrogen", "gemini-helium")]
        [TestCase("hydrogen", null)]
        public void Gemini_DoesNotOfferHydrogen_AndSendsItNothing(string offered, string expected)
        {
            _gemini.Send("hello", new string[0]);
            var names = offered.Split(',');
            _gemini.Receive(
                "{id:1,result:{sessionId:'s',models:{availableModels:["
                    + string.Join(",", names.Select(n => $"{{modelId:'gemini-{n}-medium'}}"))
                    // Even if it is the one that Gemini would use by itself.
                    + "]},configOptions:[{id:'model',currentValue:'gemini-hydrogen',options:["
                    + string.Join(",", names.Select(n => $"{{value:'gemini-{n}',name:'{n}'}}"))
                    + "]}]}}"
            );
            Assert.That(_gemini.Model, Is.EqualTo(expected));
            Assert.That(_listener.NoGoodModelCount, Is.EqualTo(expected == null ? 1 : 0));
            Assert.That(
                _gemini.GetWritten("session/prompt").Length,
                Is.EqualTo(expected == null ? 0 : 1)
            );
        }

        private string[] SettingsOfGemini =>
            _gemini
                .GetWritten("session/set_config_option")
                .Select(p => $"{p["configId"]}={p["value"]}")
                .ToArray();

        [Test]
        public void Gemini_Opens_TellsModelsAndPlan_AndSendsWhatWaited()
        {
            _gemini.Send("hello", new string[0]);
            Assert.That(_gemini.Written, Is.Empty, "sanity check");
            Assert.That(_listener.ReadyCount, Is.EqualTo(0), "sanity check");

            OpenGemini("default", "auto");

            Assert.That(_listener.ReadyCount, Is.EqualTo(1));

            Assert.That(
                _listener.Models.Select(m => $"{m.id} {string.Join(",", m.thinkingLevels)}"),
                Is.EqualTo(new[] { "big low,medium,xhigh", "small high" })
            );
            Assert.That(_gemini.Plan, Is.EqualTo("free"));
            Assert.That(
                SettingsOfGemini,
                Is.EqualTo(new[] { "model=big", "thought_level=medium" })
            );
            Assert.That(
                (string)_gemini.GetWritten("session/prompt").Single()["prompt"][0]["text"],
                Is.EqualTo("hello")
            );
        }

        [TestCase("small", "high", "model=small", "thought_level=high")]
        [TestCase("small", "low", "model=small", "thought_level=high")]
        [TestCase("no longer offered", "low", "model=big", "thought_level=low")]
        public void Gemini_UsesWhatThePersonChoseBefore_AsFarAsItIsStillOffered(
            string model,
            string thinking,
            string expectedModel,
            string expectedThinking
        )
        {
            _gemini.Use(model, thinking);
            OpenGemini("auto");
            Assert.That(SettingsOfGemini, Is.EqualTo(new[] { expectedModel, expectedThinking }));
        }

        [TestCase("auto", "auto")]
        // Without a sandbox, it must ask about each command, and Bloom must not change that.
        [TestCase("accept-edits", "accept-edits")]
        public void Gemini_JudgesStepsByItself_OnlyWhereItCan(string offered, string expected)
        {
            OpenGemini("default", offered);
            Assert.That(
                (string)_gemini.GetWritten("session/set_mode").Single()["modeId"],
                Is.EqualTo(expected)
            );
        }

        [TestCase("result:{}")]
        // Then the conversation goes on with the setting that it has.
        [TestCase("error:{code:-32602,message:'no such model'}")]
        public void Gemini_GetsEachSetting_AndTheMessage_OnlyWhenItHasRepliedToTheOneBefore(
            string reply
        )
        {
            _gemini.RepliesToSettings = false;
            _gemini.Send("hello", new string[0]);
            OpenGemini("auto");
            void ExpectNext(string expected)
            {
                var parameters = _gemini.Written.Last()["params"];
                Assert.That(
                    _gemini.Written.Last()["method"] + " " + parameters["configId"],
                    Is.EqualTo(expected)
                );
            }

            ExpectNext("session/set_mode ");
            _gemini.ReplyToLatest(reply);
            ExpectNext("session/set_config_option model");
            _gemini.ReplyToLatest(reply);
            ExpectNext("session/set_config_option thought_level");
            _gemini.ReplyToLatest(reply);
            ExpectNext("session/prompt ");
            Assert.That(_gemini.Written.Count, Is.EqualTo(4));

            // The person changes both while it works.
            _gemini.Use("small", "high");
            ExpectNext("session/set_config_option model");
            _gemini.ReplyToLatest(reply);
            ExpectNext("session/set_config_option thought_level");
            Assert.That(_gemini.Written.Count, Is.EqualTo(6));
        }

        private void GeminiSays(string id, string text, string kind = "agent_message_chunk") =>
            _gemini.Receive(
                "{method:'session/update',params:{update:{sessionUpdate:'"
                    + $"{kind}',messageId:'{id}',content:{{type:'text',text:'{text}'}}}}}}}}"
            );

        [Test]
        public void Gemini_TextInPieces_IsOneGrowingMessage_AndThoughtsAreNotShown()
        {
            OpenGemini("auto");
            _gemini.Send("hello", new string[0]);
            GeminiSays("step-1", "Hmm", "agent_thought_chunk");
            GeminiSays("step-1", "Hel");
            GeminiSays("step-1", "lo");
            GeminiSays("step-2", "Bye");
            _gemini.Send("more", new string[0]);
            GeminiSays("step-1", "New");

            Assert.That(
                _listener.Texts.Select(t => t.text),
                Is.EqualTo(new[] { "Hel", "Hello", "Bye", "New" })
            );
            Assert.That(_listener.Texts.Select(t => t.id).Distinct().Count(), Is.EqualTo(3));
        }

        [TestCase("result:{stopReason:'end_turn'}", null)]
        [TestCase("result:{stopReason:'cancelled'}", null)]
        [TestCase("result:{stopReason:'refusal'}", "Gemini will not do this.")]
        [TestCase("error:{code:-32603,message:'No quota'}", "No quota")]
        public void Gemini_EndOfTurn_TellsProblem(string reply, string expectedProblem)
        {
            OpenGemini("auto");
            _gemini.Send("hello", new string[0]);
            _gemini.Receive("{id:" + _gemini.Written.Last()["id"] + "," + reply + "}");
            Assert.That(_listener.Problems, Is.EqualTo(new[] { expectedProblem }));
        }

        [Test]
        public void Gemini_RefusesASetting_IsNotAProblemForThePerson()
        {
            _gemini.Receive("{id:2,error:{code:-32602,message:'no such model'}}");
            Assert.That(_listener.Problems, Is.Empty);
        }

        [TestCase(true, "yes")]
        [TestCase(false, "no")]
        public void Gemini_AsksPermission_GetsTheAnswerForThisTimeOnly(bool allow, string expected)
        {
            _gemini.Receive(
                "{id:7,method:'session/request_permission',params:{toolCall:{title:'del x',"
                    + "rawInput:{CommandLine:'del x',toolSummary:'Delete x'}},options:["
                    + "{optionId:'always',kind:'allow_always'},{optionId:'yes',kind:'allow_once'},"
                    + "{optionId:'never',kind:'reject_always'},{optionId:'no',kind:'reject_once'}]}}"
            );
            var permission = _listener.Permissions.Single();
            Assert.That((permission.what, permission.details), Is.EqualTo(("Delete x", "del x")));

            _gemini.AnswerPermission(permission.id, allow);

            var answer = _gemini.Written.Single();
            Assert.That((int)answer["id"], Is.EqualTo(7));
            Assert.That((string)answer["result"]["outcome"]["optionId"], Is.EqualTo(expected));
        }

        [Test]
        public void Gemini_AsksForSomethingThatBloomCannotDo_GetsAnAnswer()
        {
            _gemini.Receive("{id:8,method:'fs/read_text_file',params:{}}");
            Assert.That(_gemini.Written.Single()["error"], Is.Not.Null);
        }

        [Test]
        public void Gemini_Stopped_DropsAMessageThatStillWaits_OrCancelsTheOneThatItHas()
        {
            _gemini.Send("do it", new string[0]);
            _gemini.Interrupt();
            Assert.That(_listener.Problems, Is.EqualTo(new string[] { null }));
            OpenGemini("auto");
            Assert.That(_gemini.GetWritten("session/prompt"), Is.Empty);

            _gemini.Send("something else", new string[0]);
            _gemini.Interrupt();
            Assert.That(_gemini.GetWritten("session/cancel").Length, Is.EqualTo(1));
        }

        [Test]
        public void Gemini_Usage_GivesTheLimitsOfItsOwnModels()
        {
            var limits = GeminiAssistant.ReadUsage(
                JObject.Parse(
                    "{command:{data:{groups:[{name:'Others',buckets:[{window:'weekly',"
                        + "remaining_fraction:1}]},{name:'Gemini Models',buckets:["
                        + "{window:'5h',remaining_fraction:0.5},"
                        + "{window:'weekly',remaining_fraction:0.75,reset_time:'2026-12-24T23:20:00Z'},"
                        + "{window:'something new',remaining_fraction:1}]}]}}}"
                )
            );
            Assert.That(limits.Select(l => l.minutes), Is.EqualTo(new[] { 300, 10080 }));
            Assert.That(limits.Select(l => l.percentUsed), Is.EqualTo(new[] { 50, 25 }));
            Assert.That(limits[1].resetsAt, Is.EqualTo(1798154400000));
            Assert.That(
                GeminiAssistant.ReadUsage(new JObject()),
                Is.Empty,
                "a plan without limits"
            );
        }

        [Test]
        public void Account_IsUsedByTheProgramThatHasTheConversation()
        {
            _claude.Account = @"C:\claude 2";
            _codex.Account = @"C:\codex 2";
            Assert.That(_claude.Environment["CLAUDE_CONFIG_DIR"], Is.EqualTo(@"C:\claude 2"));
            Assert.That(_codex.Environment["CODEX_HOME"], Is.EqualTo(@"C:\codex 2"));
        }
    }
}
