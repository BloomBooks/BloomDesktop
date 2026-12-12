using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Xml;
using Bloom;
using Bloom.Book;
using Bloom.SafeXml;
using Bloom.web.controllers;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.web.controllers
{
    [TestFixture]
    internal class ImageApiTests
    {
        private BookSelection _selection;
        private ImageApi _apiObject;
        private Dictionary<string, List<string>> _creditsToFormat;

        [SetUp]
        public void Setup()
        {
            _selection = new BookSelection();
            _apiObject = new ImageApi(_selection);
            _creditsToFormat = new Dictionary<string, List<string>>();
            // Ensure only English UI strings (the default value).
            L10NSharp.LocalizationManager.SetUILanguage("en");
        }

        [TearDown]
        public void TearDown()
        {
            _selection = null;
            _apiObject = null;
            _creditsToFormat = null;
        }

        [Test]
        public void GetFilteredImageNameToPagesDictionary_AccumulatesCorrectly()
        {
            const string xhtml =
                @"
<body>
	<div class='bloom-page bloom-frontMatter cover' data-page-number=''>
		<div data-after-content='' class='pageLabel' lang='en'>
			Front Cover
		</div >
		<div class='marginBox'>
			<div class='bloom-translationGroup bookTitle'>
				<div class='bloom-editable' lang='fr'><p>french title</p></div>
				<div class='bloom-editable' lang='en'><p>Test leveled reader</p></div>
			</div>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa013m.png"")'/>
		</div>
	</div>
	<div class='bloom-page bloom-frontMatter' data-page-number=''>
		<div data-after-content='' class='pageLabel' lang='en'>
			Credits Page
		</div >
		<div class='marginBox'>
			<div class='bloom-metaData licenseAndCopyrightBlock' lang='en'>
				<div class='copyright'>Some copyright</div>
				<div class='licenseBlock'>
					<img class='licenseImage' src='license.png'/>
				</div>
			</div>
			<div data-book='credits-page-bottom-branding'>
				<img src='foo.png'/>
			</div>
		</div>
	</div>
	<div class='bloom-page bloom-frontMatter countPageButDoNotShowNumber' data-page-number='1'>
		<div data-after-content='' class='pageLabel' lang='en'>
			Title Page
		</div >
		<div class='marginBox'>
			<div class='bloom-translationGroup' id='titlePageTitleBlock'></div>
			<div class='bloom-translationGroup' id='originalContributions'></div>
			<div class='bloom-translationGroup' id='funding'></div>
			<div data-book='title-page-branding-bottom'>
				<img src='blah.svg'/>
			</div>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='2'>
		<div data-after-content='' class='pageLabel' lang='en'>
			Basic Text &amp; Image
		</div >
		<div class='marginBox'>
<!-- extra 'split-pane' div layers removed here and elsewhere -->
			<div title='The Moon and The Cap_Page 041.jpg 105.32 KB 1500 x 1236 357 DPI (should be 300-600) Bit Depth: 24' class='bloom-canvas'>
				<img data-license='cc-by' data-creator='Angie and Upesh' data-copyright='Copyright © 2017, Pratham Books' src='The%20Moon%20and%20The%20Cap_Page%20041.jpg'/>
			</div>
			<div class='bloom-translationGroup'></div>
			<div class='bloom-canvas'>
				<img src='placeHolder.png'/>
			</div>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa017m.png"")'/>
			<div class='bloom-translationGroup'></div>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa013m.png"")'/>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='3'>
		<div class='marginBox'>
			<div title='The Moon and The Cap_Page 041.jpg 105.32 KB 1500 x 1236 357 DPI (should be 300-600) Bit Depth: 24' class='bloom-canvas'>
				<img data-license='cc-by' data-creator='Angie and Upesh' data-copyright='Copyright © 2017, Pratham Books' src='The%20Moon%20and%20The%20Cap_Page%20041.jpg'/>
			</div>
			<div class='bloom-translationGroup'></div>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='4'>
		<div class='marginBox'>
			<div class='bloom-translationGroup'></div>
			<div title='AOR_EAG00864.png 18.55 KB 564 x 457 273 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='Roel Ottow' data-copyright='Copyright, SIL International 2009.' src='AOR_EAG00864.png'/>
			</div>
			<div title='AOR_abbb007.png 84.21 KB 1136 x 1500 543 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='' data-copyright='Copyright, SIL International 2009.' src='AOR_abbb007.png'/>
			</div>
			<div class='bloom-translationGroup'></div>
			<div title='AOR_EAG00864.png 18.55 KB 564 x 457 273 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='Roel Ottow' data-copyright='Copyright, SIL International 2009.' src='AOR_EAG00864.png'/>
			</div>
			<div class='bloom-translationGroup'></div>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='5'>
		<div class='marginBox'>
			<div class='bloom-translationGroup'></div>
			<div title='AOR_EAG00864.png 6.58 KB 341 x 335 209 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='Cathy Marlett' data-copyright='Copyright, SIL International 2009.' src='AOR_EAG00864.png'/>
			</div>
			<div title='AOR_ACC029M.png 83.35 KB 1500 x 806 382 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='Cathy Marlett' data-copyright='Copyright, SIL International 2009.' src='AOR_ACC029M.png'/>
			</div>
			<div class='bloom-translationGroup'></div>
		</div>
	</div>
