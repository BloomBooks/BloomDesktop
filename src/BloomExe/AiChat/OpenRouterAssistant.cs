using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Bloom.Utils;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// A conversation with a model of OpenRouter, for which Codex does the work. See OpenRouterProgram.
    /// </summary>
    public class OpenRouterAssistant : CodexAssistant
    {
        public OpenRouterAssistant(AiProgram program, IAiAssistantListener listener)
            : base(program, listener) { }

        protected override IEnumerable<string> GetArguments(string workFolder)
        {
            const string kProvider = "model_providers.openrouter";
            // Each value is TOML, in which '...' is a string without escapes.
            var settings = new[]
            {
                "model_provider='openrouter'",
                $"{kProvider}.name='OpenRouter'",
                $"{kProvider}.base_url='{OpenRouterClient.BaseUrl}'",
                // Codex can also take the key from a variable by itself, but then it does not ask OpenRouter what it needs
                // to know about the models, such as how much they can remember.
                $"{kProvider}.auth.command='{Path.Combine(Environment.SystemDirectory, "cmd.exe")}'",
                $"{kProvider}.auth.args=['/d', '/c', 'echo %{OpenRouterProgram.kKeyVariable}%']",
                // The commands that the AI runs must not see the key, or it could end up in what the AI says.
                $"shell_environment_policy.exclude=['{OpenRouterProgram.kKeyVariable}']",
                // This would be a service of OpenAI.
                "web_search='disabled'",
            };
            return base.GetArguments(workFolder).Concat(CodexProgram.MakeArguments(settings));
        }

        // The key that Codex got when it started.
        private string _keyInUse;

        // Whether the person has asked for something.
        private volatile bool _hasMessage;

        protected override void AdjustEnvironment(IDictionary<string, string> environment)
        {
            _keyInUse = OpenRouterProgram.Key;
            base.AdjustEnvironment(environment);
        }

        /// <inheritdoc />
        public override void Send(string text, IReadOnlyList<string> imagePaths)
        {
            _hasMessage = true;
            // Otherwise the person has entered another key since, and this must not be charged to the old one.
            if (IsStarted && OpenRouterProgram.Key != _keyInUse)
            {
                try
                {
                    GoOnInNewProgram();
                }
                catch (Exception e)
                {
                    Logger.WriteError("AI chat could not start Codex with another key", e);
                    EndBecauseItCannotStart(e.Message);
                    return;
                }
            }
            base.Send(text, imagePaths);
        }

        /// <summary>We offer only the models that we have tried, whatever OpenRouter lists.</summary>
        protected override bool HandleModels(JToken models) =>
            UseGoodModel(OpenRouterProgram.Models.ToList(), null);

        /// <inheritdoc />
        public override void AskForUsage(int question = 0) => Task.Run(CheckCredit);

        /// <summary>
        /// Tell the listener what is left. If that is nothing, or if OpenRouter does not accept the key, the person should
        /// know it before they type. Later, OpenRouter's answer to their message tells it.
        /// </summary>
        internal async Task CheckCredit()
        {
            var key = OpenRouterProgram.Key;
            if (key == null)
                return;
            var credit = await OpenRouterClient.GetCredit(key);
            Listener.OnCredit(this, credit);
            if (_hasMessage)
                return;
            if (credit.problem == "wrongKey")
                EndBecauseItCannotStart(kWrongKey, "not-signed-in");
            else if (credit.IsUsedUp)
                EndBecauseItCannotStart(
                    credit.RunsOutFirst == "key" ? kKeyIsUsedUp : kNoCredit,
                    "usage-limit"
                );
        }

        private const string kWrongKey =
            "OpenRouter does not accept your key anymore. Please enter another one in the settings.";
        private const string kKeyIsUsedUp =
            "The limit of your OpenRouter key is used up. You can raise it at https://openrouter.ai/settings/keys, or enter another key in the settings.";
        private const string kNoCredit =
            "Your OpenRouter account has no credit left. You can buy more at https://openrouter.ai/settings/credits.";

        // What OpenRouter answers, as Codex passes it on, such as "unexpected status 402 Payment Required: Insufficient
        // credits. Add more using ...". See https://openrouter.ai/docs/api/reference/errors-and-debugging.
        private static readonly (string pattern, string problem, string category)[] kRefusals =
        {
            (@"status 401\b", kWrongKey, "not-signed-in"),
            (@"\bkey limit\b", kKeyIsUsedUp, "usage-limit"),
            (@"\binsufficient credits\b", kNoCredit, "usage-limit"),
            (
                @"\bin-flight\b",
                "OpenRouter is still counting what your latest requests cost, which limits what you can do now. Please wait a minute and ask again.",
                "other"
            ),
            // It can be about the key or the account, and OpenRouter does not say which.
            (
                @"status 402\b",
                "There is not enough credit left for this on OpenRouter. The settings show what is left of your key’s limit and of your account.",
                "usage-limit"
            ),
        };

        /// <summary>Say in plain words what OpenRouter answers.</summary>
        protected override (string problem, string category) DescribeProblem(string problem)
        {
            foreach (var refusal in kRefusals)
            {
                if (!Regex.IsMatch(problem, refusal.pattern, RegexOptions.IgnoreCase))
                    continue;
                Logger.WriteEvent(
                    "AI chat: OpenRouter refused a request: {0}",
                    PersonalDetails.Remove(problem)
                );
                return (refusal.problem, refusal.category);
            }
            return base.DescribeProblem(problem);
        }
    }
}
