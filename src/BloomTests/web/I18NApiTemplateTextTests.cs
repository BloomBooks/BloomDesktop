using System.Linq;
using Bloom.Api;
using L10NSharp;
using L10NSharp.Windows.Forms;
using NUnit.Framework;
using SIL.IO;
using SIL.Reporting;

namespace BloomTests.web
{
    /// <summary>
    /// How I18NApi localizes the names, page labels and page descriptions of templates, against
    /// real LocalizationManagers over Bloom's own XLIFF, as in Bloom itself. A template's author
    /// writes some of these, and they are the book's content rather than Bloom's UI. See BL-17415.
    /// </summary>
    [TestFixture]
    public class I18NApiTemplateTextTests
    {
        private const string kAuthorsLabel = "Side-by-side images";
        private const string kAuthorsLabelKey = "TemplateBooks.PageLabel." + kAuthorsLabel;

        // A page label of a template that Bloom ships, which its English XLIFF has.
        private const string kBloomsLabel = "Just Text";
        private const string kBloomsLabelKey = "TemplateBooks.PageLabel." + kBloomsLabel;

        private ILocalizationManager[] _localizationManagers;

        [OneTimeSetUp]
        public void OneTimeSetup()
        {
            ErrorReport.IsOkToInteractWithUser = false;
            LocalizationManager.UseLanguageCodeFolders = true;
            var localizationFolder = FileLocationUtilities.GetDirectoryDistributedWithApplication(
                "localization"
            );
            // As in Bloom itself: I18NApi looks a string up in all three, in priority order.
            _localizationManagers = new[] { "Bloom", "BloomMediumPriority", "BloomLowPriority" }
                .Select(appId =>
                    LocalizationManagerWinforms.Create(
                        LocalizationManager.PseudoLocalizationLanguageId,
                        appId,
                        appId,
                        "1.0.0",
                        localizationFolder,
                        TestTempDirectory.LocalizationSettingPath,
                        null,
                        new string[] { }
                    )
                )
                .ToArray();
        }

        [OneTimeTearDown]
        public void OneTimeTearDown()
        {
            foreach (var lm in _localizationManagers)
                lm.Dispose();
            // Otherwise the disposed managers stay registered, and a later fixture that looks up
            // a string throws ObjectDisposedException.
            LocalizationManager.ForgetDisposedManagers();
            LocalizationManager.SetUILanguage(LocalizationManager.kDefaultLang);
        }

        [SetUp]
        public void Setup()
        {
            LocalizationManager.SetUILanguage(LocalizationManager.PseudoLocalizationLanguageId);
        }

        /// <summary>
        /// The Edit tab's page list shows each page's label through this (PageListApi).
        /// </summary>
        [Test]
        public void GetTranslationDefaultMayNotBeEnglish_PseudoLocale_LeavesAnAuthorsPageLabelAlone()
        {
            Assert.That(
                I18NApi.GetTranslationDefaultMayNotBeEnglish(kAuthorsLabelKey, kAuthorsLabel),
                Is.EqualTo(kAuthorsLabel)
            );
        }

        /// <summary>
        /// The caption of a numbered page is its number, which has no translation.
        /// </summary>
        [Test]
        public void GetTranslationDefaultMayNotBeEnglish_Number_IsReturnedAsItIs()
        {
            Assert.That(I18NApi.GetTranslationDefaultMayNotBeEnglish("12", ""), Is.EqualTo("12"));
        }

        /// <summary>
        /// A page label of Bloom's own templates is Bloom's UI, so the pseudo-locale still
        /// transforms it.
        /// </summary>
        [Test]
        public void GetTranslationDefaultMayNotBeEnglish_PseudoLocale_StillTransformsBloomsOwnPageLabel()
        {
            Assert.That(
                I18NApi.GetTranslationDefaultMayNotBeEnglish(kBloomsLabelKey, kBloomsLabel),
                Is.EqualTo(LocalizationManager.PseudoLocalize(kBloomsLabel))
            );
        }

        /// <summary>
        /// The bar of controls above the page shows a template page's label through
        /// i18n/translate, and the Add Page dialog a template's name and its pages' descriptions,
        /// which must leave an author's text alone in the pseudo-locale too.
        /// </summary>
        [TestCase(kAuthorsLabelKey)]
        [TestCase("TemplateBooks.BookName.My Own Template")]
        [TestCase("TemplateBooks.PageDescription." + kAuthorsLabel)]
        public void TextToShowWithoutTranslation_PseudoLocale_LeavesAnAuthorsTemplateTextAlone(
            string key
        )
        {
            Assert.That(
                I18NApi.TextToShowWithoutTranslation(
                    key,
                    " An author's text ",
                    LocalizationManager.PseudoLocalizationLanguageId
                ),
                Is.EqualTo("An author's text")
            );
        }

        [Test]
        public void TextToShowWithoutTranslation_PseudoLocale_StillTransformsBloomsOwnPageLabel()
        {
            Assert.That(
                I18NApi.TextToShowWithoutTranslation(
                    kBloomsLabelKey,
                    kBloomsLabel,
                    LocalizationManager.PseudoLocalizationLanguageId
                ),
                Is.EqualTo(LocalizationManager.PseudoLocalize(kBloomsLabel))
            );
        }

        /// <summary>
        /// A hard-coded string that Bloom's XLIFF lacks is still transformed in the pseudo-locale,
        /// since showing that it is not internationalized is what the pseudo-locale is for.
        /// </summary>
        [Test]
        public void TextToShowWithoutTranslation_PseudoLocale_StillTransformsOtherStrings()
        {
            Assert.That(
                I18NApi.TextToShowWithoutTranslation(
                    "Not.In.The.Xliff",
                    "Hard-coded",
                    LocalizationManager.PseudoLocalizationLanguageId
                ),
                Is.EqualTo(LocalizationManager.PseudoLocalize("Hard-coded"))
            );
        }
    }
}