<!-- We skip a bunch of pages here in order to test what happens when we jump past single digits,
	 but we aren't actually testing the code that creates the numbers here, so we should be fine. -->
	<div class='bloom-page numberedPage' lang='' data-page-number='10'>
		<div data-after-content='' class='pageLabel' lang='en'>
			Basic Text &amp; Image
		</div >
		<div class='marginBox'>
			<div class='bloom-translationGroup'></div>
			<div title='AOR_EAG00864.png 6.58 KB 341 x 335 209 DPI (should be 300-600) Bit Depth: 32' class='bloom-canvas'>
				<img data-license='cc-by-nd' data-creator='Cathy Marlett' data-copyright='Copyright, SIL International 2009.' src='AOR_EAG00864.png'/>
			</div>
			<div class='bloom-translationGroup'></div>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa018.png"")'/>
		</div>
	</div>
<!-- Is this what the page numbering system does with backMatter? No change in pagenum from here on out. -->
	<div class='bloom-page bloom-backMatter cover' data-page-number='10'>
		<div data-after-content='' class='pageLabel' lang='en'>
			Inside Back Cover
		</div >
		<div class='marginBox'>
			<div class='bloom-translationGroup'></div>
		</div>
	</div>
	<div class='bloom-page bloom-backMatter' data-page-number='10'>
		<div data-after-content='' class='pageLabel' lang='en'>
			Outside Back Cover
		</div >
		<div class='marginBox'>
			<div class='bloom-translationGroup'></div>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa018.png"")'/>
			<div data-book='title-page-branding-bottom'>
				<img src='back-cover-outside-wide.png'/>
				<img src='back-cover-outside.svg' type='image/svg'/>
			</div>
		</div>
	</div>
