using System.Text.RegularExpressions;

namespace Bloom.AiImagePlans
{
    /// <summary>Prepares text that the companies' programs print for the person to see.</summary>
    internal static class PlanText
    {
        private static readonly Regex kTerminalCodes = new Regex(@"\x1b\[[0-9;?]*[ -/]*[@-~]");
        private static readonly Regex kUrlQueries = new Regex(
            @"(https?://[^\s""'<>?#]+)[?#][^\s""'<>]*"
        );
        private static readonly Regex kEmails = new Regex(@"[\w.+-]+@[\w-]+(?:\.[\w-]+)+");
        private static readonly Regex kBearers = new Regex(
            @"\b(Bearer\s+)\S+",
            RegexOptions.IgnoreCase
        );
        private static readonly Regex kTokens = new Regex(
            @"(?:\bya29\.|\beyJ|\bsk-|\bAIza|\b1//)[\w./+-]{8,}"
        );

        /// <summary>
        /// Remove emails, tokens and the queries of addresses, which can hold a sign-in code. The result is for the person
        /// to see. It can still quote their prompt, so it does not go to the log, which is sent with problem reports.
        /// </summary>
        public static string Redact(string text)
        {
            text = kTerminalCodes.Replace(text ?? "", "");
            text = kUrlQueries.Replace(text, "$1?[removed]");
            text = kEmails.Replace(text, "[email]");
            text = kBearers.Replace(text, "$1[removed]");
            return kTokens.Replace(text, "[removed]");
        }

        /// <summary>The first characters of a text, or all of a shorter one.</summary>
        public static string Beginning(string text, int length) =>
            text.Length <= length ? text : text.Substring(0, length);

        /// <summary>The last characters of a text, or all of a shorter one.</summary>
        public static string End(string text, int length) =>
            text.Length <= length ? text : text.Substring(text.Length - length);
    }
}
