using System.IO;
using Bloom.Book;
using Bloom.WebLibraryIntegration;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.WebLibraryIntegration
{
    /// <summary>
    /// Tests of what BookUpload does to the staged copy of a book before it is uploaded.
    /// </summary>
    [TestFixture]
    public class BookUploadStagingTests
    {
        /// <summary>
        /// When two Blooms upload at the same time, the first upload of one must not delete the
        /// files that the first upload of the other has staged.
        /// </summary>
        [Test]
        public void GetStagingFolderName_TwoProcesses_KeepTheirOwnFiles()
        {
            using (
                var first = new BloomTemp.TemporaryFolder(BookUpload.GetStagingFolderName(101, 0))
            )
            {
                var stagedFile = Path.Combine(first.FolderPath, "Book.htm");
                RobustFile.WriteAllText(stagedFile, "staged");
                using (new BloomTemp.TemporaryFolder(BookUpload.GetStagingFolderName(102, 0)))
                {
                    Assert.That(RobustFile.Exists(stagedFile), Is.True);
                }
            }
        }

        /// <summary>
        /// BL-17202: a book grid carries L1's lang only so that the titles of its book buttons get
        /// L1's font. When L1 is not uploaded, the staged book must keep the grid and the CSS rules
        /// for its lang, while the rules for other languages that are not uploaded go.
        /// </summary>
        [Test]
        public void RemoveUnwantedLanguageData_L1NotUploaded_KeepsBookGridAndItsFontRules()
        {
            using (var folder = new TemporaryFolder("BookUploadStagingTests"))
            {
                RobustFile.WriteAllText(
                    Path.Combine(folder.Path, "Grid.htm"),
                    @"<html><head></head><body>
                        <div class='bloom-page customPage' id='grid-page'>
                            <div class='bloom-canvas'>
                                <div class='bloom-canvas-element'>
                                    <div class='bloom-link-grid' lang='ar'>
                                        <div class='bloom-bookButton' data-bloom-book-id='abc'>
                                            <img src='bookButton-abc.png'/>
                                            <p>Grid Target Alpha</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class='bloom-page' id='text-page'>
                            <div class='bloom-translationGroup'>
                                <div class='bloom-editable' lang='en'>English text</div>
                                <div class='bloom-editable' lang='es'>Spanish text</div>
                            </div>
                        </div>
                    </body></html>"
                );
                var cssPath = Path.Combine(folder.Path, "defaultLangStyles.css");
                RobustFile.WriteAllText(
                    cssPath,
                    @"/* These styles are controlled by the Settings dialog box in Bloom. */

[lang='ar']
{
 font-family: 'Scheherazade New';
 direction: rtl;
}

[lang='en']
{
 font-family: 'Andika';
 direction: ltr;
}

[lang='es']
{
 font-family: 'Charis';
 direction: ltr;
}
"
                );
                RobustFile.WriteAllText(
                    Path.Combine(folder.Path, "meta.json"),
                    new BookMetaData { AllTitles = @"{""en"":""Grid""}" }.Json
                );

                BookUpload.RemoveUnwantedLanguageData(folder.Path, new[] { "en" }, "en", "fr");

                var html = RobustFile.ReadAllText(Path.Combine(folder.Path, "Grid.htm"));
                Assert.That(html, Does.Contain("bloom-link-grid"), "the grid should be kept");
                Assert.That(
                    html,
                    Does.Not.Contain("Spanish text"),
                    "test setup: other text that is not uploaded should go"
                );
                var css = RobustFile.ReadAllText(cssPath);
                Assert.That(css, Does.Contain("[lang='ar']"), "the grid's font rule should stay");
                Assert.That(css, Does.Contain("[lang='en']"));
                Assert.That(
                    css,
                    Does.Not.Contain("[lang='es']"),
                    "rules for languages that are not uploaded should go"
                );
            }
        }
    }
}
