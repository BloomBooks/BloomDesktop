using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.SafeXml;
using Bloom.Spreadsheet;
using BloomTemp;
using BloomTests.TeamCollection;
using Moq;
using NUnit.Framework;

namespace BloomTests.Spreadsheet
{
    /// <summary>
    /// "Choose Word from Image" and "Choose Image from Word" were the labels of two pages in the
    /// Activity template, and are now the labels of canvas games in the Games template. A
    /// spreadsheet that names them must go on importing the pages that it was made from.
    /// </summary>
    [TestFixture]
    public class SpreadsheetReusedPageLabelTests
    {
        private const string kWordPageId = SpreadsheetImporter.kLegacyChooseWordPageId;
        private const string kImagePageId = SpreadsheetImporter.kLegacyChooseImagePageId;

        [TestCase("Choose Word from Picture", kWordPageId)]
        [TestCase("Choose Word from Image", kWordPageId)]
        [TestCase("Choose Word from Image (legacy)", kWordPageId)]
        [TestCase("Choose Picture from Word", kImagePageId)]
        [TestCase("Choose Image from Word", kImagePageId)]
        [TestCase("Choose Image from Word (legacy)", kImagePageId)]
        public async Task Import_PageTypeIsReusedLabel_AddsTheActivityTemplatesPage(
            string pageType,
            string templatePageId
        )
        {
            var pages = await ImportIntoBookWithPage("", pageType);

            Assert.That(pages.Count, Is.EqualTo(1));
            Assert.That(pages[0].GetAttribute("data-pagelineage"), Is.EqualTo(templatePageId));
            Assert.That(pages[0].GetAttribute("data-activity"), Is.EqualTo("simple-dom-choice"));
            Assert.That(pages[0].InnerText, Does.Contain("new heading").And.Contain("new word"));
        }

        // The label of a page in a book is the one that its template had when the page was made, so
        // the book and the spreadsheet can have different labels for one kind of page.
        // A page of a derivative book has the ids of other pages after the template's in its lineage.
        [TestCase("Choose Word from Image", "Choose Word from Image", kWordPageId)]
        [TestCase("Choose Word from Image", "Choose Word from Image (legacy)", kWordPageId)]
        [TestCase("Choose Word from Image (legacy)", "Choose Word from Image", kWordPageId)]
        [TestCase(
            "Choose Word from Image (legacy)",
            "Choose Word from Image",
            kWordPageId + ";5d1d2b4c-0a4e-4b9f-8a55-3f1f0f5b7f10"
        )]
        public async Task Import_BookHasThePageWithEitherLabel_UpdatesThatPage(
            string labelInBook,
            string pageType,
            string lineageInBook
        )
        {
            var pages = await ImportIntoBookWithPage(
                MakePage(labelInBook, lineageInBook, "simple-dom-choice"),
                pageType
            );

            Assert.That(pages.Count, Is.EqualTo(1));
            Assert.That(pages[0].GetAttribute("id"), Is.EqualTo("page-in-book"));
            Assert.That(pages[0].InnerText, Does.Contain("new heading").And.Contain("new word"));
        }

        [Test]
        public async Task Import_BookHasCanvasGameWithThatLabel_DoesNotPutTheRowsInTheGame()
        {
            var pages = await ImportIntoBookWithPage(
                MakePage(
                    "Choose Word from Image",
                    "D7CD1630-1660-4993-9946-A18DA2C92461",
                    "multiple-choice"
                ),
                "Choose Word from Image"
            );

            var added = pages.Single(p => p.GetAttribute("id") != "page-in-book");
            Assert.That(added.GetAttribute("data-pagelineage"), Is.EqualTo(kWordPageId));
            Assert.That(added.InnerText, Does.Contain("new heading"));
        }

