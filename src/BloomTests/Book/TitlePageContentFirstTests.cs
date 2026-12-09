using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.SafeXml;
using NUnit.Framework;

namespace BloomTests.Book
{
    /// <summary>
    /// BL-17420: entering the Edit tab for the first time (Book.PrepareForEditing, which calls
    /// UpdateContentLanguageClasses on the whole book) changes the title page's title box in
    /// memory, so that leaving Edit before the page loads leaves an unwritten change.
    /// </summary>
    [TestFixture]
    public class TitlePageContentFirstTests
    {
        private const string kBookHtml =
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
</body></html>";

        [Test]
        public void UpdateContentLanguageClasses_AfterDataDivFilledTitlePage_LeavesTitlePageTitleUnchanged()
        {
            var collectionSettings = new CollectionSettings
            {
                Language1Tag = "xyz",
                Language2Tag = "fr",
                Language3Tag = "es",
                XMatterPackName = "Factory",
            };
            var dom = new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtml(kBookHtml));
            var bookData = new BookData(dom, collectionSettings, null);
            bookData.SetMultilingualContentLanguages("xyz");
            var settings = new AppearanceSettings();
            settings.UpdateFromJson(
                @"{ ""cssThemeName"": ""default"", ""cover-title-L1-show"": true, ""cover-title-L2-show"": false, ""cover-title-L3-show"": false }"
            );
            settings.SetConsistentWithFiles();
            Assert.That(settings.UsingLegacy, Is.False, "test setup: theme must not be legacy");

            // What selecting the book does (EnsureUpToDate): language classes, then the data div
            // pushed back into the pages. This is the state Bloom writes to disk.
            TranslationGroupManager.UpdateContentLanguageClasses(
                dom.RawDom,
                bookData,
                settings,
                "xyz",
                null,
                null
            );
            bookData.UpdateDomFromDataset();
            var titlePageTitle = dom.SelectSingleNode(
                "//div[@id='titlePage']//div[@data-book='bookTitle' and @lang='xyz']"
            );
            var coverTitle = dom.SelectSingleNode(
                "//div[@id='cover']//div[@data-book='bookTitle' and @lang='xyz']"
            );
            Assert.That(
                coverTitle.GetAttribute("class"),
                Does.Contain("bloom-contentFirst"),
                "test setup: the appearance system should mark the cover title"
            );
            var classesAsSaved = titlePageTitle.GetAttribute("class");
            Assert.That(
                classesAsSaved,
                Does.Contain("bloom-contentFirst"),
                "test setup: the data div's copy of the title should have given the title page bloom-contentFirst"
            );

            // What the first entry to the Edit tab does (PrepareForEditing ->
            // UpdateEditableAreasOfElement), with no save flag set.
            TranslationGroupManager.UpdateContentLanguageClasses(
                dom.RawDom,
                bookData,
                settings,
                "xyz",
                null,
                null
            );

            Assert.That(
                titlePageTitle.GetAttribute("class").Split(' '),
                Is.EquivalentTo(classesAsSaved.Split(' ')),
                "Re-running the language-class update on an up-to-date book changed the title page's title, a change nothing writes to disk (BL-17420)"
            );
        }
    }
}
