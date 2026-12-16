using System.Linq;

namespace Bloom
{
    /// <summary>
    /// The dialogs that an --e2e Bloom keeps from showing, because nobody is there to dismiss them,
    /// and that a test of one of them can ask to see with --e2e-show-dialogs, by the names below.
    /// The test that asks for a dialog closes it.
    /// </summary>
    public static class E2eShownDialogs
    {
        /// <summary>
        /// The notice that Program.ReportErrorOpeningProjectWindow shows when a collection cannot
        /// be opened ("Bloom had a problem loading the ... collection").
        /// </summary>
        public const string CollectionLoadError = "collection-load-error";

        private static readonly string[] s_knownNames = { CollectionLoadError };

        /// <summary>
        /// True when this Bloom runs under --e2e and its --e2e-show-dialogs does not name
        /// <paramref name="name"/>, so the dialog is to stay hidden.
        /// </summary>
        public static bool IsHidden(string name)
        {
            return Program.RunningE2eTests
                && !ExperimentalFeatures.HasToken(Program.StartupE2eShownDialogs ?? "", name);
        }

        /// <summary>
        /// The message that refuses <paramref name="value"/>, an --e2e-show-dialogs value, when it
        /// names a dialog that is not one of the names above, or null when every name is known.
        /// A run that asks for a dialog by a misspelled name would otherwise wait for a dialog that
        /// never comes, and fail far from the cause.
        /// </summary>
        public static string FindUnknownName(string value)
        {
            if (value == null)
                return null;
            var unknown = value
                .Split(',')
                .Select(n => n.Trim())
                .Where(n => n.Length > 0 && !s_knownNames.Contains(n))
                .ToArray();
            if (unknown.Length == 0)
                return null;
            return $"Bloom does not know the dialogs that --e2e-show-dialogs names: {string.Join(", ", unknown)}. It knows: {string.Join(", ", s_knownNames)}.";
        }
    }
}
