using System;
using System.Linq;
using Bloom.Book;
using Bloom.Collection;
using Bloom.SafeXml;
using L10NSharp;
using L10NSharp.Windows.Forms;
using NUnit.Framework;
using SIL.IO;
using SIL.Reporting;

namespace BloomTests.Book
{
    /// <summary>
    /// Tests of the boxes Bloom adds for each UI language to a template box marked
    /// data-generate-translations (such as the heading of a Comprehension Quiz page), with
    /// Bloom's strings and a library's (Palaso) loaded, as Bloom itself loads them.
    /// TestLocalizationWithPalaso has Bloom translations of Test.L10N.ID in es-ES, pt-PT, pt-BR and
    /// qaa-x-test, an untranslated one in fr (which, like Crowdin's files, copies the English),
    /// and Palaso translations only in "tp" (as libpalaso's Tok Pisin file is tagged) and "qaa".
    /// </summary>
    [TestFixture]
    public class GeneratedTranslationsTests
    {
        private ILocalizationManager _bloomManager;
        private ILocalizationManager _palasoManager;

        [SetUp]
        public void Setup()
        {
            ErrorReport.IsOkToInteractWithUser = false;
            LocalizationManager.UseLanguageCodeFolders = true;
            var localizationDirectory =
                FileLocationUtilities.GetDirectoryDistributedWithApplication(
                    "src/BloomTests/TestLocalizationWithPalaso"
                );
            ILocalizationManager CreateManager(string appId) =>
                LocalizationManagerWinforms.Create(
                    "en",
                    appId,
                    appId,
                    "1.0.0",
                    localizationDirectory,
                    TestTempDirectory.LocalizationSettingPath,
                    null,
                    new string[] { }
                );
            _bloomManager = CreateManager("Bloom");
            _palasoManager = CreateManager("Palaso");
            Assert.That(
                LocalizationManager.GetAvailableLocalizedLanguages(),
                Is.SupersetOf(new[] { "fr", "tp", "qaa", "qaa-x-test", "pt-PT", "pt-BR" }),
                "test setup: the languages of both managers should be loaded"
            );
        }

        [TearDown]
        public void TearDown()
        {
            _palasoManager.Dispose();
            _bloomManager.Dispose();
            LocalizationManager.ForgetDisposedManagers();
        }

        /// <summary>
        /// The boxes of the group, as "lang=text", after Bloom prepares a page whose one group
        /// has a box to generate translations of, whose text ends as the built templates' do:
        /// the closing tag on a line of its own.
        /// </summary>
        private string[] GenerateTranslations()
        {
            var contents =
                "<html><body><div class='bloom-page'><div class='bloom-translationGroup'>"
                + "<div class='bloom-editable' lang='en' data-generate-translations='true' data-i18n='Test.L10N.ID'>English Text\n            </div>"
                + "</div></div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(
                dom,
                new CollectionSettings
                {
                    Language1Tag = "xyz",
                    Language2Tag = "en",
                    XMatterPackName = "Factory",
                },
                null
            );

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            return dom.SafeSelectNodes("//div[contains(@class,'bloom-editable')]")
                .Cast<SafeXmlElement>()
                .Select(e => e.GetAttribute("lang") + "=" + e.InnerText.Trim())
                .ToArray();
        }

        [Test]
        public void PrepareElementsInPageOrDocument_GenerateTranslations_AddsBoxesOnlyForLanguagesBloomHasTranslated()
        {
            var boxes = GenerateTranslations();

            Assert.That(boxes, Does.Contain("en=English Text"));
            Assert.That(boxes, Does.Contain("es=Spanish Text"));
            Assert.That(boxes, Does.Contain("qaa=Test Locale Text"));
            // A language with no translation of the string (here fr, whose file copies the
            // English, and "tp", which has only libpalaso's strings) gets no box (BL-17212).
            Assert.That(
                boxes.Where(b => b.EndsWith("=English Text", StringComparison.Ordinal)).ToArray(),
                Is.EqualTo(new[] { "en=English Text" }),
                "only the English box should hold the English text"
            );
        }

        [Test]
        public void PrepareElementsInPageOrDocument_GenerateTranslations_AddsOneBoxPerLanguage()
        {
            var boxes = GenerateTranslations();

            var langs = boxes.Select(b => b.Split('=')[0]).ToArray();
            // pt-PT and pt-BR both shorten to "pt".
            Assert.That(langs, Does.Contain("pt"));
            Assert.That(langs, Is.Unique);
        }
    }
}
