using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>Anthropic's Claude Code. See https://code.claude.com/docs/en/setup.</summary>
    public class ClaudeProgram : AiProgram
    {
        private const string kFolderVariable = "CLAUDE_CONFIG_DIR";

        // The addresses that Anthropic's own installer uses: https://claude.ai/install.ps1
        private const string kReleases = "https://downloads.claude.ai/claude-code-releases";

        private static string UsualFolder => Path.Combine(UserProfile, ".claude");

        /// <inheritdoc />
        public override string Id => "claude";

        /// <inheritdoc />
        public override string Name => "Claude Code";

        /// <inheritdoc />
        public override string Maker => "Anthropic";

        /// <inheritdoc />
        public override string AnalyticsName => "claude";

        /// <inheritdoc />
        public override bool ShutsCommandsIn => false;

        // This rests on trials with Haiku 5.5 in December 2026. It got 5 of 9 requests for speech bubbles right, where Sonnet
        // got all of its own right. It also said that it had done things that it had not done, and spoiled the record that
        // Undo needs. Try it again when there is a later version.
        private static readonly Regex kWeakModels = MakeWeakModels("haiku");

        /// <inheritdoc />
        protected override Regex WeakModels => kWeakModels;

        /// <inheritdoc />
        protected override string ExeName => "claude.exe";

        /// <inheritdoc />
        protected override IEnumerable<string> GetPlaces() =>
            new[]
            {
                Path.Combine(UserProfile, ".local", "bin", ExeName),
                Path.Combine(NpmPackages, "@anthropic-ai", "claude-code", "bin", ExeName),
            };

        /// <inheritdoc />
        public override AiAssistant CreateAssistant(IAiAssistantListener listener) =>
            new ClaudeAssistant(this, listener);

        /// <inheritdoc />
        public override IReadOnlyList<string> GetAccountFolders() =>
            GetAccountFolders(kFolderVariable, UsualFolder);

        /// <inheritdoc />
        public override bool HasConversation(string folder, string sessionId) =>
            AiTranscript.FindClaudeSessionFile(sessionId, folder) != null;

        /// <inheritdoc />
        public override void UseAccount(IDictionary<string, string> environment, string folder) =>
            SetAccountFolder(environment, kFolderVariable, UsualFolder, folder);

        /// <inheritdoc />
        protected override async Task<AiAccount> AskForAccount(
            string exePath,
            string folder,
            CancellationToken cancel
        )
        {
            var (exitCode, output) = await Run(exePath, "auth status", folder, cancel);
            return exitCode == 0 ? ReadStatus(output, folder) : null;
        }

        /// <summary>Read what "claude auth status" prints for somebody who is signed in.</summary>
        internal static AiAccount ReadStatus(string output, string folder)
        {
            var status = output.TrimStart().StartsWith('{') ? JObject.Parse(output) : null;
            return new AiAccount
            {
                id = folder,
                email = (string)status?["email"],
                // Every plan that has Claude Code has good models.
                plan = (string)status?["subscriptionType"],
            };
        }

        /// <inheritdoc />
        public override async Task<bool> SignIn(
            string exePath,
            string folder,
            Action<string> openInBrowser,
            CancellationToken cancel
        ) =>
            // It opens the browser itself.
            (await Run(exePath, "auth login", folder, cancel)).exitCode == 0;

        /// <inheritdoc />
        public override async Task Install(AiInstaller installer, CancellationToken cancel)
        {
            var version = (await installer.GetText(kReleases + "/latest", cancel)).Trim();
            // Where Anthropic does not offer Claude, this is a web page that says so.
            if (!Regex.IsMatch(version, @"^\d+\.\d+\.\d+[\w.-]*$"))
                throw new AiInstallException(
                    $"{Maker} does not seem to offer Claude Code where you are."
                );
            var release = $"{kReleases}/{version}";
            var platform = IsArm64 ? "win32-arm64" : "win32-x64";
            var manifest = JObject.Parse(
                await installer.GetText(release + "/manifest.json", cancel)
            );
            var path = await installer.DownloadAndCheck(
                $"{release}/{platform}/claude.exe",
                $"claude-{version}.exe",
                "Anthropic, PBC",
                cancel,
                SHA256.HashData,
                (string)manifest["platforms"][platform]["checksum"]
            );
            await installer.Run(path, new[] { "install", "latest" }, null, cancel);
        }
    }
}
