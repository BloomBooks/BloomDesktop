using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Bloom.SafeXml;
using SIL.IO;

namespace Bloom.Book
{
    /// <summary>
    /// Reads and writes the rules of game themes in the text of a stylesheet, and the class by which a page has
    /// a theme. The rule of the theme with the slug "night-sky" is ".bloom-page.game-theme-night-sky { ... }".
    /// INVARIANT: such a rule contains only flat declarations (no nested braces). Both the rules that the
    /// theme editor writes and the factory themes honor it. A hand-edited rule containing "{" or "}"
    /// would not match correctly.
    /// </summary>
    public static class GameThemeRules
    {
        /// <summary>What a page's theme class starts with. The rest of the class is the theme's slug.</summary>
        public const string kThemeClassPrefix = "game-theme-";

        /// <summary>The slug of the page's theme, or null if its class names none.</summary>
        public static string GetTheme(SafeXmlElement page) =>
            page.GetClasses()
                .FirstOrDefault(name =>
                    name.StartsWith(kThemeClassPrefix, StringComparison.Ordinal)
                )
                ?.Substring(kThemeClassPrefix.Length);

        /// <summary>Give the page this theme instead of any that it has.</summary>
        public static void SetTheme(SafeXmlElement page, string slug)
        {
            HtmlDom.RemoveClassesBeginningWith(page, kThemeClassPrefix);
            page.AddClass(kThemeClassPrefix + slug);
        }

        /// <summary>The text of a stylesheet, or "" if there is no such file.</summary>
        public static string ReadStylesheet(string path) =>
            RobustFile.Exists(path) ? RobustFile.ReadAllText(path) : "";

        /// <summary>
        /// Matches the rule of one theme. The slug has a boundary so that e.g. "blue" does not match
        /// "blue-on-white".
        /// </summary>
        private static Regex GetRuleRegex(string slug) =>
            new Regex(
                @"\.bloom-page\."
                    + kThemeClassPrefix
                    + Regex.Escape(slug)
                    + @"(?![\w-])\s*\{([^}]*)\}"
            );

        /// <summary>
        /// The declarations of a theme's rule, such as "--game-primary-color: white", in their order,
        /// or null if the stylesheet has no rule for the theme.
        /// </summary>
        public static List<string> GetDeclarations(string css, string slug)
        {
            var withoutComments = Regex.Replace(css, @"/\*.*?\*/", "", RegexOptions.Singleline);
            // Bloom's own themes are in a .less file, which has comments of this kind too. Not the "//" of a URL.
            withoutComments = Regex.Replace(
                withoutComments,
                @"(?<=^|[\s;{])//.*$",
                "",
                RegexOptions.Multiline
            );
            var match = GetRuleRegex(slug).Match(withoutComments);
            if (!match.Success)
                return null;
            // A ";" in quotes or parentheses, as in url(data:image/png;base64,...), does not end a declaration.
            return Regex
                .Matches(match.Groups[1].Value, @"(?:""[^""]*""|'[^']*'|\([^)]*\)|[^;])+")
                .Select(d =>
                    Regex.Replace(
                        Regex.Replace(d.Value.Trim(), @"\s+", " "),
                        @"^([^:]*?) ?: ?",
                        "$1: "
                    )
                )
                .Where(d => d.Length > 0)
                .ToList();
        }

        /// <summary>The text of the rule of the theme with this slug.</summary>
        public static string MakeRule(string slug, IEnumerable<string> declarations) =>
            ".bloom-page."
            + kThemeClassPrefix
            + slug
            + " {\n"
            + string.Concat(declarations.Select(d => "    " + d + ";\n"))
            + "}";

        /// <summary>Replace the theme's rule in the stylesheet, or append one if it has none.</summary>
        public static string Upsert(string css, string slug, IEnumerable<string> declarations)
        {
            var rule = MakeRule(slug, declarations);
            var regex = GetRuleRegex(slug);
            // Substitute via a MatchEvaluator rather than passing `rule` as a replacement string:
            // Regex.Replace treats "$" in a replacement as a substitution token ($1, $&, ...), so a
            // variable value containing "$" would be silently mangled. The evaluator inserts the
            // rule verbatim.
            if (regex.IsMatch(css))
                return regex.Replace(css, _ => rule, 1);

            var trimmed = css.TrimEnd();
            return trimmed.Length == 0 ? rule + "\n" : trimmed + "\n\n" + rule + "\n";
        }

        /// <summary>Remove the theme's rule from the stylesheet, if it is there.</summary>
        public static string Remove(string css, string slug)
        {
            var withoutRule = GetRuleRegex(slug).Replace(css, "");
            // Collapse the blank gap the removal may leave behind.
            var tidied = Regex.Replace(withoutRule, @"\n{3,}", "\n\n").TrimEnd();
            return tidied.Length == 0 ? "" : tidied + "\n";
        }
    }
}
