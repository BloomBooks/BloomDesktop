using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Properties;
using Bloom.ToPalaso;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>An account that somebody is signed in to in an AI program.</summary>
    public class AiAccount
    {
        /// <summary>
        /// The folder in which the program keeps the account, which is how we tell the program to use it.
        /// Empty for a program that has only one place for it.
        /// </summary>
        public string id;

        /// <summary>
        /// Null if the program does not say, such as for a key. Only for the sidebar's settings: it must not get into
        /// analytics, the log or a transcript.
        /// </summary>
        public string email;

        /// <summary>The person's plan, in the words of the program, or null.</summary>
        public string plan;

        /// <summary>
        /// Whether it offers a model that is good enough for working on books (see AiProgram.IsWeak). Also true if we do
        /// not know, so that the person can try. When they start a chat, we look at the models again.
        /// </summary>
        public bool offersGoodModel = true;

        /// <summary>What is left of the person's money, if this is a key for OpenRouter. Otherwise null.</summary>
        public OpenRouterCredit credit;

        /// <summary>See AiAssistantInfo.asksBeforeEachStep.</summary>
        [JsonIgnore]
        public bool AsksBeforeEachStep;
    }

    /// <summary>What we found out about an AI program that the chat can use.</summary>
    public class AiAssistantInfo
    {
        /// <summary>See AiProgram.Id.</summary>
        public string id;

        /// <summary>See AiProgram.Name.</summary>
        public string name;
        public bool installed;

        /// <summary>Those that somebody is signed in to. No two are the same account.</summary>
        public List<AiAccount> accounts = new List<AiAccount>();

        /// <summary>
        /// Whether the program cannot judge on this version of Windows which steps are safe, so that it asks
        /// the person before each.
        /// </summary>
        public bool asksBeforeEachStep;

        /// <summary>
        /// How far Bloom is with something that the person started on the card of this program, or null.
        /// </summary>
        public AiSetupState setup;

        /// <summary>
        /// Why we do not know who is signed in: "checking" if the program has not told us yet, or "didNotAnswer" if it did
        /// not within TimeToDescribe. Then there are no accounts here. Null if we know, or know of one account at least.
        /// </summary>
        public string whyUnknown;
    }

    /// <summary>
    /// An AI program that the chat can use: where it is on this computer, which accounts it has, and how to
    /// install it and sign in to it. What it does in a conversation is in its AiAssistant.
    /// </summary>
    public abstract class AiProgram
    {
        /// <summary>All of them, in the order in which the sidebar lists them.</summary>
        public static readonly IReadOnlyList<AiProgram> All = new AiProgram[]
        {
            new ClaudeProgram(),
            new CodexProgram(),
            new GeminiProgram(),
            new OpenRouterProgram(),
        };

        /// <summary>The program with this id.</summary>
        public static AiProgram Get(string id) => All.Single(p => p.Id == id);

        /// <summary>"claude", "codex", "gemini" or "openrouter".</summary>
        public abstract string Id { get; }

        /// <summary>
        /// The id of the AI whose program does the work. Another one has no program of its own, so to install either is to
        /// install both.
        /// </summary>
        public virtual string ProgramId => Id;

        internal string[] IdsOfAisWithSameProgram =>
            All.Where(p => p.ProgramId == ProgramId).Select(p => p.Id).ToArray();

        /// <summary>What the sidebar calls it.</summary>
        public abstract string Name { get; }

        /// <summary>Who makes it, as the person knows them.</summary>
        public abstract string Maker { get; }

        /// <summary>
        /// What analytics calls it. The events that we have already use these names, so they must not change.
        /// </summary>
        public abstract string AnalyticsName { get; }

        /// <summary>
        /// Whether the program shuts the commands of the AI in (a "sandbox"), so that some of the tools in assistant-skills cannot
        /// work there. See AssistantToolJobs.
        /// </summary>
        public abstract bool ShutsCommandsIn { get; }

        /// <summary>
        /// What the id of a model looks like that is not good enough for working on books, or null if we know of none.
        /// Check these again when there are new models.
        /// </summary>
        protected virtual Regex WeakModels => null;

        /// <summary>For WeakModels: matches an id with one of these words, which have | between them.</summary>
        protected static Regex MakeWeakModels(string words) =>
            new Regex($@"\b({words})\b", RegexOptions.IgnoreCase);

        /// <summary>
        /// Whether a model is not good enough for working on books. Bloom does not offer such a model, and never starts
        /// a chat with one. One that we do not know counts as good enough, because the makers add new ones all the time.
        /// </summary>
        public virtual bool IsWeak(string modelId) =>
            modelId != null && WeakModels?.IsMatch(modelId) == true;

        /// <summary>
        /// Whether an account that offers these models can be used. If it does not say what it offers, we do not
        /// keep the person from trying.
        /// </summary>
        public bool HasGoodModel(IReadOnlyCollection<string> modelIds) =>
            !modelIds.Any() || modelIds.Any(id => !IsWeak(id));

        /// <summary>The name of the program's file.</summary>
        protected abstract string ExeName { get; }

        /// <summary>
        /// Where installers put the program. We look for the .exe itself, since a .cmd file, such as npm makes, would
        /// have a command window's rules for arguments.
        /// </summary>
        protected abstract IEnumerable<string> GetPlaces();

        /// <summary>Make the object that has a conversation with the program.</summary>
        public abstract AiAssistant CreateAssistant(IAiAssistantListener listener);

        /// <summary>
        /// Whether the program still has a conversation that it can go on with.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        /// <param name="sessionId">see AiAssistant.SessionId</param>
        public abstract bool HasConversation(string folder, string sessionId);

        /// <summary>
        /// Ask the program who is signed in, and whether that account has a good model. Returns null if nobody is.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        protected abstract Task<AiAccount> AskForAccount(
            string exePath,
            string folder,
            CancellationToken cancel
        );

        /// <summary>
        /// Let the person sign in on the maker's web page. Returns when they have done that, or when the
        /// program says that it did not work, and says which.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        public abstract Task<bool> SignIn(
            string exePath,
            string folder,
            Action<string> openInBrowser,
            CancellationToken cancel
        );

        /// <summary>
        /// Install the program for this person, in the way of its maker's own installer, so that it updates itself
        /// and other apps find it. Throws if that does not work.
        /// </summary>
        public abstract Task Install(AiInstaller installer, CancellationToken cancel);

        /// <summary>
        /// The folders in which the program can have an account, the one that it uses by itself first. Only
        /// those that its maker documents, or that the environment names.
        /// </summary>
        public virtual IReadOnlyList<string> GetAccountFolders() => new[] { "" };

        /// <summary>
        /// Change the environment in which the program is going to run, so that it uses this account.
        /// </summary>
        /// <param name="folder">see AiAccount.id. Null leaves things as they are.</param>
        public virtual void UseAccount(IDictionary<string, string> environment, string folder) { }

        /// <summary>
        /// The environment variable that names a folder with stand-ins for the AI programs. It counts only under --e2e.
        /// </summary>
        internal const string kFolderOfStandInsVariable = "BLOOM_E2E_AI_PROGRAMS";

        /// <summary>
        /// The path of the program, or null if it is not on this computer. In an e2e run that names a folder with stand-ins,
        /// only one of those counts, so that the test cannot start a real AI, which would cost the developer money.
        /// </summary>
        public string FindExe()
        {
            var standIns = Program.RunningE2eTests
                ? Environment.GetEnvironmentVariable(kFolderOfStandInsVariable)
                : null;
            if (standIns == null)
                return FindInstalledExe();
            var standIn = Path.Combine(standIns, ExeName);
            return RobustFile.Exists(standIn) ? standIn : null;
        }

        private string FindInstalledExe() =>
            GetPlaces()
                .Append(Path.Combine(LocalAppData, "Microsoft", "WinGet", "Links", ExeName))
                .Concat(GetPlacesOnPath(ExeName))
                .FirstOrDefault(RobustFile.Exists);

        /// <summary>What we know about the program without running it.</summary>
        public AiAssistantInfo DescribeWithoutAccounts() =>
            new AiAssistantInfo
            {
                id = Id,
                name = Name,
                installed = FindExe() != null,
            };

        /// <summary>
        /// Look for the program and its accounts. This runs the program, which takes a second or two.
        /// </summary>
        public virtual async Task<AiAssistantInfo> Describe()
        {
            var exePath = FindExe();
            var info = DescribeWithoutAccounts();
            if (exePath == null)
                return info;
            var answers = await Task.WhenAll(
                GetAccountFolders()
                    .Select(folder => Task.Run(() => AskForAccountOrLog(exePath, folder)))
            );
            info.accounts = LeaveOutRepeated(
                answers.Select(a => a.account).Where(a => a != null),
                ChosenAccount
            );
            if (!info.accounts.Any() && answers.Any(a => !a.didAnswer))
                info.whyUnknown = "didNotAnswer";
            return info;
        }

        private async Task<(AiAccount account, bool didAnswer)> AskForAccountOrLog(
            string exePath,
            string folder
        )
        {
            try
            {
                using var timeout = new CancellationTokenSource(TimeToDescribe);
                return (await AskForAccount(exePath, folder, timeout.Token), true);
            }
            catch (OperationCanceledException)
            {
                Logger.WriteEvent("AI chat: {0} did not say who is signed in", Id);
                return (null, false);
            }
            catch (Exception e)
            {
                // Without its message, which can quote what the program said about the account.
                Logger.WriteEvent(
                    "AI chat could not ask {0} for its account: {1}",
                    Id,
                    e.GetType()
                );
                return (null, true);
            }
        }

        /// <summary>
        /// Two folders can have the same account, and then the person should see it once. Of those, keep the one in
        /// use, or else the first.
        /// </summary>
        internal static List<AiAccount> LeaveOutRepeated(
            IEnumerable<AiAccount> accounts,
            string folderInUse
        )
        {
            var all = accounts.ToList();
            var keep = all.OrderBy(a => a.id == folderInUse ? 0 : 1)
                .DistinctBy(a => a.email == null ? a.id : $"{a.email.ToLowerInvariant()} {a.plan}")
                .ToHashSet();
            return all.Where(keep.Contains).ToList();
        }

        /// <summary>
        /// The account that the person chose for this program, or if they did not, the one that the program uses by
        /// itself. See AiAccount.id. Null if the folder of the one that they chose is gone: then they must choose again,
        /// because another account can be somebody else's.
        /// </summary>
        public string ChosenAccount
        {
            get
            {
                var saved = SavedAccount;
                var folders = GetAccountFolders();
                return saved == null
                    ? folders[0]
                    : folders.FirstOrDefault(f =>
                        f.Equals(saved, StringComparison.OrdinalIgnoreCase)
                    );
            }
            set
            {
                var choices = GetSavedAccounts();
                choices[Id] = value;
                Settings.Default.AiChatAccounts = choices.ToString(Formatting.None);
                Settings.Default.Save();
            }
        }

        private string SavedAccount => (string)GetSavedAccounts()[Id];

        /// <summary>The folder of the account that the person chose for each AI, by its id.</summary>
        private static JObject GetSavedAccounts()
        {
            var saved = Settings.Default.AiChatAccounts;
            return string.IsNullOrEmpty(saved) ? new JObject() : JObject.Parse(saved);
        }

        /// <summary>
        /// GetAccountFolders for a program that has its account in a folder that an environment variable can
        /// name.
        /// </summary>
        /// <param name="usualFolder">where the account is without that variable</param>
        protected IReadOnlyList<string> GetAccountFolders(string variable, string usualFolder) =>
            ListAccountFolders(
                Environment.GetEnvironmentVariable(variable),
                usualFolder,
                SavedAccount
            );

        /// <param name="fromEnvironment">can be null</param>
        /// <param name="saved">What the person chose, or null. The environment may have named it only on
        /// that day, as when another program started Bloom.</param>
        internal static IReadOnlyList<string> ListAccountFolders(
            string fromEnvironment,
            string usualFolder,
            string saved
        ) =>
            new[] { fromEnvironment, usualFolder, Directory.Exists(saved) ? saved : null }
                .Where(f => !string.IsNullOrWhiteSpace(f))
                .Select(Path.TrimEndingDirectorySeparator)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

        /// <summary>UseAccount for a program that has its account in a folder that a variable can name.</summary>
        internal static void SetAccountFolder(
            IDictionary<string, string> environment,
            string variable,
            string usualFolder,
            string folder
        )
        {
            if (string.IsNullOrEmpty(folder))
                return;
            // Claude Code has one of its files in another place when the variable is there, even if it names the usual folder.
            if (folder.Equals(usualFolder, StringComparison.OrdinalIgnoreCase))
                environment.Remove(variable);
            else
                environment[variable] = folder;
        }

        private static IEnumerable<string> GetPlacesOnPath(string fileName) =>
            (Environment.GetEnvironmentVariable("PATH") ?? "")
                .Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries)
                // Windows can have a Claude.exe there that is the desktop app.
                .Where(folder => !folder.Contains("WindowsApps"))
                .Select(folder => Path.Combine(folder.Trim('"'), fileName));

        protected static string UserProfile =>
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        protected static string LocalAppData =>
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        protected static string NpmPackages =>
            Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "npm",
                "node_modules"
            );

        protected static bool IsArm64 => RuntimeInformation.OSArchitecture == Architecture.Arm64;

        /// <summary>
        /// How long a program gets to tell us who is signed in to it. The first start after Windows has started, or after
        /// the program has updated itself, can take much longer than a later one. Tests replace it.
        /// </summary>
        internal TimeSpan TimeToDescribe = TimeSpan.FromMinutes(2);

        /// <summary>How long a program gets to tell us something else about itself.</summary>
        protected static readonly TimeSpan TimeToAnswer = TimeSpan.FromSeconds(15);

        /// <summary>
        /// Run the program without a window, with the account in <paramref name="folder"/>, and return its exit code and
        /// what it printed.
        /// </summary>
        protected async Task<(int exitCode, string output)> Run(
            string exePath,
            string arguments,
            string folder,
            CancellationToken cancel
        )
        {
            var start = ProcessExtra.GetHiddenStartInfo(exePath);
            start.Arguments = arguments;
            start.RedirectStandardInput = true;
            UseAccount(start.Environment, folder);
            var (exitCode, output, _) = await ProcessExtra.RunHidden(start, cancel);
            return (exitCode, output);
        }
    }
}
