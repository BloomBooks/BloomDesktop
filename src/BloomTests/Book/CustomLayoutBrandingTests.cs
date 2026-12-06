using System.IO;
using Bloom.Book;
using Bloom.Collection;
using Bloom.SafeXml;
using NUnit.Framework;
using SIL.Reporting;
using SIL.TestUtilities;

namespace BloomTests.Book
{
    // BL-16025: a derivative made in another branding: does a custom-layout back cover pick up the new
    // collection's branding when a book is brought up to date in another branding?
    [TestFixture]
    public sealed class CustomLayoutBrandingTests
    {
        private CollectionSettings _collectionSettings;

        [SetUp]
        public void Setup()
        {
            _collectionSettings = new CollectionSettings(
                new NewCollectionSettings()
                {
                    PathToSettingsFile = CollectionSettings.GetPathForNewSettings(
                        new TemporaryFolder("CustomLayoutBrandingTests").Path,
                        "test"
                    ),
                }
            );
            _collectionSettings.Language1.Tag = "xyz";
            _collectionSettings.Language2.Tag = "en";
            _collectionSettings.Language3.Tag = "fr";
            ErrorReport.IsOkToInteractWithUser = false;
        }

        private const string kChetanaBack =
            "<div lang='en'><p>Chetana text</p></div><img class='branding' src='ChetanaTrust-back.png'/>";

        private static string CustomPage(string brandingContent) =>
            @"<div class='bloom-page bloom-customLayout' data-xmatter-page='outsideBackCover' data-custom-layout-id='customOutsideBackCover' id='customBack1'>
					<div class='marginBox'>
                        <div class='bloom-canvas bloom-has-canvas-element'>
                          <div class='bloom-canvas-element' style='left: 10px; top: 300px; width: 200px; height: 80px;'>
                            <div data-book='outside-back-cover-branding-bottom-html' lang='*'>"
            + brandingContent
            + @"</div>
                          </div>
                        </div>
					</div>
				</div>";

        [TestCase("outside-back-cover-branding-bottom-html")]
        [TestCase("outside-back-cover-branding-top-html")]
        public void DerivativeInNewBranding_CustomBackCoverShowsNewBranding(string newKey)
        {
            var bookDom = new HtmlDom(
                @"<html><head></head><body>
				<div id='bloomDataDiv'>
                    <div data-book='contentLanguage1' lang='*'>xyz</div>
                    <div data-book='outside-back-cover-branding-bottom-html' lang='*'>"
                    + kChetanaBack
                    + @"</div>
                </div>
				<div class='bloom-page' id='stdPage'>
                    <div data-book='outside-back-cover-branding-bottom-html' lang='*'></div>
                    <div data-book='outside-back-cover-branding-top-html' lang='*'></div>
				</div>
				"
                    + CustomPage(kChetanaBack)
                    + @"
			</body></html>"
            );
            var data = new BookData(bookDom, _collectionSettings, null);
            // Save the custom page as the Edit tab would, so the data div holds its saved form.
            data.SuckInDataFromEditedDom(
                new HtmlDom(
                    "<html><head></head><body>" + CustomPage(kChetanaBack) + "</body></html>"
                )
            );
            TestContext.Out.WriteLine("=== after saving under Chetana ===");
            TestContext.Out.WriteLine(bookDom.RawDom.OuterXml);

            using (var tempFolder = new TemporaryFolder("CustomLayoutBrandingTests" + newKey))
            {
                File.WriteAllText(
                    Path.Combine(tempFolder.Path, "branding.json"),
                    "{\"presets\":[{\"data-book\":\""
                        + newKey
                        + "\",\"lang\":\"*\",\"content\":\"<img class='branding' src='NewOrg-back.png'/>\",\"condition\":\"always\"}]}"
                );
                data.MergeBrandingSettings(tempFolder.Path);
                data.SynchronizeDataItemsThroughoutDOM();
            }

            var customPage = (SafeXmlElement)
                bookDom.SelectSingleNodeHonoringDefaultNS("//div[@id='customBack1']");
            var stdPage = (SafeXmlElement)
                bookDom.SelectSingleNodeHonoringDefaultNS("//div[@id='stdPage']");
            TestContext.Out.WriteLine("=== after the new branding (" + newKey + ") ===");
            TestContext.Out.WriteLine("STANDARD PAGE: " + stdPage.OuterXml);
            TestContext.Out.WriteLine("CUSTOM PAGE: " + customPage.OuterXml);

            Assert.That(
                stdPage.OuterXml,
                Does.Contain("NewOrg-back.png"),
                "control: standard page"
            );
            Assert.That(customPage.OuterXml, Does.Not.Contain("ChetanaTrust-back.png"), "old logo");
            Assert.That(customPage.OuterXml, Does.Contain("NewOrg-back.png"), "new logo");
        }
    }
}