        // Bloom 6.2 to 6.5 know these pages only by their labels without "(legacy)".
        [TestCase("Choose Word from Image", kWordPageId, "Choose Word from Image")]
        [TestCase("Choose Word from Image (legacy)", kWordPageId, "Choose Word from Image")]
        [TestCase("Choose Image from Word (legacy)", kImagePageId, "Choose Image from Word")]
        // A page of a user's own template that was made from ours and given another label.
        [TestCase("Name the Animal", kWordPageId, "Name the Animal")]
        public void Export_PageFromActivityTemplate_HasTheLabelThatReleasedBloomsKnow(
            string labelInBook,
            string lineage,
            string expectedPageType
        )
        {
            var spreadsheet = Export(MakePage(labelInBook, lineage, "simple-dom-choice"));

            var pageTypeColumn = spreadsheet.GetColumnForTag(
                InternalSpreadsheet.PageTypeColumnLabel
            );
            Assert.That(
                spreadsheet
                    .ContentRows.Select(row => row.GetCell(pageTypeColumn).Content)
                    .Where(content => content != ""),
                Is.EqualTo(new[] { expectedPageType })
            );
        }

        // This is why those labels in an exported spreadsheet can mean only the Activity template's
        // pages. If canvas games are ever exported, they need page types of their own.
        [Test]
        public void Export_BookAlsoHasCanvasGameWithThatLabel_IsRefused()
        {
            var pages =
                MakePage("Choose Word from Image (legacy)", kWordPageId, "simple-dom-choice")
                + MakePage(
                    "Choose Word from Image",
                    "D7CD1630-1660-4993-9946-A18DA2C92461",
                    "multiple-choice"
                );

            Assert.That(
                () => Export(pages),
                Throws.Exception.With.Message.Contains("cannot export because 1 pages")
            );
        }

        private static InternalSpreadsheet Export(string contentPages)
        {
            var languageNames = new Mock<ILanguageDisplayNameResolver>();
            languageNames
                .Setup(x => x.GetLanguageDisplayName(It.IsAny<string>()))
                .Returns("English");
            var dom = new HtmlDom(
                string.Format(SpreadsheetImageAndTextImportTests.templateDom, contentPages),
                true
            );
            return new SpreadsheetExporter(languageNames.Object).Export(dom, "fakeBookFolderPath");
        }

        private static string MakePage(string label, string lineage, string activity)
        {
            const string group =
                "<div class='bloom-translationGroup'><div class='bloom-editable' lang='en'><p>old text</p></div></div>";
            return $"<div class='bloom-page numberedPage' id='page-in-book' data-page-number='1' data-pagelineage='{lineage}' data-activity='{activity}'>"
                + $"<div class='pageLabel' lang='en'>{label}</div><div class='marginBox'>{group}{group}</div></div>";
        }

        // Imports two rows of text, the first of which names the page type, into a book that has
        // only this content page (or none). Returns the content pages of the result.
        private static async Task<List<SafeXmlElement>> ImportIntoBookWithPage(
            string page,
            string pageType
        )
        {
            var spreadsheet = new InternalSpreadsheet();
            var textColumn = spreadsheet.AddColumnForLang("en", "English");
            var pageTypeColumn = spreadsheet.AddColumnForTag(
                InternalSpreadsheet.PageTypeColumnLabel,
                "Page type"
            );
            foreach (var text in new[] { "new heading", "new word" })
            {
                var row = new ContentRow(spreadsheet);
                row.AddCell(InternalSpreadsheet.PageContentRowLabel);
                row.SetCell(textColumn, text);
                if (text == "new heading")
                    row.SetCell(pageTypeColumn, pageType);
            }
            var dom = new HtmlDom(
                string.Format(
                    SpreadsheetImageAndTextImportTests.templateDom,
                    SpreadsheetImageAndTextImportTests.coverPage
                        + page
                        + SpreadsheetImageAndTextImportTests.insideBackCoverPage
                        + SpreadsheetImageAndTextImportTests.backCoverPage
                ),
                true
            );
            // The importer looks for template pages in the folder that the book's folder is in, so that
            // must not be the temp folder itself.
            using (
                var testFolder = SpreadsheetTestFolders.MakeFolderNamed(
                    nameof(SpreadsheetReusedPageLabelTests)
                )
            )
            using (var spreadsheetFolder = new TemporaryFolder(testFolder, "sheet"))
            using (var bookFolder = new TemporaryFolder(testFolder, "book"))
            {
                var importer = new TestSpreadsheetImporter(
                    null,
                    dom,
                    spreadsheetFolder.FolderPath,
                    bookFolder.FolderPath
                );
                await importer.ImportAsync(spreadsheet, new ProgressSpy());
            }
            return dom.GetPageElements().Where(p => !XMatterHelper.IsXMatterPage(p)).ToList();
        }
    }
}
