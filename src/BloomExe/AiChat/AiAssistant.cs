using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Bloom.Api;
using Bloom.ToPalaso;
using Bloom.Utils;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>One of the models that the person's account offers.</summary>
    public class AiModel
    {
        public string id;
        public string name;

        /// <summary>
        /// The exact model, such as "claude-opus-5-6", if the id is a name that will mean another model
        /// one day, such as "opus". Otherwise null.
        /// </summary>
        [JsonIgnore]
        public string exactId;

        /// <summary>The name with the version, such as "Opus 5.6", also if the name itself is only "Opus".</summary>
        [JsonIgnore]
        public string NameWithVersion
        {
            get
            {
                var version = Regex.Match(exactId ?? "", @"-(\d+)-(\d{1,2})\b");
                return version.Success && name?.Any(char.IsDigit) == false
                    ? $"{name} {version.Groups[1]}.{version.Groups[2]}"
                    : name;
            }
        }

        /// <summary>What the maker of the AI says that it is good for, in English.</summary>
        public string description;

        /// <summary>How much it can think, from least to most, such as "low".</summary>
        public List<string> thinkingLevels;
    }

    /// <summary>How much of one of the limits of the person's AI plan is used.</summary>
    public class AiUsageLimit
    {
        /// <summary>The length of the period that the limit is for, such as 300 for 5 hours.</summary>
        public int minutes;
        public double percentUsed;

        /// <summary>When the period ends, in milliseconds since 1970 as JavaScript has it.</summary>
        public long? resetsAt;

        /// <summary>The smallest difference that percentUsed can show: 0.1, or 1 if the service gives whole numbers.</summary>
        [JsonIgnore]
        public double Step = 1;

        private const int kMinutesInWeek = 7 * 24 * 60;

        // The services do not give the end of the same week as exactly the same time.
        private const long kSameTime = 60 * 60 * 1000;

        /// <summary>
        /// Say how much of the person's week was used between two answers, such as "1.3%". Null if it is less than 1%, so
        /// that people see a number only when it matters, or if we cannot tell, as when there is no limit for a week, or when
        /// it has started over.
        /// </summary>
        internal static string DescribeUseOfWeek(
            List<AiUsageLimit> before,
            List<AiUsageLimit> after
        )
        {
            var from = before.Find(l => l.minutes == kMinutesInWeek);
            var to = after.Find(l => l.minutes == kMinutesInWeek);
            if (from?.resetsAt == null || to?.resetsAt == null)
                return null;
            if (Math.Abs(to.resetsAt.Value - from.resetsAt.Value) > kSameTime)
                return null;
            var step = Math.Min(from.Step, to.Step);
            var steps = Math.Round((to.percentUsed - from.percentUsed) / step);
            var used = steps * step;
            // A little under 1, because tenths do not add up exactly.
            if (used < 0.95)
                return null;
            // With at most two digits.
            return used.ToString(used < 9.95 ? "0.#" : "0", UserCulture.Current) + "%";
        }
    }

    /// <summary>
    /// What an AiAssistant tells the chat as it works. The calls come on a background thread, and one can
    /// still come from an assistant that has just been disposed, so each says which assistant it is from.
    /// </summary>
    public interface IAiAssistantListener
    {
        /// <summary>
        /// The assistant is saying something. Called again with the same id, and all of the text so
        /// far, each time that more of it arrives.
        /// </summary>
        void OnText(AiAssistant from, string textId, string textSoFar);

        /// <summary>
        /// The assistant wants to do something that its own rules do not let it do unasked. It waits
        /// until AnswerPermission is called with the same id.
        /// </summary>
        void OnPermissionNeeded(
            AiAssistant from,
            string permissionId,
            string whatItWantsToDo,
            string details
        );

        /// <summary>
        /// The assistant has begun with something that the person may like to know while they wait. See AiActivity.
        /// </summary>
        /// <param name="words">such as "Looking at pictures"</param>
        void OnActivity(AiAssistant from, string words);

        /// <summary>The assistant begins to use a tool.</summary>
        /// <param name="stepId">what OnStepEnded will get, or null if we will not hear when it ends</param>
        void OnStep(AiAssistant from, string stepId, AiStep step);

        /// <summary>
        /// The assistant has finished using a tool. The id can also be one that OnStep did not give.
        /// </summary>
        void OnStepEnded(AiAssistant from, string stepId);

        /// <summary>
        /// How much the model has read and written for the message that the assistant was sent. Comes just before
        /// OnTurnEnded, from a program that tells it.
        /// </summary>
        /// <param name="tokensIn">without what the model still had from before</param>
        void OnTokens(AiAssistant from, long tokensIn, long tokensOut);

        /// <summary>
        /// The assistant has finished with the message that it was sent. <paramref name="problem"/>
        /// is null unless something went wrong.
        /// </summary>
        /// <param name="category">What kind of problem it is, as AiChatAnalytics.CategorizeProblem has it. Null if the
        /// words of the problem are the AI's own, which tell that.</param>
        void OnTurnEnded(AiAssistant from, string problem, string category = null);

        /// <summary>
        /// The program has started, as far as it can without a message, and a message can be sent to it. Nothing has gone to
        /// a model yet. The program can say this again later, such as after a change of its settings.
        /// </summary>
        void OnReady(AiAssistant from);

        /// <summary>
        /// The models that the person can choose from. By now the assistant's Model and Thinking are set.
        /// </summary>
        void OnModels(AiAssistant from, List<AiModel> models);

        /// <summary>
        /// The person's account only offers models that are not good enough (see AiProgram.IsWeak), so the assistant will
        /// not do anything.
        /// </summary>
        void OnNoGoodModel(AiAssistant from);

        /// <summary>The answer to AskForUsage. Empty for an account that has no such limits.</summary>
        /// <param name="question">what AskForUsage got</param>
        void OnUsage(AiAssistant from, List<AiUsageLimit> limits, int question = 0);

        /// <summary>The answer to AskForUsage for an AI that the person pays by use through OpenRouter.</summary>
        void OnCredit(AiAssistant from, OpenRouterCredit credit);

        /// <summary>The program stopped although nobody asked it to.</summary>
        /// <param name="category">see OnTurnEnded</param>
        void OnExited(AiAssistant from, string problem, string category = null);
    }

    /// <summary>
    /// One conversation with an AI program that the person already has on this computer and is signed
    /// in to. We run the program with no window, and exchange one JSON object per line with it.
    /// </summary>
    public abstract class AiAssistant : IDisposable
    {
        /// <summary>The program that has this conversation.</summary>
        public readonly AiProgram Program;
        protected readonly IAiAssistantListener Listener;

        // What the answer to each request for permission must repeat, by the id that we gave the request.
        protected readonly ConcurrentDictionary<string, JToken> PermissionRequests =
            new ConcurrentDictionary<string, JToken>();
        private Process _process;
        private string _exePath;
        private string _collectionFolder;
        private string _workFolder;
        private readonly object _writeLock = new object();

        // So that Dispose either finds the process or keeps it from starting.
        private readonly object _startLock = new object();
        private readonly StringBuilder _errorOutput = new StringBuilder();
        private volatile bool _disposed;

        // The ways to think that we offer. Codex also has some that are for long work by many agents.
        protected static readonly string[] ThinkingLevels =
        {
            "low",
            "medium",
            "high",
            "xhigh",
            "max",
        };

        /// <summary>The id of the model in use. Can be null until OnModels.</summary>
        public string Model { get; private set; }

        /// <summary>How much the model thinks: one of its thinkingLevels.</summary>
        public string Thinking { get; private set; }

        /// <summary>
        /// The person's subscription to the AI, in the words of the AI program. Null if we do not know it,
        /// and for an account that pays by use.
        /// </summary>
        public string Plan { get; protected set; }

        /// <summary>
        /// The account that the program is to use. See AiAccount.id. Null means the one that it uses by itself.
        /// </summary>
        public string Account { get; set; }

        /// <summary>
        /// The program's own id for this conversation, or null until there is one. Set it before Start to go on with a
        /// conversation that the program has. See AiProgram.HasConversation.
        /// </summary>
        public string SessionId { get; set; }

        /// <summary>
        /// The file in which the AI program keeps this conversation, or null if there is none that we can
        /// read.
        /// </summary>
        public virtual string FindSessionFile() => null;

        protected virtual bool IsStarted => _process != null;

        protected AiAssistant(AiProgram program, IAiAssistantListener listener)
        {
            Program = program;
            Listener = listener;
        }

        /// <summary>
        /// Start the program, unless we have been disposed. <paramref name="workFolder"/> is where it may
        /// put its own files.
        /// </summary>
        public void Start(string exePath, string collectionFolder, string workFolder)
        {
            _exePath = exePath;
            _collectionFolder = collectionFolder;
            _workFolder = workFolder;
            StartProgram();
        }

        private void StartProgram()
        {
            var start = ProcessExtra.GetHiddenStartInfo(_exePath);
            start.WorkingDirectory = _collectionFolder;
            start.RedirectStandardInput = true;
            start.StandardInputEncoding = new UTF8Encoding(false);
            foreach (var argument in GetArguments(_workFolder))
                start.ArgumentList.Add(argument);
            // The snapshot tool finds this folder by itself, except where Codex shuts it in, because there
            // Windows gives a program another folder for its local data.
            start.Environment["BLOOM_ASSISTANT_SNAPSHOTS"] = SnapshotTool.StoresFolder;
            // Tells Bloom, when the tools in assistant-skills ask it to lock a book, that it can stop this AI.
            start.Environment["BLOOM_ASSISTANT_CHAT"] = Path.GetFileName(_workFolder);
            // The tools ask us, and do not have to find out which Bloom is running.
            start.Environment["BLOOM_ASSISTANT_HOST"] = BloomServer.ServerUrl;
            // For a book in no open collection, such as a copy on which the AI tries something, they run this program.
            start.Environment["BLOOM_ASSISTANT_HOST_EXE"] = Environment.ProcessPath;
            AdjustEnvironment(start.Environment);
            Process process;
            lock (_startLock)
            {
                if (_disposed)
                    return;
                _process = process = Process.Start(start);
            }
            process.ErrorDataReceived += (sender, args) =>
            {
                if (args.Data != null)
                    lock (_errorOutput)
                        _errorOutput.AppendLine(args.Data);
            };
            process.BeginErrorReadLine();
            OnStarted(_collectionFolder, _workFolder);
            Task.Run(() => ReadOutput(process));
        }

        /// <summary>
        /// Stop the program and start it again, because it takes something new only when it starts. It has forgotten the
        /// conversation then, so the caller must see to that.
        /// </summary>
        protected void StartProgramAgain()
        {
            Process old;
            lock (_startLock)
            {
                old = _process;
                // Then nobody takes its end for something that went wrong.
                _process = null;
            }
            ProcessExtra.KillIfRunning(old);
            StartProgram();
        }

        /// <summary>The arguments of the command line that starts the program.</summary>
        protected abstract IEnumerable<string> GetArguments(string workFolder);

        /// <summary>
        /// Change the environment variables that the program gets from Bloom, such as to use Account.
        /// </summary>
        protected virtual void AdjustEnvironment(IDictionary<string, string> environment)
        {
            Program.UseAccount(environment, Account);
            // The tools in assistant-skills that cannot work where the program shuts its commands in have us run them. See
            // AssistantToolJobs.
            if (Program.ShutsCommandsIn)
                environment["BLOOM_ASSISTANT_BLOOM"] = BloomServer.ServerUrl;
        }

        /// <summary>
        /// For a program that needs some conversation before the first message. None of that may reach a model, because
        /// the person has not asked for anything yet, and pays for it.
        /// </summary>
        protected virtual void OnStarted(string collectionFolder, string workFolder) { }

        /// <summary>Send what the person said, with the pictures that they pasted.</summary>
        public abstract void Send(string text, IReadOnlyList<string> imagePaths);

        /// <summary>
        /// Use this model, thinking this much, from the next message on. The conversation continues.
        /// </summary>
        public virtual void Use(string model, string thinking)
        {
            Model = model;
            Thinking = thinking;
        }

        // For somebody who has not chosen how much the model thinks. A program's own default can be "low", with which
        // it does worse on books.
        protected const string kUsualThinking = "medium";

        /// <summary>
        /// Use the model that the person chose, or if there is no such model, the usual one, or if that is not
        /// good enough, the first that is. Tells the listener which models there are. If none is good enough, tells the
        /// listener that, and returns false: then the program must not get any message.
        /// </summary>
        /// <param name="offered">all that the account offers, the strongest first</param>
        /// <param name="usualModel">the id of the one that the program uses by itself</param>
        protected bool UseGoodModel(List<AiModel> offered, string usualModel)
        {
            var good = offered.Where(m => !Program.IsWeak(m.id)).ToList();
            if (!good.Any())
            {
                Listener.OnNoGoodModel(this);
                return false;
            }
            var model =
                good.FirstOrDefault(m => m.id == Model)
                ?? good.FirstOrDefault(m => m.id == usualModel)
                ?? good[0];
            var levels = model.thinkingLevels;
            Use(
                model.id,
                new[] { Thinking, kUsualThinking }.FirstOrDefault(levels.Contains)
                    ?? levels.FirstOrDefault()
            );
            Listener.OnModels(this, good);
            return true;
        }

        /// <summary>
        /// The program refused something that it needs for a conversation. There will be none, so nothing that the person
        /// says could reach the AI, and they have to start it again.
        /// </summary>
        /// <param name="category">see IAiAssistantListener.OnTurnEnded</param>
        protected void EndBecauseItCannotStart(string problem, string category = null)
        {
            Dispose();
            Listener.OnExited(this, problem, category);
        }

        /// <summary>The program says that nobody is signed in to it, so a message would only fail.</summary>
        protected void EndBecauseNobodyIsSignedIn() =>
            EndBecauseItCannotStart(
                $"You are not signed in to {Program.Name}. You can sign in from the settings.",
                "not-signed-in"
            );

        /// <summary>Stop working on the last message, but keep the conversation.</summary>
        public abstract void Interrupt();

        /// <summary>
        /// Ask how much of the person's plan is used, which costs nothing. OnUsage gets the answer, if there is one. Call it
        /// only when the program is ready, and not while it works on a message.
        /// </summary>
        /// <param name="question">A number for OnUsage, which tells what the answer is for. With 0, the answer can be some
        /// minutes old.</param>
        public abstract void AskForUsage(int question = 0);

        /// <summary>Answer what OnPermissionNeeded asked.</summary>
        public abstract void AnswerPermission(string permissionId, bool allow);

        /// <summary>
        /// Tell the listener that the AI begins to use a tool. Does nothing if we can say nothing about it: if everything
        /// but stepId is null.
        /// </summary>
        /// <param name="stepId">see IAiAssistantListener.OnStep</param>
        /// <param name="openedFile">the file that the AI opens, or null</param>
        /// <param name="command">the command that the AI runs, or null</param>
        /// <param name="skill">the name of the skill that the AI reads, or null</param>
        /// <param name="label">what the AI itself says about it, or what to say about any other tool, or null</param>
        /// <param name="input">what any other tool gets, such as the address of a web page, or null</param>
        protected void TellToolUse(
            string stepId,
            string openedFile,
            string command,
            string skill = null,
            string label = null,
            string input = null
        )
        {
            var subjects = AiActivity.GetSubjects(openedFile, command, skill);
            if (label == null)
            {
                if (subjects.Any())
                    label = $"Read about {subjects[0]}";
                else if (command != null)
                    label = "Run a command";
                else if (openedFile != null)
                    label =
                        (AiActivity.IsPicture(openedFile) ? "Look at " : "Read ")
                        + Path.GetFileName(openedFile);
                else
                    return;
            }
            Listener.OnStep(
                this,
                stepId,
                new AiStep
                {
                    label = label,
                    command = command ?? openedFile ?? input,
                    skills = subjects,
                    pictureProgram = command == null ? null : AiPictureProgram.Find(command),
                }
            );
            var words = AiActivity.Describe(openedFile, command, skill);
            if (words != null)
                Listener.OnActivity(this, words);
        }

        /// <summary>Handle one line that the program wrote.</summary>
        protected abstract void HandleOutput(JObject line);

        /// <summary>
        /// Send the program one line, unless we have been disposed. Does nothing if the program has ended, which the
        /// listener hears from ReadOutput.
        /// </summary>
        protected virtual void Write(JObject message)
        {
            if (_disposed)
                return;
            try
            {
                lock (_writeLock)
                {
                    _process.StandardInput.WriteLine(message.ToString(Formatting.None));
                    _process.StandardInput.Flush();
                }
            }
            catch (IOException e)
            {
                Logger.WriteError("AI chat could not write to the AI program", e);
            }
        }

        /// <summary>Handle what the program writes, until it stops.</summary>
        private async Task ReadOutput(Process process)
        {
            string line;
            while ((line = await process.StandardOutput.ReadLineAsync()) != null)
            {
                if (_disposed || process != _process)
                    return;
                // Some programs also print plain messages.
                if (!line.StartsWith('{'))
                    continue;
                try
                {
                    HandleOutput(JObject.Parse(line));
                }
                catch (Exception e)
                {
                    // One line that we could not make sense of must not end the conversation.
                    Logger.WriteEvent(DescribeFailure(line, e));
                }
            }
            if (_disposed || process != _process)
                return;
            await process.WaitForExitAsync();
            string errors;
            lock (_errorOutput)
                errors = _errorOutput.ToString().Trim();
            Logger.WriteEvent(
                "AI chat: the AI program stopped. {0}",
                PersonalDetails.Remove(errors)
            );
            Listener.OnExited(this, errors);
        }

        /// <summary>
        /// Say for the log which line we could not handle, and where that went wrong. The line can hold what
        /// the person or the AI said, and so can the message of the exception, so neither is in it.
        /// </summary>
        internal static string DescribeFailure(string line, Exception e)
        {
            var match = Regex.Match(line, @"""(type|method)"":\s*""([\w/]+)""");
            var kind = match.Success ? match.Groups[2].Value : "unknown kind";
            return $"AI chat could not handle a line: {kind}, {line.Length} characters: {e.GetType()}\n{e.StackTrace}";
        }

        /// <summary>Stop the program, or keep it from starting. Nothing can be sent to it any more.</summary>
        public void Dispose()
        {
            lock (_startLock)
            {
                if (_disposed)
                    return;
                _disposed = true;
            }
            if (_process != null)
                ProcessExtra.KillIfRunning(_process);
        }
    }
}
