using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Properties;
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
        /// Whether it offers a model that is good enough for working on books (see WeakModels). Null as long as we have
        /// not asked. See AiProgram.OffersGoodModel.
        /// </summary>
        public bool? offersGoodModel;

        /// <summary>See AiAssistantInfo.asksBeforeEachStep.</summary>
        [JsonIgnore]
        public bool AsksBeforeEachStep;
    }

    /// <summary>What we found out about an AI program that the chat can use.</summary>
    public class AiAssistantInfo
    {
        /// <summary>See AiProgram.Id.</summary>
        public string id;
        public bool installed;

        /// <summary>Those that somebody is signed in to. No two are the same account.</summary>
        public List<AiAccount> accounts = new List<AiAccount>();

        /// <summary>
        /// Whether the program cannot judge on this version of Windows which steps are safe, so that it asks
        /// the person before each.
        /// </summary>
        public bool asksBeforeEachStep;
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
        };

        /// <summary>The program with this id.</summary>
        public static AiProgram Get(string id) => All.Single(p => p.Id == id);

        /// <summary>"claude", "codex" or "gemini".</summary>
        public abstract string Id { get; }

        /// <summary>What the sidebar calls it.</summary>
        public abstract string Name { get; }

        /// <summary>Who makes it, as the person knows them.</summary>
        public abstract string Maker { get; }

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
        /// Ask the program who is signed in. Returns null if nobody is.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        protected abstract Task<AiAccount> AskForAccount(string exePath, string folder);

        /// <summary>
        /// Ask the program for the ids of the models that an account offers. For a program that answers that together
        /// with AskForAccount, or for which it is no question, this is not called.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        protected virtual Task<List<string>> AskForModels(string exePath, string folder) =>
            throw new NotSupportedException();

        /// <summary>
        /// Find out whether an account offers a model that is good enough for working on books. This runs the program,
        /// which takes a second or two.
        /// </summary>
        /// <param name="folder">see AiAccount.id</param>
        public bool OffersGoodModel(string folder)
        {
            // It comes from the sidebar, and we run a program with it.
            if (!GetAccountFolders().Contains(folder))
                throw new ArgumentException("not an account that we know");
            try
            {
                return WeakModels.HasGoodOne(
                    Id,
                    AskForModels(FindExe(), folder).GetAwaiter().GetResult()
                );
            }
            catch (Exception e)
            {
                // Such as no internet. When the person starts a chat, we look at the models again.
                Logger.WriteEvent("AI chat could not ask {0} for its models: {1}", Id, e.GetType());
                return true;
            }
        }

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

        /// <summary>The path of the program, or null if it is not on this computer.</summary>
        public string FindExe() =>
            GetPlaces()
                .Append(Path.Combine(LocalAppData, "Microsoft", "WinGet", "Links", ExeName))
                .Concat(GetPlacesOnPath(ExeName))
                .FirstOrDefault(RobustFile.Exists);

        /// <summary>
        /// Look for the program and its accounts. This runs the program, which takes a second or two.
        /// </summary>
        public virtual AiAssistantInfo Describe()
        {
            var exePath = FindExe();
            var info = new AiAssistantInfo { id = Id, installed = exePath != null };
            if (exePath == null)
                return info;
            var accounts = GetAccountFolders()
                .AsParallel()
                .AsOrdered()
                .Select(folder => AskForAccountOrLog(exePath, folder))
                .ToList();
            info.accounts = LeaveOutRepeated(accounts.Where(a => a != null), ChosenAccount);
            return info;
        }

        private AiAccount AskForAccountOrLog(string exePath, string folder)
        {
            try
            {
                return AskForAccount(exePath, folder).GetAwaiter().GetResult();
            }
            catch (Exception e)
            {
                // Without its message, which can quote what the program said about the account.
                Logger.WriteEvent(
                    "AI chat could not ask {0} for its account: {1}",
                    Id,
                    e.GetType()
                );
                return null;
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
        /// itself. See AiAccount.id.
        /// </summary>
        public string ChosenAccount
        {
            get
            {
                var saved = SavedAccount;
                var folders = GetAccountFolders();
                return folders.Contains(saved) ? saved : folders[0];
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

        /// <summary>How long a program gets to tell us something about itself.</summary>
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
            var start = new ProcessStartInfo
            {
                FileName = exePath,
                Arguments = arguments,
                CreateNoWindow = true,
                RedirectStandardInput = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            UseAccount(start.Environment, folder);
            using var process = Process.Start(start);
            try
            {
                // Both must be read, or the program could wait for room to write.
                var output = process.StandardOutput.ReadToEndAsync();
                process.BeginErrorReadLine();
                await process.WaitForExitAsync(cancel);
                return (process.ExitCode, await output);
            }
            finally
            {
                KillIfRunning(process);
            }
        }

        /// <summary>Stop a program and those that it started, unless it has ended by itself.</summary>
        internal static void KillIfRunning(Process process)
        {
            try
            {
                if (!process.HasExited)
                    process.Kill(entireProcessTree: true);
            }
            catch (InvalidOperationException)
            {
                // It ended by itself in the meantime.
            }
        }
    }
}
