using System.IO;
using System.Linq;
using System.Reflection;
using Bloom.CLI;
using BloomTemp;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.CLI
{
    class GetUsedFontsCommandTests
    {
        [TestCase(new[] { "en" }, new[] { "en" })]
        [TestCase(new[] { "en", "en" }, new[] { "en" })]
        [TestCase(new[] { "en" }, new[] { "en", "ta" })]
        [TestCase(new[] { "en" }, new[] { "abc", "en", "ta" })]
        [TestCase(new[] { "en", "abc" }, new[] { "abc", "en", "ta" })]
        [TestCase(new[] { "ta", "en", "abc" }, new[] { "abc", "en", "ta" })]
        [TestCase(new string[0], new[] { "abc", "en", "ta" })]
        public void GetFontsUsed_ExcludeFontForLanguageNotInBook(
            string[] languagesInHtml,
            string[] languagesInCss
        )
        {
            var htmlContents =
                $"<html><body><div class='bloom-page'>{string.Join("", languagesInHtml.Select(GetLangHtml))}</div></body></html>";
            var cssContents = string.Join("", languagesInCss.Select(GetLangCss));

            using (var bookFolder = new TemporaryFolder(MethodBase.GetCurrentMethod().Name))
            {
                RobustFile.WriteAllText(
                    Path.Combine(bookFolder.FolderPath, "book.htm"),
                    htmlContents
                );
                RobustFile.WriteAllText(
                    Path.Combine(bookFolder.FolderPath, "defaultLangStyles.css"),
                    cssContents
                );

                var fontsUsed = GetUsedFontsCommand.GetFontsUsed(bookFolder.FolderPath).ToList();

                foreach (var langInBook in languagesInHtml)
                    Assert.That(fontsUsed, Does.Contain($"{langInBook} Font"));

                foreach (var langNotInBook in languagesInCss.Except(languagesInHtml))
                    Assert.That(fontsUsed, Does.Not.Contain($"{langNotInBook} Font"));
            }
        }

        // Test Case ID 703, Verify 1: a font family whose name has a hyphen, such as M-Myanmar1,
        // comes out whole wherever the book names it, not cut at the hyphen.
        [TestCase(
            "<html><head><style type='text/css'>.Myanmar-style[lang=\"my\"] { font-family: M-Myanmar1 !important; }</style></head><body><div class='bloom-page'><div lang='my' class='bloom-editable Myanmar-style'>text</div></div></body></html>",
            null,
            TestName = "GetFontsUsed_HyphenatedFamily_ComesOutWhole(user-modified style)"
        )]
        [TestCase(
            "<html><body><div class='bloom-page'><div lang='my' class='bloom-editable'><p style=\"font-family: 'M-Myanmar1';\">text</p></div></div></body></html>",
            null,
            TestName = "GetFontsUsed_HyphenatedFamily_ComesOutWhole(style attribute)"
        )]
        [TestCase(
            "<html><body><div class='bloom-page'><div lang='my' class='bloom-editable'>text</div></div></body></html>",
            ".bloom-editable[lang='my'] { font-family: \"M-Myanmar1\", serif; }",
            TestName = "GetFontsUsed_HyphenatedFamily_ComesOutWhole(stylesheet)"
        )]
        public void GetFontsUsed_HyphenatedFamily_ComesOutWhole(string htmlContents, string css)
        {
            using (var bookFolder = new TemporaryFolder("GetFontsUsed_HyphenatedFamily"))
            {
                RobustFile.WriteAllText(
                    Path.Combine(bookFolder.FolderPath, "book.htm"),
                    htmlContents
                );
                if (css != null)
                    RobustFile.WriteAllText(
                        Path.Combine(bookFolder.FolderPath, "customBookStyles.css"),
                        css
                    );

                var fontsUsed = GetUsedFontsCommand.GetFontsUsed(bookFolder.FolderPath).ToList();

                Assert.That(fontsUsed, Is.EquivalentTo(new[] { "M-Myanmar1" }));
            }
        }

        // Test Case ID 703, Verify 2: text in a style that is bold, with a word inside it bolded
        // again directly, is drawn at font-weight 900. The harvester's font report must still name
        // the family alone, Andika, which the harvester has, and nothing that it would report as a
        // missing font.
        [Test]
        public void GetFontsUsed_BoldStyleWithDirectBold_YieldsOnlyTheFamily()
        {
            const string htmlContents =
                "<html><head><style type='text/css'>"
                + ".AndikaBold-style[lang=\"en\"] { font-family: Andika !important; font-weight: bold !important; }"
                + "</style></head><body><div class='bloom-page'>"
                + "<div lang='en' class='bloom-editable AndikaBold-style'><p>Bold words <strong>extra</strong> "
                + "<span style='font-weight: 900;'>heavier</span></p></div>"
                + "</div></body></html>";

            using (var bookFolder = new TemporaryFolder("GetFontsUsed_BoldTwiceOver"))
            {
                RobustFile.WriteAllText(
                    Path.Combine(bookFolder.FolderPath, "book.htm"),
                    htmlContents
                );

                var fontsUsed = GetUsedFontsCommand.GetFontsUsed(bookFolder.FolderPath).ToList();

                Assert.That(fontsUsed, Is.EquivalentTo(new[] { "Andika" }));
            }
        }

        private string GetLangHtml(string lang)
        {
            return $@"<div lang='{lang}' class='bloom-editable'>{lang} text</div>";
        }

        private string GetLangCss(string lang)
        {
            return $@"
[lang='{lang}']
{{
 font-family: '{lang} Font';
 direction: ltr;
}}";
        }
    }
}
