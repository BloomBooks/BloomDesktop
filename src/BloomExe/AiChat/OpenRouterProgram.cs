using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Utils;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// OpenRouter, which offers the models of many makers to a person who pays by use. It has no program of its own, so
    /// we run OpenAI's Codex and have it send everything to OpenRouter, as both document:
    /// https://openrouter.ai/docs/guides/coding-agents/codex-cli and
    /// https://learn.chatgpt.com/docs/config-file/config-reference (model_providers).
    /// We do not use Claude Code for this, because Anthropic only supports it with Claude's models. The sandbox
    /// of Codex, and what it asks the person, do not depend on the model.
    /// </summary>
    public class OpenRouterProgram : CodexProgram
    {
        /// <summary>
        /// The environment variable with which Codex gets the person's key. A command line could be read by other
        /// programs. The commands that the AI runs do not get it (see OpenRouterAssistant).
        /// </summary>
        internal const string kKeyVariable = "BLOOM_OPENROUTER_KEY";

        /// <summary>
        /// The models that did well when we had them do what Bloom's users ask for, the best choice first. OpenRouter has
        /// hundreds, and we have tried few, so here a model that we do not know is not good enough.
        /// </summary>
        /// <remarks>
        /// On 26 December 2026, all at medium thinking, each model made a landscape version, a quiz and a game of the same book:
        /// - Gemini Helium did each well, for 21 to 30 US cents a job, in 2 to 5 minutes.
        /// - Kimi K3.2 Flash did 2 quizzes of 2, 2 games of 2 and 3 landscape versions of 4 well, for 2 to 12 cents a job. A game
        ///   took it 8 to 9 minutes, and the other jobs 2 to 5.
        /// </remarks>
        internal static readonly IReadOnlyList<AiModel> Models = new[]
        {
            new AiModel
            {
                id = "google/gemini-helium",
                exactId = "gemini-helium",
                name = "Gemini Helium",
                description = "Google’s fast model, which does well with books.",
                thinkingLevels = new List<string> { "medium", "high" },
            },
            new AiModel
            {
                id = "moonshotai/kimi-k3.2-flash",
                exactId = "kimi-k3.2-flash",
                name = "Kimi K3.2 Flash",
                description = "Low cost, but slow. A game can take about 10 minutes.",
                thinkingLevels = new List<string> { "medium" },
            },
        };

        /// <inheritdoc />
        public override string Id => "openrouter";

        /// <inheritdoc />
        public override string ProgramId => "codex";

        /// <inheritdoc />
        public override string Name => "OpenRouter";

        /// <inheritdoc />
        public override string AnalyticsName => "openrouter";

        /// <inheritdoc />
        public override bool IsWeak(string modelId) =>
            modelId != null && Models.All(m => m.id != modelId);

        /// <inheritdoc />
        public override AiAssistant CreateAssistant(IAiAssistantListener listener) =>
            new OpenRouterAssistant(this, listener);

        /// <summary>
        /// The person's key, or null. It is the one that the AI Image Editor uses too.
        /// </summary>
        internal static string Key
        {
            get => ServiceKeyStore.Get(ServiceKeyStore.kOpenRouterName);
            set => ServiceKeyStore.Set(ServiceKeyStore.kOpenRouterName, value);
        }

        // One of our own, so that the person's sign-in and settings for Codex stay as they are, and have no effect here.
        private static string Folder =>
            Path.Combine(ProjectContext.AppDataPath, "OpenRouter for the Assistant");

        /// <inheritdoc />
        public override IReadOnlyList<string> GetAccountFolders() => new[] { "" };

        /// <inheritdoc />
        public override void UseAccount(IDictionary<string, string> environment, string folder)
        {
            // Codex refuses to start if this names a folder that is not there.
            Directory.CreateDirectory(Folder);
            environment[kFolderVariable] = Folder;
            environment[kKeyVariable] = Key;
        }

        /// <inheritdoc />
        protected override async Task<AiAccount> AskForAccount(
            string exePath,
            string folder,
            CancellationToken cancel
        )
        {
            var key = Key;
            return key == null ? null : MakeAccount(await OpenRouterClient.GetCredit(key));
        }

        private static AiAccount MakeAccount(OpenRouterCredit credit) =>
            new AiAccount { id = "", credit = credit };

        /// <summary>What Describe returns for a key of which we know this already.</summary>
        internal AiAssistantInfo DescribeWith(OpenRouterCredit credit)
        {
            var info = DescribeWithoutAccounts();
            info.accounts.Add(MakeAccount(credit));
            return info;
        }

        /// <summary>
        /// Keep the key that the person entered, if OpenRouter accepts it. Returns what it says about it.
        /// </summary>
        public static async Task<OpenRouterCredit> UseKey(string key)
        {
            var credit = await OpenRouterClient.GetCredit(key);
            if (credit.problem == null)
                Key = key;
            return credit;
        }

        /// <summary>The person enters a key on the card instead. See UseKey.</summary>
        public override Task<bool> SignIn(
            string exePath,
            string folder,
            Action<string> openInBrowser,
            CancellationToken cancel
        ) => throw new NotSupportedException("OpenRouter needs a key");

        /// <inheritdoc />
        public override bool HasConversation(string folder, string sessionId) =>
            base.HasConversation(Folder, sessionId);
    }
}
