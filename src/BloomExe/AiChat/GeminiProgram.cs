using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Google's Antigravity CLI, "agy", which the person knows as Gemini. See
    /// https://antigravity.google/docs/cli/acp. It keeps its account in Windows' Credential Manager, so there is only one
    /// for each user of Windows.
    /// </summary>
    public class GeminiProgram : AiProgram
    {
        // What Google's own installer uses: https://antigravity.google/cli/install.ps1
        private const string kReleases =
            "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests";

        // The first Windows on which it can shut its commands in, which it needs to judge them by itself. See
        // https://antigravity.google/docs/sandbox.
        private const int kFirstWindowsWithSandbox = 26100;

        // What it answers when nobody is signed in.
        private const int kAuthenticationRequired = -32000;

        /// <inheritdoc />
        public override string Id => "gemini";

        /// <inheritdoc />
        public override string Name => "Gemini";

        /// <inheritdoc />
        public override string Maker => "Google";

        /// <inheritdoc />
        protected override string ExeName => "agy.exe";

        /// <summary>Where Google's installer puts the program. Tests replace it.</summary>
        protected virtual string UsualPlace => Path.Combine(LocalAppData, "agy", "bin", ExeName);

        /// <inheritdoc />
        protected override IEnumerable<string> GetPlaces() => new[] { UsualPlace };

        /// <inheritdoc />
        public override AiAssistant CreateAssistant(IAiAssistantListener listener) =>
            new GeminiAssistant(listener);

        /// <summary>
        /// The arguments that start it as a server for a conversation. It gets a folder of ours for its
        /// settings, so that it works without the instructions, hooks and connections that the person set up for other
        /// work, and with the permissions that Bloom's guide needs.
        /// </summary>
        internal static string[] GetArguments()
        {
            WriteSettings(
                Folder,
                new[]
                {
                    // The guide's tools talk to this Bloom.
                    "read_url(localhost)",
                    // Copies of the collection, and the folders of the conversations.
                    $"write_file({SnapshotTool.StoresFolder})",
                    $"write_file({AiChatApi.WorkFolders})",
                    $"read_file({Path.GetDirectoryName(ConnectMyAi.GuidePath)})",
                }.Concat(
                    ConnectMyAi.NodePath == null
                        ? Array.Empty<string>()
                        : new[] { $"read_file({Path.GetDirectoryName(ConnectMyAi.NodePath)})" }
                )
            );
            return new[] { "acp", "--gemini-dir", Folder };
        }

        private static string Folder =>
            Path.Combine(ProjectContext.AppDataPath, "Gemini for the AI Helper");

        /// <summary>
        /// Delete the conversations that Gemini has kept for longer than this, with their pictures. (Claude Code
        /// does that with its own.)
        /// </summary>
        public static void DeleteOldConversations(TimeSpan age) =>
            DeleteOldConversations(Folder, age);

        /// <summary>
        /// The conversation with the id X has conversations/X.db (and X.db-wal, X.db-shm), brain/X and
        /// annotations/X.pbtxt. Everything else in the folder stays.
        /// "agy conversations clean" cannot do this, because it only knows agy's usual folder.
        /// </summary>
        internal static void DeleteOldConversations(string folder, TimeSpan age)
        {
            var places = new[] { "conversations", "brain", "annotations" }
                .Select(name => Path.Combine(folder, "antigravity-cli", name))
                .Where(Directory.Exists);
            var conversations = places
                .SelectMany(Directory.EnumerateFileSystemEntries)
                .Where(path => Guid.TryParseExact(GetConversationId(path), "D", out _))
                .GroupBy(GetConversationId)
                .Where(paths =>
                    paths.All(path => DateTime.UtcNow - Directory.GetLastWriteTimeUtc(path) > age)
                )
                .ToList();
            foreach (var paths in conversations)
            {
                try
                {
                    // In the order of the places, so that the rest stays if the database is still in use.
                    foreach (var path in paths)
                    {
                        if (Directory.Exists(path))
                            RobustIO.DeleteDirectoryAndContents(path);
                        else
                            RobustFile.Delete(path);
                    }
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not delete an old conversation of Gemini", e);
                }
            }
        }

        private static string GetConversationId(string path) =>
            Path.GetFileName(path).Split('.')[0];

        private static void WriteSettings(string folder, IEnumerable<string> allowed)
        {
            var path = Path.Combine(folder, "antigravity-cli", "settings.json");
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            var settings = new JObject
            {
                ["permissions"] = new JObject { ["allow"] = new JArray(allowed) },
            }.ToString();
            // Another conversation can be reading it.
            if (!RobustFile.Exists(path) || RobustFile.ReadAllText(path) != settings)
                RobustFile.WriteAllText(path, settings);
        }

        private static async Task<JsonRpcProgram> Connect(string exePath, CancellationToken cancel)
        {
            var agy = new JsonRpcProgram(exePath, GetArguments());
            try
            {
                await agy.Request("initialize", GeminiAssistant.IntroduceBloom(), cancel);
                return agy;
            }
            catch
            {
                agy.Dispose();
                throw;
            }
        }

        /// <inheritdoc />
        public override AiAssistantInfo Describe()
        {
            var info = base.Describe();
            info.asksBeforeEachStep = info.accounts.Any()
                ? info.accounts[0].AsksBeforeEachStep
                : Environment.OSVersion.Version.Build < kFirstWindowsWithSandbox;
            return info;
        }

        /// <inheritdoc />
        protected override async Task<AiAccount> AskForAccount(string exePath, string folder)
        {
            using var timeout = new CancellationTokenSource(TimeToAnswer);
            var status = Run(exePath, "login --status", folder, timeout.Token);
            using var agy = await Connect(exePath, timeout.Token);
            JObject session;
            try
            {
                // This costs nothing as long as we say nothing.
                session = await agy.Request(
                    "session/new",
                    GeminiAssistant.DescribeSession(ProjectContext.AppDataPath),
                    timeout.Token
                );
            }
            catch (JsonRpcException e) when (e.Code == kAuthenticationRequired)
            {
                return null;
            }
            return ReadAccount((await status).output, session);
        }

        /// <param name="status">what "agy login --status" prints</param>
        /// <param name="session">the result of session/new</param>
        internal static AiAccount ReadAccount(string status, JObject session)
        {
            var email = Regex.Match(status, @"[^\s()<>]+@[^\s()<>]+");
            return new AiAccount
            {
                id = "",
                email = email.Success ? email.Value : null,
                plan = GeminiAssistant.GetPlan(session),
                offersGoodModel = WeakModels.HasGoodOne(
                    "gemini",
                    session
                        .SelectTokens("models.availableModels[*].modelId")
                        .Select(id => (string)id)
                        .ToList()
                ),
                AsksBeforeEachStep = !GeminiAssistant.CanJudgeSteps(session),
            };
        }

        /// <summary>
        /// Ask how much of the person's plan is used. See GeminiAssistant.ReadUsage for the answer.
        /// </summary>
        internal async Task<JObject> AskForUsage()
        {
            using var timeout = new CancellationTokenSource(TimeToAnswer);
            var (_, output) = await Run(FindExe(), "usage --json", "", timeout.Token);
            return JObject.Parse(output);
        }

        /// <inheritdoc />
        public override async Task<bool> SignIn(
            string exePath,
            string folder,
            Action<string> openInBrowser,
            CancellationToken cancel
        )
        {
            using var agy = await Connect(exePath, cancel);
            // It opens the browser itself, and replies when the person is done.
            await agy.Request(
                "authenticate",
                new JObject { ["methodId"] = "oauth-personal" },
                cancel
            );
            return true;
        }

        /// <inheritdoc />
        public override async Task Install(AiInstaller installer, CancellationToken cancel)
        {
            var platform = IsArm64 ? "windows_arm64" : "windows_amd64";
            var release = JObject.Parse(
                await installer.GetText($"{kReleases}/{platform}.json", cancel)
            );
            var path = await installer.Download(
                (string)release["url"],
                $"agy-{Regex.Replace((string)release["version"], @"[^\w.-]", "")}.exe",
                cancel
            );
            installer.CheckHash(path, HashAlgorithmName.SHA512, (string)release["sha512"]);
            installer.CheckSigner(path, "Google LLC");
            cancel.ThrowIfCancellationRequested();
            // Google's script also puts it there itself, and then has it set up the rest.
            Directory.CreateDirectory(Path.GetDirectoryName(UsualPlace));
            RobustFile.Copy(path, UsualPlace);
            try
            {
                await installer.Run(UsualPlace, new[] { "install" }, null, cancel);
            }
            catch (ApplicationException)
            {
                // That is only about using it in a command window. Google's script ignores it too.
            }
        }
    }
}