</body>";

            var dom = SafeXmlDocument.Create();
            dom.LoadXml(xhtml);
            var imageNameToPages = _apiObject.GetFilteredImageNameToPagesDictionary(
                dom.SelectSingleNode("//body")
            );
            Assert.AreEqual(7, imageNameToPages.Keys.Count, "Should be a total of 7 unique images");
            Assert.AreEqual(
                "Front Cover",
                imageNameToPages["AOR_aa013m.png"].First(),
                "Should include xmatter pics"
            );
            Assert.AreEqual(
                "2",
                imageNameToPages["AOR_aa013m.png"].Last(),
                "Numbered pages should be after front matter"
            );
            Assert.IsFalse(
                imageNameToPages.ContainsKey("title-page.svg"),
                "Branding images get filtered out"
            );
            Assert.IsFalse(
                imageNameToPages.ContainsKey("credits-page-bottom.png"),
                "Branding images get filtered out"
            );
            Assert.IsFalse(
                imageNameToPages.ContainsKey("back-cover-outside.svg"),
                "Branding images get filtered out"
            );
            Assert.IsFalse(
                imageNameToPages.ContainsKey("back-cover-outside-wide.png"),
                "Branding images get filtered out"
            );
            Assert.IsFalse(
                imageNameToPages.ContainsKey("placeHolder.png"),
                "Placeholder images get filtered out"
            );
            Assert.IsTrue(
                imageNameToPages.ContainsKey("AOR_aa017m.png"),
                "Should include background images from numbered pages"
            );
            Assert.IsTrue(
                imageNameToPages.ContainsKey("The Moon and The Cap_Page 041.jpg"),
                "Missing normal Moon and Cap image"
            );
            var moonAndCap = imageNameToPages["The Moon and The Cap_Page 041.jpg"];
            Assert.AreEqual(2, moonAndCap.Count, "Wrong number of Moon and Cap images");
            Assert.AreEqual("2", moonAndCap.First());
            Assert.AreEqual("3", moonAndCap.Last());
            var aorEag = imageNameToPages["AOR_EAG00864.png"];
            Assert.AreEqual(3, aorEag.Count);
            Assert.AreEqual("4", aorEag.First(), "Should sort '4' before '5' and '10'");
            Assert.AreEqual("10", aorEag.Last(), "Should sort '10' after '5'");
            Assert.IsTrue(aorEag.Contains("5"), "'5' should be there in the middle");
            var backCvr = imageNameToPages["AOR_aa018.png"];
            Assert.AreEqual(
                "10",
                backCvr.First(),
                "Page 10 image should report before back matter"
            );
            Assert.AreEqual(
                "Outside Back Cover",
                backCvr.Last(),
                "Back cover non-branding image should report Outside Back Cover"
            );
        }

        [Test]
        public void GetFilteredImageNameToPagesDictionary_WorksWithBengaliNumerals()
        {
            const string xhtml =
                @"
<body>
	<div class=""bloom-page bloom-frontMatter"" data-page-number="""">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Front Cover
		</div >
		<div class=""marginBox"">
			<div class=""bloom-translationGroup bookTitle""></div>
			<div class=""bloom-canvas bloom-background-image-in-style-attr"" style=""background-image:url('AOR_aa013m.png')""/>
		</div>
	</div>
	<div class=""bloom-page numberedPage"" lang="""" data-page-number=""১"">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Basic Text &amp; Image
		</div >
		<div class=""marginBox"">
<!-- extra 'split-pane' div layers removed here and elsewhere -->
			<div title=""The Moon and The Cap_Page 041.jpg 105.32 KB 1500 x 1236 357 DPI (should be 300-600) Bit Depth: 24"" class=""bloom-canvas"">
				<img data-license=""cc-by"" data-creator=""Angie and Upesh"" data-copyright=""Copyright © 2017, Pratham Books"" src=""The%20Moon%20and%20The%20Cap_Page%20041.jpg""/>
			</div>
			<div class=""bloom-translationGroup""></div>
			<div class=""bloom-canvas"">
				<img src=""placeHolder.png""/>
			</div>
			<div class=""bloom-canvas bloom-background-image-in-style-attr"" style=""background-image:url('AOR_aa017m.png')""/>
			<div class=""bloom-translationGroup""></div>
		</div>
	</div>
	<div class=""bloom-page numberedPage"" lang="""" data-page-number=""২"">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Basic Text &amp; Image
		</div >
		<div class=""marginBox"">
			<div title=""The Moon and The Cap_Page 041.jpg 105.32 KB 1500 x 1236 357 DPI (should be 300-600) Bit Depth: 24"" class=""bloom-canvas"">
				<img data-license=""cc-by"" data-creator=""Angie and Upesh"" data-copyright=""Copyright © 2017, Pratham Books"" src=""The%20Moon%20and%20The%20Cap_Page%20041.jpg""/>
			</div>
			<div class=""bloom-translationGroup""></div>
		</div>
	</div>
	<div class=""bloom-page numberedPage"" lang="""" data-page-number=""৩"">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Basic Text &amp; Image
		</div >
		<div class=""marginBox"">
			<div class=""bloom-translationGroup""></div>
			<div title=""AOR_EAG00864.png 18.55 KB 564 x 457 273 DPI (should be 300-600) Bit Depth: 32"" class=""bloom-canvas"">
				<img data-license=""cc-by-nd"" data-creator=""Roel Ottow"" data-copyright=""Copyright, SIL International 2009."" src=""AOR_EAG00864.png""/>
			</div>
			<div title=""AOR_abbb007.png 84.21 KB 1136 x 1500 543 DPI (should be 300-600) Bit Depth: 32"" class=""bloom-canvas"">
				<img data-license=""cc-by-nd"" data-creator="""" data-copyright=""Copyright, SIL International 2009."" src=""AOR_abbb007.png""/>
			</div>
			<div class=""bloom-translationGroup""></div>
			<div title=""AOR_EAG00864.png 18.55 KB 564 x 457 273 DPI (should be 300-600) Bit Depth: 32"" class=""bloom-canvas"">
				<img data-license=""cc-by-nd"" data-creator=""Roel Ottow"" data-copyright=""Copyright, SIL International 2009."" src=""AOR_EAG00864.png""/>
			</div>
			<div class=""bloom-translationGroup""></div>
		</div>
	</div>
	<div class=""bloom-page numberedPage"" lang="""" data-page-number=""৪"">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Basic Text &amp; Image
		</div >
		<div class=""marginBox"">
			<div class=""bloom-translationGroup""></div>
			<div title=""AOR_EAG00864.png 6.58 KB 341 x 335 209 DPI (should be 300-600) Bit Depth: 32"" class=""bloom-canvas"">
				<img data-license=""cc-by-nd"" data-creator=""Cathy Marlett"" data-copyright=""Copyright, SIL International 2009."" src=""AOR_EAG00864.png""/>
			</div>
			<div title=""AOR_ACC029M.png 83.35 KB 1500 x 806 382 DPI (should be 300-600) Bit Depth: 32"" class=""bloom-canvas"">
				<img data-license=""cc-by-nd"" data-creator=""Cathy Marlett"" data-copyright=""Copyright, SIL International 2009."" src=""AOR_ACC029M.png""/>
			</div>
			<div class=""bloom-translationGroup""></div>
		</div>
	</div>
<!-- Is this what the page numbering system does with backMatter? No change in pagenum from here on out. -->
	<div class=""bloom-page bloom-backMatter"" data-page-number=""৪"">
		<div data-after-content="""" class=""pageLabel"" lang=""en"">
			Inside Back Cover
		</div >
		<div class=""marginBox"">
			<div class=""bloom-translationGroup"">
				<div class=""bloom-editable bloom-content1"" lang=""en""></div>
			</div>
		</div>
	</div>
	<div class=""bloom-page bloom-backMatter"" data-page-number=""৪"">
		<div data-after-content="""" class=""pageLabel"" lang=""bgl"">
			বাইরের পিছনে কভার
		</div >
		<div class=""marginBox"">
			<div class=""bloom-translationGroup"">
				<div class=""bloom-editable bloom-content1"" lang=""en""></div>
			</div>
			<div class=""bloom-canvas bloom-background-image-in-style-attr"" style=""background-image:url('AOR_aa010.png')""/>
			<div data-book='title-page-branding-bottom'>
				<img src=""back-cover-outside-wide.png?optional=true""/>
				<img src=""back-cover-outside.svg?optional=true"" type=""image/svg""/>
			</div>
		</div>
	</div>
</body>";

            var dom = SafeXmlDocument.Create();
            dom.LoadXml(xhtml);
            var imageNameToPages = _apiObject.GetFilteredImageNameToPagesDictionary(
                dom.SelectSingleNode("//body")
            );
            Assert.AreEqual(7, imageNameToPages.Keys.Count, "Should be a total of 7 unique images");
            Assert.IsTrue(
                imageNameToPages.ContainsKey("The Moon and The Cap_Page 041.jpg"),
                "Missing normal Moon and Cap image"
            );
            var moonAndCap = imageNameToPages["The Moon and The Cap_Page 041.jpg"];
            Assert.AreEqual(2, moonAndCap.Count, "Wrong number of Moon and Cap images");
            Assert.AreEqual(
                new SortedSet<string> { "১", "২" },
                moonAndCap,
                "Should return Bengali page numbers"
            );
            Assert.AreEqual(
                "বাইরের পিছনে কভার",
                imageNameToPages["AOR_aa010.png"].First(),
                "If pageLabel is translated, we should get the translated value."
            );
        }

        [Test]
        public void GetFilteredImageNameToPagesDictionary_WorksWithBishmallahImageInDataDiv()
        {
            const string xhtml =
                @"
<body>
	<div id=""bloomDataDiv"">
		<div lang=""*"" data-book=""bishmallah"">
			<img alt="""" src=""myBishmallahImage.png""/>
		</div>
	</div>
</body>";

            var dom = SafeXmlDocument.Create();
            dom.LoadXml(xhtml);
            var imageNameToPages = _apiObject.GetFilteredImageNameToPagesDictionary(
                dom.SelectSingleNode("//body")
            );
            Assert.AreEqual(0, imageNameToPages.Keys.Count, "Unique image is not on a bloom-page");
        }

        [Test]
        public void IsGamesTemplateStockGif_NeedsTheNameAndCreatorOfAGamesTemplateGif()
        {
            var gamesFolder = BloomFileLocator.GetFactoryBookTemplateDirectory("Games");
            var stockSmile = Path.Combine(gamesFolder, "smiling-flowers.gif");
            Assert.IsTrue(
                File.Exists(stockSmile) && File.Exists(Path.Combine(gamesFolder, "sad-face.gif")),
                "Setup check: the Games template should ship smiling-flowers.gif and sad-face.gif"
            );
            // sad-face.gif as the Games template shipped it in April 2025 (Bloom 6.2 alpha), whose
            // embedded license text differs from today's copy.
            var olderStockSad = FileLocationUtilities.GetFileDistributedWithApplication(
                "src/BloomTests/ImageProcessing/images",
                "games-sad-face-2025-04.gif"
            );
            using (var bookFolder = new TemporaryFolder("IsGamesTemplateStockGif"))
            {
                // As a game page copies them into the book.
                var copiedSmile = Path.Combine(bookFolder.Path, "smiling-flowers.gif");
                File.Copy(stockSmile, copiedSmile);
                var copiedOlderSad = Path.Combine(bookFolder.Path, "sad-face.gif");
                File.Copy(olderStockSad, copiedOlderSad);
                // A stock GIF that the user saved under a name of their own.
                var renamedSmile = Path.Combine(bookFolder.Path, "my dancing goat.gif");
                File.Copy(stockSmile, renamedSmile);
                // The user's own animation, which credits nobody, under a stock GIF's name.
                var usersSadFolder = Path.Combine(bookFolder.Path, "user");
                Directory.CreateDirectory(usersSadFolder);
                var usersSad = Path.Combine(usersSadFolder, "sad-face.gif");
                using (var bitmap = new Bitmap(4, 4))
                    bitmap.Save(usersSad, ImageFormat.Gif);

                Assert.IsTrue(
                    ImageApi.IsGamesTemplateStockGif(copiedSmile),
                    "A copy of the Games template's GIF under its own name is stock"
                );
                Assert.IsTrue(
                    ImageApi.IsGamesTemplateStockGif(copiedOlderSad),
                    "A copy that an older Games template put in a book is stock"
                );
                Assert.IsFalse(
                    ImageApi.IsGamesTemplateStockGif(renamedSmile),
                    "A GIF under a name the Games template doesn't use is the user's"
                );
                Assert.IsFalse(
                    ImageApi.IsGamesTemplateStockGif(usersSad),
                    "A picture of the user's own that shares a stock GIF's name gets credited"
                );

                // alien-sparklers.gif credits nobody, so only its own bytes make it stock.
                var stockAlien = Path.Combine(gamesFolder, "alien-sparklers.gif");
                Assert.IsTrue(
                    string.IsNullOrEmpty(RobustFileIO.MetadataFromFile(stockAlien).Creator),
                    "Setup check: the Games template's alien GIF credits nobody"
                );
                var copiedAlien = Path.Combine(bookFolder.Path, "alien-sparklers.gif");
                File.Copy(stockAlien, copiedAlien);
                Assert.IsTrue(
                    ImageApi.IsGamesTemplateStockGif(copiedAlien),
                    "A copy of the Games template's alien GIF is stock"
                );
                // The numbered copy the Game tool makes when the book already has another file
                // under the stock name.
                var numberedAlien = Path.Combine(bookFolder.Path, "alien-sparklers1.gif");
                File.Copy(stockAlien, numberedAlien);
                Assert.IsTrue(
                    ImageApi.IsGamesTemplateStockGif(numberedAlien),
                    "A numbered copy of the Games template's alien GIF is stock"
                );
                var numberedSmile = Path.Combine(bookFolder.Path, "smiling-flowers2.gif");
                File.Copy(stockSmile, numberedSmile);
                Assert.IsTrue(
                    ImageApi.IsGamesTemplateStockGif(numberedSmile),
                    "A numbered copy of the Games template's flowers is stock"
                );
                var usersNumbered = Path.Combine(usersSadFolder, "alien-sparklers3.gif");
                using (var bitmap = new Bitmap(4, 4))
                    bitmap.Save(usersNumbered, ImageFormat.Gif);
                Assert.IsFalse(
                    ImageApi.IsGamesTemplateStockGif(usersNumbered),
                    "A GIF of the user's own with a numbered stock name gets credited"
                );
                var usersAlien = Path.Combine(usersSadFolder, "alien-sparklers.gif");
                using (var bitmap = new Bitmap(4, 4))
                    bitmap.Save(usersAlien, ImageFormat.Gif);
                Assert.IsFalse(
                    ImageApi.IsGamesTemplateStockGif(usersAlien),
                    "A GIF of the user's own under the alien's name gets credited"
                );
            }
        }

        [Test]
        public void GetGamesTemplateGifPath_AcceptsOnlyTheNameOfAGifTheGamesTemplateShips()
        {
            var gamesFolder = BloomFileLocator.GetFactoryBookTemplateDirectory("Games");
            Assert.AreEqual(
                Path.Combine(gamesFolder, "alien-sparklers.gif"),
                ImageApi.GetGamesTemplateGifPath("alien-sparklers.gif")
            );
            Assert.IsNull(
                ImageApi.GetGamesTemplateGifPath("no-such-animation.gif"),
                "a GIF the template does not ship"
            );
            Assert.IsTrue(
                File.Exists(Path.Combine(gamesFolder, "Games.html")),
                "Setup check: the Games template has a file that is not a GIF"
            );
            Assert.IsNull(ImageApi.GetGamesTemplateGifPath("Games.html"), "not a GIF");
            Assert.IsNull(
                ImageApi.GetGamesTemplateGifPath(@"..\Games\alien-sparklers.gif"),
                "a path, not a bare name"
            );
            Assert.IsNull(ImageApi.GetGamesTemplateGifPath(""), "no name");
        }

        [Test]
        public void AddGamesTemplateGifToBookFolder_CopiesOnceAndNeverOverwritesTheUsersFile()
        {
            var stockAlien = ImageApi.GetGamesTemplateGifPath("alien-sparklers.gif");
            var stockFlowers = ImageApi.GetGamesTemplateGifPath("smiling-flowers.gif");
            using (var bookFolder = new TemporaryFolder("AddGamesTemplateGif"))
            {
                Assert.AreEqual(
                    "alien-sparklers.gif",
                    ImageApi.AddGamesTemplateGifToBookFolder(stockAlien, bookFolder.Path)
                );
                var copy = Path.Combine(bookFolder.Path, "alien-sparklers.gif");
                CollectionAssert.AreEqual(File.ReadAllBytes(stockAlien), File.ReadAllBytes(copy));

                // Choosing it again uses the copy already there.
                Assert.AreEqual(
                    "alien-sparklers.gif",
                    ImageApi.AddGamesTemplateGifToBookFolder(stockAlien, bookFolder.Path)
                );
                Assert.AreEqual(
                    1,
                    Directory.GetFiles(bookFolder.Path).Length,
                    "Choosing the same animation again must not add a file"
                );

                // The user's own GIF under the stock name stays as it is.
                var usersFlowers = Path.Combine(bookFolder.Path, "smiling-flowers.gif");
                using (var bitmap = new Bitmap(4, 4))
                    bitmap.Save(usersFlowers, ImageFormat.Gif);
                var usersBytes = File.ReadAllBytes(usersFlowers);
                var nameInBook = ImageApi.AddGamesTemplateGifToBookFolder(
                    stockFlowers,
                    bookFolder.Path
                );
                CollectionAssert.AreEqual(usersBytes, File.ReadAllBytes(usersFlowers));
                Assert.AreEqual("smiling-flowers1.gif", nameInBook);
                CollectionAssert.AreEqual(
                    File.ReadAllBytes(stockFlowers),
                    File.ReadAllBytes(Path.Combine(bookFolder.Path, nameInBook))
                );

                // Choosing the flowers again uses that copy rather than making another.
                var filesBefore = Directory.GetFiles(bookFolder.Path).Length;
                Assert.AreEqual(
                    "smiling-flowers1.gif",
                    ImageApi.AddGamesTemplateGifToBookFolder(stockFlowers, bookFolder.Path)
                );
                Assert.AreEqual(
                    filesBefore,
                    Directory.GetFiles(bookFolder.Path).Length,
                    "Choosing the flowers again must not add a file"
                );
            }
        }

        [Test]
        public void GetCreditableImageFileNamesInBook_FiltersAndOrders()
        {
            const string xhtml =
                @"
<body>
	<div class='bloom-page bloom-frontMatter cover' data-page-number=''>
		<div data-after-content='' class='pageLabel' lang='en'>
			Front Cover
		</div >
		<div class='marginBox'>
			<div class='bloom-canvas bloom-background-image-in-style-attr' style='background-image:url(""AOR_aa013m.png"")'/>
		</div>
	</div>
	<div class='bloom-page bloom-frontMatter' data-page-number=''>
		<div data-after-content='' class='pageLabel' lang='en'>
			Credits Page
		</div >
		<div class='marginBox'>
			<div class='bloom-metaData licenseAndCopyrightBlock' lang='en'>
				<div class='licenseBlock'>
					<img class='licenseImage' src='license.png'/>
				</div>
			</div>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='1'>
		<div class='marginBox'>
			<div class='bloom-canvas'>
				<img data-license='cc-by' src='The%20Moon%20and%20The%20Cap_Page%20041.jpg'/>
			</div>
			<div class='bloom-canvas'>
				<img src='placeHolder.png'/>
			</div>
		</div>
	</div>
	<div class='bloom-page numberedPage' lang='' data-page-number='2'>
		<div class='marginBox'>
			<div class='bloom-canvas'>
				<img data-license='cc-by-nd' src='AOR_EAG00864.png'/>
			</div>
			<!-- repeat of an earlier image should not appear twice -->
			<div class='bloom-canvas'>
				<img data-license='cc-by' src='The%20Moon%20and%20The%20Cap_Page%20041.jpg'/>
			</div>
		</div>
	</div>
</body>";

            var dom = SafeXmlDocument.Create();
            dom.LoadXml(xhtml);
            // Sanity check: the raw (unfiltered) list still includes the images we expect to be filtered.
            var unfiltered = ImageApi.GetWhichImagesAreUsedOnWhichPages(
                dom.SelectSingleNode("//body"),
                new[] { "en" }
            );
            Assert.IsTrue(
                unfiltered.ContainsKey("license.png"),
                "Setup check: license.png should be in the unfiltered list"
            );
            Assert.IsTrue(
                unfiltered.ContainsKey("placeHolder.png"),
                "Setup check: placeHolder.png should be in the unfiltered list"
            );

            var names = ImageApi.GetCreditableImageFileNamesInBook(
                dom.SelectSingleNode("//body"),
                new[] { "en" }
            );

            Assert.AreEqual(
                new List<string>
                {
                    "AOR_aa013m.png",
                    "The Moon and The Cap_Page 041.jpg",
                    "AOR_EAG00864.png",
                },
                names,
                "Should return creditable images once each, in order of first occurrence, "
                    + "with license and placeholder images filtered out"
            );
        }

        [Test]
        public void CollectFormattedCredits_SingleCredit_Works()
        {
            _creditsToFormat.Add("my credit", new List<string> { "Front Cover", "2" });
            var results = ImageApi.CollectFormattedCredits(_creditsToFormat);
            Assert.That(results.Count(), Is.EqualTo(1));
            Assert.That(
                results.First(),
                Is.EqualTo("Images by my credit."),
                "Single credit should have non-page format."
            );
        }

        [Test]
        public void CollectFormattedCredits_MultipleCredits_Works()
        {
            _creditsToFormat.Add("my credit", new List<string> { "Front Cover", "2" });
            _creditsToFormat.Add(
                "next credit",
                new List<string> { "2", "4", "Outside Back Cover" }
            );
            var results = ImageApi.CollectFormattedCredits(_creditsToFormat);
            Assert.That(results.Count(), Is.EqualTo(2));
            Assert.That(
                results.First(),
                Is.EqualTo("Images on pages Front Cover, 2 by my credit.")
            );
            Assert.That(
                results.Last(),
                Is.EqualTo("Images on pages 2, 4, Outside Back Cover by next credit.")
            );
        }

        [Test]
        public void CollectFormattedCredits_MultipleCredits_WorksWithEnDash()
        {
            _creditsToFormat.Add("my credit", new List<string> { "2" });
            _creditsToFormat.Add(
                "next credit",
                new List<string> { "2", "3", "4", "Outside Back Cover" }
            );
            var results = ImageApi.CollectFormattedCredits(_creditsToFormat);
            Assert.That(results.Count(), Is.EqualTo(2));
            Assert.That(results.First(), Is.EqualTo("Image on page 2 by my credit."));
            // This is an en-dash, not a hyphen!
            Assert.That(
                results.Last(),
                Is.EqualTo("Images on pages 2–4, Outside Back Cover by next credit.")
            );
        }

        [Test]
        public void CollectFormattedCredits_MultipleCredits_WorksWithEnDash2()
        {
            _creditsToFormat.Add("abc credit", new List<string> { "5", "7", "8", "9", "10", "12" });
            _creditsToFormat.Add("some credit", new List<string> { "6" });
            var results = ImageApi.CollectFormattedCredits(_creditsToFormat);
            Assert.That(results.Count(), Is.EqualTo(2));
            // This is an en-dash, not a hyphen!
            Assert.That(results.First(), Is.EqualTo("Images on pages 5, 7–10, 12 by abc credit."));
            Assert.That(results.Last(), Is.EqualTo("Image on page 6 by some credit."));
        }

        [Test]
        public void CollectFormattedCredits_MultipleCredits_WorksWithEnDash3()
        {
            _creditsToFormat.Add("some credit", new List<string> { "1" });
            _creditsToFormat.Add("abc credit", new List<string> { "5", "7", "8", "9", "10" });
            var results = ImageApi.CollectFormattedCredits(_creditsToFormat);
            Assert.That(results.Count(), Is.EqualTo(2));
            // This is an en-dash, not a hyphen!
            Assert.That(results.First(), Is.EqualTo("Image on page 1 by some credit."));
            Assert.That(results.Last(), Is.EqualTo("Images on pages 5, 7–10 by abc credit."));
        }
    }
}
