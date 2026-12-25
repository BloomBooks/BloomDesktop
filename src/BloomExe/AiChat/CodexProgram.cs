using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// OpenAI's Codex, which the person knows as ChatGPT/Codex. See https://learn.chatgpt.com/docs/codex/cli,
    /// and https://learn.chatgpt.com/docs/app-server for the messages.
    /// </summary>
    public class CodexProgram : AiProgram
    {
        protected const string kFolderVariable = "CODEX_HOME";
        private const string kInstaller = "https://chatgpt.com/codex/install.ps1";

        // What the installer downloads is about this large. It does not tell us.
        private const long kUsualSizeOfDownload = 210_000_000;

        private static string UsualFolder => Path.Combine(UserProfile, ".codex");

        /// <inheritdoc />
        public override string Id => "codex";

        /// <inheritdoc />
        public override string Name => "ChatGPT/Codex";

        /// <inheritdoc />
        public override string Maker => "OpenAI";

        /// <inheritdoc />
        public override string AnalyticsName => "chatgpt";

        /// <inheritdoc />
        public override bool ShutsCommandsIn => true;

        // The small models of OpenAI. In December 2026 we had Codex do six requests about books, such as Bloom's
        // users make. GPT-6.3-Astra did all of them, and GPT-6.2-Sol and GPT-6-Sol nearly all. GPT-6.1-Terra did
        // half. GPT-6-Luna and GPT-5.6-Luna failed many, and GPT-5.6-Luna said that it was done when it was not.
        private static readonly Regex kWeakModels = MakeWeakModels("luna|terra");

        /// <inheritdoc />
        protected override Regex WeakModels => kWeakModels;

        /// <inheritdoc />
        protected override string ExeName => "codex.exe";

        /// <inheritdoc />
        protected override IEnumerable<string> GetPlaces()
        {
            var places = new List<string>
            {
                Path.Combine(LocalAppData, "Programs", "OpenAI", "Codex", "bin", ExeName),
            };
            // npm's package has a folder for each kind of processor.
            var npmPackage = Path.Combine(NpmPackages, "@openai", "codex");
            if (Directory.Exists(npmPackage))
                places.AddRange(
                    Directory.EnumerateFiles(npmPackage, ExeName, SearchOption.AllDirectories)
                );
            return places;
        }

        /// <inheritdoc />
        public override AiAssistant CreateAssistant(IAiAssistantListener listener) =>
            new CodexAssistant(this, listener);

        /// <inheritdoc />
        public override IReadOnlyList<string> GetAccountFolders() =>
            GetAccountFolders(kFolderVariable, UsualFolder);

        /// <inheritdoc />
        public override void UseAccount(IDictionary<string, string> environment, string folder) =>
            SetAccountFolder(environment, kFolderVariable, UsualFolder, folder);

        private async Task<JsonRpcProgram> Connect(
            string exePath,
            string folder,
            CancellationToken cancel
        )
        {
            var codex = await JsonRpcProgram.Connect(
                exePath,
                new[] { "app-server" },
                environment => UseAccount(environment, folder),
                CodexAssistant.IntroduceBloom(),
                cancel
            );
            codex.Notify("initialized");
            return codex;
        }

        /// <inheritdoc />
        protected override async Task<AiAccount> AskForAccount(
            string exePath,
            string folder,
            CancellationToken cancel
        )
        {
            // Codex refuses to start if this names a folder that is not there.
            if (!Directory.Exists(folder))
                return null;
            using var codex = await Connect(exePath, folder, cancel);
            var account = ReadAccount(
                await codex.Request("account/read", new JObject(), cancel),
                folder
            );
            if (account != null)
            {
                // Without the internet, this can go unanswered.
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel);
                timeout.CancelAfter(TimeToAnswer);
                account.offersGoodModel = await OffersGoodModel(codex, timeout.Token);
            }
            return account;
        }

        private async Task<bool> OffersGoodModel(JsonRpcProgram codex, CancellationToken cancel)
        {
            try
            {
                var result = await codex.Request("model/list", new JObject(), cancel);
                return HasGoodModel(result["data"].Select(m => (string)m["id"]).ToList());
            }
            catch (Exception e)
            {
                // Such as no internet. The person still has the account.
                Logger.WriteEvent("AI chat could not ask Codex for its models: {0}", e.GetType());
                return true;
            }
        }

        /// <summary>Read the result of account/read.</summary>
        internal static AiAccount ReadAccount(JObject result, string folder)
        {
            var account = result["account"] as JObject;
            // Somebody can have set Codex up to use a service that needs no sign-in with OpenAI.
            if (account == null && (bool?)result["requiresOpenaiAuth"] != false)
                return null;
            return new AiAccount
            {
                id = folder,
                email = (string)account?["email"],
                plan = (string)account?["planType"],
            };
        }

        /// <inheritdoc />
        public override async Task<bool> SignIn(
            string exePath,
            string folder,
            Action<string> openInBrowser,
            CancellationToken cancel
        )
        {
            // Codex makes its usual folder by itself, but refuses to start if the variable names one that is not there.
            Directory.CreateDirectory(folder);
            using var codex = await Connect(exePath, folder, cancel);
            var completed = codex.WaitFor("account/login/completed", cancel);
            var login = await codex.Request(
                "account/login/start",
                new JObject
                {
                    ["type"] = "chatgpt",
                    // So that the person's browser says "ChatGPT" when they are done.
                    ["useHostedLoginSuccessPage"] = true,
                    ["appBrand"] = "chatgpt",
                },
                cancel
            );
            openInBrowser((string)login["authUrl"]);
            return (bool)(await completed)["success"];
        }

        /// <inheritdoc />
        public override async Task Install(AiInstaller installer, CancellationToken cancel)
        {
            // The files of Codex have a layout that only OpenAI's own script knows. It checks the hash of what it
            // downloads, and we check that the script is OpenAI's.
            var script = await installer.DownloadAndCheck(
                kInstaller,
                "install-codex.ps1",
                "OpenAI OpCo, LLC",
                cancel
            );
            using var stopWatching = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            var watching = installer.WatchSize(kUsualSizeOfDownload, stopWatching.Token);
            try
            {
                await installer.Run(
                    Path.Combine(
                        Environment.SystemDirectory,
                        "WindowsPowerShell",
                        "v1.0",
                        "powershell.exe"
                    ),
                    new[]
                    {
                        "-NoProfile",
                        "-NonInteractive",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-File",
                        script,
                    },
                    new Dictionary<string, string>
                    {
                        ["CODEX_NON_INTERACTIVE"] = "1",
                        // Where it downloads to, so that we can see how far it is, and clean up.
                        ["TEMP"] = installer.Folder,
                        ["TMP"] = installer.Folder,
                    },
                    cancel
                );
            }
            finally
            {
                stopWatching.Cancel();
                await watching;
            }
        }
    }
}
