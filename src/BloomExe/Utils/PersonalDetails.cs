using System.Text.RegularExpressions;

namespace Bloom.Utils
{
    /// <summary>Takes out of a text what tells who a person is, before Bloom sends it to the developers.</summary>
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

        /// <summary>
        /// Replace email addresses, and the name of the Windows account in a path.
        /// </summary>
        public static string Remove(string text) =>
            kUserFolder.Replace(kEmail.Replace(text, "[email]"), "[user]");
    }
}
