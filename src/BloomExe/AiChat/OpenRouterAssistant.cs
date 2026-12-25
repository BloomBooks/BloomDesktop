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
            return base.GetArguments(workFolder)
                .Concat(settings.SelectMany(s => new[] { "-c", s }));
        }

        /// <summary>We offer only the models that we have tried, whatever OpenRouter lists.</summary>
        protected override bool HandleModels(JToken models) =>
            UseGoodModel(OpenRouterProgram.Models.ToList(), null);

        /// <inheritdoc />
        public override void AskForUsage() =>
            Task.Run(async () =>
            {
                var key = OpenRouterProgram.Key;
                if (key != null)
                    Listener.OnCredit(this, await OpenRouterClient.GetCredit(key));
            });

        /// <summary>
        /// Say in plain words what Codex passes on from OpenRouter, such as "unexpected status 402 Payment Required:
        /// Insufficient credits. Add more using ...". See https://openrouter.ai/docs/api/reference/errors-and-debugging.
        /// </summary>
        protected override string DescribeProblem(string problem)
        {
            bool Has(string pattern) => Regex.IsMatch(problem, pattern, RegexOptions.IgnoreCase);
            string plain;
            if (Has(@"status 401\b"))
                plain =
                    "OpenRouter does not accept your key anymore. Please enter another one in the settings.";
            else if (Has(@"\bkey limit\b"))
                plain =
                    "The limit of your OpenRouter key is used up. You can raise it at https://openrouter.ai/settings/keys, or enter another key in the settings.";
            else if (Has(@"\binsufficient credits\b"))
                plain =
                    "Your OpenRouter account has no credit left. You can buy more at https://openrouter.ai/settings/credits.";
            else if (Has(@"\bin-flight\b"))
                plain =
                    "OpenRouter is still counting what your latest requests cost, which limits what you can do now. Please wait a minute and ask again.";
            // It can be about the key or the account, and OpenRouter does not say which.
            else if (Has(@"status 402\b"))
                plain =
                    "There is not enough credit left for this on OpenRouter. The settings show what is left of your key’s limit and of your account.";
            else
                return problem;
            Logger.WriteEvent(
                "AI chat: OpenRouter refused a request: {0}",
                PersonalDetails.Remove(problem)
            );
            return plain;
        }
    }
}
