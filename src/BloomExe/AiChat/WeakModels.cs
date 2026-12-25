using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace Bloom.AiChat
{
    /// <summary>
    /// Knows which models are not good enough for working on books. Bloom does not offer them, and never starts a
    /// chat with one. A model that is not in the list counts as good enough, because the makers add new ones all the time.
    /// </summary>
    public static class WeakModels
    {
        // By the id of the program (see AiProgram.Id), what the id of a weak model looks like.
        // Check these again when there are new models.
        private static readonly Dictionary<string, Regex> kWeakModels = new Dictionary<
            string,
            Regex
        >
        {
            // It says that it did things that it did not do, and spoils the record that Undo needs.
            ["claude"] = Make("haiku"),
            // The small models of OpenAI. In December 2026 we had Codex do six requests about books, such as Bloom's
            // users make. GPT-6.3-Astra did all of them, and GPT-6.2-Sol and GPT-6-Sol nearly all. GPT-6.1-Terra did
            // half. GPT-6-Luna and GPT-5.6-Luna failed many, and GPT-5.6-Luna said that it was done when it was not.
            ["codex"] = Make("luna|terra"),
            // Also in December 2026, on Google's free plan and at medium thinking, Gemini Helium did all five requests that it
            // finished. Gemini Hydrogen only got two, and in one of them the tail of a speech bubble ended at the wrong
            // place. That is little to go by, so try Hydrogen again.
            ["gemini"] = Make("hydrogen"),
        };

        private static Regex Make(string words) =>
            new Regex($@"\b({words})\b", RegexOptions.IgnoreCase);

        /// <summary>Whether a model is not good enough.</summary>
        /// <param name="programId">see AiProgram.Id</param>
        public static bool IsWeak(string programId, string modelId) =>
            modelId != null
            && kWeakModels.TryGetValue(programId, out var weak)
            && weak.IsMatch(modelId);

        /// <summary>
        /// Whether an account that offers these models can be used. If it does not say what it offers, we do not
        /// keep the person from trying.
        /// </summary>
        public static bool HasGoodOne(string programId, IReadOnlyCollection<string> modelIds) =>
            !modelIds.Any() || modelIds.Any(id => !IsWeak(programId, id));
    }
}
