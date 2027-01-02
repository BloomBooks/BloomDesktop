using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Xml;
using Bloom;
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
    [TestFixture]
    public class TranslationGroupManagerTests
    {
        private CollectionSettings _collectionSettings;
        private ILocalizationManager _localizationManager;

        /// <summary>
        /// BL-17420: the first Edit visit to a book (Book.PrepareForEditing) runs the language-class
        /// update on a book that selecting it has just brought up to date. It must change nothing,
        /// because nothing would write a change if the user left Edit before the page loaded. The
        /// data div's title entry has bloom-contentFirst, as books saved by older Blooms do; it must
        /// not reach the title page's title, where the update would remove it again.
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_RerunOnUpToDateBook_LeavesTitlePageTitleUnchanged()
        {
            var dom = new HtmlDom(
                XmlHtmlConverter.GetXmlDomFromHtml(
                    @"<html><head></head><body>
<div id='bloomDataDiv'>
  <div data-book='bookTitle' lang='xyz' class='bloom-editable bloom-nodefaultstylerule bloom-padForOverflow bloom-contentFirst' contenteditable='true'><p>My Title</p></div>
</div>
<div class='bloom-page cover bloom-frontMatter frontCover' data-xmatter-page='frontCover' id='cover'>
  <div class='bloom-translationGroup' data-default-languages='V,N1' data-visibility-variable='cover-title-LN-show'>
    <div class='bloom-editable Title-On-Cover-style' lang='xyz' contenteditable='true' data-book='bookTitle'><p>My Title</p></div>
  </div>
</div>
<div class='bloom-page titlePage bloom-frontMatter' data-xmatter-page='titlePage' id='titlePage'>
  <div class='bloom-translationGroup' data-default-languages='V,N1'>
    <div class='bloom-editable Title-On-Title-Page-style' lang='xyz' contenteditable='true' data-book='bookTitle'><p>My Title</p></div>
  </div>
</div>
</body></html>"
                )
            );
            var bookData = new BookData(dom, _collectionSettings, null);
            bookData.SetMultilingualContentLanguages("xyz");
            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"{ ""cssThemeName"": ""default"", ""cover-title-L1-show"": true, ""cover-title-L2-show"": false, ""cover-title-L3-show"": false }"
            );
            settings.SetConsistentWithFiles();
            Assert.That(settings.UsingLegacy, Is.False, "test setup: theme must not be legacy");
            void UpdateLanguageClasses() =>
                TranslationGroupManager.UpdateContentLanguageClasses(
                    dom.RawDom,
                    bookData,
                    settings,
                    "xyz",
                    null,
                    null
                );

            // What selecting the book does (EnsureUpToDate): language classes, then the data div
            // pushed back into the pages. This is the state Bloom writes to disk.
            UpdateLanguageClasses();
            bookData.UpdateDomFromDataset();
            var coverTitle = dom.SelectSingleNode(
                "//div[@id='cover']//div[@data-book='bookTitle' and @lang='xyz']"
            );
            Assert.That(
                coverTitle.GetAttribute("class"),
                Does.Contain("bloom-contentFirst"),
                "test setup: the appearance system should mark the cover title"
            );
            var titlePageTitle = dom.SelectSingleNode(
                "//div[@id='titlePage']//div[@data-book='bookTitle' and @lang='xyz']"
            );
            var classesAsSaved = titlePageTitle.GetAttribute("class");

            // What the first Edit visit does (PrepareForEditing -> UpdateEditableAreasOfElement),
            // with no save flag set.
            UpdateLanguageClasses();

            Assert.That(
                titlePageTitle.GetAttribute("class").Split(' '),
                Is.EquivalentTo(classesAsSaved.Split(' ')),
                "Re-running the language-class update on an up-to-date book changed the title page's title, a change nothing writes to disk (BL-17420)"
            );
        }

        [SetUp]
        public void Setup()
        {
            _collectionSettings = new CollectionSettings
            {
                Language1Tag = "xyz",
                Language2Tag = "fr",
                Language3Tag = "es",
                XMatterPackName = "Factory",
            };
            ErrorReport.IsOkToInteractWithUser = false;

            LocalizationManager.UseLanguageCodeFolders = true;
            var localizationDirectory =
                FileLocationUtilities.GetDirectoryDistributedWithApplication(
                    "src/BloomTests/TestLocalization"
                );
            _localizationManager = LocalizationManagerWinforms.Create(
                "en",
                "Bloom",
                "Bloom",
                "1.0.0",
                localizationDirectory,
                TestTempDirectory.LocalizationSettingPath,
                null,
                new string[] { }
            );
        }

        [TearDown]
        public void TearDown()
        {
            _localizationManager.Dispose();
            LocalizationManager.ForgetDisposedManagers();
        }

        [Test]
        public void UpdateContentLanguageClasses_TrilingualBook_AddsBloomTrilingualClassToTranslationGroup()
        {
            var contents =
                @"<html><body><div class='bloom-page  bloom-bilingual'>
						<div class='bloom-translationGroup'>
							<textarea lang='en'></textarea>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            var pageDiv = (SafeXmlElement)
                dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "222",
                "333"
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-bilingual')]",
                    0
                ); //should remove that one
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-trilingual')]",
                    1
                );
        }

        [Test]
        public void PrepareElementsOnPage_HasNonEditableDiv_LeavesAlone()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
						<table class='bloom-translationGroup'> <!-- table is used for vertical alignment of the div on some pages -->
						 <td>
							<div lang='en'>This is some English</div>
						</td>
						</table>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.RawDom.SafeSelectNodes("//div[@class='bloom-page']")[0],
                bookData
            );

            AssertThatXmlIn.Dom(dom.RawDom).HasSpecifiedNumberOfMatchesForXpath("//td/div", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//td/div[@lang='en']", 1);
        }

        [Test]
        public void PrepareElementsOnPage_HasTextAreaInsideTranslationGroup_MakesVernacularAndNationalAndL3()
        {
            var contents =
                @"<html><body><div class='bloom-page bloom-translationGroup'>
						<textarea lang='en'>This is some English</textarea>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)
                    dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn.Dom(dom.RawDom).HasSpecifiedNumberOfMatchesForXpath("//textarea", 4);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//textarea[@lang='en']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//textarea[@lang='fr']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//textarea[@lang='es']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//textarea[@lang='xyz']", 1);
        }

        /// <summary>
        /// this is an abnormal situation, but I did see it (there was another problem with V lang id)
        /// The key challenge for the code is, there's no prototype div to copy.
        /// </summary>
        [Test]
        public void PrepareElementsOnPage_HasEmptyTranslationGroup_MakesVernacularAndNationalAndL3()
        {
            var contents =
                @"<html><body><div class='bloom-page bloom-translationGroup'>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)
                    dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @contenteditable='true' ]",
                    3
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'normal-style') and contains(@class, 'bloom-editable')]",
                    3
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='es']", 1);
        }

        /// <summary>
        /// This is the normal shell book case. PrepareElementsOnPage should create 2 empty divs, one for
        /// each of the active languages in the test settings (we're not setting a third in the BookData here).
        /// The 2 existing divs should still contain their text,
        /// but the new ones should remain empty.
        /// </summary>
        [Test]
        public void PrepareElementsOnPage_FromShell_MakesVernacularAndNationalAndL3Empty()
        {
            var contents =
                @"<html><body><div class='bloom-page numberedPage A5Portrait bloom-monolingual'
							id='f4a22289-1755-4b79-afc1-5d20eaa892fe'>
<div class='marginBox'>
  <div class='bloom-canvas'>
	<img alt='' src='test.png' height='20' width='20'/>
  </div>
  <div class='bloom-translationGroup normal-style'>
	<div style='' class='bloom-editable' contenteditable='true'
		lang='en'>The Mother said, Nurse!
			The Nurse answered.</div>
	<div style='' class='bloom-editable' contenteditable='true'
		lang='tpi'>Mama i tok: Sista.
			Sista i tok: Bai mi stori long yu.</div>
  </div>
</div></div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)
                    dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @contenteditable='true' ]",
                    5
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'normal-style') and contains(@class, 'bloom-editable')]",
                    5
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='es']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='en' and contains(., 'The Mother')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='tpi' and contains(., 'Mama i tok')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@lang='xyz' and contains(., 'The Mother')]");
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@lang='xyz' and contains(., 'Mama i tok')]");
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@lang='fr' and contains(., 'The Mother')]");
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@lang='fr' and contains(., 'Mama i tok')]");
        }

        // Currently a brand new AppearanceSettiings object is in legacy mode, and the code we're testing
        // won't ask it anything once it determines we are in that mode.
        private AppearanceSettings LegacyAppearanceSettings => new AppearanceSettings();

        /// <summary>
        /// The logic is tested below, directly on ShouldNormallyShowEditable().
        /// Here we just need to test the mechanics of adding/removing attributes.
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_Typical_MetadataPage_TurnsOnCorrectLanguages()
        {
            var contents =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup' data-default-languages='N1,N2'>
							<div class='bloom-editable' lang='xyz'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable' lang='es'></div>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            var pageDiv = (SafeXmlElement)
                dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];

            // Here the arguments don't matter much. data-default-languages specifies N1, which means the Metadata1Language should
            // be visible, and N2, which currently turns on L3.
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "222",
                "333"
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='es' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_Legacy_TurnsOnCorrectLanguages()
        {
            var contents =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup' data-default-languages='N1,N2' data-visibility-variable='cover-title-LN-show'>
							<div class='bloom-editable' lang='xyz'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable' lang='es'></div>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];

            // Here the arguments don't matter much. data-default-languages specifies N1, which means the Metadata1Language should
            // be visible, and N2, which currently turns on L3.
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "222",
                "333"
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='es' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_LegacyDataDefault_NotLegacy_SetsVisibilityCodeFromSettings()
        {
            var contentsPattern =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup' data-default-languages='{0}' data-visibility-variable='cover-title-LN-show'>
							<div class='bloom-editable' lang='xyz'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable' lang='es'></div>
                            <div class='bloom-editable' lang='z'></div>
                            <div class='bloom-editable' lang='qed'></div>
							</div>
						</div></body></html>";
            var contents = string.Format(contentsPattern, "V,N1");
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            // Note that we deliberately don't do this: we leave bookData.Language2Tag and Language3Tag null.
            // The appearance system variables called L2 and L3 refer to Metadata1Language and Metadata2Language.
            //bookData.SetMultilingualContentLanguages("xyz", "fr", "es");

            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];

            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"{
  ""cssThemeName"": ""default"",
  ""cover-title-L2-show"": false,
  ""cover-title-L3-show"": true,
  ""cover-topic-show"": true,
  ""cover-languageName-show"": true
}"
            );
            settings._areSettingsConsistentWithFiles = true; // needs to be set to allow the default theme to be used

            // Here the arguments don't matter much. data-default-languages specifies N1, which means the Metadata1Language should
            // be visible, and N2, which currently turns on L3.
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                settings,
                "xyz",
                "fr",
                "es"
            );

            // The settings say that L3 should be visible, so it should be on
            // The settings have nothing to say about L1, so it should be on based on V being in data-default-languages
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='es' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );

            // Try it again with V turned off. This was originally a way to test
            // that the data-default-languages is used as a fall-back when the settings don't specify.
            // Now we have settings for all three languages so that fall-back is never used.
            // I just updated the test to the new behavior.
            contents = string.Format(contentsPattern, "N1,N2");
            dom.RawDom.LoadXml(contents);
            pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            settings.UpdateFromJson(
                @"{
  ""cssThemeName"": ""default"",
  ""cover-title-L2-show"": true,
  ""cover-title-L3-show"": false,
  ""cover-topic-show"": true,
  ""cover-languageName-show"": true
}"
            );

            // Here the arguments don't matter much. data-default-languages specifies N1, which means the Metadata1Language should
            // be visible, and N2, which currently turns on L3.
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                settings,
                "xyz",
                "fr",
                "es"
            );

            // The settings say that L2 should be visible, so it should be on.
            // By default they also say L1 should be.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_TrilingualContentPage_TurnsOnCorrectLanguages()
        {
            var contents =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup'>
							<div class='bloom-editable' lang='xyz'></div>
							<div class='bloom-editable' lang='en'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable' lang='es'></div>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz", /* make trilingual --> */
                "fr",
                "es"
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    3
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='es' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_BilingualContentPage_TurnsOnCorrectLanguages()
        {
            var contents =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup'>
							<div class='bloom-editable' lang='xyz'></div>
							<div class='bloom-editable' lang='en'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable' lang='es'></div>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz", /* makes bilingual --> */
                "fr",
                ""
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-visibility-code-on')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and contains(@class, 'bloom-visibility-code-on')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_MonoLingualBook_AddsBloomMonolingualClassToTranslationGroup()
        {
            var contents =
                @"<html><body><div class='bloom-page bloom-bilingual'>
						<div class='bloom-translationGroup'>
							<textarea lang='en'></textarea>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                null,
                null
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-bilingual')]",
                    0
                ); //should remove that one
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-monolingual')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_BilingualBook_AddsBloomBilingualClassToTranslationGroup()
        {
            var contents =
                @"<html><body><div class='bloom-page  bloom-trilingual'>
						<div class='bloom-translationGroup'>
							<textarea lang='en'></textarea>
							</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "222",
                null
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-monolingual')]",
                    0
                ); //should remove that one
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-bilingual')]",
                    1
                );
        }

        /// <summary>
        /// Checks that elements in bloomDataDiv are updated too
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_BloomDataDiv_ElementsAreUpdatedToo()
        {
            // Setup
            var contents =
                @"<body>
	<div id='bloomDataDiv'>
		<div data-book='styleNumberSequence' lang='*'>
			0
		</div>
		<div data-book='coverImageDescription' lang='*'>
			<div data-languagetipcontent='Portuguese' aria-label='false' role='textbox' spellcheck='true' tabindex='0' class='bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on' contenteditable='true' lang='pt'>
				<p>An Image Description in a language that is not one of the languages of the book</p>
			</div>

			<div data-languagetipcontent='XYZ' aria-label='false' role='textbox' spellcheck='true' tabindex='0' class='bloom-editable ImageDescriptionEdit-style bloom-visibility-code-on' contenteditable='true' lang='xyz'>
				<p>An Image Description in Language 1</p>
			</div>

			<div style='' class='bloom-editable ImageDescriptionEdit-style' contenteditable='true' lang='z'>
				<p></p>
			</div>

			<div data-languagetipcontent='English' aria-label='false' role='textbox' spellcheck='true' tabindex='0' style='' class='bloom-editable ImageDescriptionEdit-style bloom-contentNational1' contenteditable='true' lang='en'>
				<p></p>
			</div>
		</div>
		<!-- End of bloomDataDiv -->

		<div class='bloom-page  bloom-trilingual'>
			<div class='bloom-translationGroup'>
				<div data-languagetipcontent='Portuguese' aria-label='false' role='textbox' spellcheck='true' tabindex='0' class='bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on' contenteditable='true' lang='pt'>
					<p>An Image Description in a language that is not one of the languages of the book</p>
				</div>
			</div>
			<div class='bloom-translationGroup'>
				<div data-languagetipcontent='XYZ' aria-label='false' role='textbox' spellcheck='true' tabindex='0' class='bloom-editable ImageDescriptionEdit-style bloom-visibility-code-on' contenteditable='true' lang='xyz'>
					<p>An Image Description in Language 1</p>
				</div>
			</div>
		</div>
	</div>
</body>";

            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var bodyDiv = (SafeXmlElement)dom.SafeSelectNodes("//body")[0];

            // System under test
            TranslationGroupManager.UpdateContentLanguageClasses(
                bodyDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "222",
                null
            );

            // Verification
            var bloomDataDivImageDescription = (SafeXmlElement)
                dom.SafeSelectNodes(
                    "//div[@id='bloomDataDiv']/div[@data-book='coverImageDescription']/div[@lang='pt']"
                )[0];
            var classString = bloomDataDivImageDescription.GetAttribute("class");
            Assert.IsFalse(
                classString.Contains("bloom-content"),
                "Div should have out-of-date bloom-content1 class removed"
            );

            var pageNonL1ImageDescription = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class, 'bloom-page')]/div/div[@lang='pt']")[0];
            classString = pageNonL1ImageDescription.GetAttribute("class");
            Assert.IsFalse(
                classString.Contains("bloom-content"),
                "Div should have out-of-date bloom-content1 class removed"
            );

            var pageL1ImageDescription = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class, 'bloom-page')]/div/div[@lang='xyz']")[
                    0
                ];
            classString = pageL1ImageDescription.GetAttribute("class");
            Assert.IsTrue(
                classString.Contains("bloom-content1"),
                "L1 Div should have bloom-content1 class added"
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-content1')]",
                    2
                ); // Should remove content1 off the "pt" versions in the dataDiv and the page, but keep the "xyz" (Lang1) ones in both the dataDiv and page
        }

        /// <summary>
        /// the editmode.css rule that lets us simulate the HTML5 "placeholder" attribute with a "data-placeholder"
        /// cannot reach up to the partent of the div, so it needs to be on the prototype child. But since the prototype these days is usually lang 'x' it is getting
        /// deleted before we can make use of it. So more now, we are putting the data-placeholder on the partent and make sure we copy it to children.
        /// </summary>
        [Test]
        public void PrepareElementsInPageOrDocument_TranslationGroupHasPlaceHolder_PlaceholderCopiedToNewChildren()
        {
            var contents =
                @"<html><body><div class='bloom-page  bloom-trilingual'>
								<div class='bloom-translationGroup normal-style' data-placeholder='copy me' >
								</div>
						</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            bookData.SetMultilingualContentLanguages("xyz", "fr", "es");

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @contenteditable='true' ]",
                    3
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'normal-style') and contains(@class, 'bloom-editable')]",
                    3
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and @data-placeholder='copy me']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr' and @data-placeholder='copy me']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='es' and @data-placeholder='copy me']",
                    1
                );
        }

        [Test]
        public void PrepareElementsOnPage_HasLabelElementInsideTranslationGroup_LeavesUntouched()
        {
            var contents =
                @"<html><body><div class='bloom-page bloom-translationGroup'>
						<label class='bloom-bubble'>something helpful</label>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//label[@class='bloom-bubble']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//label[@class='bloom-bubble' and text()='something helpful']",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_PrototypeHasUnderlinedText_CopyHasNone()
        {
            var contents =
                @"<html><body><div class='bloom-page numberedPage A5Portrait bloom-monolingual'
							id='f4a22289-1755-4b79-afc1-5d20eaa892fe'>
							<div class='marginBox'>
							  <div class='bloom-translationGroup normal-style'>
								<div style='' class='bloom-editable plain-style' contenteditable='true'
									lang='en'>The <i>Mother</i> said, <u>Nurse!</u>
										The Nurse <b>answered</b>.</div>
							</div></div></div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'plain-style') and contains(@class, 'bloom-editable')]",
                    4
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='es']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='en' and contains(., 'The Mother')]",
                    1
                );
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='fr']/u");
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='fr']/b");
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='fr']/i");
        }

        [Test]
        public void UpdateContentLanguageClasses_PrototypeElementHasImageContainer_ImageContainerCopiedToNewSibling()
        {
            // Not sure what the image container is doing here; there shouldn't be either an image container or a
            // bloom-canvas inside a bloom-editable. It passes as-is, so I decided to leave it.
            const string contents =
                @"<html><body><div class='bloom-page'>
										<div class='bloom-translationGroup normal-style'>
											<div class='bloom-editable plain-style' lang='123'>
												Do not copy me.
												<br>Do not copy me.</br>
												<p>Do not copy me.</p>
												<div class='bloom-imageContainer'>
													<img src='foo.png'></img>
													<div contentEditable='true' class='caption'>Do not copy me</div>
												</div>
												Do not copy me.
												<p>Do not copy me.</p>
												<p class='foo bloom-cloneToOtherLanguages bar'>Do copy me.</p>
											</div>
										</div>
									</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'plain-style') and contains(@class, 'bloom-editable')]",
                    4
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            //the added french should have all the structure including a copy of the image container div, but none of the text except from the bloom-cloneToOtherLanguages paragraph
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']/div/img[@src='foo.png']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']/div/div[@contentEditable='true']",
                    1
                );
            //should clear out the caption text (using a raw contentEditable for the caption just becuase bloom-editables inside of bloom-editables is beyond my ambitions at the moment.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']/div/div[contains(@class,'caption') and @contentEditable='true' and not(text())]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']/*[contains(text(),'Do not')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']//br", 0);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']//p[not(contains(@class,'bloom-cloneToOtherLanguages'))]",
                    0
                ); // get rid of all paragraphs, except for...
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']//p[contains(@class,'bloom-cloneToOtherLanguages')]",
                    1
                ); // the one with "bloom-cloneToOtherLanguages"
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='fr']/*[contains(text(),'Do copy me')]",
                    1
                );
        }

        [Test]
        public void PrepareDataBookTranslationGroups_PlaceholdersCreatedAsNeeded()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
								<div class='bloom-translationGroup'>
										<div class='bloom-editable' data-book='bookTitle' lang='en'>Some English</div>
								</div>
						</div></body></html>";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);

            var languages = new string[] { "en", "es", "fr" };
            TranslationGroupManager.PrepareDataBookTranslationGroups(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                languages
            );

            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable')]",
                    3
                );
            AssertThatXmlIn.Dom(dom).HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']", 1);
            AssertThatXmlIn.Dom(dom).HasSpecifiedNumberOfMatchesForXpath("//div[@lang='es']", 1);
            //should touch the existing one
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='en' and text()='Some English']",
                    1
                );
        }

        [Test]
        public void ShouldNormallyShowEditable_SituationsWhereVernacularShouldBeShown()
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "V" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the vernacular "
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "N1", "V" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the vernacular "
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new string[] { },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages is empty, so should default to 'auto', which always includes vernacular "
            );

            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages is empty, so should default to 'auto', which always includes vernacular "
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "auto" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages is auto, which always includes vernacular "
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "AUTO" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages is AUTO, which always includes vernacular "
            );
        }

        [Test]
        public void ShouldNormallyShowEditable_SituationsWhereVernacularShouldNotBeShown()
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "N1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the vernacular "
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the vernacular "
            );
        }

        [Test]
        public void ShouldNormallyShowEditable_SituationsWhereFirstNationalLanguageShouldNotBeShown()
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "V" },
                    "fr",
                    "",
                    bookData
                ),
                "The data-default-languages calls only for the vernacular "
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "V" },
                    "fr",
                    "",
                    bookData
                ),
                "The data-default-languages calls only for the vernacular "
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the second national language only "
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "auto" },
                    "es",
                    "",
                    bookData
                ),
                "Bilingual, the second language is set to the second national language."
            );
        }

        [Test]
        public void ShouldNormallyShowEditable_SituationsWhereNationalLanguagesShouldBeShown()
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            bookData.SetMultilingualContentLanguages("xyz", "fr", "es");
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "V", "N1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the vernacular and n1"
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "N1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the n1; it should show."
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "N1", "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for both national languages"
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "N1", "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for both national languages"
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "auto" },
                    "fr",
                    "es",
                    bookData
                ),
                "Auto and Trilingual, so should show all three languages."
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "auto" },
                    "fr",
                    "es",
                    bookData
                ),
                "Auto and Trilingual, so should show all three languages."
            );
            bookData.SetMultilingualContentLanguages("xyz");
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "N1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the N1; it should show, even when not in the auto list."
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "N1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the N1; it should show, even when not in the auto list."
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the N1; it should show, even when not in the auto list."
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "N2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the N1; it should show, even when not in the auto list."
            );
        }

        // CL1, CL2 and CL3 name the collection's languages, whatever the toolbar checks: here the
        // toolbar's first language is the collection's L2, French. The role goes through
        // ProcessLanguageList, as a group's data-default-languages does.
        [TestCase("xyz", "CL1", true)]
        [TestCase("fr", "CL1", false)]
        [TestCase("fr", "V", true)]
        [TestCase("xyz", "V", false)]
        [TestCase("fr", "CL2", true)]
        [TestCase("es", "CL3", true)]
        [TestCase("fr", "CL3", false)]
        public void ShouldNormallyShowEditable_CollectionLanguageRoles(
            string lang,
            string role,
            bool expected
        )
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            bookData.SetMultilingualContentLanguages("fr");
            // sanity check: the toolbar's first language is not the collection's first
            Assert.That(bookData.Language1.Tag, Is.EqualTo("fr"));
            Assert.That(_collectionSettings.Language1Tag, Is.EqualTo("xyz"));

            Assert.That(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    lang,
                    TranslationGroupManager.ProcessLanguageList(role, bookData),
                    "",
                    "",
                    bookData
                ),
                Is.EqualTo(expected),
                $"Should a box in {lang} show for {role}?"
            );
        }

        // A box shown for CL1 may be in a language the toolbar has not checked, so the book's languages
        // do not give the group one; it must still be made, and run right to left when that language does.
        [Test]
        public void PrepareElementsInPageOrDocument_CL1WhenToolbarLacksCollectionL1_MakesAndShowsItsBox()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup' id='cl1' data-default-languages='CL1'>
						<div class='bloom-editable' lang='fr'><p>French</p></div>
					</div>
					<div class='bloom-translationGroup' id='n1' data-default-languages='N1'>
						<div class='bloom-editable' lang='fr'><p>French</p></div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            bookData.SetMultilingualContentLanguages("fr");
            _collectionSettings.Language1.IsRightToLeft = true;
            // sanity check: the book's languages leave out the collection's first
            Assert.That(
                bookData.GetAllBookLanguageCodes(includeMetaData2: true),
                Does.Not.Contain("xyz")
            );
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];

            TranslationGroupManager.PrepareElementsInPageOrDocument(pageDiv, bookData);
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "fr",
                "",
                ""
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='cl1']/div[@lang='xyz' and contains(@class, 'bloom-visibility-code-on') and contains(@class, 'bloom-contentCL1') and @dir='rtl']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='cl1']/div[@lang='fr' and not(contains(@class, 'bloom-visibility-code-on'))]",
                    1
                );
            // A group that does not use CL1 gets no box in a language the book does not use.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@id='n1']/div[@lang='xyz']", 0);
        }

        // A table made in one collection keeps its cells' roles when the book is translated in
        // another, as a derivative is: a cell set to L1 shows the new collection's L1, and one set to
        // L1 and L2 shows the new collection's L1 and L2, though the cells only had boxes in the old
        // collection's languages (here English and German).
        [Test]
        public void PrepareElementsInPageOrDocument_CellRolesFromAnotherCollection_ShowThisCollectionsLanguages()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup' id='l1' data-default-languages='CL1'>
						<div class='bloom-editable' lang='en'><p>Apple</p></div>
					</div>
					<div class='bloom-translationGroup' id='l1l2' data-default-languages='CL1,N1'>
						<div class='bloom-editable' lang='en'><p>Pear</p></div>
						<div class='bloom-editable' lang='de'><p>Birne</p></div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            bookData.SetMultilingualContentLanguages("xyz");
            // sanity check: the cells have no box in this collection's languages yet
            Assert.That(
                dom.SafeSelectNodes("//div[@lang='xyz' or @lang='fr']").Length,
                Is.EqualTo(0)
            );
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];

            TranslationGroupManager.PrepareElementsInPageOrDocument(pageDiv, bookData);
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "",
                ""
            );

            Assert.That(
                ShownLanguagesOf(dom, "l1"),
                Is.EqualTo(new[] { "xyz" }),
                "A cell set to L1 should show this collection's L1"
            );
            Assert.That(
                ShownLanguagesOf(dom, "l1l2"),
                Is.EquivalentTo(new[] { "xyz", "fr" }),
                "A cell set to L1 and L2 should show this collection's L1 and L2"
            );
            // The old collection's text is kept, hidden, for a book that goes back there.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='l1l2']/div[@lang='de' and not(contains(@class, 'bloom-visibility-code-on'))]/p[text()='Birne']",
                    1
                );
        }

        // The languages of the boxes that a translation group shows, in document order.
        private static string[] ShownLanguagesOf(HtmlDom dom, string groupId)
        {
            return dom.SafeSelectNodes(
                    $"//div[@id='{groupId}']/div[contains(@class, 'bloom-visibility-code-on')]"
                )
                .Cast<SafeXmlElement>()
                .Select(box => box.GetAttribute("lang"))
                .ToArray();
        }

        [Test]
        public void ShouldNormallyShowEditable_SituationsWhereNumberedLanguagesShouldBeShown()
        {
            var bookData = new BookData(
                new HtmlDom("<html><body></body></html>"),
                _collectionSettings,
                null
            );
            bookData.SetMultilingualContentLanguages("xyz", "fr", "es");
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "L1" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the L1"
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "L2" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the L2."
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "L3" },
                    "",
                    "",
                    bookData
                ),
                "The data-default-languages calls for the L3."
            );
            bookData.SetMultilingualContentLanguages("fr");
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "xyz",
                    new[] { "L1" },
                    "",
                    "",
                    bookData
                ),
                "xyz is not L1"
            );
            Assert.IsTrue(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "L1" },
                    "",
                    "",
                    bookData
                ),
                "French is L1, should show"
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "fr",
                    new[] { "L2" },
                    "",
                    "",
                    bookData
                ),
                "No language is currently L2."
            );
            Assert.IsFalse(
                TranslationGroupManager.ShouldNormallyShowEditable(
                    "es",
                    new[] { "L3" },
                    "",
                    "",
                    bookData
                ),
                "No language is currently L3."
            );
        }

        [Test]
        public void PrepareElementsInPageOrDocument_TransfersNormalStyleCorrectly()
        {
            var contents =
                @"<html><body><div class='bloom-page' >
						<div class='bloom-translationGroup normal-style'>
							<div class='bloom-editable plain-style' lang='xyz'></div>
							<div class='bloom-editable' lang='en'></div>
							<div class='bloom-editable' lang='fr'></div>
							<div class='bloom-editable fancy-style' lang='es'></div>
							<div lang='pt'>not editable</div>
						</div>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'normal-style') and contains(@class, 'bloom-editable')]",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'plain-style') and contains(@class, 'bloom-editable')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'fancy-style') and contains(@class, 'bloom-editable')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-translationGroup']/div",
                    5
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-translationGroup']/div[not(contains(@class, 'bloom-editable') or contains(@class, 'normal-style'))]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'normal-style') and contains(@class, 'bloom-translationGroup')]",
                    0
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-translationGroup']", 1);
        }

        [Test]
        public void PrepareElementsInPageOrDocument_HasGenerateTranslationsDiv_GeneratesTranslations()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
						<div class='bloom-translationGroup'>
							<div class='bloom-editable' lang='en' data-generate-translations='true' data-i18n='Test.L10N.ID'>English Text</div>
						</div>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@data-generate-translations]", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@data-i18n]", 1);

            //SUT
            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-translationGroup']", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@data-generate-translations]");
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@data-i18n]");
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-translationGroup']/div",
                    5
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable')]",
                    5
                );
            // We start with an English div
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='en' and text()='English Text']",
                    1
                );
            // These three are included because they are languages of the collection. (We also have a translation for French.)
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='fr' and not(text())]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='xyz' and not(text())]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='es' and text()='Spanish Text']",
                    1
                );
            // This one is included because we have a translation available
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='zh-CN' and text()='Chinese Text']",
                    1
                );
        }

        [Test]
        public void PrepareElementsInPageOrDocument_HasGenerateTranslationsDiv_UnderThaiFormat_TagsTranslationsWithTheirLanguage()
        {
            // BL-16945: under th-TH, the generated translations got lang='' instead of their language.
            var contents =
                @"<html><body><div class='bloom-page'>
						<div class='bloom-translationGroup'>
							<div class='bloom-editable' lang='en' data-generate-translations='true' data-i18n='Test.L10N.ID'>English Text</div>
						</div>
					</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var originalCulture = CultureInfo.CurrentCulture;
            try
            {
                CultureInfo.CurrentCulture = new CultureInfo("th-TH");

                //SUT
                TranslationGroupManager.PrepareElementsInPageOrDocument(
                    (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                    bookData
                );
            }
            finally
            {
                CultureInfo.CurrentCulture = originalCulture;
            }

            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div/div[contains(@class, 'bloom-editable') and @lang='es' and text()='Spanish Text']",
                    1
                );
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='']");
        }

        [Test]
        public void FixDuplicateLanguageDivs_HandlesEmptyDivs()
        {
            var contents =
                @"<div class='bloom-page' >
			<div class='bloom-translationGroup normal-style'>
				<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'></div>
				<div class='bloom-editable' lang='en'></div>
				<div class='bloom-editable' lang='fr'></div>
				<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'></div>
			</div>
		</div>";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-translationGroup')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-editable']", 3);
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='xyz']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='en']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='fr']",
                    1
                );
        }

        [Test]
        public void FixDuplicateLanguageDivs_HandlesEmptySecondDiv()
        {
            var contents =
                @"<div class='bloom-page' >
			<div class='bloom-translationGroup normal-style'>
				<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'>Xyz text</div>
				<div class='bloom-editable' lang='en'>English text</div>
				<div class='bloom-editable' lang='fr'>French text</div>
				<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'></div>
			</div>
		</div>";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-translationGroup')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-editable']", 3);
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='xyz' and contains(., 'Xyz text')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='en']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='fr']",
                    1
                );
        }

        [Test]
        public void FixDuplicateLanguageDivs_HandlesEmptyFirstDiv()
        {
            var contents =
                @"<div class='bloom-page' >
			<div class='bloom-translationGroup normal-style'>
				<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'></div>
				<div class='bloom-editable' lang='en'>English text</div>
				<div class='bloom-editable' lang='fr'>French text</div>
				<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'>Xyz text</div>
			</div>
		</div>";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-translationGroup')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-editable']", 3);
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='xyz' and contains(., 'Xyz text')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='en']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='fr']",
                    1
                );
        }

        // A block whose only content is an inline (Word-style) image has no text in it, so if
        // FixDuplicateLanguageDivs judged it empty by InnerText alone, it would delete the
        // picture along with the div. A person who put a picture there and typed nothing beside
        // it would find the picture gone.
        [Test]
        public void FixDuplicateLanguageDivs_KeepsADivWhoseOnlyContentIsAnInlineImage()
        {
            var contents = """
                <div class='bloom-page'>
                	<div class='bloom-translationGroup normal-style'>
                		<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p></p></div>
                		<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'></div>
                	</div>
                </div>
                """;
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            // Sanity check: the div with the picture has no text of its own, so by InnerText it
            // looks empty.
            var withThePicture = (SafeXmlElement)
                dom.SafeSelectNodes("//div[@data-languagetipcontent='First']")[0];
            Assert.That(withThePicture.InnerText.Trim(), Is.Empty);

            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );

            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']//img[@src='bird.png']",
                    1
                );
        }

        // Duplicating a block and never typing in the copy leaves a duplicate that holds only a copy
        // of the picture the first block already has, plus its empty paragraph. Removing it loses
        // nothing. Merging it would put that empty paragraph at the end of the block as a blank line.
        [Test]
        public void FixDuplicateLanguageDivs_RemovesADuplicateHoldingOnlyACopyOfTheSamePicture()
        {
            var contents = """
                <div class='bloom-page'>
                	<div class='bloom-translationGroup normal-style'>
                		<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p>First Xyz text</p></div>
                		<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p></p></div>
                	</div>
                </div>
                """;
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            // Sanity check: the duplicate has a picture but no text.
            var duplicate = (SafeXmlElement)
                dom.SafeSelectNodes("//div[@data-languagetipcontent='Second']")[0];
            Assert.That(duplicate.InnerText.Trim(), Is.Empty);
            Assert.That(duplicate.SafeSelectNodes(".//img").Length, Is.EqualTo(1));

            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );

            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and @data-languagetipcontent='First']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']//img[@src='bird.png']", 1);
            AssertThatXmlIn.Dom(dom).HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']/p", 1);
        }

        // Two duplicates that both hold only the same picture: one of them goes, and the picture
        // stays, once.
        [Test]
        public void FixDuplicateLanguageDivs_TwoPictureOnlyDuplicatesOfOnePicture_KeepsThePictureOnce()
        {
            var contents = """
                <div class='bloom-page'>
                	<div class='bloom-translationGroup normal-style'>
                		<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p></p></div>
                		<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p></p></div>
                	</div>
                </div>
                """;
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);

            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );

            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='xyz']//img[@src='bird.png']", 1);
        }

        // Duplicating a block gives both copies the same picture. Neither block is empty, so
        // FixDuplicateLanguageDivs merges the second into the first. It must not append the
        // second block's copy of the picture, or the reader would see the picture twice.
        [Test]
        public void FixDuplicateLanguageDivs_MergeDoesNotRepeatTheSameInlineImage()
        {
            var contents = """
                <div class='bloom-page'>
                	<div class='bloom-translationGroup normal-style'>
                		<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p>First Xyz text</p></div>
                		<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'><div class='bloom-inlineImage bloom-inlineImageRight bloom-preventRemoval' data-bloom-inline-image-id='abc' contenteditable='false'><img src='bird.png' /></div><p>Second Xyz text</p></div>
                	</div>
                </div>
                """;
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            // Sanity check: both blocks have text, so neither can be dropped as empty, and each
            // holds a copy of the same picture.
            Assert.That(
                dom.SafeSelectNodes("//div[@lang='xyz']//img[@src='bird.png']").Length,
                Is.EqualTo(2)
            );

            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );

            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='xyz']//img[@src='bird.png']",
                    1
                );
            // The text of both blocks is kept. Only the second copy of the picture is dropped.
            var merged = dom.SafeSelectNodes("//div[@lang='xyz']")[0].InnerText;
            Assert.That(merged, Does.Contain("First Xyz text"));
            Assert.That(merged, Does.Contain("Second Xyz text"));
        }

        [Test]
        public void FixDuplicateLanguageDivs_HandlesNonemptyDivs()
        {
            var contents =
                @"<div class='bloom-page' >
			<div class='bloom-translationGroup normal-style'>
				<div class='bloom-editable' data-languagetipcontent='First' lang='xyz'>First Xyz text</div>
				<div class='bloom-editable' lang='en'>English text</div>
				<div class='bloom-editable' lang='fr'>French text</div>
				<div class='bloom-editable' data-languagetipcontent='Second' lang='xyz'>Second Xyz text</div>
			</div>
		</div>";
            var dom = SafeXmlDocument.Create();
            dom.LoadXml(contents);
            TranslationGroupManager.FixDuplicateLanguageDivs(
                (SafeXmlElement)
                    dom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")[0],
                "xyz"
            );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class, 'bloom-translationGroup')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@class='bloom-editable']", 3);
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='xyz' and contains(., 'First Xyz text"
                        + System.Environment.NewLine
                        + "Second Xyz text')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='en']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-editable' and @lang='fr']",
                    1
                );
        }

        [Test]
        public void SortTranslationGroups_YieldsExpectedOrder()
        {
            var doc = SafeXmlDocument.Create();
            var input = new List<SafeXmlElement>();
            for (int i = 0; i < 7; i++)
            {
                var div = doc.CreateElement("div");
                input.Add(div);
                div.SetAttribute("data-which", i.ToString());
            }

            input[1].SetAttribute("tabindex", "4");
            input[3].SetAttribute("tabindex", "2");
            input[5].SetAttribute("tabindex", "3");
            input[6].SetAttribute("tabindex", "1");
            var output = TranslationGroupManager.SortTranslationGroups(input);
            // Bafflingly, this assert seems to work for any pair of items from the list.
            //Assert.That(output[0], Is.EqualTo(input[6]));
            Assert.That(output[0].Equals(input[6]));
            Assert.That(output[1].Equals(input[3]));
            Assert.That(output[2].Equals(input[5]));
            Assert.That(output[3].Equals(input[1]));
            Assert.That(output[4].Equals(input[0]));
            Assert.That(output[5].Equals(input[2]));
            Assert.That(output[6].Equals(input[4]));
        }

        [Test]
        public void AddThemeVisibleOrderClass_NoSiblings_AddsContentFirst()
        {
            var doc = SafeXmlDocument.Create();
            var tg = doc.CreateElement("div");
            tg.SetAttribute("class", "bloom-translationGroup");
            doc.AppendChild(tg);
            var editableIrrelevant = doc.CreateElement("div");
            editableIrrelevant.SetAttribute("class", "bloom-editable");
            tg.AppendChild(editableIrrelevant);
            editableIrrelevant.SetAttribute("lang", "qaa");
            tg.SetAttribute("data-visibility-variable", "cover-title-LN-show");
            var editable = doc.CreateElement("div");
            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            tg.AppendChild(editable);

            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "fr",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Does.Contain("bloom-contentFirst"));

            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "en",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Does.Contain("bloom-contentFirst"));

            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "tpi",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Does.Contain("bloom-contentFirst"));
        }

        [Test]
        public void AddThemeVisibleOrderClass_SiblingL1_AddsContentSecond()
        {
            var doc = SafeXmlDocument.Create();
            var tg = doc.CreateElement("div");
            tg.SetAttribute("class", "bloom-translationGroup");
            doc.AppendChild(tg);
            tg.SetAttribute("data-visibility-variable", "cover-title-LN-show");
            var editable = doc.CreateElement("div");
            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            tg.AppendChild(editable);
            tg.AppendChild(doc.CreateWhitespace("  "));
            var editableFirst = doc.CreateElement("div");
            editableFirst.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            tg.AppendChild(editableFirst);
            editableFirst.SetAttribute("lang", "fr");
            // We don't want to have to implement SafeXmlDocument.CreateWhitespace, so we'll just
            // wrap the editable element instead of creating a SafeXmlDocument to start with.
            // No fair trying "fr" since that occurs on sibling
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "en",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Does.Contain("bloom-contentSecond"));
            Assert.That(editable.GetAttribute("class"), Does.Not.Contain("bloom-contentFirst"));

            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "tpi",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Does.Contain("bloom-contentSecond"));
            Assert.That(editable.GetAttribute("class"), Does.Not.Contain("bloom-contentFirst"));
        }

        /// <summary>
        /// This started life as a test of the AddThemeVisibleOrderClass method, but we needed at least
        /// one test that tested it along with setting visibility classes, since there was a problem
        /// when we didn't finish setting all the visibility classes before working on contentFirst etc.
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_SiblingL1AndL2_AddsContentThird()
        {
            var doc = SafeXmlDocument.Create();
            var body = doc.CreateElement("body");
            doc.AppendChild(body);
            var tg = doc.CreateElement("div");
            tg.SetAttribute("class", "bloom-translationGroup");
            body.AppendChild(tg);
            tg.SetAttribute("data-visibility-variable", "cover-title-LN-show");
            var editableThird = doc.CreateElement("div");
            editableThird.SetAttribute("class", "bloom-editable");
            editableThird.SetAttribute("lang", "es");
            tg.AppendChild(editableThird);
            tg.AppendChild(doc.CreateWhitespace("  "));
            var editableFirst = doc.CreateElement("div");
            editableFirst.SetAttribute("class", "bloom-editable");
            tg.AppendChild(editableFirst);
            editableFirst.SetAttribute("lang", "xyz");
            var editableSecond = doc.CreateElement("div");
            editableSecond.SetAttribute("class", "bloom-editable");
            tg.AppendChild(editableSecond);
            editableSecond.SetAttribute("lang", "fr");
            var editableNone = doc.CreateElement("div");
            editableNone.SetAttribute("class", "bloom-editable");
            tg.AppendChild(editableNone);
            editableNone.SetAttribute("lang", "tpi");

            editableThird.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            var bookData = new BookData(new HtmlDom(doc), _collectionSettings, null);
            bookData.SetMultilingualContentLanguages("xyz");
            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"{
  ""cssThemeName"": ""default"",
""cover-title-L1-show"": true,
  ""cover-title-L2-show"": true,
  ""cover-title-L3-show"": true
}"
            );
            settings.SetConsistentWithFiles();
            // We don't want to have to implement SafeXmlDocument.CreateWhitespace, so we'll just
            // wrap the body element instead of creating a SafeXmlDocument to start with.
            TranslationGroupManager.UpdateContentLanguageClasses(
                body,
                bookData,
                settings,
                "xyz",
                "fr",
                "es"
            );
            Assert.That(editableThird.GetAttribute("class"), Does.Contain("bloom-contentThird"));
            Assert.That(
                editableThird.GetAttribute("class"),
                Does.Not.Contain("bloom-contentFirst")
            );
            Assert.That(
                editableThird.GetAttribute("class"),
                Does.Not.Contain("bloom-contentSecond")
            );
            Assert.That(
                editableThird.GetAttribute("class"),
                Does.Contain("bloom-visibility-code-on")
            );

            Assert.That(
                editableFirst.GetAttribute("class"),
                Does.Contain("bloom-visibility-code-on")
            );
            Assert.That(editableFirst.GetAttribute("class"), Does.Contain("bloom-contentFirst"));
            Assert.That(
                editableFirst.GetAttribute("class"),
                Does.Not.Contain("bloom-contentSecond")
            );
            Assert.That(
                editableFirst.GetAttribute("class"),
                Does.Not.Contain("bloom-contentThird")
            );

            Assert.That(
                editableSecond.GetAttribute("class"),
                Does.Contain("bloom-visibility-code-on")
            );
            Assert.That(
                editableSecond.GetAttribute("class"),
                Does.Not.Contain("bloom-contentFirst")
            );
            Assert.That(editableSecond.GetAttribute("class"), Does.Contain("bloom-contentSecond"));
            Assert.That(
                editableSecond.GetAttribute("class"),
                Does.Not.Contain("bloom-contentThird")
            );

            Assert.That(
                editableNone.GetAttribute("class"),
                Does.Not.Contain("bloom-visibility-code-on")
            );
            Assert.That(editableNone.GetAttribute("class"), Does.Not.Contain("bloom-contentFirst"));
            Assert.That(
                editableNone.GetAttribute("class"),
                Does.Not.Contain("bloom-contentSecond")
            );
            Assert.That(editableNone.GetAttribute("class"), Does.Not.Contain("bloom-contentThird"));
        }

        [Test]
        public void AddThemeVisibleOrderClass_NotVisible_Or_Irrelevant_AddsNothing()
        {
            var doc = SafeXmlDocument.Create();
            var tg = doc.CreateElement("div");
            tg.SetAttribute("class", "bloom-translationGroup");
            doc.AppendChild(tg);
            tg.SetAttribute("data-visibility-variable", "cover-title-LN-show");
            var editable = doc.CreateElement("div");
            editable.SetAttribute("class", "bloom-editable");
            tg.AppendChild(editable);
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "fr",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Is.EqualTo("bloom-editable"));

            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "en",
                "fr",
                "en",
                "tpi"
            );

            Assert.That(editable.GetAttribute("class"), Is.EqualTo("bloom-editable"));
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "tpi",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(editable.GetAttribute("class"), Is.EqualTo("bloom-editable"));

            editable.SetAttribute("class", "bloom-editable bloom-visibility-code-on");
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                true, // will do nothing in legacy mode
                "fr",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(
                editable.GetAttribute("class"),
                Is.EqualTo("bloom-editable bloom-visibility-code-on")
            );

            tg.RemoveAttribute("data-visibility-variable"); // will do nothing without this (not in appearance system)
            TranslationGroupManager.AddThemeVisibleOrderClass(
                editable,
                false,
                "fr",
                "fr",
                "en",
                "tpi"
            );
            Assert.That(
                editable.GetAttribute("class"),
                Is.EqualTo("bloom-editable bloom-visibility-code-on")
            );
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasNoTextBlock_False()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml("<html><body><div class='bloom-page'></div></body></html>");
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(
                TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false),
                Is.False
            );
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithNoDataDefaultLangs_True()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false), Is.True);
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithN1_False()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' data-default-languages='N1'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(
                TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false),
                Is.False
            );
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithVN1_True()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' data-default-languages='V,N1'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false), Is.True);
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithVN1_AndDataVisibilityVariable_False()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' data-default-languages='V,N1' data-visibility-variable='cover-title-LN-show'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(
                TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false),
                Is.False
            );
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithVN1_AndDataVisibilityVariable_Legacy_True()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' data-default-languages='V,N1' data-visibility-variable='cover-title-LN-show'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(TranslationGroupManager.IsPageAffectedByLanguageMenu(page, true), Is.True);
        }

        [Test]
        public void IsPageAffectedByLanguageMenu_HasTextBlockWithN1_AndOneWithAuto_True()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' data-default-languages='N1'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
   <div class='bloom-translationGroup' data-default-languages='auto'>
       <div class='bloom-editable' lang='xyz'></div>
   </div>
</div></body></html>"
            );
            var page = (SafeXmlElement)doc.SelectSingleNode("//div[contains(@class,'bloom-page')]");
            Assert.That(TranslationGroupManager.IsPageAffectedByLanguageMenu(page, false), Is.True);
        }

        [Test]
        public void MakeElementWithLanguageForOneGroup_TableInText_NotCopiedToNewLanguage()
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                @"
<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' id='outer'>
       <div class='bloom-editable normal-style' lang='en'><p>Above</p><div class='bloom-table bloom-tableInText' contenteditable='false'><div class='bloom-cell'><div class='bloom-translationGroup'><div class='bloom-editable' lang='en'><p>Cell</p></div></div></div></div><p>Below</p></div>
   </div>
</div></body></html>"
            );
            var group = (SafeXmlElement)doc.SelectSingleNode("//div[@id='outer']");
            // Sanity check: the English box holds the table.
            AssertThatXmlIn
                .Element(group)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "./div[@lang='en']/div[contains(@class,'bloom-tableInText')]",
                    1
                );

            var french = TranslationGroupManager.MakeElementWithLanguageForOneGroup(group, "fr");

            Assert.That(french.GetAttribute("lang"), Is.EqualTo("fr"));
            Assert.That(
                french.SafeSelectNodes(".//div[contains(@class,'bloom-table')]"),
                Is.Empty,
                "The new language's box should not get a copy of the table in the English text"
            );
            // And the English box still has its table.
            AssertThatXmlIn
                .Element(group)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "./div[@lang='en']/div[contains(@class,'bloom-tableInText')]",
                    1
                );
        }

        [Test]
        public void UpdateContentLanguageClasses_TableInTextOfLanguageTurnedOff_StaysInItsHiddenBox()
        {
            var contents =
                @"<html><body><div class='bloom-page'>
   <div class='bloom-translationGroup' id='outer'>
       <div class='bloom-editable bloom-visibility-code-on' lang='xyz'><p>Shown</p></div>
       <div class='bloom-editable bloom-visibility-code-on' lang='fr'><p>Above</p><div class='bloom-table bloom-tableInText' contenteditable='false'><div class='bloom-cell'><div class='bloom-translationGroup'><div class='bloom-editable' lang='fr'><p>Cell</p></div></div></div></div><p>Below</p></div>
   </div>
</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);
            var pageDiv = (SafeXmlElement)
                dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            // Sanity check: French is showing, with the table in its text.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='outer']/div[@lang='fr' and contains(@class,'bloom-visibility-code-on')]/div[contains(@class,'bloom-tableInText')]",
                    1
                );

            // Only the vernacular is a content language now, so French is turned off.
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                null,
                null
            );

            // The French box, which holds the table, is hidden, so the table is hidden with it.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='outer']/div[@lang='fr' and not(contains(@class,'bloom-visibility-code-on'))]/div[contains(@class,'bloom-tableInText')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='outer']/div[@lang='xyz' and contains(@class,'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-tableInText')]",
                    1
                );
        }

        [Test]
        public void MakeElementWithLanguageForOneGroup_EnsuresStyleClassExists()
        {
            var bookDom = new HtmlDom(
                @"<html>
<head></head>
<body>
  <div class='bloom-page numberedPage customPage bloom-combinedPage side-left HalfLetterPortrait bloom-monolingual' id='84764793-08e7-4795-b236-d1b69f1fcdd3' data-pagelineage='45a5fcd2-8523-4e9c-be3b-6ffe057315a6' data-page-number='1' lang=''>
    <div class='marginBox'>
      <div class='bloom-translationGroup bloom-trailingElement bloom-vertical-align-center' data-hasqtip='true' style=''>
        <!-- lang='z' is missing, lang='sv' and lang='de' both have a -style class. -->
        <div class='bloom-editable Encabezado1-style bloom-visibility-code-on bloom-content1' lang='sv' contenteditable='true' style='' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='Swedish'>
          <p>Swedish cat!</p>
        </div>
        <div class='bloom-editable Encabezado1-style bloom-contentNational1' lang='de' contenteditable='true' style='' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='German'>
	  <p>German cat?</p>
	</div>
      </div>
      <div class='bloom-translationGroup bloom-trailingElement' data-default-languages='auto' style='font-size: 18.6667px;'>
        <!-- lang='z', lang='sv', and lang='de' all exist and have -style class. -->
        <div class='bloom-editable normal-style bloom-visibility-code-on bloom-content1' style='min-height: 24.2667px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' lang='sv' contenteditable='true' data-languagetipcontent='Swedish'><p></p></div>
        <div class='bloom-editable normal-style bloom-contentNational1' style='min-height: 24.2667px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' lang='de' contenteditable='true' data-languagetipcontent='German'><p></p></div>
        <div class='bloom-editable normal-style' style='' lang='z' contenteditable='true'><p></p></div>
      </div>
    </div>
  </div>
  <div class='bloom-page numberedPage customPage bloom-combinedPage side-right HalfLetterPortrait bloom-monolingual' id='a3b94685-edf6-4a36-8529-5d8734e458ef' data-pagelineage='45a5fcd2-8523-4e9c-be3b-6ffe057315a6' data-page-number='2' lang=''>
    <div class='marginBox'>
      <div class='bloom-translationGroup bloom-trailingElement bloom-vertical-align-center' data-hasqtip='true' style='font-size: 21.3333px;'>
        <!-- lang='z' has -style class, but not lang='sv' or lang='de'. -->
        <div class='bloom-editable Encabezado1-style' lang='z' contenteditable='true' style=''><p></p></div>
        <div class='bloom-editable bloom-content1' lang='sv' contenteditable='true' style='min-height: 27.7333px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='Swedish'>
          <p>Swedish cat!</p>
        </div>
        <div class='bloom-editable bloom-contentNational1' lang='de' contenteditable='true' style='' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='German'></div>
      </div>
      <div class='bloom-translationGroup bloom-trailingElement' data-default-languages='auto' style='font-size: 18.6667px;'>
        <!-- lang='z' is missing, lang='sv' and lang='de' do not have a -style class. -->
        <div class='bloom-editable bloom-visibility-code-on bloom-content1' style='min-height: 24.2667px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' lang='sv' contenteditable='true' data-languagetipcontent='Swedish'><p></p></div>
        <div class='bloom-editable bloom-contentNational1' style='min-height: 24.2667px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' lang='de' contenteditable='true' data-languagetipcontent='German'><p></p></div>
      </div>
    </div>
  </div>
  <div class='bloom-page numberedPage customPage bloom-combinedPage side-right HalfLetterPortrait bloom-monolingual' id='a3b94685-edf6-4a36-8529-5d8734e458ef' data-pagelineage='45a5fcd2-8523-4e9c-be3b-6ffe057315a6' data-page-number='2' lang=''>
    <div class='marginBox'>
      <div class='bloom-translationGroup Different-style' data-hasqtip='true' style='font-size: 21.3333px;'>
        <!-- group element and lang='z' have differing -style classes, but lang='sv' and lang='de' lack style classes. -->
        <div class='bloom-editable Encabezado1-style' lang='z' contenteditable='true' style=''><p></p></div>
        <div class='bloom-editable bloom-content1' lang='sv' contenteditable='true' style='min-height: 27.7333px;' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='Swedish'>
          <p>Swedish cat!</p>
        </div>
        <div class='bloom-editable bloom-contentNational1' lang='de' contenteditable='true' style='' tabindex='0' spellcheck='false' role='textbox' aria-label='false' data-languagetipcontent='German'></div>
      </div>
    </div>
  </div>
</body></html>"
            );
            // test initial (broken) state
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable')]",
                    13
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='sv']",
                    5
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='de']",
                    5
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='z']",
                    3
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and contains(@class,'-style')]",
                    7
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and not(contains(@class,'-style'))]",
                    6
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'Encabezado1-style')]",
                    4
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[contains(@class,'normal-style')]", 3);
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'Different-style')]",
                    1
                );

            var groupElements = bookDom
                .RawDom.SafeSelectNodes("//div[contains(@class,'bloom-translationGroup')]")
                .Cast<SafeXmlElement>();
            Assert.That(groupElements.Count(), Is.EqualTo(5));

            foreach (var group in groupElements)
            {
                var german = TranslationGroupManager.MakeElementWithLanguageForOneGroup(
                    group,
                    "de"
                );
                Assert.That(HtmlDom.GetStyle(german), Is.Not.Null);
                Assert.That(HtmlDom.GetStyle(german).Contains("-style"), Is.True);
                var swedish = TranslationGroupManager.MakeElementWithLanguageForOneGroup(
                    group,
                    "sv"
                );
                Assert.That(HtmlDom.GetStyle(swedish), Is.Not.Null);
                Assert.That(HtmlDom.GetStyle(swedish).Contains("-style"), Is.True);
            }

            // test final (repaired) state
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable')]",
                    13
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='sv']",
                    5
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='de']",
                    5
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and @lang='z']",
                    3
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable') and contains(@class,'-style')]",
                    13
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasNoMatchForXpath(
                    "//div[contains(@class,'bloom-editable') and not(contains(@class,'-style'))]"
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'Encabezado1-style')]",
                    6
                );
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[contains(@class,'normal-style')]", 5);
            AssertThatXmlIn
                .Dom(bookDom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'Different-style')]",
                    3
                );
        }

        /// <summary>
        /// An inline image is a Word-style image wrapper that lives inside a bloom-editable. When
        /// Bloom makes a new language block by copying an existing one, the copy keeps the whole
        /// wrapper: its classes, its contenteditable='false', its style attribute (the offset,
        /// width and aspect-ratio variables) and its img. Only the text of the block it was
        /// copied from is removed.
        /// </summary>
        [Test]
        public void PrepareElementsInPageOrDocument_PrototypeEditableHasInlineImage_WrapperClonedIntact()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='en' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval'
								 contenteditable='false' style='--inline-image-width: 40%; --inline-image-offset: 120px; --inline-image-aspect-ratio: 800 / 600'>
								<img src='flower.jpg' data-copyright='Copyright Me' data-license='cc-by'></img>
							</div>
							<p>Do not copy me.</p>
						</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check: exactly one inline image wrapper, in the English block, before we start.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-inlineImage')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@lang='fr']", 0);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            // A block was made for each of xyz (L1), fr (L2) and es (L3), and each got its own copy
            // of the wrapper (4 blocks in all, counting the original English one).
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-inlineImage')]",
                    4
                );

            var frWrapper = dom.SelectSingleNode(
                "//div[@lang='fr']/div[contains(@class,'bloom-inlineImage')]"
            );
            Assert.That(
                frWrapper,
                Is.Not.Null,
                "the new French block should have gotten a wrapper"
            );
            var frWrapperClasses = frWrapper.GetAttribute("class");
            Assert.That(frWrapperClasses, Does.Contain("bloom-inlineImage"));
            Assert.That(frWrapperClasses, Does.Contain("bloom-inlineImageRight"));
            Assert.That(frWrapperClasses, Does.Contain("bloom-keepFirstInField"));
            Assert.That(frWrapperClasses, Does.Contain("bloom-preventRemoval"));
            Assert.That(frWrapper.GetAttribute("contenteditable"), Is.EqualTo("false"));
            var frWrapperStyle = frWrapper.GetAttribute("style");
            Assert.That(frWrapperStyle, Does.Contain("--inline-image-offset: 120px"));
            Assert.That(frWrapperStyle, Does.Contain("--inline-image-width: 40%"));
            Assert.That(frWrapperStyle, Does.Contain("--inline-image-aspect-ratio: 800 / 600"));

            // The wrapper is still the first child of the new editable, as bloom-keepFirstInField requires.
            var frEditable = dom.SelectSingleNode("//div[@lang='fr']");
            var firstChildElement =
                frEditable.ChildNodes.FirstOrDefault(x => x is SafeXmlElement) as SafeXmlElement;
            Assert.That(
                firstChildElement.GetAttribute("class"),
                Does.Contain("bloom-inlineImage"),
                "the wrapper should still be the first child element of the new editable"
            );

            // The img and its metadata came along...
            var frImg = dom.SelectSingleNode(
                "//div[@lang='fr']/div[contains(@class,'bloom-inlineImage')]/img"
            );
            Assert.That(frImg, Is.Not.Null);
            Assert.That(frImg.GetAttribute("src"), Is.EqualTo("flower.jpg"));
            Assert.That(frImg.GetAttribute("data-copyright"), Is.EqualTo("Copyright Me"));
            Assert.That(frImg.GetAttribute("data-license"), Is.EqualTo("cc-by"));

            // ...but the text of the block it was copied from did not.
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='fr']//p");
            Assert.That(frEditable.InnerText.Trim(), Is.Empty);

            // And the original English block was left with both its wrapper and its text.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='en']/div[contains(@class,'bloom-inlineImage')]/img[@src='flower.jpg']",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='en']/p[contains(text(),'Do not copy me')]",
                    1
                );
        }

        /// <summary>
        /// PrepareElementsOnPageOneLanguage deletes the direct children of a translationGroup that
        /// have no lang. An inline image wrapper has no lang either, but it is inside a
        /// bloom-editable, so it is not a direct child of the group and must be kept. This test
        /// checks that the wrapper stays and that a stray direct child with no lang is deleted.
        /// </summary>
        [Test]
        public void PrepareElementsInPageOrDocument_LangLessDivsRemoved_InlineImageWrapperSurvives()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='en' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight' contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
						</div>
						<div class='strayDiv'>I have no lang and am a direct child, so I should be deleted.</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check: both the wrapper and the stray div are there to begin with.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[contains(@class,'strayDiv')]", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-inlineImage')]",
                    1
                );

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            // The stray direct child of the group with no lang is gone...
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[contains(@class,'strayDiv')]");
            // ...while every editable (en plus the three new ones) still has its wrapper, with its
            // img and the contenteditable='false' that keeps the person from typing inside it.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable')]/div[contains(@class,'bloom-inlineImage') and @contenteditable='false']/img[@src='flower.jpg']",
                    4
                );
            // PrepareElementsOnPageOneLanguage also gives a lang to editables that lack one. It
            // must not give one to the wrapper, and it doesn't, because it only looks at elements
            // that have contenteditable='true' or the bloom-editable class.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[contains(@class,'bloom-inlineImage') and @lang]");
        }

        /// <summary>
        /// UpdateContentLanguageClasses goes through every div under a translationGroup, including
        /// the inline image wrapper inside an editable. It must not make the wrapper look like a
        /// visible language block. The wrapper must end up with no bloom-visibility-code-on and no
        /// bloom-contentN class, and keep its own classes.
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_InlineImageWrapper_GetsNoVisibilityOrContentClasses()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='xyz' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval'
								 contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
							<p>Some vernacular text.</p>
						</div>
						<div class='bloom-editable normal-style' lang='fr' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval bloom-visibility-code-on'
								 contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
						</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check: the only generated class at the start is the out-of-date
            // bloom-visibility-code-on we put on the French wrapper. When it is gone at the end,
            // that shows UpdateContentLanguageClasses reaches inside the editables and removes
            // such classes from the wrapper, so the wrapper must never depend on one.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-inlineImage') and contains(@class,'bloom-visibility-code-on')]",
                    1
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath(
                    "//div[contains(@class,'bloom-editable') and contains(@class,'bloom-visibility-code-on')]"
                );

            var pageDiv = (SafeXmlElement)
                dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "fr",
                null
            );

            // Sanity check that the pass actually ran: the vernacular editable was turned on.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and contains(@class,'bloom-visibility-code-on') and contains(@class,'bloom-content1')]",
                    1
                );

            foreach (
                SafeXmlElement wrapper in dom.SafeSelectNodes(
                    "//div[contains(@class,'bloom-inlineImage')]"
                )
            )
            {
                var classes = wrapper.GetAttribute("class");
                Assert.That(
                    classes,
                    Does.Not.Contain("bloom-visibility-code"),
                    "the wrapper is not a language block and must not be marked visible/invisible"
                );
                Assert.That(
                    classes,
                    Does.Not.Contain("bloom-content"),
                    "the wrapper must not gain bloom-contentN/bloom-contentNationalN classes"
                );
                // Its own classes are all still there.
                Assert.That(classes, Does.Contain("bloom-inlineImage"));
                Assert.That(classes, Does.Contain("bloom-inlineImageRight"));
                Assert.That(classes, Does.Contain("bloom-keepFirstInField"));
                Assert.That(classes, Does.Contain("bloom-preventRemoval"));
                Assert.That(wrapper.GetAttribute("contenteditable"), Is.EqualTo("false"));
                Assert.That(
                    wrapper.GetAttribute("style"),
                    Does.Contain("--inline-image-width: 40%")
                );
            }
        }

        /// <summary>
        /// Returns the data-bloom-inline-image-id of each inline image wrapper directly inside the
        /// editable for the given language, in document order.
        /// </summary>
        private static string[] GetInlineImageIdsInOrder(HtmlDom dom, string langTag)
        {
            return dom.SafeSelectNodes(
                    $"//div[@lang='{langTag}']/div[contains(@class,'bloom-inlineImage')]"
                )
                .Cast<SafeXmlElement>()
                .Select(w => w.GetAttribute("data-bloom-inline-image-id"))
                .ToArray();
        }

        /// <summary>
        /// When a translation group has several inline images, the copies of each one in the
        /// different language editables are matched by data-bloom-inline-image-id. So when Bloom
        /// copies an editable to make a new language block, every wrapper must keep that attribute
        /// unchanged, and the wrappers must stay in the same order. The id is the only thing that
        /// links a wrapper to its copies in the other languages, and the order is what the reader
        /// sees.
        /// </summary>
        [Test]
        public void PrepareElementsInPageOrDocument_EditableHasTwoInlineImages_IdsAndOrderPreservedInClones()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='en' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval'
								 data-bloom-inline-image-id='abc123' contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
							<p>Do not copy me.</p>
							<div class='bloom-inlineImage bloom-inlineImageLeft bloom-preventRemoval'
								 data-bloom-inline-image-id='def456' contenteditable='false' style='width: 25%;'>
								<img src='tree.jpg'></img>
							</div>
							<p>Do not copy me either.</p>
						</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check the starting state: two wrappers, in the order abc123 then def456,
            // and only in English so far.
            Assert.That(
                GetInlineImageIdsInOrder(dom, "en"),
                Is.EqualTo(new[] { "abc123", "def456" })
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@data-bloom-inline-image-id]", 2);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            // Every language block (en plus the new xyz, fr and es) has both wrappers, with the
            // same ids in the same order.
            foreach (var lang in new[] { "en", "xyz", "fr", "es" })
            {
                Assert.That(
                    GetInlineImageIdsInOrder(dom, lang),
                    Is.EqualTo(new[] { "abc123", "def456" }),
                    $"the {lang} block should have both wrappers, in order, with their ids intact"
                );
            }

            // No code changed the shared ids or removed a repeat of one. Each appears once per language.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@data-bloom-inline-image-id='abc123']",
                    4
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@data-bloom-inline-image-id='def456']",
                    4
                );

            // Each copied wrapper also kept the rest of its attributes and its img, with the right id.
            var frFirst = dom.SelectSingleNode(
                "//div[@lang='fr']/div[@data-bloom-inline-image-id='abc123']"
            );
            Assert.That(frFirst.GetAttribute("class"), Does.Contain("bloom-inlineImageRight"));
            Assert.That(frFirst.GetAttribute("style"), Does.Contain("--inline-image-width: 40%"));
            Assert.That(frFirst.GetAttribute("contenteditable"), Is.EqualTo("false"));
            Assert.That(
                frFirst.SelectSingleNode("img").GetAttribute("src"),
                Is.EqualTo("flower.jpg")
            );
            var frSecond = dom.SelectSingleNode(
                "//div[@lang='fr']/div[@data-bloom-inline-image-id='def456']"
            );
            Assert.That(frSecond.GetAttribute("class"), Does.Contain("bloom-inlineImageLeft"));
            Assert.That(frSecond.GetAttribute("style"), Does.Contain("width: 25%"));
            Assert.That(
                frSecond.SelectSingleNode("img").GetAttribute("src"),
                Is.EqualTo("tree.jpg")
            );

            // The text of the block it was copied from still did not come along.
            AssertThatXmlIn.Dom(dom.RawDom).HasNoMatchForXpath("//div[@lang='fr']//p");
            Assert.That(dom.SelectSingleNode("//div[@lang='fr']").InnerText.Trim(), Is.Empty);
        }

        /// <summary>
        /// When PrepareElementsOnPageOneLanguage deletes the direct children of a translation group
        /// that have no lang, it must leave several inline image wrappers inside an editable
        /// unchanged, including their ids, and must not give them a lang.
        /// </summary>
        [Test]
        public void PrepareElementsInPageOrDocument_LangLessDivsRemoved_MultipleInlineImageIdsSurvive()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='en' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight' data-bloom-inline-image-id='abc123'
								 contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
							<div class='bloom-inlineImage bloom-inlineImageBottom' data-bloom-inline-image-id='def456'
								 contenteditable='false' style='width: 25%;'>
								<img src='tree.jpg'></img>
							</div>
						</div>
						<div class='strayDiv'>I have no lang and am a direct child, so I should be deleted.</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check: the stray div and both wrappers are all there to begin with.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[contains(@class,'strayDiv')]", 1);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@data-bloom-inline-image-id]", 2);

            TranslationGroupManager.PrepareElementsInPageOrDocument(
                (SafeXmlElement)dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0],
                bookData
            );

            // The stray direct child of the group with no lang is gone...
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[contains(@class,'strayDiv')]");
            // ...but the wrappers inside the editables are still there, 2 per language block and 8
            // in all, each with its id, its contenteditable='false' and its img.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath("//div[@data-bloom-inline-image-id]", 8);
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable')]/div[@data-bloom-inline-image-id='abc123' and @contenteditable='false']/img[@src='flower.jpg']",
                    4
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[contains(@class,'bloom-editable')]/div[@data-bloom-inline-image-id='def456' and @contenteditable='false']/img[@src='tree.jpg']",
                    4
                );
            // The code that gives a lang to editables lacking one must not have given the wrappers a
            // lang. If it had, UpdateContentLanguageClasses would start adding bloom-content* classes
            // to them.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[@data-bloom-inline-image-id and @lang]");
        }

        /// <summary>
        /// UpdateContentLanguageClasses goes through every div under a translation group, so it
        /// reaches the inline image wrappers. When each editable has several wrappers and the same
        /// ids appear in each language's editable, it must leave every data-bloom-inline-image-id as
        /// it found it and add no visibility or content classes to the wrappers.
        /// </summary>
        [Test]
        public void UpdateContentLanguageClasses_MultipleInlineImages_IdsUntouchedAcrossSiblings()
        {
            const string contents =
                @"<html><body><div class='bloom-page'>
					<div class='bloom-translationGroup normal-style'>
						<div class='bloom-editable normal-style' lang='xyz' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight' data-bloom-inline-image-id='abc123'
								 contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
							<p>Some vernacular text.</p>
							<div class='bloom-inlineImage bloom-inlineImageLeft' data-bloom-inline-image-id='def456'
								 contenteditable='false' style='width: 25%;'>
								<img src='tree.jpg'></img>
							</div>
						</div>
						<div class='bloom-editable normal-style' lang='fr' contenteditable='true'>
							<div class='bloom-inlineImage bloom-inlineImageRight' data-bloom-inline-image-id='abc123'
								 contenteditable='false' style='--inline-image-width: 40%'>
								<img src='flower.jpg'></img>
							</div>
							<div class='bloom-inlineImage bloom-inlineImageLeft' data-bloom-inline-image-id='def456'
								 contenteditable='false' style='width: 25%;'>
								<img src='tree.jpg'></img>
							</div>
						</div>
					</div>
				</div></body></html>";
            var dom = new HtmlDom(contents);
            var bookData = new BookData(dom, _collectionSettings, null);

            // Sanity check: the two language editables already share both ids, as the copies of
            // each picture are meant to, and nothing has a generated visibility class yet.
            Assert.That(
                GetInlineImageIdsInOrder(dom, "xyz"),
                Is.EqualTo(new[] { "abc123", "def456" })
            );
            Assert.That(
                GetInlineImageIdsInOrder(dom, "fr"),
                Is.EqualTo(new[] { "abc123", "def456" })
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasNoMatchForXpath("//div[contains(@class,'bloom-visibility-code-on')]");

            var pageDiv = (SafeXmlElement)
                dom.RawDom.SafeSelectNodes("//div[contains(@class,'bloom-page')]")[0];
            TranslationGroupManager.UpdateContentLanguageClasses(
                pageDiv,
                bookData,
                LegacyAppearanceSettings,
                "xyz",
                "fr",
                null
            );

            // Sanity check that the pass actually ran: the vernacular editable was turned on.
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@lang='xyz' and contains(@class,'bloom-visibility-code-on') and contains(@class,'bloom-content1')]",
                    1
                );

            // Both editables still have both wrappers, in order, with their shared ids intact.
            Assert.That(
                GetInlineImageIdsInOrder(dom, "xyz"),
                Is.EqualTo(new[] { "abc123", "def456" })
            );
            Assert.That(
                GetInlineImageIdsInOrder(dom, "fr"),
                Is.EqualTo(new[] { "abc123", "def456" })
            );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@data-bloom-inline-image-id='abc123']",
                    2
                );
            AssertThatXmlIn
                .Dom(dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@data-bloom-inline-image-id='def456']",
                    2
                );

            foreach (
                SafeXmlElement wrapper in dom.SafeSelectNodes(
                    "//div[contains(@class,'bloom-inlineImage')]"
                )
            )
            {
                var classes = wrapper.GetAttribute("class");
                Assert.That(
                    classes,
                    Does.Not.Contain("bloom-visibility-code"),
                    "a wrapper is not a language block and must not be marked visible/invisible"
                );
                Assert.That(
                    classes,
                    Does.Not.Contain("bloom-content"),
                    "a wrapper must not gain bloom-contentN/bloom-contentNationalN classes"
                );
                Assert.That(wrapper.GetAttribute("contenteditable"), Is.EqualTo("false"));
                Assert.That(
                    wrapper.GetAttribute("data-bloom-inline-image-id"),
                    Is.Not.Empty,
                    "the sweep must not have cleared the id that ties this wrapper to its counterparts"
                );
            }
        }
    }
}
