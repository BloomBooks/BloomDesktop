using System.Text.RegularExpressions;

namespace Bloom.Utils
{
    /// <summary>Takes out of a text what tells who a person is, and their keys, before Bloom sends it to the developers.</summary>
    public static class PersonalDetails
    {
        private static readonly Regex kEmail = new Regex(
            @"[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+"
        );

        // The folder after "Users" has the name of the person's Windows account. It can have spaces in it,
        // which we can only tell from the words after a path if another folder follows.
        private static readonly Regex kUserFolder = new Regex(
            @"(?<=[\\/]Users[\\/]+)([^\\/\r\n""'<>|:*?]+(?=[\\/])|[^\\/\s""'<>|:*?,;)]+)",
            RegexOptions.IgnoreCase
        );

        // A key that lets one spend the person's money, as OpenRouter, OpenAI and Anthropic make them.
        // Before it can stand the n of a line break that is written as \n, as in JSON.
        private static readonly Regex kKey = new Regex(
            @"(?<=^|[^A-Za-z0-9]|\\[a-z])sk-[A-Za-z0-9_-]{16,}"
        );

        /// <summary>
        /// Replace email addresses, the name of the Windows account in a path, and keys for AI services.
        /// </summary>
        public static string Remove(string text) =>
            kUserFolder.Replace(kEmail.Replace(kKey.Replace(text, "[key]"), "[email]"), "[user]");
    }
}
