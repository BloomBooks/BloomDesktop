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
        /// In December 2026, at medium thinking and each through this class, with what one request cost:
        /// - Gemini Helium: three French quizzes of three were right (30 to 41 cents), and a practice book (about 50). Of three
        ///   pairs of joined speech bubbles (about 30 to 65), one was right, one had its tail across the speaker's face, and one
        ///   was not made, because of a wrong quote that the guide's validator has reported since then.
        /// - Kimi K3.2 Flash: two quizzes of two and a practice book were right, for 2 to 4 cents each, but both pairs of
        ///   bubbles had the tail across the face. Try it again: it had been out for one day.
        /// - Claude Haiku 5.5: a quiz was right (3 cents), but the tail of the bubbles ended in the hair (4 cents).
        /// - Claude Sonnet 5.6: only bubbles, whose tail ended beside the eye (35 cents).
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
            Path.Combine(ProjectContext.AppDataPath, "OpenRouter for the AI Helper");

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
        public override void DeleteOldConversations(TimeSpan age) =>
            DeleteOldConversations(Folder, age);

        /// <summary>
        /// Delete the files in which Codex keeps conversations, with their pictures: sessions/2026/12/25/*.jsonl.
        /// </summary>
        internal static void DeleteOldConversations(string folder, TimeSpan age)
        {
            var sessions = Path.Combine(folder, "sessions");
            if (!Directory.Exists(sessions))
                return;
            foreach (
                var path in Directory
                    .EnumerateFiles(sessions, "*", SearchOption.AllDirectories)
                    .Where(path => DateTime.UtcNow - new FileInfo(path).LastWriteTimeUtc > age)
                    .ToList()
            )
            {
                try
                {
                    RobustFile.Delete(path);
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not delete an old conversation", e);
                }
            }
        }
    }
}
