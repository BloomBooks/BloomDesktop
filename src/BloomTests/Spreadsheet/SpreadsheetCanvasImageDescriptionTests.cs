using System.Linq;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Spreadsheet;
using Moq;
using NUnit.Framework;
using OfficeOpenXml;

namespace BloomTests.Spreadsheet
{
    /// <summary>
    /// Export of a picture's image description in the canvas layout that Bloom 6.2 brought in,
    /// where the picture sits in a background canvas element and the description's translation
    /// group is a sibling of that canvas element inside the bloom-canvas (BL-17211).
    /// </summary>
    internal class SpreadsheetCanvasImageDescriptionTests
    {
        static SpreadsheetCanvasImageDescriptionTests()
        {
            ExcelPackage.LicenseContext = LicenseContext.NonCommercial;
        }

        private const string kBookWithCanvasLayout =
            @"<!DOCTYPE html>
<html>
<head></head>
<body data-l1=""en"" data-l2=""fr"" data-l3="""">
    <div id=""bloomDataDiv""></div>
    <div class=""bloom-page numberedPage customPage A5Portrait"" data-page="""" id=""page1"" data-page-number=""1"" lang="""">
        <div class=""pageLabel"" data-i18n=""TemplateBooks.PageLabel.Basic Text &amp; Image"" lang=""en"">Basic Text &amp; Image</div>
        <div class=""marginBox"">
            <div class=""bloom-canvas bloom-has-canvas-element bloom-leadingElement"">
                <div class=""bloom-translationGroup bloom-imageDescription bloom-trailingElement"" data-default-languages=""auto"">
                    <div class=""bloom-editable ImageDescriptionEdit-style bloom-content1 bloom-visibility-code-on"" lang=""en"" contenteditable=""true""><p>A bird on a branch</p></div>
                    <div class=""bloom-editable ImageDescriptionEdit-style bloom-content2 bloom-visibility-code-on"" lang=""fr"" contenteditable=""true""><p>Un oiseau sur une branche</p></div>
                </div>
                <div class=""bloom-canvas-element bloom-backgroundImage"" style=""width: 100px; height: 100px"">
                    <div class=""bloom-imageContainer"">
                        <img src=""bird.png"" alt=""""></img>
                    </div>
                </div>
            </div>
            <div class=""bloom-translationGroup bloom-trailingElement"" data-default-languages=""auto"">
                <div class=""bloom-editable normal-style bloom-content1 bloom-visibility-code-on"" lang=""en"" contenteditable=""true""><p>The page's own text</p></div>
            </div>
        </div>
    </div>
</body>
</html>";

        private InternalSpreadsheet _sheet;

        [OneTimeSetUp]
        public void OneTimeSetUp()
        {
            var dom = new HtmlDom(kBookWithCanvasLayout, true);
            var resolver = new Mock<ILanguageDisplayNameResolver>();
            resolver.Setup(x => x.GetLanguageDisplayName("en")).Returns("English");
            resolver.Setup(x => x.GetLanguageDisplayName("fr")).Returns("French");
            var exporter = new SpreadsheetExporter(resolver.Object);
            exporter.Params = new SpreadsheetExportParams();
            _sheet = exporter.Export(dom, "fakeImagesFolderpath");
        }

        [Test]
        public void ExportsPicture()
        {
            Assert.That(
                _sheet.ContentRows.Any(r =>
                    r.GetCell(InternalSpreadsheet.ImageSourceColumnLabel).Content
                    == System.IO.Path.Combine("images", "bird.png")
                ),
                Is.True,
                "the picture's row should be exported"
            );
        }

        [TestCase("A bird on a branch")]
        [TestCase("Un oiseau sur une branche")]
        public void ExportsImageDescriptionRow(string description)
        {
            var descriptionRows = _sheet
                .ContentRows.Where(r =>
                    r.MetadataKey == InternalSpreadsheet.ImageDescriptionRowLabel
                )
                .ToList();
            Assert.That(
                descriptionRows,
                Has.Count.EqualTo(1),
                "the picture's description should get one [image description] row"
            );
            Assert.That(
                descriptionRows[0].CellContents.Any(c => c.Contains(description)),
                Is.True,
                "the [image description] row should hold " + description
            );
        }
    }
}
