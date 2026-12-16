using Bloom.Api;
using NUnit.Framework;

namespace BloomTests.web
{
    /// <summary>
    /// I18NApi.L10nSharpWouldRejectTranslation, which the Debug build uses to warn us about XLF
    /// strings that L10nSharp will refuse to localize. It must agree with L10nSharp: a false alarm
    /// raises a problem report every time the string is shown (BL-17169), and a missed rejection
    /// hides a string that L10nSharp will silently show in English.
    /// </summary>
    [TestFixture]
    public class I18NApiTranslationCheckTests
    {
        // Named placeholders like {lang} are replaced by our own code, not by String.Format, and
        // L10nSharp only formats strings whose English has numbered placeholders.
        [TestCase(
            "Include the name of the language using {lang}. For example: \"Enter color in {lang}\".",
            "Mettez le nom de la langue en {lang}. Par exemple : \"Entrez la couleur en {lang}\".",
            ExpectedResult = false,
            TestName = "NamedPlaceholderOnly"
        )]
        [TestCase("No braces at all", "Pas d'accolades", ExpectedResult = false)]
        // Correct numbered placeholders, including one used twice and ones in a new order.
        [TestCase("{0} of {1}", "{1} sur {0}", ExpectedResult = false)]
        [TestCase("Rename {0} to {0}-copy", "Renommer {0} en {0}-copie", ExpectedResult = false)]
        // Translations that would make String.Format throw, which is what L10nSharp rejects.
        [TestCase(
            "{0} of {1}",
            "{0} sur {2}",
            ExpectedResult = true,
            TestName = "PlaceholderNumberOutOfRange"
        )]
        [TestCase(
            "Size is {0}pt in {lang}",
            "Size is {0}pt in {lang}",
            ExpectedResult = true,
            TestName = "EnglishMixesNumberedAndNamedPlaceholders"
        )]
        public bool AgreesWithL10nSharp(string english, string translation)
        {
            return I18NApi.L10nSharpWouldRejectTranslation(english, translation);
        }
    }
}
