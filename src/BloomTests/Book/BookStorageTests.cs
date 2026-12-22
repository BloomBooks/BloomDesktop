using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Xml;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using Moq;
using NUnit.Framework;
using SIL.Extensions;
using SIL.IO;
using SIL.Progress;
using SIL.Reporting;
using SIL.TestUtilities;

namespace BloomTests.Book
{
    [TestFixture]
    public class BookStorageTests
    {
        private FileLocator _fileLocator;
        private TemporaryFolder _fixtureFolder;
        private TemporaryFolder _folder;
        private string _bookPath;
        private List<TemporaryFolder> _thingsToDispose;

        [SetUp]
        public void Setup()
        {
            ErrorReport.IsOkToInteractWithUser = false;
            _fileLocator = new FileLocator(
                new string[]
                {
                    //FileLocationUtilities.GetDirectoryDistributedWithApplication( "factoryCollections"),
                    BloomFileLocator.GetFactoryBookTemplateDirectory("Basic Book"),
                    BloomFileLocator.GetFactoryXMatterDirectory(),
                }
            );
            _fixtureFolder = new TemporaryFolder("BloomBookStorageTest");
            _folder = new TemporaryFolder(_fixtureFolder, "theBook");

            _bookPath = _folder.Combine("theBook.htm");
            _thingsToDispose = new List<TemporaryFolder>();
        }

        [TearDown]
        public void TearDown()
        {
            foreach (var folder in _thingsToDispose)
            {
                folder.Dispose();
            }
            _thingsToDispose = null;

            _fixtureFolder.Dispose();
        }

        [Test]
        public void AppendCaptionWithBoldLanguage_WrapsLanguageNameInBold()
        {
            var doc = SafeXmlDocument.Create();
            var captionDiv = doc.CreateElement("div");
            // Sanity check: the caption starts empty, so anything we assert afterward is our doing.
            Assert.That(captionDiv.InnerXml, Is.Empty);

            BookStorage.AppendCaptionWithBoldLanguage(
                captionDiv,
                "More books in {0} language:",
                "Foobar"
            );

            Assert.That(captionDiv.InnerXml, Is.EqualTo("More books in <b>Foobar</b> language:"));
        }

        private static SafeXmlElement MakeBadgePreview(bool showQrCode)
        {
            var html = BookStorage.MakeBadgePreviewHtml(
                showQrCode,
                "xkal",
                "Books in {0}, free:",
                "Kalaba",
                "/pictures/",
                "/qr.png"
            );
            return new HtmlDom("<html><body>" + html + "</body></html>").SelectSingleNode(
                "//body/div"
            );
        }

        /// <summary>
        /// The Collection Settings dialog shows this as its preview, so it must be the badge books
        /// get, but with its pictures from where it is told and no link to take the dialog away.
        /// </summary>
        [Test]
        public void MakeBadgePreviewHtml_QrCodeOn_IsTheBadgeBooksGet()
        {
            var badge = MakeBadgePreview(true);

            Assert.That(badge.GetAttribute("class"), Is.EqualTo("bloom-branding-wrapper"));
            Assert.That(badge.SelectSingleNode("a").HasAttribute("href"), Is.False);
            Assert.That(
                badge.SelectSingleNode("a/img[@class='branding']")?.GetAttribute("src"),
                Is.EqualTo("/pictures/made-with-bloom-badge-text.svg")
            );
            Assert.That(
                badge.SelectSingleNode("a/img[@class='bloom-qrcode']")?.GetAttribute("src"),
                Is.EqualTo("/qr.png")
            );
            var label = badge.SelectSingleNode("a/div[@class='bloom-lang-on-blorg']");
            Assert.That(
                label.SelectSingleNode("div[@class='bloom-blorg-caption']").InnerText,
                Is.EqualTo("Books in Kalaba, free:")
            );
            Assert.That(
                label.SelectSingleNode("div[@class='bloom-blorg-caption']/b").InnerText,
                Is.EqualTo("Kalaba")
            );
            Assert.That(
                label.SelectSingleNode("div[@class='bloom-blorg-url']").InnerText,
                Is.EqualTo("BloomLibrary.org/language:xkal")
            );
        }

        [Test]
        public void MakeBadgePreviewHtml_QrCodeOff_IsThePlainBadge()
        {
            var badge = MakeBadgePreview(false);

            Assert.That(
                badge.SelectSingleNode("a/img[@class='branding']")?.GetAttribute("src"),
                Is.EqualTo("/pictures/made-with-bloom-badge.svg")
            );
            Assert.That(badge.SelectSingleNode("a/img[@class='bloom-qrcode']"), Is.Null);
            Assert.That(badge.SelectSingleNode("a/div[@class='bloom-lang-on-blorg']"), Is.Null);
        }

        [Test]
        public void AppendCaptionWithBoldLanguage_NoPlaceholder_UsesPatternVerbatim()
        {
            var doc = SafeXmlDocument.Create();
            var captionDiv = doc.CreateElement("div");
            Assert.That(captionDiv.InnerXml, Is.Empty);

            BookStorage.AppendCaptionWithBoldLanguage(
                captionDiv,
                "A caption with no placeholder",
                "Foobar"
            );

            // With no {0} there is nothing to bold, so the language name must not appear.
            Assert.That(captionDiv.InnerXml, Is.EqualTo("A caption with no placeholder"));
        }

        /// <summary>
        /// When Windows refuses the write of the QR code image (antivirus, another process holding
        /// the file), UpdateQrCode must report a NonFatalProblem rather than throw, because the
        /// exception stops the user from selecting or opening the book (BL-16930).
        /// </summary>
        [Test]
        public void UpdateQrCode_QrFileCannotBeWritten_ReportsProblemAndStillUpdatesHtml()
        {
            var dom = new HtmlDom(
                "<html><body><div class='bloom-branding-wrapper'><a>"
                    + "<img class='branding' src='badge.png'/>"
                    + "</a></div></body></html>"
            );
            var qrPath = _folder.Combine("lang-qr-code.png");
            RobustFile.WriteAllText(qrPath, "stand-in for an old QR code image");
            Assert.That(
                dom.SafeSelectNodes("//img[@class='bloom-qrcode']").Length,
                Is.EqualTo(0),
                "sanity check: the badge starts without a QR code image"
            );

            // An exclusive handle makes the write fail the same way a blocking antivirus does.
            using (new FileStream(qrPath, FileMode.Open, FileAccess.Read, FileShare.None))
            {
                using (new NonFatalProblem.ExpectedByUnitTest())
                {
                    BookStorage.UpdateQrCode(
                        dom,
                        true,
                        "en",
                        "More books in {0}:",
                        "English",
                        _folder.Path
                    );
                }
            }

            var qrImages = dom.SafeSelectNodes("//img[@class='bloom-qrcode']");
            Assert.That(qrImages.Length, Is.EqualTo(1));
            Assert.That(qrImages[0].GetAttribute("src"), Is.EqualTo("lang-qr-code.png"));
            Assert.That(
                RobustFile.ReadAllText(qrPath),
                Is.EqualTo("stand-in for an old QR code image"),
                "the locked file should be left as it was"
            );
        }

        [Test]
        public void RepairEmptyPages_VariousEmptyPages_DoesIt()
        {
            var testFolder = new TemporaryFolder(_fixtureFolder.Path);
            var bookPath = testFolder.Combine("theBook.htm");
            // An empty page, an empty marginBox, page label moved inside marginBox
            File.WriteAllText(
                bookPath,
                @"
<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body>
<div class='bloom-page'></div>
<div class=""A5Portrait bloom-page numberedPage customPage"">
  <div class=""marginBox"">
  </div>
</div>
<div class=""A5Portrait bloom-page numberedPage customPage"">
  <div class=""marginBox"">
      <div class=""pageLabel"" lang=""en"" data-i18n=""TemplateBooks.PageLabel.Just an Image"">Just an Image</div>
      <div class=""pageDescription"" lang=""en""></div>
  </div>
</div>
</body></html>"
            );
            var collectionSettings = new CollectionSettings(
                Path.Combine(testFolder.Path, "test.bloomCollection")
            );
            collectionSettings.Language1Tag = "de";
            collectionSettings.Language2Tag = "fr";
            var folderPath = ConvertToNetworkPath(testFolder.Path);
            var storage = new BookStorage(
                folderPath,
                _fileLocator,
                new BookRenamedEvent(),
                collectionSettings
            );
            storage.RepairEmptyPages();
            var pages = storage.Dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]");
            Assert.That(pages.Length, Is.EqualTo(3));
            foreach (SafeXmlElement repairedPage in pages)
            {
                var tgs = repairedPage.SafeSelectNodes(
                    ".//div[contains(@class,'bloom-translationGroup')]"
                );
                Assert.That(tgs.Length, Is.EqualTo(1));
                var editables = tgs[0]
                    .SafeSelectNodes(".//div[contains(@class,'bloom-editable')]")
                    .Cast<SafeXmlElement>()
                    .ToList();
                Assert.That(editables.Count, Is.EqualTo(1));
                var L1Editable = editables.FirstOrDefault(e => e.GetAttribute("lang") == "de");
                Assert.That(L1Editable, Is.Not.Null);
                Assert.That(L1Editable.InnerText, Does.Contain(BookStorage.kRepairedPageMessage));
            }
        }

        [Test]
        public void RepairEmptyPages_VariousGoodPages_LeavesThem()
        {
            var testFolder = new TemporaryFolder(_fixtureFolder.Path);
            var bookPath = testFolder.Combine("theBook.htm");
            File.WriteAllText(
                bookPath,
                // A typical picture-only page (copied from Basic Book)
                // A very unusual page where the marginBox is nested
                @"
<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body>
    <div class=""A5Portrait bloom-page numberedPage customPage"" data-page=""extra"" id=""adcd48df-e9ab-4a07-afd4-6a24d0398385"">
      <div class=""pageLabel"" lang=""en"" data-i18n=""TemplateBooks.PageLabel.Just an Image"">Just an Image</div>
      <div class=""pageDescription"" lang=""en""></div>
      <div class=""marginBox"">
        <div class=""split-pane-component-inner"">
          <div class=""bloom-canvas""><img src=""placeHolder.png"" alt=""This image, placeHolder.png, is missing or was loading too slowly.""/>
          </div>
        </div>
      </div>
    </div>
	<div class=""A5Portrait bloom-page numberedPage customPage"" data-page=""extra"" id=""adcd48df-e9ab-4a07-afd4-6a24d0398385"">
	  <div class=""pageLabel"" lang=""en"" data-i18n=""TemplateBooks.PageLabel.Just an Image"">Just an Image</div>
	  <div class=""pageDescription"" lang=""en""></div>
	  <div>
		  <div class=""marginBox"">
		    <div class=""split-pane-component-inner"">
		      <div class=""bloom-canvas""><img src=""placeHolder.png"" alt=""This image, placeHolder.png, is missing or was loading too slowly.""/>
		      </div>
		    </div>
		  </div>
	  </div>
	</div>

</body></html>"
            );
            var collectionSettings = new CollectionSettings(
                Path.Combine(testFolder.Path, "test.bloomCollection")
            );
            collectionSettings.Language1Tag = "de";
            collectionSettings.Language2Tag = "fr";
            var folderPath = ConvertToNetworkPath(testFolder.Path);
            var storage = new BookStorage(
                folderPath,
                _fileLocator,
                new BookRenamedEvent(),
                collectionSettings
            );
            storage.RepairEmptyPages();
            // None of them got clobbered
            var pages = storage.Dom.SafeSelectNodes("//div[contains(@class,'bloom-page')]");
            Assert.That(pages.Count, Is.EqualTo(2));
            Assert.That(
                storage.Dom.RawDom.InnerText,
                Does.Not.Contain(BookStorage.kRepairedPageMessage)
            );
        }

        [Test]
        public void MoveBookToSafeName_NameGood_DoesNothing()
        {
            var oldName = "Some nice book";
            var bookFolder = Path.Combine(_fixtureFolder.Path, oldName);
            Directory.CreateDirectory(bookFolder);
            var bookPath = Path.Combine(bookFolder, oldName + ".htm");
            File.WriteAllText(bookPath, "this is a test");

            Assert.That(BookStorage.MoveBookToSafeName(bookFolder), Is.EqualTo(bookFolder));
        }

        [Test]
        public void MoveBookToSafeName_NameNotNFC_Moves()
        {
            var oldName = "Some nice\x0301 book";
            var bookFolder = Path.Combine(_fixtureFolder.Path, oldName);
            Directory.CreateDirectory(bookFolder);
            var bookPath = Path.Combine(bookFolder, oldName + ".htm");
            File.WriteAllText(bookPath, "this is a test");

            var expectedFolder = bookFolder.Replace("e\x0301", "\x00e9");

            // Typically we added hyphen and a guid. Not sure if that's good.
            var result = BookStorage.MoveBookToSafeName(bookFolder);
            Assert.That(result, Does.StartWith(expectedFolder));
            Assert.That(Directory.Exists(result));
            var expectedBookPath = Path.Combine(result, Path.GetFileName(result) + ".htm");
            Assert.That(File.ReadAllText(expectedBookPath), Is.EqualTo("this is a test"));
        }

        [Test]
        public void Save_BookHadOnlyPaperSizeStyleSheet_StillHasIt()
        {
            GetInitialStorageWithCustomHtml(
                "<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
            );
            AssertThatXmlIn
                .HtmlFile(_bookPath)
                .HasSpecifiedNumberOfMatchesForXpath("//link[contains(@href, 'Basic Book')]", 1);
        }

        [Test]
        public void Save_HasEmptyParagraphs_RetainsEmptyParagraphs()
        {
            var pattern = "<p></p><p></p><p>a</p><p></p><p>b</p>";
            var bodyContent =
                "<div class='bloom-page'><div class='bloom-translationGroup'><div class='bloom-editable'>"
                + pattern
                + "</div></div></div></body>";
            GetInitialStorageWithCustomHtml(XmlHtmlConverter.CreateHtmlString(bodyContent));
            AssertThatXmlIn.HtmlFile(_bookPath).HasSpecifiedNumberOfMatchesForXpath("//p", 5);
        }

        // Review JohnH: We no longer migrate to Themes except when creating a new book.
        // So just initializing a storage won't migrate the HTML to use Themes if the HTML doesn't
        // already have the relevant links.
        // I added tests that book starter creates a book with the right theme (depending on customStyles),
        // but we may need another on Book to verify that BBUD inserts the right stylesheet links for
        // appearance.css (in default) and basePage-legacy-5-6.css (in legacy).
        //[Test]
        //public void Save_BookHadEditStyleSheet_NowHasPreviewAndBaseAndAppearance()
        //{
        //	GetInitialStorageWithCustomHtml("<html><head><link rel='stylesheet' href='editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>");
        //	AssertThatXmlIn.HtmlFile(_bookPath).HasSpecifiedNumberOfMatchesForXpath("//link[@href = 'editMode.css']", 0);
        //	AssertThatXmlIn.HtmlFile(_bookPath).HasSpecifiedNumberOfMatchesForXpath("//link[@href = 'basePage.css']", 1);
        //	AssertThatXmlIn.HtmlFile(_bookPath).HasSpecifiedNumberOfMatchesForXpath("//link[@href = 'previewMode.css']", 1);
        //	AssertThatXmlIn.HtmlFile(_bookPath).HasSpecifiedNumberOfMatchesForXpath("//link[@href = 'appearance.css']", 1);
        //}
        [Test]
        public void Save_BookHadNarrationAudioRecordedByWholeTextBox_AddsFeatureRequirementMetadata()
        {
            // Enhance: need an example in the future to test the result if two are generated. But right now this is the only feature that generates it.
            var bodyContent =
                "<div class='bloom-page'><div class='bloom-translationGroup'><div class='bloom-editable' data-audiorecordingmode='TextBox'></div></div></div>";
            GetInitialStorageWithCustomHtml(XmlHtmlConverter.CreateHtmlString(bodyContent));
            AssertThatXmlIn
                .HtmlFile(_bookPath)
                .HasSpecifiedNumberOfMatchesForXpath("//meta[@name='FeatureRequirement']", 1);

            // Note: No need to HTML-encode the XPath. The comparison will automatically figure that out (I guess by decoding the encoding version)
            string expectedContent =
                "[{\"BloomDesktopMinVersion\":\"4.4\",\"BloomPlayerMinVersion\":\"1.0\",\"FeatureId\":\"wholeTextBoxAudio\",\"FeaturePhrase\":\"Whole Text Box Audio\"}]";
            AssertThatXmlIn
                .HtmlFile(_bookPath)
                .HasSpecifiedNumberOfMatchesForXpath($"//meta[@content='{expectedContent}']", 1);
        }

        [Test]
        public void Save_BookHadNoAudio_CleansUpFeatureRequirementMetadata()
        {
            // Enhance: need an example in the future to test the result if two are generated. But right now this is the only feature that generates it.
            GetInitialStorageWithCustomHtml(
                "<html><head><meta name='FeatureRequirement' content='[{&quot;BloomDesktopMinVersion&quot;:&quot;4.4&quot;,&quot;BloomPlayerMinVersion&quot;:&quot;1.0&quot;,&quot;FeatureId&quot;:&quot;wholeTextBoxAudio&quot;,&quot;FeaturePhrase&quot;:&quot;Whole Text Box Audio&quot;}]'></meta></head><body><div class='bloom-page'><div class='bloom-translationGroup'><div class='bloom-editable'></div></div></div></body></html>"
            );
            AssertThatXmlIn
                .HtmlFile(_bookPath)
                .HasSpecifiedNumberOfMatchesForXpath("//meta[@name='FeatureRequirement']", 0);
        }

        [Test]
        public void CleanupUnusedVideoFiles_BookHadUnusedVideo_VideosRemoved()
        {
            const string usedVideoGuid = "f57db6b0-3bbe-42be-ab09-2a67b2e6f0d7"; //The files to keep.
            const string usedVideo2Guid = "3c4557eb-e644-4b48-82e0-443fcca62a6b"; //The files to keep.
            const string unusedVideoGuid = "746b30ce-2fc7-4c84-9ef0-1036d6883cba"; //The files to drop.
            const string usedVidMp4 = usedVideoGuid + ".mp4";
            const string usedVid2Mp4 = usedVideo2Guid + ".mp4";
            const string unusedVidMp4 = unusedVideoGuid + ".mp4";
            var videoPath = Path.Combine(_folder.Path, "video"); //Path to the video files.
            Directory.CreateDirectory(videoPath);
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    @"<div class='bloom-page numberedPage customPage bloom-combinedPage A5Portrait side-right bloom-monolingual'
				data-page='' id='566c4a7a-0789-43f5-abcb-e4a16532dedd' data-page-number='1' lang=''>
				<div class='marginBox'>
					<div>
						<div class='bloom-videoContainer bloom-leadingElement bloom-selected'>
							<video controls='controls'>
								<source src='video/"
                        + usedVidMp4
                        + @"' type='video/mp4'></source>
							</video>
						</div>
					</div>
				</div>
			</div>
			<div class='bloom-page numberedPage customPage bloom-combinedPage A5Portrait side-right bloom-monolingual'
				data-page='' id='11623f8e-77c2-4718-a594-abd787a37458' data-page-number='2' lang=''>
				<div class='marginBox'>
					<div>
						<div class='bloom-videoContainer bloom-leadingElement bloom-selected'>
							<video controls='controls'>
								<source src='video/"
                        + usedVid2Mp4
                        + @"' type='video/mp4'></source>
							</video>
						</div>
					</div>
				</div>
			</div>"
                )
            );
            var usedOrigFilename = usedVideoGuid + ".orig";
            var usedVidMp4Path = MakeSampleMp4Video(Path.Combine(videoPath, usedVidMp4), true);
            var usedVid2Mp4Path = MakeSampleMp4Video(Path.Combine(videoPath, usedVid2Mp4), false);
            var uncreatedOrigFilename = usedVideo2Guid + ".orig";
            var usedVidOrigPath = Path.Combine(videoPath, usedOrigFilename);
            var uncreatedVidOrigPath = Path.Combine(videoPath, uncreatedOrigFilename);
            var unusedVidMp4Path = MakeSampleMp4Video(Path.Combine(videoPath, unusedVidMp4), true);
            var unusedVidOrigPath = unusedVideoGuid + ".orig";
            storage.CleanupUnusedVideoFiles();
            Assert.IsTrue(File.Exists(usedVidMp4Path.Path));
            Assert.IsTrue(File.Exists(usedVidOrigPath));
            Assert.IsTrue(File.Exists(usedVid2Mp4Path.Path));
            Assert.IsFalse(File.Exists(unusedVidMp4Path.Path));
            Assert.IsFalse(File.Exists(uncreatedVidOrigPath));
            Assert.IsFalse(File.Exists(unusedVidOrigPath));
        }

        // BL-17056: Windows refusing to delete an unused video (there, antivirus folder protection)
        // made selecting the book fail every time. Deleting a read-only file fails the same way,
        // with UnauthorizedAccessException.
        [Test]
        public void CleanupUnusedVideoFiles_UnusedVideoCannotBeDeleted_DoesNotThrow()
        {
            var videoPath = Path.Combine(_folder.Path, "video");
            Directory.CreateDirectory(videoPath);
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page numberedPage' id='566c4a7a-0789-43f5-abcb-e4a16532dedd'></div>"
                )
            );
            var unusedVideo = MakeSampleMp4Video(
                Path.Combine(videoPath, "5e545cb1-795a-4d50-9d49-a83bc0a2b5fc.mp4.tmp.mp4"),
                false
            );
            File.SetAttributes(unusedVideo.Path, FileAttributes.ReadOnly);
            try
            {
                Assert.That(
                    () => File.Delete(unusedVideo.Path),
                    Throws.TypeOf<UnauthorizedAccessException>(),
                    "Test setup: a read-only file should refuse deletion the way the user's file did"
                );

                Assert.DoesNotThrow(() => storage.CleanupUnusedVideoFiles());

                Assert.That(File.Exists(unusedVideo.Path), Is.True);
            }
            finally
            {
                File.SetAttributes(unusedVideo.Path, FileAttributes.Normal);
            }
        }

        [Test]
        public void CleanupUnusedAudioFiles_UnusedAudioCannotBeDeleted_DoesNotThrow()
        {
            var audioPath = Path.Combine(_folder.Path, "audio");
            Directory.CreateDirectory(audioPath);
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page numberedPage' id='566c4a7a-0789-43f5-abcb-e4a16532dedd'></div>"
                )
            );
            var unusedAudio = Path.Combine(audioPath, "i746b30ce-2fc7-4c84-9ef0-1036d6883cba.mp3");
            File.WriteAllText(unusedAudio, "not really audio");
            File.SetAttributes(unusedAudio, FileAttributes.ReadOnly);
            try
            {
                Assert.DoesNotThrow(() => storage.CleanupUnusedAudioFiles(isForPublish: false));

                Assert.That(File.Exists(unusedAudio), Is.True);
            }
            finally
            {
                File.SetAttributes(unusedAudio, FileAttributes.Normal);
            }
        }

        [TestCase(true)]
        [TestCase(false)]
        public void CleanupUnusedAudioFiles_BookHadUnusedAudio_AudiosRemoved(bool isForPublish)
        {
            const string usedAudioGuid = "i3afb14d9-6362-40bf-9dca-de1b24d793f3"; //The files to keep.
            const string unusedAudioGuid = "d3afb14d9-6362-40bf-9dca-de1b24d793f3"; //The files to drop.
            const string potentiallyUsefulAudioGuid = "textBox1";
            const string usedSpanGuid1 = "span1";
            const string usedSpanGuid2 = "span2";
            const string usedFrontMatterAudioGuid = "usedFrontMatterAudioGuid"; // This file should be kept (even though it's not referenced in the normal section) because it's referenced in the bloomDataDiv instead
            const string usedFrontMatterBackgroundAudio = "usedFrontMatterBackgroundAudio"; // This file should be kept (even though it's not referenced in the normal section) because it's referenced in the bloomDataDiv instead
            const string usedBackgroundAudio = "Fur-elise-music-box"; //Background file to keep.
            const string unusedBackgroundAudio = "Eine-kleine-Nachtmusik";

            var audioPath = Path.Combine(_folder.Path, "audio"); //Path to the audio files.
            Directory.CreateDirectory(audioPath);

            var usedBgWavFilename = usedBackgroundAudio + ".wav";
            var usedBgMp3Filename = usedBackgroundAudio + ".mp3";
            var usedBgOggFilename = usedBackgroundAudio + ".ogg";
            var usedWavFilename = usedAudioGuid + ".wav";
            var usedMp3Filename = usedAudioGuid + ".mp3";
            var unusedWavFilename = unusedAudioGuid + ".wav";
            var unusedMp3Filename = unusedAudioGuid + ".mp3";
            var potentiallyUsefulWavFilename = potentiallyUsefulAudioGuid + ".wav";
            var potentiallyUsefulMp3Filename = potentiallyUsefulAudioGuid + ".mp3";
            var usedSpan1WavFilename = usedSpanGuid1 + ".wav";
            var usedSpan1Mp3Filename = usedSpanGuid1 + ".mp3";
            var usedSpan2WavFilename = usedSpanGuid2 + ".wav";
            var usedSpan2Mp3Filename = usedSpanGuid2 + ".mp3";
            var unusedBgWavFilename = unusedBackgroundAudio + ".wav";
            var unusedBgMp3Filename = unusedBackgroundAudio + ".mp3";
            var unusedBgOggFilename = unusedBackgroundAudio + ".ogg";
            var usedFrontMatterWavFilename = usedFrontMatterAudioGuid + ".wav";
            var usedFrontMatterMp3Filename = usedFrontMatterAudioGuid + ".mp3";
            var usedFrontMatterBgWavFilename = usedFrontMatterBackgroundAudio + ".wav";
            var usedFrontMatterBgMp3Filename = usedFrontMatterBackgroundAudio + ".mp3";

            var bodyContent =
                $"<div id='bloomDataDiv'><div data-backgroundaudio='{usedFrontMatterBgWavFilename}'</div>"
                + $"<div data-book='bookTitle' lang='en'><p><span id='{usedFrontMatterAudioGuid}' class='audio-sentence'>Title</span></p></div></div>"
                + "<div class='bloom-page numberedPage customPage bloom-combinedPage "
                + "A5Portrait side-right bloom-monolingual' data-page='' "
                + "id='ab5bf932-b9ea-432c-84e6-f37d58d2f632' data-pagelineage="
                + "'adcd48df-e9ab-4a07-afd4-6a24d0398383' data-page-number='1' "
                + $"lang='' data-backgroundaudio='{usedBgWavFilename}'>"
                + "<div class='marginBox'>"
                + $"<p><span data-duration='2.300227' id='{usedAudioGuid}' "
                + "class='audio-sentence' recordingmd5='undefined'>Who are you?</span></p>"
                + "</div>"
                + $"<div class='bloom-editable' data-audiorecordingmode='TextBox' id='{potentiallyUsefulAudioGuid}'>"
                + "<p>"
                + $"<span id='{usedSpanGuid1}' class='audio-sentence'>Sentence 1</span>"
                + $"<span id='{usedSpanGuid2}' class='audio-sentence'>Sentence 2</span>"
                + "</p>"
                + "</div>"
                + "</div>"
                + "<div class='bloom-page numberedPage customPage bloom-combinedPage "
                + "A5Portrait side-right bloom-monolingual' data-page-number='2' "
                + $"lang='' data-backgroundaudio='{usedBgMp3Filename}'>"
                + "<div class='marginBox'>"
                + "<p>I am me.</p>"
                + "</div></div>"
                + "<div class='bloom-page numberedPage customPage bloom-combinedPage "
                + "A5Portrait side-right bloom-monolingual' data-page-number='2' "
                + $"lang='' data-backgroundaudio='{usedBgOggFilename}'>"
                + "<div class='marginBox'>"
                + "<p>I am me.</p>"
                + "</div></div>";
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(bodyContent)
            );

            // Note: These must be executed after GetInitialStorage
            var usedBGWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedBgWavFilename),
                true,
                true
            ).Path;
            var usedBGMp3Path = Path.Combine(audioPath, usedBgMp3Filename);
            var usedBGOggPath = Path.Combine(audioPath, usedBgOggFilename);

            var unusedBGWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, unusedBgWavFilename),
                true,
                true
            ).Path;
            var unusedBGMp3Path = Path.Combine(audioPath, unusedBgMp3Filename);
            var unusedBGOggPath = Path.Combine(audioPath, unusedBgOggFilename);

            var usedWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedWavFilename),
                true,
                true
            ).Path;
            var usedMp3Path = Path.Combine(audioPath, usedMp3Filename);
            var unusedWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, unusedWavFilename),
                true,
                true
            ).Path;
            var unusedMp3Path = Path.Combine(audioPath, unusedMp3Filename);

            var potentiallyUsefulWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, potentiallyUsefulWavFilename),
                true,
                false
            ).Path;
            var potentiallyUsefulMp3Path = Path.Combine(audioPath, potentiallyUsefulMp3Filename);
            var usedSpan1WavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedSpan1WavFilename),
                true,
                false
            ).Path;
            var usedSpan1Mp3Path = Path.Combine(audioPath, usedSpan1Mp3Filename);
            var usedSpan2WavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedSpan2WavFilename),
                true,
                false
            ).Path;
            var usedSpan2Mp3Path = Path.Combine(audioPath, usedSpan2Mp3Filename);

            var usedFrontMatterWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedFrontMatterWavFilename),
                true
            ).Path;
            var usedFrontMatterMp3Path = Path.Combine(audioPath, usedFrontMatterMp3Filename);
            var usedFrontMatterBGWavPath = MakeSampleWavAudio(
                Path.Combine(audioPath, usedFrontMatterBgWavFilename),
                true
            ).Path;
            var unusedFrontMatterBGMp3Path = Path.Combine(audioPath, usedFrontMatterBgMp3Filename); // Note: For Background music, we only need to keep around the one directly referenced. Other extensions should be removed.

            // Verify setup
            Assert.IsTrue(File.Exists(usedWavPath), "Pre: Audio Sentence WAV");
            Assert.IsTrue(File.Exists(usedMp3Path), "Pre: Audio Sentence MP3");
            Assert.IsTrue(File.Exists(unusedWavPath), "Pre: Unused Audio Sentence WAV");
            Assert.IsTrue(File.Exists(unusedMp3Path), "Pre: Unused Audio Sentence MP3");
            Assert.IsTrue(
                File.Exists(potentiallyUsefulWavPath),
                "Pre: Potentially Useful Audio (Text Box) WAV"
            );
            Assert.IsTrue(
                File.Exists(potentiallyUsefulMp3Path),
                "Pre: Potentially Useful Audio (Text Box) MP3"
            );
            Assert.IsTrue(File.Exists(usedSpan1WavPath), "Pre: Used Audio Sentence Span 1 WAV");
            Assert.IsTrue(File.Exists(usedSpan1Mp3Path), "Pre: Used Audio Sentence Span 1 MP3");
            Assert.IsTrue(File.Exists(usedSpan2WavPath), "Pre: Used Audio Sentence Span 2 WAV");
            Assert.IsTrue(File.Exists(usedSpan2Mp3Path), "Pre: Used Audio Sentence Span 2 MP3");
            Assert.IsTrue(File.Exists(usedBGWavPath), "Pre: Background Music WAV");
            Assert.IsTrue(File.Exists(usedBGMp3Path), "Pre: Background Music MP3");
            Assert.IsTrue(File.Exists(usedBGOggPath), "Pre: Background Music Ogg");
            Assert.IsTrue(File.Exists(unusedBGWavPath), "Pre: Unused Background Music WAV");
            Assert.IsTrue(File.Exists(unusedBGMp3Path), "Pre: Unused Background Music MP3");
            Assert.IsTrue(File.Exists(unusedBGOggPath), "Pre: Unused Background Music Ogg");
            Assert.IsTrue(
                File.Exists(usedFrontMatterWavPath),
                "Pre: Front Matter Audio Sentence WAV"
            );
            Assert.IsTrue(
                File.Exists(usedFrontMatterMp3Path),
                "Pre: Front Matter Audio Sentence MP3"
            );
            Assert.IsTrue(
                File.Exists(usedFrontMatterBGWavPath),
                "Pre: Front Matter Background Music WAV"
            );
            Assert.IsTrue(
                File.Exists(unusedFrontMatterBGMp3Path),
                "Pre: Front Matter Background Music MP3"
            );

            // SUT
            storage.CleanupUnusedAudioFiles(isForPublish);

            Assert.IsTrue(File.Exists(usedWavPath), "Audio Sentence WAV");
            Assert.IsTrue(File.Exists(usedMp3Path), "Audio Sentence MP3");
            Assert.IsFalse(File.Exists(unusedWavPath), "Unused Audio Sentence WAV");
            Assert.IsFalse(File.Exists(unusedMp3Path), "Unused Audio Sentence MP3");

            bool isPotentiallyUsefulFileExpectedToExist = !isForPublish;
            Assert.AreEqual(
                isPotentiallyUsefulFileExpectedToExist,
                File.Exists(potentiallyUsefulWavPath),
                "Potentially Useful Audio (Text Box) WAV"
            );
            Assert.AreEqual(
                isPotentiallyUsefulFileExpectedToExist,
                File.Exists(potentiallyUsefulMp3Path),
                "Potentially Useful Audio (Text Box) MP3"
            );
            Assert.IsTrue(File.Exists(usedSpan1WavPath), "Used Audio Sentence Span 1 WAV");
            Assert.IsTrue(File.Exists(usedSpan2Mp3Path), "Used Audio Sentence Span 2 MP3");
            Assert.IsTrue(File.Exists(usedSpan2WavPath), "Used Audio Sentence Span 2 WAV");
            Assert.IsTrue(File.Exists(usedSpan1Mp3Path), "Used Audio Sentence Span 1 MP3");

            Assert.IsTrue(File.Exists(usedBGWavPath), "Background Music WAV");
            Assert.IsTrue(File.Exists(usedBGMp3Path), "Background Music MP3");
            Assert.IsFalse(File.Exists(unusedBGWavPath), "Unused Background Music WAV");
            Assert.IsFalse(File.Exists(unusedBGMp3Path), "Unused Background Music MP3");
            Assert.IsTrue(File.Exists(usedFrontMatterWavPath), "Front Matter Audio Sentence WAV");
            Assert.IsTrue(File.Exists(usedFrontMatterMp3Path), "Front Matter Audio Sentence MP3");
            Assert.IsTrue(
                File.Exists(usedFrontMatterBGWavPath),
                "Front Matter Background Music WAV"
            );
            Assert.IsFalse(
                File.Exists(unusedFrontMatterBGMp3Path),
                "Front Matter Background Music MP3"
            );
            Assert.IsTrue(File.Exists(usedBGOggPath), "Background Music Ogg");
            Assert.IsFalse(File.Exists(unusedBGOggPath), "Unused Background Music Ogg");
        }

        [Test]
        // Regression test that verifies that the function does not mistakenly preserve the contents of a data div rather than the value of a data div's data-backgroundaudio attribute.
        public void CleanupUnusedAudioFiles_BloomDataDivWithMalformedFrontMatterHTML_AudiosRemoved()
        {
            // Test setup //

            var audioPath = Path.Combine(_folder.Path, "audio"); //Path to the audio files.
            Directory.CreateDirectory(audioPath);

            // This HTML is messed up and contains data-backgroundaudio as the inner text instead of as an attribute
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div id='bloomDataDiv'><div>data-backgroundaudio</div><div>audio-sentence</div><span>audio-sentence</span></div><div class='bloom-page numberedPage customPage bloom-combinedPage "
                        + "A5Portrait side-right bloom-monolingual' data-page='' "
                        + "id='ab5bf932-b9ea-432c-84e6-f37d58d2f632' data-pagelineage="
                        + "'adcd48df-e9ab-4a07-afd4-6a24d0398383' data-page-number='1' "
                        + "lang=''><div class='marginBox'>"
                        + "<p>Who are you?</p>"
                        + "</div></div>"
                )
            );

            string[] unneededFilenames = { "audio-sentence", "data-backgroundaudio" };
            var expectedPathsToBeRemoved = new List<string>();

            foreach (var filename in unneededFilenames)
            {
                string wavFilename = $"{filename}.wav";
                var wavPath = MakeSampleWavAudio(Path.Combine(audioPath, wavFilename), true).Path;
                expectedPathsToBeRemoved.Add(wavPath);

                string mp3Filename = $"{filename}.mp3";
                var mp3Path = Path.Combine(audioPath, mp3Filename);
                expectedPathsToBeRemoved.Add(mp3Path);
            }

            // Test exercise //
            storage.CleanupUnusedAudioFiles(isForPublish: true);

            // Test verification //
            // The files should no longer exist because they are not correctly referenced in the bloomDataDiv
            foreach (var unneededPath in expectedPathsToBeRemoved)
            {
                Assert.IsFalse(File.Exists(unneededPath), $"File path: {unneededPath}");
            }
        }

        [TestCase(true)]
        [TestCase(false)]
        public void CleanupUnusedAudioFiles_TimingFile_DeleteOrPreservedAppropriately(
            bool isForPublish
        )
        {
            // Test setup //
            var audioPath = Path.Combine(_folder.Path, "audio"); //Path to the audio files.
            Directory.CreateDirectory(audioPath);

            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page><div class='bloom-editable' id='textBox1'>"
                        + "<p><span class='audio-sentence' id='span1'>Sentence 1</span></p>"
                        + "</div></div>"
                )
            );

            string timingsFilepath = Path.Combine(audioPath, "span1_timings.tsv");
            TempFile.WithFilename(timingsFilepath);

            // Test exercise //
            storage.CleanupUnusedAudioFiles(isForPublish);

            // Test verification //
            Assert.AreEqual(!isForPublish, File.Exists(timingsFilepath));
        }

        private (string indexPath, string cssPath) makeDummyActivity(
            string activityRootPath,
            string activityName
        )
        {
            var myActivityPath = Path.Combine(activityRootPath, activityName);
            var indexPath = Path.Combine(myActivityPath, "index.htm");
            Directory.CreateDirectory(myActivityPath);
            File.WriteAllText(indexPath, @"nonsense for testing");
            var cssPath = Path.Combine(myActivityPath, "rubbish.css");
            File.WriteAllText(cssPath, "rubbish css");

            return (indexPath, cssPath);
        }

        [Test]
        public void CleanupUnusedActivities_BookHadUsedAndUnusedActivities_OnlyUnusedOnesRemoved()
        {
            var activityPath = BookStorage.GetActivityFolderPath(_folder.Path);
            Directory.CreateDirectory(activityPath);

            var ball = makeDummyActivity(activityPath, "ball #1"); // includes a space and punc to test URL decoding.
            var unused = makeDummyActivity(activityPath, "unused");

            // Verify setup
            Assert.IsTrue(File.Exists(ball.indexPath));
            Assert.IsTrue(File.Exists(ball.cssPath));
            Assert.IsTrue(File.Exists(unused.indexPath));
            Assert.IsTrue(File.Exists(unused.cssPath));

            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    $"<div class='bloom-page'><div class='bloom-widgetContainer'>"
                        + "    <iframe src='activities/ball%20%231/index.htm'/>"
                        + $"</div></div>"
                )
            );

            // I make this call here as a reminder that it's the function the test is about,
            // and so the test will survive if we should happen to remove the call to it
            // during GetInitialStorageWithCustomHtml(). But actually the redundant files
            // have already been removed.
            storage.CleanupUnusedActivities();

            Assert.IsTrue(File.Exists(ball.indexPath), "ballIndex should be preserved");
            Assert.IsTrue(File.Exists(ball.cssPath), "ball CSS should be preserved");
            Assert.IsFalse(
                File.Exists(unused.indexPath),
                "unused index file should've been removed"
            );
            Assert.IsFalse(File.Exists(unused.cssPath), "unused CSS file  should've been removed");
        }

        // BL-17056: an antivirus that refuses to let Bloom delete an unused activity must not stop
        // the book from being selected. Denying delete permission refuses it the same way, with
        // UnauthorizedAccessException.
        [Test]
        public void CleanupUnusedActivities_UnusedActivityCannotBeDeleted_DoesNotThrow()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString("<div class='bloom-page'></div>")
            );
            var activityPath = BookStorage.GetActivityFolderPath(_folder.Path);
            Directory.CreateDirectory(activityPath);
            var unused = makeDummyActivity(activityPath, "unused");
            var unusedFolder = Path.GetDirectoryName(unused.indexPath);
            var me = System.Security.Principal.WindowsIdentity.GetCurrent().User;
            var denyDeleteFile = new System.Security.AccessControl.FileSystemAccessRule(
                me,
                System.Security.AccessControl.FileSystemRights.Delete,
                System.Security.AccessControl.AccessControlType.Deny
            );
            var denyDeleteChildren = new System.Security.AccessControl.FileSystemAccessRule(
                me,
                System.Security.AccessControl.FileSystemRights.DeleteSubdirectoriesAndFiles,
                System.Security.AccessControl.AccessControlType.Deny
            );
            var file = new FileInfo(unused.indexPath);
            var fileSecurity = file.GetAccessControl();
            fileSecurity.AddAccessRule(denyDeleteFile);
            file.SetAccessControl(fileSecurity);
            var folder = new DirectoryInfo(unusedFolder);
            var folderSecurity = folder.GetAccessControl();
            folderSecurity.AddAccessRule(denyDeleteChildren);
            folder.SetAccessControl(folderSecurity);
            try
            {
                Assert.That(
                    () => File.Delete(unused.indexPath),
                    Throws.TypeOf<UnauthorizedAccessException>(),
                    "Test setup: the file should refuse deletion"
                );

                Assert.DoesNotThrow(() => storage.CleanupUnusedActivities());

                Assert.That(File.Exists(unused.indexPath), Is.True);
            }
            finally
            {
                folderSecurity.RemoveAccessRule(denyDeleteChildren);
                folder.SetAccessControl(folderSecurity);
                fileSecurity.RemoveAccessRule(denyDeleteFile);
                file.SetAccessControl(fileSecurity);
            }
        }

        [Test]
        public void CleanupUnusedImageFiles_BookHadUnusedImages_ImagesRemoved()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'>"
                        + "<div style='background-image:url(\"keepme.png\")'></div>"
                        + "<img src='keepme2.png'></img>"
                        + "</div></div>"
                )
            );
            var keepName =
                Environment.OSVersion.Platform == PlatformID.Win32NT ? "KeEpMe.pNg" : "keepme.png";
            var keepNameImg =
                Environment.OSVersion.Platform == PlatformID.Win32NT
                    ? "KeEpMe2.pNg"
                    : "keepme2.png";
            var keepTempDiv = MakeSamplePngImage(Path.Combine(_folder.Path, keepName));
            var keepTempImg = MakeSamplePngImage(Path.Combine(_folder.Path, keepNameImg));
            var dropmeTemp = MakeSamplePngImage(Path.Combine(_folder.Path, "dropme.png"));
            storage.CleanupUnusedImageFiles();
            Assert.IsTrue(File.Exists(keepTempDiv.Path));
            Assert.IsTrue(File.Exists(keepTempImg.Path));
            Assert.IsFalse(File.Exists(dropmeTemp.Path));
        }

        [Test]
        public void CleanupUnusedImageFiles_ImageHasQuery_ImagesNotRemoved()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'>"
                        + "<img src='keepme.png?1234'></img>"
                        + "</div></div>"
                )
            );
            var keepTemp = MakeSamplePngImage(Path.Combine(_folder.Path, "keepme.png"));
            storage.CleanupUnusedImageFiles();
            Assert.IsTrue(File.Exists(keepTemp.Path));
        }

        [Test]
        public void CleanupUnusedImageFiles_ImageOnlyReferencedInDataDiv_ImageNotRemoved()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div id ='bloomDataDiv'><div data-book='coverImage'>keepme.png</div>"
                        + "<div data-book='coverImage'> keepme.jpg </div></div>"
                        + "<div class='bloom-page'><div class='marginBox'>"
                        + "</div></div>"
                )
            );
            var keepTemp = MakeSamplePngImage(Path.Combine(_folder.Path, "keepme.png"));
            var keepTempJPG = MakeSamplePngImage(Path.Combine(_folder.Path, "keepme.jpg"));
            storage.CleanupUnusedImageFiles();
            Assert.IsTrue(File.Exists(keepTemp.Path));
            Assert.IsTrue(File.Exists(keepTempJPG.Path));
        }

        [Test]
        public void CleanupUnusedImageFiles_ThumbnailsNotRemoved()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'></div></div>"
                )
            );
            var p1 = MakeSamplePngImage(Path.Combine(_folder.Path, "thumbnail.png"));
            var p2 = MakeSamplePngImage(Path.Combine(_folder.Path, "thumbnail88.png"));
            var dropmeTemp = MakeSamplePngImage(Path.Combine(_folder.Path, "dropme.png"));
            storage.CleanupUnusedImageFiles();
            Assert.IsTrue(File.Exists(p1.Path));
            Assert.IsTrue(File.Exists(p2.Path));
            Assert.IsFalse(File.Exists(dropmeTemp.Path));
        }

        [Test]
        public void CleanupUnusedImageFiles_PlaceholderFilesRemoved()
        {
            // BL-15441
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'></div></div>"
                )
            );
            var placeholder = MakeSamplePngImage(Path.Combine(_folder.Path, "placeholder.png"));
            storage.CleanupUnusedImageFiles();
            Assert.IsFalse(File.Exists(placeholder.Path));
        }

        [Test]
        public void CleanupUnusedImageFiles_UnusedImageIsLocked_NotException()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'></div></div>"
                )
            );
            var dropmeTemp = MakeSamplePngImage(Path.Combine(_folder.Path, "dropme.png"));
            //make it undelete-able
            using (Image.FromFile(dropmeTemp.Path))
            {
                storage.CleanupUnusedImageFiles();
            }
        }

        [Test]
        public void ValidateBook_ReportsInvalidHtml()
        {
            // BL-6273 Hand-edited Html could pass ValidateBook, which led to improper handling of the resulting error.
            // (ValidateBook is where we determine whether to try and use the .bak file instead, or not.)
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page' id='someId'><div class='marginBox'><div class='bloom-translationGroup'>"
                        + "<div class='bloom-editable'>"
                        + "</div></div>"
                        + // not enough closing tags due to "hand-editing"
                        "<div class='bloom-page' id='someOtherId'><div class='marginBox'><div class='bloom-translationGroup'>"
                        + "</div></div></div>"
                ),
                false
            );
            var result = storage.ValidateBook(storage.PathToExistingHtml);
            Assert.IsTrue(
                result.StartsWith(
                    "Bloom-page element not found at root level: someOtherId",
                    StringComparison.Ordinal
                ),
                "Bad Html should fail ValidateBook()."
            );
            Assert.IsTrue(storage.ErrorAllowsReporting, "ErrorAllowsReporting");
        }

        [Test]
        public void ValidateBook_ReportsNewerVersionRequiredSingle()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html>
	<head>
		<meta name=""FeatureRequirement"" content=""[{&quot;BloomDesktopMinVersion&quot;:&quot;999999999.8&quot;,&quot;BloomPlayerMinVersion&quot;:&quot;1.0&quot;,&quot;FeatureId&quot;:&quot;wholeTextBoxAudio&quot;,&quot;FeaturePhrase&quot;:&quot;Breaking Feature 1&quot;}]""></meta>
	</head>
	<body>
		<div class='bloom-page' id='someOtherId'><div class='marginBox'><div class='bloom-translationGroup'>
		</div></div></div>
	</body>
</html>"
            );

            storage.GetHtmlMessageIfFeatureIncompatibility();
            Assert.That(
                storage.ErrorMessagesHtml.Contains("or greater because it uses the feature"),
                Is.True,
                "ErrorMessagesHtml"
            );
            Assert.That(storage.ErrorAllowsReporting, Is.False, "ErrorAllowsReporting");
        }

        [Test]
        public void ValidateBook_ReportsNewerVersionRequiredMultiple()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html>
	<head>
		<meta name=""FeatureRequirement"" content=""[{&quot;BloomDesktopMinVersion&quot;:&quot;999999999.8&quot;,&quot;BloomPlayerMinVersion&quot;:&quot;1.0&quot;,&quot;FeatureId&quot;:&quot;wholeTextBoxAudio&quot;,&quot;FeaturePhrase&quot;:&quot;Breaking Feature 1&quot;},{&quot;BloomDesktopMinVersion&quot;:&quot;999999999.10&quot;,&quot;BloomPlayerMinVersion&quot;:&quot;1.0&quot;,&quot;FeatureId&quot;:&quot;customSpanAudio&quot;,&quot;FeaturePhrase&quot;:&quot;Breaking Feature 2&quot;}]""></meta>
	</head>
	<body>
		<div class='bloom-page' id='someOtherId'><div class='marginBox'><div class='bloom-translationGroup'>
		</div></div></div>
	</body>
</html>"
            );

            storage.GetHtmlMessageIfFeatureIncompatibility();
            Assert.That(
                storage.ErrorMessagesHtml.Contains(
                    "or greater because it uses the following features"
                ),
                Is.True,
                "ErrorMessagesHtml"
            );
            Assert.That(storage.ErrorAllowsReporting, Is.False, "ErrorAllowsReporting");
            Assert.That(
                storage.ErrorMessagesHtml.IndexOf("Breaking Feature 1", StringComparison.Ordinal),
                Is.GreaterThan(
                    storage.ErrorMessagesHtml.IndexOf(
                        "Breaking Feature 2",
                        StringComparison.Ordinal
                    )
                ),
                "sort order wrong"
            );
        }

        [Test]
        public void Save_BookHasMissingImages_NoCrash()
        {
            var storage = GetInitialStorageWithCustomHtml(
                XmlHtmlConverter.CreateHtmlString(
                    "<div class='bloom-page'><div class='marginBox'><img src='keepme.png'></img></div></div>"
                )
            );
            storage.Save();
        }

        private TempFile MakeSamplePngImage(string name)
        {
            var temp = TempFile.WithFilename(name);
            var x = new Bitmap(10, 10);
            x.Save(temp.Path, ImageFormat.Png);
            x.Dispose();
            return temp;
        }

        internal static void MakeSampleFiles(
            string folderPath,
            string filenameWithoutExtension,
            params string[] extensions
        )
        {
            Directory.CreateDirectory(folderPath);

            foreach (string extension in extensions)
            {
                string filename;
                if (extension.StartsWith(".", StringComparison.Ordinal))
                    filename = $"{filenameWithoutExtension}{extension}";
                else
                    filename = $"{filenameWithoutExtension}.{extension}";

                TempFile.WithFilename(Path.Combine(folderPath, filename));
            }
        }

        internal static void MakeSampleAudioFiles(
            string bookfolderPath,
            string filenameWithoutExtension,
            params string[] extensions
        )
        {
            var audioPath = Path.Combine(bookfolderPath, "audio");
            MakeSampleFiles(audioPath, filenameWithoutExtension, extensions);
        }

        internal static void MakeSampleVideoFiles(
            string bookfolderPath,
            string mp4Filename,
            bool makeOrigAlso = false
        )
        {
            Assert.That(
                Path.GetExtension(mp4Filename),
                Is.EqualTo(".mp4"),
                "Extension of video file should be '.mp4'"
            );
            var videoPath = Path.Combine(bookfolderPath, "video", mp4Filename);
            MakeSampleMp4Video(videoPath, makeOrigAlso);
        }

        private TempFile MakeSampleWavAudio(
            string name,
            bool makeMp3Also = false,
            bool makeOggAlso = false
        )
        {
            var temp = TempFile.WithFilename(name);
            var ext = Path.GetExtension(name);
            if (makeMp3Also && (ext == ".wav"))
            {
                TempFile.WithFilename(Path.ChangeExtension(name, ".mp3"));
            }
            if (makeOggAlso)
                TempFile.WithFilename(Path.ChangeExtension(name, ".ogg"));
            return temp;
        }

        private static TempFile MakeSampleMp4Video(string name, bool makeOrigAlso = false)
        {
            var temp = TempFile.WithFilename(name);
            var ext = Path.GetExtension(name);
            if (makeOrigAlso && ext == ".mp4")
            {
                TempFile.WithFilename(Path.ChangeExtension(name, ".orig"));
            }
            return temp;
        }

        [Test]
        [Platform(
            Exclude = "Linux",
            Reason = "UNC paths for network drives are only used on Windows"
        )]
        public void Save_PathIsUNCRatherThanDriveLetter()
        {
            var storage = GetInitialStorageUsingUNCPath();
            storage.Save();
        }

        private BookStorage GetInitialStorageUsingUNCPath()
        {
            var testFolder = new TemporaryFolder(_fixtureFolder.Path);
            var bookPath = testFolder.Combine("theBook.htm");
            File.WriteAllText(
                bookPath,
                "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
            );
            var collectionSettings = new CollectionSettings(
                Path.Combine(testFolder.Path, "test.bloomCollection")
            );
            var folderPath = ConvertToNetworkPath(testFolder.Path);
            Debug.WriteLine(Path.GetPathRoot(folderPath));
            var storage = new BookStorage(
                folderPath,
                _fileLocator,
                new BookRenamedEvent(),
                collectionSettings
            );
            return storage;
        }

        private string ConvertToNetworkPath(string drivePath)
        {
            string driveLetter = Directory.GetDirectoryRoot(drivePath);
            return drivePath.Replace(
                driveLetter,
                "//localhost/" + driveLetter.Replace(":\\", "") + "$/"
            );
        }

        private const string kBookWithDataDivAndPage =
            "<html><head></head><body><div id='bloomDataDiv'><div data-book='bookTitle' lang='en'>Cats</div></div>"
            + "<div class='bloom-page' id='page-1'><div class='marginBox'><p>Hello</p></div></div></body></html>";

        [Test]
        public void UnwrittenBookChanges_BookJustSaved_FindsNothing()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithDataDivAndPage);

            Assert.That(UnwrittenBookChanges.Find(storage), Is.Empty);
        }

        [Test]
        public void UnwrittenBookChanges_DataDivChangedInMemory_ReportsItUntilSaved()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithDataDivAndPage);
            var title = storage.Dom.SelectSingleNode("//div[@data-book='bookTitle']");
            Assert.That(title.InnerText, Is.EqualTo("Cats")); // sanity: the element we change

            title.InnerText = "Dogs";

            var found = UnwrittenBookChanges.Find(storage);
            Assert.That(found.Count, Is.EqualTo(1), string.Join("\n", found));
            Assert.That(found[0], Does.StartWith("data div div data-book='bookTitle'"));

            storage.Save();
            Assert.That(UnwrittenBookChanges.Find(storage), Is.Empty);
        }

        [Test]
        public void UnwrittenBookChanges_PageChangedInMemory_NamesThePage()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithDataDivAndPage);

            storage.Dom.SelectSingleNode("//div[@id='page-1']//p").InnerText = "Goodbye";

            var found = UnwrittenBookChanges.Find(storage);
            Assert.That(found.Count, Is.EqualTo(1), string.Join("\n", found));
            Assert.That(found[0], Does.StartWith("page page-1 differs"));
        }

        [Test]
        public void UnwrittenBookChanges_BodyAttributeChangedInMemory_ReportsItUntilSaved()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithDataDivAndPage);
            Assert.That(storage.Dom.Body.GetAttribute("data-decodablestage"), Is.Empty); // sanity

            storage.Dom.Body.SetAttribute("data-decodablestage", "3");

            var found = UnwrittenBookChanges.Find(storage);
            Assert.That(found.Count, Is.EqualTo(1), string.Join("\n", found));
            Assert.That(found[0], Does.StartWith("body attributes differ"));

            storage.Save();
            Assert.That(UnwrittenBookChanges.Find(storage), Is.Empty);
        }

        private const string kBookWithTwoDataDivEntriesAndTwoPages =
            "<html><head></head><body><div id='bloomDataDiv'><div data-book='bookTitle' lang='en'>Cats</div>"
            + "<div data-book='topic' lang='en'>Animals</div></div>"
            + "<div class='bloom-page' id='page-1'><div class='marginBox'><p>One</p></div></div>"
            + "<div class='bloom-page' id='page-2'><div class='marginBox'><p>Two</p></div></div></body></html>";

        private static string FirstDataDivEntry(BookStorage storage)
        {
            return storage
                .Dom.SelectSingleNode("//div[@id='bloomDataDiv']")
                .ChildNodes.OfType<SafeXmlElement>()
                .First()
                .GetAttribute("data-book");
        }

        [Test]
        public void UnwrittenBookChanges_DataDivEntriesReorderedInMemory_FindsNothing()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithTwoDataDivEntriesAndTwoPages);
            Assert.That(FirstDataDivEntry(storage), Is.EqualTo("bookTitle")); // sanity
            var title = storage.Dom.SelectSingleNode("//div[@data-book='bookTitle']");

            title.ParentNode.AppendChild(title);

            Assert.That(FirstDataDivEntry(storage), Is.EqualTo("topic")); // sanity: it moved
            Assert.That(UnwrittenBookChanges.Find(storage), Is.Empty);
        }

        [Test]
        public void UnwrittenBookChanges_PagesReorderedInMemory_ReportsTheOrder()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithTwoDataDivEntriesAndTwoPages);
            var page1 = storage.Dom.SelectSingleNode("//div[@id='page-1']");

            page1.ParentNode.AppendChild(page1);

            var found = UnwrittenBookChanges.Find(storage);
            Assert.That(found.Count, Is.EqualTo(1), string.Join("\n", found));
            Assert.That(found[0], Does.StartWith("the parts of the book are in a different order"));
            Assert.That(found[0], Does.Contain("page page-2"));
        }

        [Test]
        public void UnwrittenBookChanges_MetaDataChangedInMemory_ReportsItUntilSaved()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithDataDivAndPage);
            Assert.That(storage.BookInfo.MetaData.Summary, Is.Not.EqualTo("A new summary"));

            storage.BookInfo.MetaData.Summary = "A new summary";

            var found = UnwrittenBookChanges.Find(storage);
            Assert.That(found.Count, Is.EqualTo(1), string.Join("\n", found));
            Assert.That(found[0], Does.StartWith("meta.json differs at 'summary'"));

            storage.BookInfo.Save();
            Assert.That(UnwrittenBookChanges.Find(storage), Is.Empty);
        }

        // Beta and release builds skip the check, so if it changed anything they would behave
        // differently from the developer and alpha builds that test them (see
        // EditingModel.ReportUnwrittenBookChanges). So, with differences for it to find, the book in
        // memory and every file in its folder must be exactly as they were before it looked.
        [Test]
        public void UnwrittenBookChanges_Find_ChangesNothingInMemoryOrOnDisk()
        {
            var storage = GetInitialStorageWithCustomHtml(kBookWithTwoDataDivEntriesAndTwoPages);
            storage.Dom.SelectSingleNode("//div[@id='page-1']//p").InnerText = "Changed";
            storage.Dom.Body.SetAttribute("data-decodablestage", "3");
            storage.BookInfo.MetaData.Summary = "A new summary";
            var info = storage.BookInfo;
            Func<string> inMemory = () =>
                string.Join(
                    "\n---\n",
                    storage.Dom.RawDom.OuterXml,
                    info.MetaData.Json,
                    info.PublishSettings.Json,
                    info.AppearanceSettings.Json
                );
            Func<string> onDisk = () =>
                string.Join(
                    "\n",
                    Directory
                        .GetFiles(storage.FolderPath, "*", SearchOption.AllDirectories)
                        .OrderBy(f => f, StringComparer.Ordinal)
                        .Select(f =>
                            $"{f} {File.GetLastWriteTimeUtc(f).Ticks} {Convert.ToBase64String(File.ReadAllBytes(f))}"
                        )
                );
            var memoryBefore = inMemory();
            var diskBefore = onDisk();

            var found = UnwrittenBookChanges.Find(storage);

            Assert.That(found.Count, Is.EqualTo(3), string.Join("\n", found)); // sanity: it compared
            Assert.That(inMemory(), Is.EqualTo(memoryBefore));
            Assert.That(onDisk(), Is.EqualTo(diskBefore));
        }

        private BookStorage GetInitialStorageWithCustomHtml(
            string html,
            bool doSave = true,
            bool isInEditableCollection = false
        )
        {
            RobustFile.WriteAllText(_bookPath, html);
            var projectFolder = new TemporaryFolder("BookStorageTests_ProjectCollection");
            _thingsToDispose.Add(projectFolder);
            var collectionSettings = new CollectionSettings(
                Path.Combine(projectFolder.Path, "test.bloomCollection")
            );
            var storage = new BookStorage(
                _folder.Path,
                _fileLocator,
                new BookRenamedEvent(),
                collectionSettings,
                isInEditableCollection: isInEditableCollection
            );
            if (doSave)
                storage.Save();
            return storage;
        }

        private BookStorage GetInitialStorage()
        {
            return GetInitialStorageWithCustomHtml(
                "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
            );
        }

        private BookStorage GetInitialStorageWithCustomHead(string head)
        {
            File.WriteAllText(_bookPath, "<html><head>" + head + " </head></body></html>");
            var storage = new BookStorage(
                _folder.Path,
                _fileLocator,
                new BookRenamedEvent(),
                new CollectionSettings()
            );
            storage.Save();
            return storage;
        }

        private BookStorage GetInitialStorageWithDifferentFileName(string bookName)
        {
            var bookPath = _folder.Combine(bookName + ".htm");
            File.WriteAllText(
                bookPath,
                "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
            );
            var projectFolder = new TemporaryFolder("BookStorageTests_ProjectCollection");
            _thingsToDispose.Add(projectFolder);
            var collectionSettings = new CollectionSettings(
                Path.Combine(projectFolder.Path, "test.bloomCollection")
            );
            var storage = new BookStorage(
                _folder.Path,
                _fileLocator,
                new BookRenamedEvent(),
                collectionSettings
            );
            storage.Save();
            return storage;
        }

        [Test]
        public void SetBookName_EasyCase_ChangesFolderAndFileName()
        {
            var storage = GetInitialStorage();
            using (var newFolder = new TemporaryFolder(_fixtureFolder, "newName"))
            {
                Directory.Delete(newFolder.Path);
                ChangeNameAndCheck(newFolder, storage);
            }
        }

        /// <summary>
        /// Renaming is done by several operations that run on a background thread (the .bloomSource
        /// import, for one), and BookRenamedEvent is raised inline, so its subscribers run on that
        /// thread. This checks that the rename-and-notify chain works from there: the folder and
        /// the HTML file are renamed, and the subscriber is called exactly once, on that worker
        /// thread. It does not cover what actually broke in BL-16749 - EditingView's subscriber
        /// touching the WebView2 - because that needs a window and a real browser control, so it
        /// only misbehaves in the running app.
        /// </summary>
        [Test]
        public void SetBookName_CalledOnBackgroundThread_RenamesAndNotifiesSubscriber()
        {
            RobustFile.WriteAllText(
                _bookPath,
                "<html><head></head><body><div class='bloom-page'></div></body></html>"
            );
            // The book folder has to be inside the collection folder, or RaiseBookRenamedEvent
            // deliberately says nothing (it doesn't want to report renames of temporary copies).
            var collectionSettings = new CollectionSettings(
                Path.Combine(_fixtureFolder.Path, "test.bloomCollection")
            );
            var renamedEvent = new BookRenamedEvent();
            var notifications = new List<KeyValuePair<string, string>>();
            var threadOfNotification = -1;
            renamedEvent.Subscribe(pair =>
            {
                notifications.Add(pair);
                threadOfNotification = Thread.CurrentThread.ManagedThreadId;
            });
            var storage = new BookStorage(
                _folder.Path,
                _fileLocator,
                renamedEvent,
                collectionSettings
            );
            storage.Save();
            var newName = "renamed on a worker";
            var expectedFolder = Path.Combine(_fixtureFolder.Path, newName);
            // Sanity checks: there is really a rename to do, and nothing has been reported yet.
            Assert.That(storage.FolderPath, Is.EqualTo(_folder.Path));
            Assert.That(Directory.Exists(expectedFolder), Is.False);
            Assert.That(notifications, Is.Empty);

            var testThread = Thread.CurrentThread.ManagedThreadId;
            Task.Run(() => storage.SetBookName(newName)).GetAwaiter().GetResult();

            Assert.That(
                threadOfNotification,
                Is.Not.EqualTo(testThread),
                "The point of this test is that the rename happened on another thread"
            );
            Assert.That(notifications.Count, Is.EqualTo(1));
            Assert.That(notifications[0].Key, Is.EqualTo(_folder.Path));
            Assert.That(notifications[0].Value, Is.EqualTo(expectedFolder));
            Assert.That(storage.FolderPath, Is.EqualTo(expectedFolder));
            Assert.That(Directory.Exists(expectedFolder), Is.True);
            Assert.That(
                RobustFile.Exists(Path.Combine(expectedFolder, newName + ".htm")),
                Is.True,
                "the HTML file should have been renamed along with the folder"
            );
        }

        [Test]
        public void SetBookName_IdealNameAlreadyExists_AddsGuidToName()
        {
            // Simulate renaming a book called 'original' to a name that, after sanitizing,
            // reduces to 'foo'. But there's already a book called 'foo'.
            using (var original = new TemporaryFolder(_folder, "original"))
            using (new TemporaryFolder(_folder, "foo")) // causes a conflict, so we can't call the new book 'foo'
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(original.Path, "original.htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    original.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                // Get folders before rename
                var foldersBeforeRename = Directory.GetDirectories(_folder.Path);

                //so, we ask for "foo", but should get something like "foo - 12345678",
                // because we want a unique name each time
                // BL-7816 We added some new characters to the sanitization routine
                const string newBookName = "foo?:&<>\'\"{}";
                storage.SetBookName(newBookName);

                // Get folders after rename - should be just one that was not there before.
                var foldersAfterRename = Directory.GetDirectories(_folder.Path);
                Assert.That(
                    foldersAfterRename.Length,
                    Is.EqualTo(foldersBeforeRename.Length),
                    "Should have exactly one new folder"
                );

                // Find the new folder
                var newFolders = foldersAfterRename.Except(foldersBeforeRename).ToArray();

                Assert.That(newFolders.Length, Is.EqualTo(1));

                var newFolderPath = newFolders[0];
                var newFolderName = Path.GetFileName(newFolderPath);

                // Verify folder name starts with "foo - " followed by 8 hex digits
                Assert.That(
                    newFolderName,
                    Does.Match("^foo - [a-f0-9]{8}$"),
                    "Folder name should be 'foo - ' followed by 8 hex characters"
                );

                // Verify the htm file exists with the same name as the folder
                var expectedHtmlFile = Path.Combine(newFolderPath, newFolderName + ".htm");
                Assert.That(
                    File.Exists(expectedHtmlFile),
                    Is.True,
                    "Expected file: " + expectedHtmlFile
                );
            }
        }

        [TestCase("My Book - a1b2c3d4", "My Book", ExpectedResult = true)] // exact canonical base + " - <hash>"
        [TestCase("My Book - Copy-a1b2c3d4", "My Book", ExpectedResult = true)] // Duplicate() form
        [TestCase("Book-a1b2c3d4", "Book", ExpectedResult = true)] // new-book bare-hyphen form
        [TestCase("My Bo - a1b2c3d4", "My Book", ExpectedResult = false)] // over-truncated base = a different, shorter title, so rename
        [TestCase("Something Else - a1b2c3d4", "My Book", ExpectedResult = false)] // a different title
        [TestCase("My Book", "My Book", ExpectedResult = false)] // no unique suffix at all
        [TestCase("My Book - notahex", "My Book", ExpectedResult = false)] // suffix isn't hex
        public bool IsUniqueVariantOfIdealFolderName_RecognizesCanonicalWorkAroundFoldersOnly(
            string currentFolderName,
            string idealFolderName
        )
        {
            return BookStorage.IsUniqueVariantOfIdealFolderName(currentFolderName, idealFolderName);
        }

        [Test]
        public void IsUniqueVariantOfIdealFolderName_LongTitle_MatchesOnlyCanonicalTruncation()
        {
            // A title too long to fit whole alongside the " - <hash>" suffix. GetUniqueBookFolderName
            // truncates the base to (kMaxFilenameLength - (" - ".Length + 8)) characters.
            var idealFolderName = new string('a', 45);
            var canonicalBaseLength = BookStorage.kMaxFilenameLength - (" - ".Length + 8); // 39
            var canonicalBase = idealFolderName.Substring(0, canonicalBaseLength);

            // The canonical truncated form is kept (this is the churn case the fix targets)...
            Assert.That(
                BookStorage.IsUniqueVariantOfIdealFolderName(
                    canonicalBase + " - a1b2c3d4",
                    idealFolderName
                ),
                Is.True
            );
            // ...but a base truncated to a different length reads as a different title (so, rename).
            Assert.That(
                BookStorage.IsUniqueVariantOfIdealFolderName(
                    idealFolderName.Substring(0, canonicalBaseLength - 5) + " - a1b2c3d4",
                    idealFolderName
                ),
                Is.False
            );
        }

        [Test]
        public void SetBookName_AlreadyInTruncatedUniqueFolder_DoesNotRename()
        {
            // BL-16596: a book whose folder is a truncated "<base> - <hash>" work-around for a long
            // title must NOT be re-hashed to a brand new folder on every save. Doing so orphaned
            // folders and invalidated the editor's page-iframe URLs, producing spurious "Page expired"
            // errors when changing page Size/Orientation (which saves the book).

            // A title long enough that the folder base is truncated shorter than the sanitized ideal.
            var longTitle = new string('a', 45); // < kMaxFilenameLength (50), so the ideal is the whole title
            var suffixRoom = " - ".Length + 8; // GetUniqueBookFolderName reserves this for the hash suffix
            var truncatedBase = longTitle.Substring(0, BookStorage.kMaxFilenameLength - suffixRoom); // 39 'a's
            var currentFolderName = truncatedBase + " - abcd1234"; // a valid work-around folder name

            using (var bookFolder = new TemporaryFolder(_folder, currentFolderName))
            using (new TemporaryFolder(_folder, longTitle)) // ideal clean name is taken, forcing the work-around
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(bookFolder.Path, currentFolderName + ".htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    bookFolder.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                var foldersBefore = Directory.GetDirectories(_folder.Path);

                // Sanity check: we really are in the churn-prone situation (folder base is a truncated
                // form of the ideal name, so the simple StartsWith work-around check would fail).
                Assert.That(
                    currentFolderName.StartsWith(longTitle, StringComparison.Ordinal),
                    Is.False,
                    "test setup: the truncated folder base should not start with the full ideal name"
                );

                storage.SetBookName(longTitle);

                var foldersAfter = Directory.GetDirectories(_folder.Path);
                Assert.That(
                    foldersAfter,
                    Is.EquivalentTo(foldersBefore),
                    "SetBookName should not have created or removed any folder"
                );
                Assert.That(
                    Directory.Exists(bookFolder.Path),
                    Is.True,
                    "The book's existing work-around folder should be kept: " + bookFolder.Path
                );
                Assert.That(
                    File.Exists(Path.Combine(bookFolder.Path, currentFolderName + ".htm")),
                    Is.True,
                    "The book's htm file should still be in its original folder"
                );
            }
        }

        [Test]
        public void SanitizeNameForFileSystem_FileNameIsLong_Truncates()
        {
            // variable that is 51 characters long
            const string longName = "012345678901234567890123456789012345678901234567890";
            var s = BookStorage.SanitizeNameForFileSystem(longName);
            Assert.AreEqual(BookStorage.kMaxFilenameLength, s.Length);
            Assert.AreEqual("01234567890123456789012345678901234567890123456789", s);

            // now if the last two characters are a surrogate pair (Earth emoji), we need to cut off more
            const string dangerous =
                "0123456789012345678901234567890123456789012345678\uD83C\uDF0D";
            s = BookStorage.SanitizeNameForFileSystem(dangerous);
            Assert.AreEqual(BookStorage.kMaxFilenameLength - 1, s.Length);
            Assert.AreEqual("0123456789012345678901234567890123456789012345678", s);

            // Once more for historical purposes: ref BL-12587
            const string tirhutaScript =
                "\ud805\udcae\ud805\udca9\ud805\udcc2\ud805\udcab\ud805\udcb9\u0020\ud805\udca7\ud805\udcb0\ud805\udca2\ud805\udcab\ud805\udcb0\ud805\udcc1\u0020\ud805\udcae\ud805\udcc2\ud805\udcab\ud805\udc9e\ud805\udca2\ud805\udcc2\ud805\udc9e\ud805\udcc2\ud805\udca9\ud805\udcb0\ud805\udcc1\u0020\ud805\udcae\ud805\udca7\ud805\udcb3\ud805\udc9e\ud805\udcc2\ud805\udca3\ud805\udca2\ud805\udcc2\ud805\udca2\ud805\udcb0\ud805\udcc1\u0020\ud805\udcab\ud805\udca9\ud805\udcc2\ud805\udc9e\ud805\udca2\ud805\udcc2\ud805\udc9e\ud805\udcb9";
            s = BookStorage.SanitizeNameForFileSystem(tirhutaScript);
            Assert.AreEqual(BookStorage.kMaxFilenameLength - 1, s.Length);
            Assert.IsFalse(char.IsHighSurrogate(s[s.Length - 1]));
        }

        [Test]
        public void SetBookName_FolderWithSanitizedNameAlreadyExists_DoesNotChangeFolderOrBookName()
        {
            using (new TemporaryFolder(_folder, "foo"))
            using (var x = new TemporaryFolder(_folder, "foo1"))
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(x.Path, "foo1.htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    x.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                // So, we ask for "foo", and should get "foo1", because there is already a foo1
                // BL-7816 We added some new characters to the sanitization routine
                const string newBookName = "foo?:&<>\'\"{}";
                storage.SetBookName(newBookName);
                var newPath = x.Combine("foo1.htm");
                Assert.IsTrue(Directory.Exists(x.Path), "Expected folder:" + x.Path);
                Assert.IsTrue(File.Exists(newPath), "Expected file:" + newPath);
            }
        }

        [Test]
        [TestCase("foobar?:&<>\'\"{}")] // post-junk
        [TestCase("?:&<>\'\"{}foobar")] // pre-junk
        public void SetBookName_SanitizedName_ChangesFolder(string newBookName)
        {
            using (var x = new TemporaryFolder(_folder, "foo"))
            using (var y = new TemporaryFolder(_folder, "foobar"))
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(x.Path, "foo.htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    x.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                Directory.Delete(y.Path);
                // BL-7816 We added some new characters to the sanitization routine
                storage.SetBookName(newBookName);
                var newPath = y.Combine("foobar.htm");
                Assert.IsTrue(Directory.Exists(y.Path), "Expected folder:" + y.Path);
                Assert.IsTrue(File.Exists(newPath), "Expected file:" + newPath);
            }
        }

        [Test]
        public void SetBookName_SanitizedName_JunkMidFoo_ChangesFolder()
        {
            using (var x = new TemporaryFolder(_folder, "foo"))
            using (var y = new TemporaryFolder(_folder, "fo         o"))
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(x.Path, "foo.htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    x.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                Directory.Delete(y.Path);
                // BL-7816 We added some new characters to the sanitization routine
                const string newBookName = "fo?:&<>\'\"{}o";
                storage.SetBookName(newBookName);
                var newPath = y.Combine("fo         o.htm");
                Assert.IsTrue(Directory.Exists(y.Path), "Expected folder:" + y.Path);
                Assert.IsTrue(File.Exists(newPath), "Expected file:" + newPath);
            }
        }

        [Test]
        public void SetBookName_ShortenBooknameWorks()
        {
            using (var x = new TemporaryFolder(_folder, "foo and cap"))
            using (var y = new TemporaryFolder(_folder, "foo"))
            using (var projectFolder = new TemporaryFolder("BookStorage_ProjectCollection"))
            {
                File.WriteAllText(
                    Path.Combine(x.Path, "foo and cap.htm"),
                    "<html><head> href='file://blahblah\\editMode.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
                );

                var collectionSettings = new CollectionSettings(
                    Path.Combine(projectFolder.Path, "test.bloomCollection")
                );
                var storage = new BookStorage(
                    x.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
                storage.Save();

                Directory.Delete(y.Path);

                // We are taking a longer name and shortening it.
                const string newBookName = "foo";
                storage.SetBookName(newBookName);
                var newPath = y.Combine("foo.htm");
                Assert.IsTrue(Directory.Exists(y.Path), "Expected folder:" + y.Path);
                Assert.IsTrue(File.Exists(newPath), "Expected file:" + newPath);
            }
        }

        [Test]
        public void SetBookName_FolderNameWasDifferentThanFileName_ChangesFolderAndFileName()
        {
            var storage = GetInitialStorageWithDifferentFileName("foo");
            using (var newFolder = new TemporaryFolder(_fixtureFolder, "newName"))
            {
                Directory.Delete(newFolder.Path);
                ChangeNameAndCheck(newFolder, storage);
            }
        }

        [Test]
        public void SetBookName_NameIsNotValidFileName_UsesSanitizedName()
        {
            var storage = GetInitialStorage();
            storage.SetBookName("/b?loom*test/");
            Assert.IsTrue(Directory.Exists(_fixtureFolder.Combine("b loom test")));
            Assert.IsTrue(File.Exists(_fixtureFolder.Combine("b loom test", "b loom test.htm")));
        }

        [TestCase("...Whenever")]
        [TestCase(". ..Whenever")]
        [TestCase(".. .Whenever")]
        [TestCase(" ...Whenever")]
        [TestCase(" . . . Whenever")]
        [TestCase("\t . . . Whenever")]
        [TestCase(" \t . . . Whenever")]
        [TestCase(".\t . . . Whenever")]
        [TestCase(" . \t . . . Whenever")]
        [TestCase("Whenever...")]
        [TestCase("Whenever. ..")]
        [TestCase("Whenever.. .")]
        [TestCase("Whenever... ")]
        [TestCase("Whenever.. . ")]
        public void SetBookName_NameHasLeadingOrTrailingPeriods_UsesSanitizedName(string bookTitle)
        {
            var storage = GetInitialStorage();
            storage.SetBookName(bookTitle);
            Assert.IsTrue(Directory.Exists(_fixtureFolder.Combine("Whenever")));
            Assert.IsTrue(File.Exists(_fixtureFolder.Combine("Whenever", "Whenever.htm")));
            Assert.That(Path.GetFileName(storage.FolderPath), Is.EqualTo("Whenever"));
        }

        /// <summary>
        /// regression test
        /// </summary>
        [Test]
        [Platform(
            Exclude = "Linux",
            Reason = "UNC paths for network drives are only used on Windows"
        )]
        public void SetBookName_PathIsAUNCToLocalHost_NoErrors()
        {
            var storage = GetInitialStorageUsingUNCPath();
            var path = storage.FolderPath;
            var newName = Guid.NewGuid().ToString();
            path = path.Replace(Path.GetFileName(path), newName);
            storage.SetBookName(newName);

            Assert.IsTrue(Directory.Exists(path));
            Assert.IsTrue(File.Exists(Path.Combine(path, newName + ".htm")));
        }

        [Test]
        public void PathToExistingHtml_WorksWithFullHtmlName()
        {
            var filenameOnly = "Big Book";
            var fullFilename = "Big Book.html";
            var storage = GetInitialStorageWithDifferentFileName(filenameOnly);
            var oldFullPath = Path.Combine(storage.FolderPath, filenameOnly + ".htm");
            var newFullPath = Path.Combine(storage.FolderPath, fullFilename);
            File.Move(oldFullPath, newFullPath); // rename to .html
            var path = storage.PathToExistingHtml;
            Assert.AreEqual(
                fullFilename,
                Path.GetFileName(path),
                "If this fails, 'path' will be empty string."
            );
        }

        /// <summary>
        /// This is really testing some Book.cs functionality, but it has to manipulate real files with a real storage,
        /// so it seems to fit better here.
        /// </summary>
        [Test]
        public void BringBookUpToDate_ConvertsTagsToJsonWithExpectedDefaults()
        {
            var storage = GetInitialStorage();
            var locator = (FileLocator)storage.GetFileLocator();
            string root = FileLocationUtilities.GetDirectoryDistributedWithApplication(
                BloomFileLocator.BrowserRoot
            );
            locator.AddPath(root.CombineForPath("bookLayout"));
            var folder = storage.FolderPath;
            var tagsPath = Path.Combine(folder, "tags.txt");
            File.WriteAllText(tagsPath, "suitableForMakingShells\nexperimental\nfolio\n");
            var collectionSettings = new CollectionSettings(
                new NewCollectionSettings()
                {
                    PathToSettingsFile = CollectionSettings.GetPathForNewSettings(folder, "test"),
                    Language1Tag = "xyz",
                    Language2Tag = "en",
                    Language3Tag = "fr",
                }
            );
            var book = new Bloom.Book.Book(
                new BookInfo(folder, true),
                storage,
                new Mock<ITemplateFinder>().Object,
                collectionSettings,
                new PageListChangedEvent(),
                new BookRefreshEvent()
            );

            book.BringBookUpToDate(new NullProgress());

            Assert.That(!File.Exists(tagsPath), "The tags.txt file should have been removed");

            // BL-2163, we are no longer migrating suitableForMakingShells
            Assert.That(storage.BookInfo.IsSuitableForMakingShells, Is.False);

            // BL-9223, we expect BringBookUpToDate to update the bookInfo with the value determined from the book's html.
            // The HTML in this test case does not indicate its a folio, so we expect BringBookUpToDate to change the value from True to False.
            Assert.That(storage.BookInfo.IsFolio, Is.False);

            Assert.That(storage.BookInfo.IsExperimental, Is.True);
            Assert.That(storage.BookInfo.BookletMakingIsAppropriate, Is.True);
            Assert.That(storage.BookInfo.AllowUploading, Is.True);
        }

        [Test]
        public void BringBookUpToDate_MigratesReaderToolsAvailableToToolboxIsOpen()
        {
            var oldMetaData =
                "{\"bookInstanceId\":\"3328aa4a - 2ef3 - 43a8 - a656 - 1d7c6f00444c\",\"folio\":false,\"title\":\"Landscape basic book\",\"baseUrl\":null,\"bookOrder\":null,\"isbn\":\"\",\"bookLineage\":\"056B6F11-4A6C-4942-B2BC-8861E62B03B3\",\"downloadSource\":null,\"license\":\"cc-by\",\"formatVersion\":\"2.0\",\"licenseNotes\":null,\"copyright\":null,\"authors\":null,\"credits\":\"\",\"tags\":[\"<p>\r\n</p>\"],\"pageCount\":0,\"languages\":[],\"langPointers\":null,\"summary\":null,\"allowUploadingToBloomLibrary\":true,\"bookletMakingIsAppropriate\":true,\"uploader\":null,\"tools\":null,\"readerToolsAvailable\":true}";
            var storage = GetInitialStorage();

            // This seems to be needed to let it locate some kind of collection settings.
            var folder = storage.FolderPath;
            var locator = (FileLocator)storage.GetFileLocator();
            string root = FileLocationUtilities.GetDirectoryDistributedWithApplication(
                BloomFileLocator.BrowserRoot
            );

            locator.AddPath(root.CombineForPath("bookLayout"));
            var collectionSettings = new CollectionSettings(
                new NewCollectionSettings()
                {
                    PathToSettingsFile = CollectionSettings.GetPathForNewSettings(folder, "test"),
                    Language1Tag = "xyz",
                    Language2Tag = "en",
                    Language3Tag = "fr",
                }
            );
            var book = new Bloom.Book.Book(
                new BookInfo(folder, true),
                storage,
                new Mock<ITemplateFinder>().Object,
                collectionSettings,
                new PageListChangedEvent(),
                new BookRefreshEvent()
            );
            var jsonPath = book.BookInfo.MetaDataPath;
            File.WriteAllText(jsonPath, oldMetaData);

            book.BringBookUpToDate(new NullProgress());

            Assert.That(book.BookInfo.ToolboxIsOpen, Is.True);
        }

        [Test]
        public void MakeBookStorage_CorruptFile_Backup_ForSelect_RestoresBackup()
        {
            var badContent = "<htmlBlah>This is not good HTML";
            RobustFile.WriteAllText(_bookPath, badContent);
            var goodContent =
                "<html><head> </head><body><div class='bloom-page'>Some text</div></body></html>";
            RobustFile.WriteAllText(
                Path.Combine(Path.GetDirectoryName(_bookPath), "bookhtml.bak"),
                goodContent
            );
            var collectionSettings = new CollectionSettings(
                Path.Combine(_fixtureFolder.Path, "test.bloomCollection")
            );
            BookStorage storage;
            using (new ErrorReport.NonFatalErrorReportExpected())
            {
                storage = new BookStorage(
                    _folder.Path,
                    _fileLocator,
                    new BookRenamedEvent(),
                    collectionSettings
                );
            }
            Assert.That(File.ReadAllText(_bookPath), Is.EqualTo(goodContent));
            Assert.That(
                File.ReadAllText(
                    Path.Combine(_folder.Path, BookStorage.PrefixForCorruptHtmFiles + ".htm")
                ),
                Is.EqualTo(badContent)
            );
            AssertThatXmlIn
                .Dom(storage.Dom.RawDom)
                .HasAtLeastOneMatchForXpath("//div[@class='bloom-page']");
        }

        [Test]
        public void Save_SetsJsonFormatVersion()
        {
            var storage = GetInitialStorage();
            Assert.That(
                storage.BookInfo.FormatVersion,
                Is.EqualTo(BookStorage.kBloomFormatVersionToWrite)
            );
        }

        [Test]
        public void Save_ExistingFormatVersionIsHigher_SavesExistingFormatVersion()
        {
            // Setup
            var storage = GetInitialStorage();
            var higherFormatVersion = (
                float.Parse(BookStorage.kBloomFormatVersionToWrite, CultureInfo.InvariantCulture)
                + 1
            ).ToString(CultureInfo.InvariantCulture);
            storage.BookInfo.FormatVersion = higherFormatVersion;
            // Verify setup
            Assert.That(storage.BookInfo.FormatVersion, Is.EqualTo(higherFormatVersion));

            // SUT
            storage.Save();

            Assert.That(storage.BookInfo.FormatVersion, Is.EqualTo(higherFormatVersion));
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("1.0")]
        [TestCase(BookStorage.kBloomFormatVersionToWrite)]
        public void Save_ExistingFormatVersionIsLowerOrEqual_SavesCurrentFormatVersion(
            string lowerFormatVersion
        )
        {
            // Setup
            var storage = GetInitialStorage();
            storage.BookInfo.FormatVersion = lowerFormatVersion;
            // Verify setup
            Assert.That(storage.BookInfo.FormatVersion, Is.EqualTo(lowerFormatVersion));

            //SUT
            storage.Save();

            Assert.That(
                storage.BookInfo.FormatVersion,
                Is.EqualTo(BookStorage.kBloomFormatVersionToWrite)
            );
        }

        [TestCase("foo", "foo.html")] //normal case
        [TestCase("foobar", "foo.html")] //changed folder name
        [TestCase("foo", "foo.html", "bar.html")] //use folder name to decide (not sure this is good idea, but it's in existing code)
        [TestCase("foobar", "foo.html", "foo.htm.bak", "foo.htmbak")]
        [TestCase("foobar", "foo.html", "foo_conflict.htm")] //own cloud
        [TestCase("foobar", "foo.html", "foo_conflict.htm", "foo_conflict2.htm")] //two conflict files
        [TestCase("foobar", "foo.html", "foo (Scott's conflicted copy 2009-10-15).htm")] //dropbox
        [TestCase("foobar", "foo.html", "foo[conflict].htm")] // google
        [TestCase("foobar", "avoid conflict.html")] // only this one file with conflict in the name
        public void FindBookHtmlInFolder_MayHaveOtherFiles_ChoosesCorrectOne(
            string folderName,
            string expected,
            string decoy1 = null,
            string decoy2 = null
        )
        {
            using (
                var outerFolder = new TemporaryFolder(
                    $"FindBookHtmlInFolder_MayHaveOtherFiles_ChoosesCorrectOne_{Path.GetRandomFileName()}"
                )
            ) // using a different name each time to avoid conflicts with other tests
            {
                using (var folder = new TemporaryFolder(outerFolder, folderName))
                {
                    // Using WriteAllText rather than Create or CreateText so the file is closed and can thus be deleted
                    File.WriteAllText(folder.Combine(expected), "");
                    if (decoy1 != null)
                        File.WriteAllText(folder.Combine(decoy1), "");
                    if (decoy2 != null)
                        File.WriteAllText(folder.Combine(decoy2), "");

                    var path = BookStorage.FindBookHtmlInFolder(folder.Path);
                    Assert.AreEqual(expected, Path.GetFileName(path));
                }
            }
        }

        private void ChangeNameAndCheck(TemporaryFolder newFolder, BookStorage storage)
        {
            var newBookName = Path.GetFileName(newFolder.Path);
            storage.SetBookName(newBookName);
            var newPath = newFolder.Combine(newBookName + ".htm");
            Assert.IsTrue(Directory.Exists(newFolder.Path), "Expected folder:" + newFolder.Path);
            Assert.IsTrue(File.Exists(newPath), "Expected file:" + newPath);
        }

        [Test]
        public void Duplicate_CopyGetsNewGuid()
        {
            var storage = GetInitialStorage();
            var originalInstanceId = "aaaaaa-bbbb-cccc-dddd-eeeeeeeeee";
            File.WriteAllText(
                Path.Combine(storage.FolderPath, "meta.json"),
                $"{{'some':'thing', 'bookInstanceId':'{originalInstanceId}', 'other':'stuff'}}".Replace(
                    "'",
                    "\""
                )
            );

            var folderForDuplicate = storage.Duplicate();
            Assert.AreNotEqual(folderForDuplicate, storage.FolderPath, "Should have a new name");
            Assert.AreEqual(
                Path.GetDirectoryName(folderForDuplicate),
                Path.GetDirectoryName(storage.FolderPath),
                "Should be in same collection folder"
            );

            // Verify the duplicate folder name follows the pattern: "theBook - Copy-<8 hex chars>"
            var duplicateFolderName = Path.GetFileName(folderForDuplicate);
            Assert.That(
                duplicateFolderName,
                Does.Match("^theBook - Copy-[a-f0-9]{8}$"),
                "Duplicate folder name should be 'theBook - Copy-' followed by 8 hex characters from instance ID"
            );

            var metaPath = Path.Combine(folderForDuplicate, "meta.json");
            var meta = DynamicJson.Parse(File.ReadAllText(metaPath));
            Assert.AreNotEqual(
                originalInstanceId,
                meta.bookInstanceId,
                "The Duplicate should have a new InstanceId"
            );
            Assert.AreEqual("thing", meta.some, "rest of meta.json should be preserved");
            Assert.AreEqual("stuff", meta.other, "rest of meta.json should be preserved");
            Guid.Parse(meta.bookInstanceId); // will throw if we didn't actually get a guid
        }

        [Test]
        public void Duplicate_OfAPreviousDuplicate_RemovesOldCopySuffix()
        {
            var storage = GetInitialStorage();

            // First duplication
            var firstDuplicate = storage.Duplicate();
            var firstDuplicateName = Path.GetFileName(firstDuplicate);

            // Verify first duplicate has the expected name pattern
            Assert.That(
                firstDuplicateName,
                Does.Match("^theBook - Copy-[a-f0-9]{8}$"),
                "First duplicate should follow naming pattern"
            );

            // Now duplicate the duplicate
            var duplicateStorage = new BookStorage(
                firstDuplicate,
                _fileLocator,
                new BookRenamedEvent(),
                new CollectionSettings()
            );
            var secondDuplicate = duplicateStorage.Duplicate();
            var secondDuplicateName = Path.GetFileName(secondDuplicate);

            // Verify second duplicate also uses base name "theBook", not "theBook - Copy-abc12345"
            Assert.That(
                secondDuplicateName,
                Does.Match("^theBook - Copy-[a-f0-9]{8}$"),
                "Second duplicate should also use base name 'theBook' with new unique suffix"
            );

            // And they should be different from each other
            Assert.AreNotEqual(
                firstDuplicateName,
                secondDuplicateName,
                "Each duplicate should have a unique suffix"
            );
        }

        [Test]
        public void Duplicate_UnwantedFilesDropped()
        {
            var storage = GetInitialStorage();
            File.WriteAllText(Path.Combine(storage.FolderPath, "something.bak"), "hello");
            File.WriteAllText(
                Path.Combine(storage.FolderPath, "something.bloombookorder"),
                "hello"
            );
            File.WriteAllText(Path.Combine(storage.FolderPath, "something.pdf"), "hello");
            File.WriteAllText(Path.Combine(storage.FolderPath, "something.map"), "hello");

            var folderForDuplicate = storage.Duplicate();
            Assert.IsFalse(File.Exists(Path.Combine(folderForDuplicate, "something.bak")));
            Assert.IsFalse(
                File.Exists(Path.Combine(folderForDuplicate, "something.bloombookorder"))
            );
            Assert.IsFalse(File.Exists(Path.Combine(folderForDuplicate, "something.pdf")));
            Assert.IsFalse(File.Exists(Path.Combine(folderForDuplicate, "something.map")));
        }

        [Test]
        public void GetRequiredVersions_TextBoxAndComic_ReturnsBoth()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div data-audiorecordingmode='TextBox'/>
				<div class='bloom-canvas'>
					<svg class='comical-generated' />
				</div>
			</div></body></html>"
            );
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            AssertRequiredFeatures(requiredVersions, new[] { "comical-1", "wholeTextBoxAudio" });
        }

        // A Bloom before 6.6 does not know the collection-language roles, so a book whose text boxes
        // use them, alone or in a list, must not be opened in one.
        [TestCase("CL1")]
        [TestCase("CL2")]
        [TestCase("CL1,N1")]
        [TestCase("N1 CL3")]
        public void GetRequiredVersions_CollectionLanguageRole_Requires6_6(string roles)
        {
            var storage = StorageWithOneGroupShowing(roles);
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            AssertRequiredFeatures(requiredVersions, new[] { "collectionLanguageRoles" });
            Assert.That(requiredVersions[0].BloomDesktopMinVersion, Is.EqualTo("6.6"));
        }

        [Test]
        public void GetRequiredVersions_NoCollectionLanguageRole_RequiresNothing()
        {
            var storage = StorageWithOneGroupShowing("V,N1");

            Assert.That(BookStorage.GetRequiredVersions(storage.Dom), Is.Empty);
        }

        // An older Bloom or Bloom Player cannot play a multiple-choice page, so a book with one must
        // say which versions it needs; a drag game page does not need that requirement.
        [TestCase("multiple-choice", true)]
        [TestCase("drag-image-to-target", false)]
        public void GetRequiredVersions_MultipleChoicePage_RequiresMultipleChoiceGame(
            string activity,
            bool expected
        )
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page' data-activity='"
                    + activity
                    + @"'></div></body></html>"
            );
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            Assert.That(
                requiredVersions.Any(r => r.FeatureId == "multipleChoiceGame"),
                Is.EqualTo(expected)
            );
        }

        // An older Bloom would drop a game page's settings, or the name of its script, when it saves the
        // page, so a book with them says which Bloom it needs; Bloom Player is asked for no version that
        // it lacks, so that the book stays readable in an older one.
        [TestCase("data-game-settings='{\"allowTriesPerTask\":2}'", "gamePageSettings", true)]
        [TestCase("", "gamePageSettings", false)]
        [TestCase("data-game-script='fillTheBowl.js'", "gameScript", true)]
        [TestCase("", "gameScript", false)]
        public void GetRequiredVersions_GamePageSettingsOrScript_RequiresOnlyANewerBloom(
            string pageAttribute,
            string featureId,
            bool expected
        )
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page' data-activity='drag-image-to-target' "
                    + pageAttribute
                    + @"></div></body></html>"
            );
            var requirement = BookStorage
                .GetRequiredVersions(storage.Dom)
                .Where(r => r.FeatureId == featureId)
                .ToArray();

            Assert.That(requirement.Length, Is.EqualTo(expected ? 1 : 0));
            if (expected)
            {
                Assert.That(requirement[0].BloomDesktopMinVersion, Is.EqualTo("6.6"));
                Assert.That(requirement[0].BloomPlayerMinVersion, Is.EqualTo("1.0"));
            }
        }

        // Every mark that bloom-player's drag code reads on a game page's targets and pieces has a
        // Feature entry (design section 9.3), so a book with one asks for a Bloom that carries it out,
        // and asks Bloom Player for nothing, since the book stays readable there.
        [TestCaseSource(typeof(BookStorage), nameof(BookStorage.GameMarkAttributes))]
        public void GetRequiredVersions_GameMark_RequiresANewerBloom(string attribute)
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page' data-activity='drag-image-to-target'><div "
                    + attribute
                    + @"='x'></div></div></body></html>"
            );
            var requirements = BookStorage
                .GetRequiredVersions(storage.Dom)
                .Where(r => r.FeatureId == attribute.Substring("data-".Length))
                .ToArray();

            Assert.That(requirements.Length, Is.EqualTo(1), attribute);
            Assert.That(requirements[0].BloomDesktopMinVersion, Is.EqualTo("6.6"));
            Assert.That(requirements[0].BloomPlayerMinVersion, Is.EqualTo("1.0"));
        }

        [Test]
        public void GetRequiredVersions_DragPageWithNoMarks_RequiresNoGameMark()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page' data-activity='drag-image-to-target'><div data-target-of='a'></div></div></body></html>"
            );
            var markIds = BookStorage.GameMarkAttributes.Select(a => a.Substring("data-".Length));

            Assert.That(
                BookStorage
                    .GetRequiredVersions(storage.Dom)
                    .Select(r => r.FeatureId)
                    .Intersect(markIds),
                Is.Empty
            );
        }

        // A book with one translation group, whose data-default-languages is `roles`.
        private BookStorage StorageWithOneGroupShowing(string roles)
        {
            return GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div class='bloom-translationGroup' data-default-languages='"
                    + roles
                    + @"'/>
			</div></body></html>"
            );
        }

        public const string MinimalDataBubbleValue =
            "{`version`:`1.0`,`level`:1,`style`:`none`,`tails`:[]}";

        [Test]
        public void GetRequiredVersions_ComicStyleNoSvg_ReturnsCanvasElement()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div class='bloom-canvas'>
					<div class='bloom-canvas-element' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
				</div>
			</div></body></html>"
            );
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            AssertRequiredFeatures(requiredVersions, new[] { "canvasElement", "bloomCanvas" });
        }

        void AssertRequiredFeatures(
            VersionRequirement[] requiredVersions,
            string[] expectedFeatureIds
        )
        {
            Assert.That(
                requiredVersions.Length,
                Is.GreaterThanOrEqualTo(expectedFeatureIds.Length)
            );
            foreach (var featureId in expectedFeatureIds)
            {
                Assert.That(
                    requiredVersions.Any(rv => rv.FeatureId == featureId),
                    Is.True,
                    "Failed to find feature " + featureId
                );
            }
        }

        [Test]
        public void GetRequiredVersions_MixtureOfComicStyles_ReturnsComicAndCanvasElement()
        {
            const string captionBubbleWithNoTail =
                "{`version`:`1.0`,`level`:1,`style`:`caption`,`tails`:[]}";
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
				<body><div class='bloom-page'>
					<div class='bloom-canvas'>
						<div class='bloom-canvas-element' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
						<svg class='comical-generated' />
						<div class='bloom-canvas-element' data-bubble='"
                    + captionBubbleWithNoTail
                    + @"'/>
					</div>
				</div></body></html>"
            );
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            AssertRequiredFeatures(
                requiredVersions,
                new[] { "canvasElement", "bloomCanvas", "comical-1" }
            );

            Assert.That(requiredVersions.Length, Is.GreaterThanOrEqualTo(2));

            // last because it has the lowest version requirement
            var comicalFeature = requiredVersions.Last();
            Assert.That(comicalFeature.FeatureId, Is.EqualTo("comical-1"));
            Assert.That(comicalFeature.FeaturePhrase, Is.EqualTo("Support for Comics"));
            Assert.That(comicalFeature.BloomDesktopMinVersion, Is.EqualTo("4.7"));
            Assert.That(comicalFeature.BloomPlayerMinVersion, Is.EqualTo("1.0"));

            var canvasElementFeature = requiredVersions.First(x => x.FeatureId == "canvasElement");
            Assert.That(canvasElementFeature.BloomDesktopMinVersion, Is.EqualTo("6.2"));
            Assert.That(canvasElementFeature.BloomPlayerMinVersion, Is.EqualTo("2.0"));
        }

        [Test]
        public void GetRequiredVersions_MixtureOfComics_ReturnsComic1and2andCanvasElement()
        {
            const string ellipseBubble =
                "{`version`:`1.0`,`level`:1,`style`:`ellipse`,`tails`:[{`tipX`:578,`tipY`:11,`midpointX`:566,`midpointY`:32,`autoCurve`:true}]}";
            const string captionBubbleWithTail =
                "{`version`:`1.0`,`level`:1,`style`:`caption`,`tails`:[{`tipX`:332,`tipY`:287,`midpointX`:293,`midpointY`:124,`autoCurve`:true}]}";
            // Added .ui-resizable because of an initial xpath error that only worked if the class had only .bloom-canvas-element
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head><link rel='stylesheet' href='Basic Book.css' type='text/css' /></head>
			<body><div class='bloom-page'>
				<div class='bloom-canvas'>
					<div class='bloom-canvas-element ui-resizable' data-bubble='"
                    + ellipseBubble
                    + @"'/>
					<svg class='comical-generated' />
					<div class='bloom-canvas-element ui-resizable' data-bubble='"
                    + captionBubbleWithTail
                    + @"'/>
				</div>
			</div></body></html>"
            );
            var requiredVersions = BookStorage.GetRequiredVersions(storage.Dom).ToArray();

            AssertRequiredFeatures(
                requiredVersions,
                new[] { "comical-1", "comical-2", "canvasElement", "bloomCanvas" }
            );
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_DeletesSVGIfOnlyNoneStyle()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='1'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
			<svg class='comical-generated' />
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToMediaLevel1ShrinkLargeImages(); // does nothing in this situation, but should still bump level
            var mediaLevel = storage.Dom.GetMetaValue("mediaMaintenanceLevel", "0");
            Assert.That(mediaLevel, Is.EqualTo("1"));
            storage.MigrateToLevel2RemoveTransparentComicalSvgs();
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("2"));
            storage.MigrateToLevel3PutImgFirst();

            //Verification
            maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("3"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//*[@class='comical-generated']").Count,
                Is.EqualTo(0)
            );
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_UpdatesLegacyActivities()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='5'></meta>
</head>
<body>
	<div class=""bloom-page simple-comprehension-quiz bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage Device16x9Landscape bloom-monolingual side-right"" id=""5bae7a40-358c-47ad-a76f-9cab976ea5a9"" data-page="""" data-analyticscategories=""comprehension"" data-reader-version=""2"" data-pagelineage=""F125A8B6-EA15-4FB7-9F8D-271D7B3C8D4D"" data-page-number=""5"" lang="""">
	</div>
    <div class=""bloom-page bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage Device16x9Landscape bloom-monolingual side-right"" id=""1b79ce8d-e7c5-4be6-b32f-7f8c5cc3045e"" data-page="""" data-analyticscategories=""simple-dom-choice"" data-activity=""simple-dom-choice"" data-pagelineage=""3325A8B6-EA15-4FB7-9F8D-271D7B3C8D33"" data-page-number=""7"" lang="""">
	</div>
These are similar but already have game-theme classes
	<div class=""bloom-page simple-comprehension-quiz bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage Device16x9Landscape bloom-monolingual side-right game-theme-blue-on-white"" id=""5cae7a40-358c-47ad-a76f-9cab976ea5a9"" data-page="""" data-analyticscategories=""comprehension"" data-reader-version=""2"" data-pagelineage=""F125A8B6-EA15-4FB7-9F8D-271D7B3C8D4D"" data-page-number=""5"" lang="""">
	</div>
    <div class=""bloom-page bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage Device16x9Landscape bloom-monolingual side-right game-theme-red-on-white"" id=""1c79ce8d-e7c5-4be6-b32f-7f8c5cc3045e"" data-page="""" data-analyticscategories=""simple-dom-choice"" data-activity=""simple-dom-choice"" data-pagelineage=""3325A8B6-EA15-4FB7-9F8D-271D7B3C8D33"" data-page-number=""7"" lang="""">
	</div>

</body></html>"
            );

            //SUT
            storage.MigrateToLevel6LegacyActivities();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("6"));
            var quiz = storage.Dom.SelectSingleNode("//*[@data-activity='simple-checkbox-quiz']");
            Assert.That(quiz, Is.Not.Null, "data-activity was not added to quiz");
            Assert.That(quiz.GetAttribute("data-tool-id"), Is.EqualTo("game"));
            Assert.That(quiz.HasClass("game-theme-red-on-white"));

            var choice = storage.Dom.SelectSingleNode("//*[@data-activity='simple-dom-choice']");
            Assert.That(choice, Is.Not.Null);
            Assert.That(choice.GetAttribute("data-tool-id"), Is.EqualTo("game"));
            Assert.That(choice.HasClass("game-theme-white-and-orange-on-blue"));

            var quiz2 = storage.Dom.SelectSingleNode(
                "//*[@id='5cae7a40-358c-47ad-a76f-9cab976ea5a9']"
            );
            Assert.That(quiz2.HasClass("game-theme-blue-on-white"));
            Assert.That(quiz2.HasClass("game-theme-red-on-white"), Is.False);

            var choice2 = storage.Dom.SelectSingleNode(
                "//*[@id='1c79ce8d-e7c5-4be6-b32f-7f8c5cc3045e']"
            );
            Assert.That(choice2.HasClass("game-theme-red-on-white"));
            Assert.That(choice2.HasClass("game-theme-white-and-orange-on-blue"), Is.False);
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_UpdatesToBloomCanvas()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='6'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-canvas-element' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'>
                <div class= 'bloom-imageContainer'>
                    <img src='rubbish' />
                </div>
            </div>
			<svg class='comical-generated' />
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToLevel7BloomCanvas();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("7"));
            AssertThatXmlIn
                .Dom(storage.Dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@class='bloom-page']/div[@class='bloom-canvas']/div[@class='bloom-canvas-element']/div[@class='bloom-imageContainer']/img[@src='rubbish']",
                    1
                );
        }

        /// <summary>
        /// The inline image wrapper has its own class, bloom-inlineImage, so that the level-7
        /// migration that renames bloom-imageContainer to bloom-canvas leaves it alone. This test
        /// checks that a bloom-imageContainer on the same page is renamed, which shows the
        /// migration ran, and that the wrapper and its img are unchanged.
        /// </summary>
        [Test]
        public void MigrateToLevel7BloomCanvas_LeavesInlineImageAlone()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='6'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer' id='shouldBeRenamed'>
			<img src='rubbish' />
		</div>
		<div class='bloom-translationGroup'>
			<div class='bloom-editable normal-style' lang='en' contenteditable='true'>
				<div class='bloom-inlineImage bloom-inlineImageRight bloom-keepFirstInField bloom-preventRemoval'
					 id='inlineWrapper' contenteditable='false' style='--inline-image-width: 40%; --inline-image-offset: 120px'>
					<img src='flower.jpg' />
				</div>
				<p>Text that wraps around the image.</p>
			</div>
		</div>
	</div>
</body></html>"
            );

            // Sanity check the starting state: one imageContainer, one inline image wrapper, no bloom-canvas.
            Assert.That(
                storage.Dom.SelectSingleNode("//*[@id='shouldBeRenamed']").GetAttribute("class"),
                Is.EqualTo("bloom-imageContainer")
            );
            AssertThatXmlIn
                .Dom(storage.Dom.RawDom)
                .HasNoMatchForXpath("//div[contains(@class,'bloom-canvas')]");

            //SUT
            storage.MigrateToLevel7BloomCanvas();

            //Verification
            Assert.That(storage.Dom.GetMetaValue("maintenanceLevel", "0"), Is.EqualTo("7"));
            // The migration ran, so the bloom-imageContainer is now a bloom-canvas.
            var migrated = storage.Dom.SelectSingleNode("//*[@id='shouldBeRenamed']");
            Assert.That(migrated.GetAttribute("class"), Does.Contain("bloom-canvas"));
            Assert.That(migrated.GetAttribute("class"), Does.Not.Contain("bloom-imageContainer"));

            // The inline image wrapper is exactly as it was.
            var wrapper = storage.Dom.SelectSingleNode("//*[@id='inlineWrapper']");
            var classes = wrapper.GetAttribute("class");
            Assert.That(classes, Does.Contain("bloom-inlineImage"));
            Assert.That(classes, Does.Contain("bloom-inlineImageRight"));
            Assert.That(classes, Does.Contain("bloom-keepFirstInField"));
            Assert.That(classes, Does.Contain("bloom-preventRemoval"));
            Assert.That(
                classes,
                Does.Not.Contain("bloom-canvas"),
                "the migration must not turn the inline image wrapper into a bloom-canvas"
            );
            Assert.That(wrapper.GetAttribute("contenteditable"), Is.EqualTo("false"));
            Assert.That(wrapper.GetAttribute("style"), Does.Contain("--inline-image-width: 40%"));
            AssertThatXmlIn
                .Dom(storage.Dom.RawDom)
                .HasSpecifiedNumberOfMatchesForXpath(
                    "//div[@id='inlineWrapper']/img[@src='flower.jpg']",
                    1
                );
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_EnsuresImgAtStartOfImageContainer()
        {
            // Since the migration starts before level 7, we use imageContainer instead of bloom-canvas
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='2'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-textOverPicture'/>
			<div class='bloom-textOverPicture'/>
			<img src='rubbish' id='moveMe' />
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToMediaLevel1ShrinkLargeImages();
            storage.MigrateToLevel2RemoveTransparentComicalSvgs();
            storage.MigrateToLevel3PutImgFirst();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            // Since we only migrated as far as 3, the bloom-canvas is still bloom-imageContainer.
            var bloomCanvas = storage.Dom.SelectSingleNode("//*[@class='bloom-imageContainer']");
            Assert.That(bloomCanvas, Is.Not.Null);
            var firstChild =
                bloomCanvas.ChildNodes.FirstOrDefault(x => x is SafeXmlElement) as SafeXmlElement;
            Assert.That(firstChild.GetAttribute("id"), Is.EqualTo("moveMe"));
            Assert.That(maintLevel, Is.GreaterThanOrEqualTo("3"));
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_DoesNotDeleteSVGIfOtherStylePresent()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='1'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
			<svg class='comical-generated'/>
			<div class='bloom-textOverPicture' data-bubble='{`version`:`1.0`,`tails`:[{`tipX`:5.5,`tipY`:99,`midpointX`:5.1,`midpointY`:1.95,`joiner`:true,`autoCurve`:true}],`level`:1,`style`:`speech`,`order`:2}'/>
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToMediaLevel1ShrinkLargeImages();
            storage.MigrateToLevel2RemoveTransparentComicalSvgs();
            storage.MigrateToLevel3PutImgFirst();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.GreaterThanOrEqualTo("2"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//*[@class='comical-generated']").Count,
                Is.EqualTo(1)
            );
        }

        [TestCase("color: blue; bottom: 10%;")]
        [TestCase("bottom: 11%; color: blue;")]
        [TestCase("bottom: 12%; color: blue")]
        [TestCase("  bottom:13%;  color : blue;  ")]
        [TestCase("color: blue; left: 10%;")]
        public void FixProblematicSplitPaneMarginBoxes_RemovesBottomLeftAndClass(
            string originalStyle
        )
        {
            var storage = GetInitialStorageWithCustomHtml(
                @$"<html><head></head><body>
<div class='bloom-page'><div class='split-pane-component marginBox' style='{originalStyle}'><div class='split-pane'>content</div></div></div>
</body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            var marginBox = storage.Dom.SelectSingleNode("//div[contains(@class,'marginBox')]");
            Assert.That(marginBox, Is.Not.Null);
            Assert.That(marginBox.GetAttribute("class"), Does.Not.Contain("split-pane-component"));
            Assert.That(
                marginBox.GetAttribute("style"),
                Is.EqualTo("color: blue").Or.EqualTo("color : blue")
            );
        }

        [Test]
        public void FixProblematicSplitPaneMarginBoxes_RemovesClassEvenWithoutStyle()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head></head><body>
<div class='bloom-page'><div class='marginBox split-pane-component'><div class='split-pane'>content</div></div></div>
</body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            var marginBox = storage.Dom.SelectSingleNode("//div[contains(@class,'marginBox')]");
            Assert.That(marginBox, Is.Not.Null);
            Assert.That(marginBox.GetAttribute("class"), Does.Not.Contain("split-pane-component"));
            Assert.That(marginBox.HasAttribute("style"), Is.False);
        }

        [Test]
        public void FixProblematicSplitPaneMarginBoxes_RemovesStyleAttributeWhenOnlyBottom()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head></head><body>
<div class='bloom-page'><div class='marginBox split-pane-component' style='bottom: 42%;'><div class='split-pane'>content</div></div></div>
</body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            var marginBox = storage.Dom.SelectSingleNode("//div[contains(@class,'marginBox')]");
            Assert.That(marginBox, Is.Not.Null);
            Assert.That(marginBox.GetAttribute("class"), Does.Not.Contain("split-pane-component"));
            Assert.That(marginBox.GetOptionalStringAttribute("style", null), Is.Null.Or.Empty);
        }

        [Test]
        public void FixProblematicSplitPaneMarginBoxes_PreservesOtherStylesWhenNoBottomOrLeft()
        {
            const string originalStyle = "top: 5%; border-bottom: 1px solid black;";
            var storage = GetInitialStorageWithCustomHtml(
                $"<html><head></head><body>"
                    + "<div class='bloom-page'><div class='marginBox split-pane-component' style='"
                    + originalStyle
                    + "'><div class='split-pane'>content</div></div></div></body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            var marginBox = storage.Dom.SelectSingleNode("//div[contains(@class,'marginBox')]");
            Assert.That(marginBox, Is.Not.Null);
            Assert.That(marginBox.GetAttribute("class"), Does.Not.Contain("split-pane-component"));
            Assert.That(marginBox.GetAttribute("style"), Is.EqualTo(originalStyle));
        }

        [Test]
        public void FixProblematicSplitPaneMarginBoxes_RemovesStyleAttributeWhenOnlyLeft()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head></head><body>
<div class='bloom-page'><div class='marginBox split-pane-component' style='left: 42%;'><div class='split-pane'>content</div></div></div>
</body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            var marginBox = storage.Dom.SelectSingleNode("//div[contains(@class,'marginBox')]");
            Assert.That(marginBox, Is.Not.Null);
            Assert.That(marginBox.GetAttribute("class"), Does.Not.Contain("split-pane-component"));
            Assert.That(marginBox.GetOptionalStringAttribute("style", null), Is.Null.Or.Empty);
        }

        [Test]
        public void FixProblematicSplitPaneMarginBoxes_IgnoresElementsWithoutRequiredChild()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head></head><body>
<div class='bloom-page'>
    <div class='marginBox split-pane-component' style='bottom: 42%;'>No direct split-pane child</div>
    <div class='marginBox split-pane-component' style='left: 42%;'><div class='other-class'>Wrong child class</div></div>
</div>
</body></html>"
            );

            storage.FixProblematicSplitPaneMarginBoxes();

            // Both elements should remain unchanged because they don't have the required direct child div with split-pane class
            var marginBoxes = storage.Dom.SafeSelectNodes("//div[contains(@class,'marginBox')]");
            Assert.That(marginBoxes.Count, Is.EqualTo(2));

            foreach (SafeXmlElement marginBox in marginBoxes)
            {
                Assert.That(marginBox.GetAttribute("class"), Does.Contain("split-pane-component"));
                Assert.That(marginBox.HasAttribute("style"), Is.True);
            }
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_HandlesMultipleSVGs()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='1'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
			<svg class='comical-generated'/>
			<div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
		</div>
		<div class='bloom-imageContainer'>
			<svg class='comical-generated'/>
			<div class='bloom-textOverPicture' data-bubble='{`version`:`1.0`,`tails`:[{`tipX`:5.5,`tipY`:99,`midpointX`:5.1,`midpointY`:1.95,`joiner`:true,`autoCurve`:true}],`level`:1,`style`:`speech`,`order`:2}'/>
			<div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToMediaLevel1ShrinkLargeImages();
            storage.MigrateToLevel2RemoveTransparentComicalSvgs();
            storage.MigrateToLevel3PutImgFirst();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.GreaterThanOrEqualTo("2"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//*[@class='comical-generated']").Count,
                Is.EqualTo(1)
            );
        }

        [Test]
        public void MigrateToLevel14CoverIsImageToCustomLayout_ConvertsCoverClassAndCompletes()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div class='bloom-page cover cover-is-image outsideFrontCover'></div>
</body></html>"
            );

            storage.BookInfo.AppearanceSettings.UpdateFromDynamic(
                new Newtonsoft.Json.Linq.JObject { ["coverIsImage"] = true }
            );

            storage.MigrateToLevel14CoverIsImageToCustomLayout(null);

            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("14"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'cover-is-image')]").Count,
                Is.EqualTo(0)
            );
            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'bloom-customLayout')]").Count,
                Is.EqualTo(1)
            );
            var appearanceProperties = (System.Collections.Generic.IDictionary<string, object>)
                storage.BookInfo.AppearanceSettings.TestOnlyPropertiesAccess;
            Assert.That(appearanceProperties.ContainsKey("coverIsImage"), Is.False);
        }

        [Test]
        public void MigrateToLevel14CoverIsImageToCustomLayout_WhenClassMissingButSettingPresent_MarksOutsideFrontCoverCustomLayout()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div class='bloom-page cover outsideFrontCover'></div>
</body></html>"
            );

            storage.BookInfo.AppearanceSettings.UpdateFromDynamic(
                new Newtonsoft.Json.Linq.JObject { ["coverIsImage"] = true }
            );

            storage.MigrateToLevel14CoverIsImageToCustomLayout(null);

            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[contains(@class,'outsideFrontCover') and contains(@class,'bloom-customLayout')]"
                    )
                    .Count,
                Is.EqualTo(1)
            );
            var appearanceProperties = (System.Collections.Generic.IDictionary<string, object>)
                storage.BookInfo.AppearanceSettings.TestOnlyPropertiesAccess;
            Assert.That(appearanceProperties.ContainsKey("coverIsImage"), Is.False);
        }

        [Test]
        public void MigrateToLevel14CoverIsImageToCustomLayout_WhenSettingIsFalse_RemovesPropertyWithoutConvertingCover()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div class='bloom-page cover cover-is-image outsideFrontCover'></div>
</body></html>"
            );

            storage.BookInfo.AppearanceSettings.UpdateFromDynamic(
                new Newtonsoft.Json.Linq.JObject { ["coverIsImage"] = false }
            );

            storage.MigrateToLevel14CoverIsImageToCustomLayout(null);

            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'cover-is-image')]").Count,
                Is.EqualTo(1)
            );
            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'bloom-customLayout')]").Count,
                Is.EqualTo(0)
            );
            var appearanceProperties = (System.Collections.Generic.IDictionary<string, object>)
                storage.BookInfo.AppearanceSettings.TestOnlyPropertiesAccess;
            Assert.That(appearanceProperties.ContainsKey("coverIsImage"), Is.False);
            Assert.That(storage.Dom.GetMetaValue("maintenanceLevel", "0"), Is.EqualTo("14"));
        }

        // The level-12 migration writes the book's appearance CSS while coverIsImage is still among
        // the appearance properties, because the level-14 migration that removes it comes later.
        // (BL-17500)
        [Test]
        public void MigrateToLevel12PageNumberPosition_WhenAppearanceHasLegacyCoverIsImage_ReportsNoProblem()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='10'></meta>
</head><body>
<div class='bloom-page cover outsideFrontCover'></div>
</body></html>"
            );
            RobustFile.WriteAllText(
                AppearanceSettings.AppearanceJsonPath(_folder.Path),
                "{\"cssThemeName\":\"default\",\"coverIsImage\":true,\"pageNumber-show\":false}"
            );
            var cssPath = AppearanceSettings.AppearanceCssPath(_folder.Path);
            RobustFile.Delete(cssPath);
            NonFatalProblem.LastNonFatalProblemReported = null;

            storage.MigrateToLevel12PageNumberPosition();

            Assert.That(
                RobustFile.Exists(cssPath),
                Is.True,
                "Sanity check: the migration should have written the appearance CSS"
            );
            var appearanceProperties =
                (IDictionary<string, object>)
                    storage.BookInfo.AppearanceSettings.TestOnlyPropertiesAccess;
            Assert.That(
                appearanceProperties.ContainsKey("coverIsImage"),
                Is.True,
                "Sanity check: coverIsImage should still be there for the level-14 migration"
            );
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }

        [Test]
        public void RestoreStuffBeforeMigration_WhenLegacyCoverCaptured_RestoresOutsideFrontCoverMarginBoxContent()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div class='bloom-page cover cover-is-image outsideFrontCover'>
  <div class='marginBox'><div class='original-content'>original</div></div>
</div>
</body></html>"
            );

            storage.CaptureInitialStateForMigration();

            var currentOutsideFrontCover = storage
                .Dom.SafeSelectNodes("//div[contains(@class,'outsideFrontCover')]")
                .Cast<SafeXmlElement>()
                .First();
            currentOutsideFrontCover.RemoveClass("cover-is-image");
            var currentMarginBox = BookStorage.GetMarginBox(currentOutsideFrontCover);
            currentMarginBox.InnerXml = "<div class='replacement-content'>replacement</div>";

            storage.RestoreStuffBeforeMigration();

            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[contains(@class,'outsideFrontCover')]//div[contains(@class,'original-content')]"
                    )
                    .Count,
                Is.EqualTo(1)
            );
            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[contains(@class,'outsideFrontCover')]//div[contains(@class,'replacement-content')]"
                    )
                    .Count,
                Is.EqualTo(0)
            );
        }

        [Test]
        public void RestoreStuffBeforeMigration_WhenNoLegacyCoverCaptured_DoesNothing()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div class='bloom-page cover outsideFrontCover'>
  <div class='marginBox'><div class='replacement-content'>replacement</div></div>
</div>
</body></html>"
            );

            storage.CaptureInitialStateForMigration();
            storage.RestoreStuffBeforeMigration();

            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[contains(@class,'outsideFrontCover')]//div[contains(@class,'replacement-content')]"
                    )
                    .Count,
                Is.EqualTo(1)
            );
        }

        [Test]
        public void MigrateToLevel14CoverIsImageToCustomLayout_WithBookData_SavesCustomLayoutContentInDataDiv()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div id='bloomDataDiv'></div>
<div class='bloom-page cover cover-is-image outsideFrontCover bloom-customLayout' data-custom-layout-id='outsideFrontCoverCustom'>
  <div class='marginBox'><p>Cover custom text</p></div>
</div>
</body></html>"
            );

            storage.BookInfo.AppearanceSettings.UpdateFromDynamic(
                new Newtonsoft.Json.Linq.JObject { ["coverIsImage"] = true }
            );
            var bookData = new BookData(storage.Dom, storage.CollectionSettings, _ => { });

            storage.MigrateToLevel14CoverIsImageToCustomLayout(bookData);

            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[@id='bloomDataDiv']/div[@data-book='outsideFrontCoverCustom' and @lang='*' and contains(.,'Cover custom text')]"
                    )
                    .Count,
                Is.EqualTo(1)
            );
        }

        [Test]
        public void MigrateToLevel14CoverIsImageToCustomLayout_WithBookData_PerformsFullLegacyCoverMigration()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"<html><head>
<meta name='maintenanceLevel' content='13'></meta>
</head><body>
<div id='bloomDataDiv'></div>
<div class='bloom-page cover cover-is-image outsideFrontCover' data-custom-layout-id='outsideFrontCoverCustom'>
  <div class='marginBox'><p>Cover custom text</p></div>
</div>
</body></html>"
            );

            storage.BookInfo.AppearanceSettings.UpdateFromDynamic(
                new Newtonsoft.Json.Linq.JObject { ["coverIsImage"] = true }
            );
            var bookData = new BookData(storage.Dom, storage.CollectionSettings, _ => { });

            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'cover-is-image')]").Count,
                Is.EqualTo(1)
            );
            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'bloom-customLayout')]").Count,
                Is.EqualTo(0)
            );

            storage.MigrateToLevel14CoverIsImageToCustomLayout(bookData);

            Assert.That(storage.Dom.GetMetaValue("maintenanceLevel", "0"), Is.EqualTo("14"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//div[contains(@class,'cover-is-image')]").Count,
                Is.EqualTo(0)
            );
            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[contains(@class,'outsideFrontCover') and contains(@class,'bloom-customLayout') and @data-custom-layout-id='outsideFrontCoverCustom']"
                    )
                    .Count,
                Is.EqualTo(1)
            );
            Assert.That(
                storage
                    .Dom.SafeSelectNodes(
                        "//div[@id='bloomDataDiv']/div[@data-book='outsideFrontCoverCustom' and @lang='*' and contains(.,'Cover custom text')]"
                    )
                    .Count,
                Is.EqualTo(1)
            );
            var appearanceProperties = (System.Collections.Generic.IDictionary<string, object>)
                storage.BookInfo.AppearanceSettings.TestOnlyPropertiesAccess;
            Assert.That(appearanceProperties.ContainsKey("coverIsImage"), Is.False);
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_DoesNothingIfAlreadyProcessed()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='2'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer'>
			<div class='bloom-textOverPicture' data-bubble='{`version`:`1.0`,`level`:1,`style`:`none`,`backgroundColors`:[`#e09494`],`tails`:[]}'/>
			<svg class='comical-generated' />
		</div>
	</div>
</body></html>"
            );

            //SUT
            storage.MigrateToMediaLevel1ShrinkLargeImages();
            storage.MigrateToLevel2RemoveTransparentComicalSvgs();
            storage.MigrateToLevel3PutImgFirst();

            //Verification
            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.GreaterThanOrEqualTo("2"));
            Assert.That(
                storage.Dom.SafeSelectNodes("//*[@class='comical-generated']").Count,
                Is.EqualTo(1)
            );
        }

        [Test]
        public void ShowAccessDeniedHtml_SetsErrorMessagesHtmlCorrectly()
        {
            var storage = GetInitialStorage();
            var exception = new UnauthorizedAccessException(
                "Access to the path 'blah blah' is denied."
            );

            //SUT
            storage.ShowAccessDeniedErrorHtml(exception);

            //Verification
            // Note: This expectation is based on the localized English text of several strings.
            // Hope neither the language nor localizations change...
            string expectedHtml =
                "See <a href='"
                + BookStorage.kFileAccessPermissionHelpUrl
                + "'>"
                + BookStorage.kFileAccessPermissionHelpUrl
                + "</a>.<br />Your computer denied Bloom access to the book. You may need technical help in setting the operating system permissions for this file.<br />Access to the path &#39;blah blah&#39; is denied.";
            Assert.That(storage.ErrorMessagesHtml, Is.EqualTo(expectedHtml));
        }

        [Test]
        public void GetUniqueFolderPath_templateUsedNoNumberNecessary_returnsUnnumberedPath()
        {
            using (
                var directory = new SIL.TestUtilities.TemporaryFolder(
                    "BookStorageTests_getUniqueFolderPath"
                )
            )
            {
                string unnumberedName = "Moon & Cap (before import overwrite)";
                string template = "Moon & Cap (before import overwrite-{0})";
                string dir1 = BookStorage.GetUniqueFolderPath(
                    directory.Path,
                    unnumberedName,
                    template
                );
                Assert.That(
                    dir1,
                    Is.EqualTo(Path.Combine(directory.Path, "Moon & Cap (before import overwrite)"))
                );
            }
        }

        [Test]
        public void GetUniqueFolderPath_templateUsedNumberNecessary_returnsNumberdPath()
        {
            using (
                var directory = new SIL.TestUtilities.TemporaryFolder(
                    "BookStorageTests_getUniqueFolderPath"
                )
            )
            {
                string unnumberedName = "Moon & Cap (before import overwrite)";
                string template = "Moon & Cap (before import overwrite-{0})";
                Directory.CreateDirectory(Path.Combine(directory.Path, unnumberedName));
                string dir2 = BookStorage.GetUniqueFolderPath(
                    directory.Path,
                    unnumberedName,
                    template
                );
                Assert.That(
                    dir2,
                    Is.EqualTo(
                        Path.Combine(directory.Path, "Moon & Cap (before import overwrite-2)")
                    )
                );
            }
        }

        [Test]
        public void GetUniqueFolderPath_badTemplateUsed_throwsException()
        {
            using (
                var directory = new SIL.TestUtilities.TemporaryFolder(
                    "BookStorageTests_getUniqueFolderPath"
                )
            )
            {
                string unnumberedName = "Moon & Cap (before import overwrite)";
                string template = "Moon & Cap (before import overwrite-)";
                Directory.CreateDirectory(Path.Combine(directory.Path, unnumberedName));
                Directory.CreateDirectory(Path.Combine(directory.Path, template));
                TestDelegate systemUnderTest = () =>
                {
                    BookStorage.GetUniqueFolderPath(directory.Path, unnumberedName, template);
                };

                Assert.Throws(typeof(System.ArgumentException), systemUnderTest);
            }
        }

        [Test]
        [TestCase("foo.html", true)]
        [TestCase("foo.htm", true)]
        [TestCase("My Htm file test book1.htm", true)]
        [TestCase("My Htm file test book1.html", true)]
        [TestCase("ReadMe-en.htm", false)]
        [TestCase("Readme-fr.htm", false)]
        [TestCase("configuration.htm", false)]
        public void FindDeletableHtmFiles_DeletesTheRightFiles(string fileName, bool expectToDelete)
        {
            const string folderAndCorrectFilename = "My Htm file test book";
            using (
                var directory = new TemporaryFolder(
                    "BookStorageTests_FindDeletableHtmFiles_DeletesTheRightFiles"
                )
            )
            {
                var bookFolderPath = Path.Combine(directory.Path, folderAndCorrectFilename);
                Directory.CreateDirectory(bookFolderPath);
                var correctFilePath = Path.Combine(
                    bookFolderPath,
                    folderAndCorrectFilename + ".htm"
                );
                File.WriteAllText(
                    correctFilePath,
                    "This is the correct filename and directory for this test book."
                );
                var testFilePath = Path.Combine(bookFolderPath, fileName);
                File.WriteAllText(
                    testFilePath,
                    "This is the contents for the current testcase file."
                );

                // SUT
                var results = BookStorage.FindDeletableHtmFiles(bookFolderPath);

                Assert.IsFalse(results.Contains(correctFilePath)); // don't delete the right .htm file!
                Assert.IsTrue(
                    expectToDelete
                        ? results.Contains(testFilePath)
                        : !results.Contains(testFilePath)
                );
            }
        }

        [Test]
        public void EnsureHasLinksToStylesheets_MakesExpectedChanges_OnlyToArgumentDom()
        {
            var storage = GetInitialStorageWithCustomHtml(
                "<html><head><link rel='stylesheet' href='Rubbish-xmatter.css' type='text/css' /><link rel='stylesheet' href='CustomBookStyles.css' type='text/css' /></head><body><div class='bloom-page'></div></body></html>"
            );
            var dom = new HtmlDom(storage.Dom.RawDom);
            var html = dom.RawDom.OuterXml;
            storage.EnsureHasLinksToStylesheets(dom);
            Assert.That(storage.Dom.RawDom.OuterXml, Is.EqualTo(html)); // should not have modified the built-in dom!
            var assertThatDom = AssertThatXmlIn.Dom(dom.RawDom);
            // Should have added various standard links
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//link[contains(@href, 'origami')]",
                1
            );
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//link[contains(@href, 'basePage')]", // currently typically legacy, but it should have SOME basePage link
                1
            );
            // Should have removed the rubbish one
            assertThatDom.HasNoMatchForXpath("//link[contains(@href, 'Rubbish')]");
            // And this empty book has no reason to link to CustomBookStyles.css
            assertThatDom.HasNoMatchForXpath("//link[contains(@href, 'CustomBookStyles')]");
        }

        [Test]
        public void PerformNecessaryMaintenanceOnBook_MigratesTextOverPictureEtcToCanvasElement()
        {
            var storage = GetInitialStorageWithCustomHtml(
                @"
<html><head>
	<link rel='stylesheet' href='Basic Book.css' type='text/css' />
	<meta name='maintenanceLevel' content='4'></meta>
</head>
<body>
	<div class='bloom-page'>
		<div class='bloom-imageContainer hasOverlay'>
			<div class='bloom-textOverPicture bloom-backgroundImage' data-bubble-id='q9p48jh7' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
            </div>
            <div class='bloom-textOverPicture' data-bubble='"
                    + MinimalDataBubbleValue
                    + @"'/>
</div>
	</div>
</body></html>"
            );
            // When we change metadata ID
            var metaData = new BookMetaData();
            metaData.CurrentTool = "overlayTool"; // obsolete
            var state = ToolboxToolState.CreateFromToolId("overlay");
            metaData.ToolStates = new List<ToolboxToolState>(new[] { state });
            metaData.WriteToFolder(storage.FolderPath);

            var maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            ;
            Assert.That(maintLevel, Is.EqualTo("4"));

            //SUT
            storage.MigrateToLevel5CanvasElement();

            //Verification
            maintLevel = storage.Dom.GetMetaValue("maintenanceLevel", "0");
            Assert.That(maintLevel, Is.EqualTo("5"));
            var assertThatDom = AssertThatXmlIn.Dom(storage.Dom.RawDom);
            assertThatDom.HasNoMatchForXpath("//div[@class='bloom-textOverPicture']");
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[@class='bloom-canvas-element']",
                1
            );
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[@class='bloom-canvas-element bloom-backgroundImage']",
                1
            );

            assertThatDom.HasNoMatchForXpath("//div[@class='bloom-imageContainer hasOverlay']");
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[@class='bloom-imageContainer bloom-has-canvas-element']",
                1
            );

            assertThatDom.HasNoMatchForXpath("//div[@data-bubble-id]");
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[@data-draggable-id='q9p48jh7']",
                1
            );

            // When we change metadata ID
            //var metaData2 = BookMetaData.FromFolder(storage.FolderPath);
            //Assert.That(metaData2.CurrentTool, Is.EqualTo("canvasElementTool"));
            //Assert.That(metaData2.ToolStates.Count, Is.EqualTo(1));
            //Assert.That(metaData2.ToolStates[0].ToolId, Is.EqualTo("canvasElement"));
        }

        [Test]
        public void MigrateToLevel8RemoveEnterpriseOnly_WorksForGames()
        {
            var threeGamesHtml =
                @"<html>
  <head></head>
  <body>
    <div class=""bloom-page simple-comprehension-quiz bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage game-theme-red-on-white side-left Device16x9Landscape bloom-monolingual"" id=""2578f51a-d48c-458e-b658-892963b242a8"" data-page="""" data-reader-version=""2"" data-pagelineage=""F125A8B6-EA15-4FB7-9F8D-271D7B3C8D4D"" data-page-number=""1"" lang=""""
         data-analyticscategories=""comprehension"" data-activity=""simple-checkbox-quiz"" data-tool-id=""game"">
      <div class=""marginBox"">
        <div class=""quiz"">
          <div class=""bloom-translationGroup bloom-ignoreChildrenForBookLanguageList"" data-default-languages=""auto"" style=""font-size: 26.6667px;"" data-hasqtip=""true"" aria-describedby=""qtip-0"">
            <div class=""bloom-editable QuizHeader-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-collection=""simpleComprehensionQuizHeading"" data-languagetipcontent=""English"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"">
              <p>Check Your Understanding</p>
            </div>
          </div>
          <div class=""bloom-translationGroup"" data-default-languages=""auto"" data-hint=""Put a comprehension question here"" style=""font-size: 16px;"" data-hasqtip=""true"" aria-describedby=""qtip-1"">
            <div class=""bloom-editable QuizQuestion-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-languagetipcontent=""English"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"">
              <p>Why is there air?</p>
            </div>
          </div>
          <div class=""checkbox-and-textbox-choice"">
            <input class=""styled-check-box"" type=""checkbox"" name=""Correct"" />
            <div class=""bloom-translationGroup"" data-default-languages=""auto"" data-hint=""Put a possible answer here. Check it if it is correct."" style=""font-size: 16px;"" data-hasqtip=""true"" aria-describedby=""qtip-2"">
              <div class=""bloom-editable QuizAnswer-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-languagetipcontent=""English"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"">
                <p>To inflate basketballs</p>
              </div>
            </div>
            <div class=""placeToPutVariableCircle""></div>
          </div>
          <div class=""checkbox-and-textbox-choice"">
            <input class=""styled-check-box"" type=""checkbox"" name=""Correct"" />
            <div class=""bloom-translationGroup"" data-default-languages=""auto"" data-hint=""Put a possible answer here. Check it if it is correct."" style=""font-size: 16px;"" data-hasqtip=""true"" aria-describedby=""qtip-7"">
              <div class=""bloom-editable QuizAnswer-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-languagetipcontent=""English"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"">
                <p>None of the above</p>
              </div>
            </div>
            <div class=""placeToPutVariableCircle""></div>
          </div><script src=""simpleComprehensionQuiz.js""></script>
        </div>
      </div>
    </div>
    <div class=""bloom-page bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage game-theme-white-and-orange-on-blue side-left Device16x9Landscape bloom-monolingual"" id=""52ed6f1e-0e04-4147-b7cd-84cf8bc5d084"" data-page="""" data-pagelineage=""3325A8B6-EA15-4FB7-9F8D-271D7B3C8D33"" data-page-number=""3"" lang=""""
         data-analyticscategories=""simple-dom-choice"" data-activity=""simple-dom-choice"" data-tool-id=""game"">
      <div class=""marginBox"">
        <div class=""bloom-translationGroup disableHighlight"" style=""font-size: 24px;"">
          <div class=""bloom-editable Prompt-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
            <p>Choose the matching word</p>
          </div>
        </div>
        <div class=""imageThenChoices"">
          <div class=""bloom-canvas bloom-has-canvas-element"" data-title=""Name: aor_Cat3.png"" title="""" data-imgsizebasedon=""321,220"">
            <div class=""bloom-canvas-element bloom-backgroundImage"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:1,`backgroundColors`:[`transparent`],`shadowOffset`:0}"" style=""width: 264.423px; top: 0px; left: 28.2885px; height: 220px;"">
              <div class=""bloom-imageContainer""><img src=""aor_Cat3.png"" alt="""" data-copyright=""Copyright SIL International 2009"" data-creator="""" data-license=""cc-by-sa"" /></div>
            </div>
          </div>
          <div class=""choices player-shuffle-buttons"">
            <div class=""player-button chosen-correct"" data-activityrole=""correct-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"" data-hasqtip=""true"">
                <label class=""bubble"" data-i18n=""SimpleChoiceActivity.CorrectAnswerIndicator"">Put the correct answer in this button. Bloom will shuffle the order later.</label>
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>cat</p>
                </div>
              </div>
            </div>
            <div class=""player-button"" data-activityrole=""wrong-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"">
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>dog</p>
                </div>
              </div>
            </div>
            <div class=""player-button"" data-activityrole=""wrong-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"">
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>cow</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class=""bloom-page customPage bloom-ignoreForReaderStats bloom-interactive-page enterprise-only no-margin-page numberedPage game-theme-blue-on-white side-left Device16x9Landscape bloom-monolingual"" id=""99006de3-9651-4e54-959b-195063ccb5be"" data-page="""" data-pagelineage=""3325A8B6-EA15-4FB7-9F8D-271D7B3C8D57;B902D56E-8AF7-43CF-9F2A-E473D0971CC7;F1F4090B-3383-4F36-870B-437B5CF84EA6"" data-page-number=""5"" lang="""" data-correct-sound=""correct_tada-fanfare-a_pixabay.webm"" data-wrong-sound=""wrong_twoDownElectronic2_pixabay.webm"" data-initial-page-orientation=""landscape""
         data-analyticscategories=""drag-activity"" data-activity=""drag-image-to-target"" data-tool-id=""game"">
      <div class=""marginBox"">
        <div class=""split-pane-component-inner"">
          <div class=""bloom-canvas bloom-has-canvas-element"" data-title=""For the current paper size: � The image container is 672 x 378 dots. � For print publications, you want between 300-600 DPI (Dots Per Inch). � An image with 2100 x 1182 dots would fill this container at 300 DPI."" title="""" data-imgsizebasedon=""672,378"">
            <div class=""bloom-canvas-element bloom-backgroundImage"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:1,`backgroundColors`:[`transparent`],`shadowOffset`:0}"" style="" width: 672px; top: 0px; left: 0px; height: 378px;"">
              <div class=""bloom-imageContainer"" data-title=""For the current paper size: � The image container is 652 x 358 dots. � For print publications, you want between 300-600 DPI (Dots Per Inch). � An image with 2038 x 1119 dots would fill this container at 300 DPI."" title=""For the current paper size: � The image container is 652 x 358 dots. � For print publications, you want between 300-600 DPI (Dots Per Inch). � An image with 2038 x 1119 dots would fill this container at 300 DPI.""><img src=""placeHolder.png"" style="" width: 672px; top: -141.088px; left: 0px;"" alt="""" /></div>
            </div>
            <div class=""bloom-canvas-element bloom-gif drag-item-correct"" style="" height: 220px; left: 370px; top: 70px; width: 230px; position: absolute;"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:14,`backgroundColors`:[`transparent`],`shadowOffset`:0}"">
              <div tabindex=""0"" class=""bloom-imageContainer"" title=""""><img src=""smiling-flowers.gif"" alt="""" data-copyright=""Copyright � 2025, Ilona Spaeder"" data-creator=""Ilona Spaeder"" data-license=""Custom License"" /></div>
            </div>
            <div class=""bloom-canvas-element bloom-passive-element"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:16,`backgroundColors`:[`transparent`],`shadowOffset`:0}"" style=""height: 35.5px;"" data-bloom-active=""true"">
              <div class=""bloom-translationGroup bloom-leadingElement"" data-default-languages=""V"" data-hasqtip=""true"" data-eager-placeholder-l10n-id=""EditTab.Toolbox.Games.Placeholder.DragPicturesToShadowsInstructions"" style=""font-size: 21.3333px;"" aria-describedby=""qtip-0"">
                <div class=""bloom-editable GameHeader-style"" lang=""z"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" style=""min-height: 32.01px;"" contenteditable=""true"">
                  <p></p>
                </div>
                <div class=""bloom-editable GameHeader-style bloom-visibility-code-on bloom-content1"" lang=""en"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" style=""min-height: 32.01px;"" contenteditable=""true"" data-bubble-alternate=""{`lang`:`en`,`style`:`height: 35.5px;`,`tails`:[]}"" data-languagetipcontent=""English"">
                  <p>Custom Game Instructions/Description</p>
                </div>
              </div>
            </div>
            <div class=""bloom-canvas-element bloom-gif drag-item-wrong"" style="" height: 220px; left: 370px; top: 70px; width: 220px; position: absolute;"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:18,`backgroundColors`:[`transparent`],`shadowOffset`:0}"">
              <div tabindex=""0"" class=""bloom-imageContainer"" title=""""><img src=""sad-face.gif"" alt="""" data-copyright=""Copyright � 2025, Ilona Spaeder"" data-creator=""Ilona Spaeder"" data-license=""Custom License"" /></div>
            </div>
          </div>
        </div>
        <button class=""check-button page-content game-button"" style=""right: 10px; bottom: 10px"">
          <img src=""Check%20Answer%20Symbol.svg"" alt="""" data-copyright="""" data-creator="""" data-license="""" />
        </button>
        <button class=""try-again-button page-content game-button"" style=""right: 130px; bottom: 10px"">
          <img src=""Try%20Again%20Symbol.svg"" alt="""" data-copyright="""" data-creator="""" data-license="""" />
        </button>
        <button class=""show-correct-button page-content game-button"" style=""right: 70px; bottom: 10px"">
          <img src=""Show%20Answer%20Symbol.svg"" alt="""" data-copyright="""" data-creator="""" data-license="""" />
        </button>
        <button class=""page-content page-turn-button turn-right"" style=""right: 10px; top: calc(50% - 12px)"">
          <img src=""Page%20Nav.svg"" alt="""" data-copyright="""" data-creator="""" data-license="""" />
        </button>
        <button class=""page-content page-turn-button turn-left"" style=""left: 10px; top: calc(50% - 12px)"">
          <img src=""Page%20Nav.svg"" alt="""" data-copyright="""" data-creator="""" data-license="""" />
        </button>
      </div>
    </div>
  </body>
</html>
";

            var storage = GetInitialStorageWithCustomHtml(threeGamesHtml);
            var assertThatDom = AssertThatXmlIn.Dom(storage.Dom.RawDom);

            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]",
                3
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class, 'bloom-page') and @data-feature]"
            );

            //SUT
            storage.MigrateToLevel8RemoveEnterpriseOnly();

            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]"
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and @data-feature]"
            );
        }

        [Test]
        public void MigrateToLevel8RemoveEnterpriseOnly_WorksForOverlay()
        {
            // One overlay page is marked enterprise-only, but the other is not.
            // This means that one page gets the data-feature attribute, and the other does not.
            var twoOverlayPagesHtml =
                @"<html>
  <head></head>
  <body>
    <div class=""bloom-page comic enterprise-only no-margin-page numberedPage customPage side-right Device16x9Landscape bloom-monolingual"" id=""f90e38ad-9c81-4c40-ad57-f5d0576aa2ae"" data-pagelineage=""adcd48df-e9ab-4a07-afd4-6a24d0398385;cc25eed1-74af-4d31-9120-aefd8d17205c"" data-page-number=""6"" data-page="""" lang="""" data-tool-id=""overlay"">
      <div class=""marginBox"">
        <div class=""split-pane-component-inner"">
          <div title="""" class=""bloom-has-canvas-element bloom-canvas"" data-title=""Name: Vacation 2010 481.jpg"" data-imgsizebasedon=""672,378"">
            <svg version=""1.1"" ></svg>
              <div class=""bloom-canvas-element bloom-backgroundImage"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:1,`backgroundColors`:[`transparent`],`shadowOffset`:0}"" style=""width: 504px; top: 0px; left: 84px; height: 378px;"">
              <div title=""Name: Vacation 2010 481.jpg"" class=""bloom-imageContainer"" data-title=""Name: Vacation 2010 481.jpg""><img src=""Vacation%202010%20481.jpg"" alt="""" data-copyright="""" data-creator="""" data-license="""" /></div>
            </div>
              <div class=""bloom-canvas-element"" style=""left: 284px; top: 331px; width: 140px; height: 30px; position: absolute;"" data-bubble=""{`version`:`1.0`,`style`:`caption`,`tails`:[],`level`:2,`backgroundColors`:[`#FFFFFF`,`#DFB28B`],`shadowOffset`:5}"" data-bloom-active=""true"">
              <div class=""bloom-translationGroup bloom-leadingElement"" data-default-languages=""V"" style=""font-size: 16px;"">
                <div class=""bloom-editable Bubble-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-bubble-alternate=""{`lang`:`en`,`style`:`left: 284px; top: 331px; width: 140px; height: 30px; position: absolute;`,`tails`:[]}"" data-languagetipcontent=""English"">
                  <p>Mount Rushmore</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class=""bloom-page numberedPage customPage bloom-combinedPage side-left Device16x9Landscape bloom-monolingual"" data-page="""" id=""956c0018-99b1-4277-9626-84282860875d"" data-pagelineage=""7b192144-527c-417c-a2cb-1fb5e78bf38a"" data-page-number=""7"" lang="""">
      <div class=""marginBox"">
        <div class=""split-pane vertical-percent"" style=""min-width: 0px;"">
          <div class=""split-pane-component position-left"" style=""right: 32.6176%;"">
            <div class=""split-pane-component-inner"" min-height=""60px 150px 250px"" min-width=""60px 150px"" style=""position: relative;"">
              <div class=""bloom-canvas bloom-leadingElement bloom-has-canvas-element"" data-imgsizebasedon=""438,328"" data-title=""Name: 100_1243.jpg"" title="""">
                <svg version=""1.1"" ></svg>
                <div class=""bloom-canvas-element bloom-backgroundImage"" data-bubble=""{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:1,`backgroundColors`:[`transparent`],`shadowOffset`:0}"" style=""width: 437.333px; left: 0.333333px; top: 0px; height: 328px;"">
                  <div class=""bloom-leadingElement bloom-imageContainer""><img src=""100_1243.jpg"" alt="""" data-copyright=""Copyright � 2010, Stephen McConnel"" data-creator=""Stephen McConnel"" data-license=""cc-by"" /></div>
                </div>
                <div class=""bloom-canvas-element"" style=""left: 270px; top: 30px; width: 150px; height: 27px;"" data-bubble=""{`version`:`1.0`,`style`:`speech`,`tails`:[{`tipX`:282,`tipY`:121,`midpointX`:301.5,`midpointY`:89,`autoCurve`:false}],`level`:2}"">
                  <div class=""bloom-translationGroup bloom-leadingElement"" data-default-languages=""V"" style=""font-size: 16px;"">
                    <div class=""bloom-editable Bubble-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-languagetipcontent=""English"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-bubble-alternate=""{`lang`:`en`,`style`:`left: 270px; top: 30px; width: 150px; height: 27px;`,`tails`:[{`tipX`:282,`tipY`:121,`midpointX`:301.5,`midpointY`:89,`autoCurve`:false}]}"">
                      <p>Look Ma, a human!</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div class=""split-pane-divider vertical-divider snapped"" title=""CTRL for precision. Double click to match previous page."" data-splitter-label="" Fit image 67.4%"" style=""right: 32.6176%;""></div>
          <div class=""split-pane-component position-right"" style=""width: 32.6176%;"">
            <div class=""split-pane-component-inner"" min-height=""60px 150px 250px"" min-width=""60px 150px"" style=""position: relative;"">
              <div class=""bloom-translationGroup bloom-trailingElement bloom-vertical-align-center"" data-default-languages=""auto"" style=""font-size: 16px;"">
                <div class=""bloom-editable normal-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" style=""min-height: 24px;"" data-languagetipcontent=""English"">
                  <p>Hiking along the trail in eastern Idaho a number of years ago...</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>
";
            var storage = GetInitialStorageWithCustomHtml(twoOverlayPagesHtml);
            var assertThatDom = AssertThatXmlIn.Dom(storage.Dom.RawDom);
            var xpathOverlay = FeatureRegistry
                .Features.Find(f => f.Feature == FeatureName.Canvas)
                .ExistsInPageXPath;

            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]",
                1
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class, 'bloom-page') and @data-feature]"
            );
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(xpathOverlay, 2);

            //SUT
            storage.MigrateToLevel8RemoveEnterpriseOnly();

            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]"
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and @data-feature]"
            );
            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(xpathOverlay, 2);
        }

        [Test]
        public void MigrateToLevel8RemoveEnterpriseOnly_WorksForWidget()
        {
            var oneWidgetPageHtml =
                @"<html>
  <head></head>
  <body>
    <div class=""bloom-page custom-widget-page customPage bloom-interactive-page enterprise-only no-margin-page numberedPage side-right Device16x9Landscape bloom-monolingual"" id=""4fdc1ae7-de23-47d4-8a1d-8e16d66d4682"" data-page="""" data-analyticscategories=""widget"" help-link=""https://docs.bloomlibrary.org/widgets"" data-pagelineage=""3a705ac1-c1f2-45cd-8a7d-011c009cf406"" data-page-number=""2"" lang="""">
      <div class=""marginBox"">
        <div class=""split-pane-component-inner"">
          <div class=""bloom-widgetContainer bloom-noWidgetSelected bloom-leadingElement""></div>
        </div>
      </div>
    </div>
  </body>
</html>
";
            var storage = GetInitialStorageWithCustomHtml(oneWidgetPageHtml);
            var assertThatDom = AssertThatXmlIn.Dom(storage.Dom.RawDom);

            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]",
                1
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class, 'bloom-page') and @data-feature]"
            );

            //SUT
            storage.MigrateToLevel8RemoveEnterpriseOnly();

            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]"
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and @data-feature]"
            );
        }

        [Test]
        public void MigrateToLevel8RemoveEnterpriseOnly_WorksForOldActivities()
        {
            var twoOldActivitiesHtml =
                @"<html>
  <head></head>
  <body>
    <div class=""bloom-page simple-comprehension-quiz bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage A5Portrait side-right bloom-monolingual"" id=""f4c1a8c0-1ffa-4527-a2ba-b1b69224fea3"" data-page="""" data-analyticscategories=""comprehension"" data-reader-version=""2"" data-pagelineage=""F125A8B6-EA15-4FB7-9F8D-271D7B3C8D4D"" data-page-number=""1"" lang="""">
      <div class=""marginBox"">
        <div class=""quiz"">
          <div class=""bloom-translationGroup bloom-ignoreChildrenForBookLanguageList"" data-default-languages=""auto"" style=""font-size: 26.6667px;"" data-hasqtip=""true"" aria-describedby=""qtip-0"">
            <div class=""bloom-editable QuizHeader-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" data-collection=""simpleComprehensionQuizHeading"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
              <p>Check Your Understanding</p>
            </div>
          </div>
          <div class=""bloom-translationGroup"" data-default-languages=""auto"" data-hint=""Put a comprehension question here"" style=""font-size: 16px;"" data-hasqtip=""true"" aria-describedby=""qtip-1"">
            <div class=""bloom-editable QuizQuestion-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
              <p>Why is there air?</p>
            </div>
          </div>
          <div class=""checkbox-and-textbox-choice correct-answer"">
            <input class=""styled-check-box"" type=""checkbox"" name=""Correct""></input>
            <div class=""bloom-translationGroup"" data-default-languages=""auto"">
              <div class=""bloom-editable QuizAnswer-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                <p>To blow up basketballs</p>
              </div>
            </div>
            <div class=""placeToPutVariableCircle""></div>
          </div>
          <div class=""checkbox-and-textbox-choice"">
            <input class=""styled-check-box"" type=""checkbox"" name=""Correct""></input>
            <div class=""bloom-translationGroup"" data-default-languages=""auto"">
              <div class=""bloom-editable QuizAnswer-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                <p>To blow down trees</p>
              </div>
            </div>
            <div class=""placeToPutVariableCircle""></div>
          </div>
          <div class=""checkbox-and-textbox-choice"">
            <input class=""styled-check-box"" type=""checkbox"" name=""Correct""></input>
            <div class=""bloom-translationGroup"" data-default-languages=""auto"">
              <div class=""bloom-editable QuizAnswer-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                <p>To hold up clouds</p>
              </div>
            </div>
            <div class=""placeToPutVariableCircle""></div>
          </div>
          <script src=""simpleComprehensionQuiz.js""></script>
        </div>
      </div>
    </div>
    <div class=""bloom-page bloom-ignoreForReaderStats bloom-interactive-page enterprise-only numberedPage A5Portrait side-left bloom-monolingual"" id=""d6d1d196-d521-4435-a517-c80b5c30453f"" data-page="""" data-analyticscategories=""simple-dom-choice"" data-activity=""simple-dom-choice"" data-pagelineage=""3325A8B6-EA15-4FB7-9F8D-271D7B3C8D33"" data-page-number=""4"" lang="""">
      <div class=""marginBox"">
        <div class=""bloom-translationGroup disableHighlight"" style=""font-size: 24px;"">
          <div class=""bloom-editable Prompt-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
            <p>Choose the matching word</p>
          </div>
        </div>
        <div class=""imageThenChoices"">
          <div class=""bloom-imageContainer"" title=""Name: aor_Cat3.png"">
            <img src=""aor_Cat3.png"" alt="""" data-copyright=""Copyright SIL International 2009"" data-creator="""" data-license=""cc-by-sa""></img>
          </div>
          <div class=""choices player-shuffle-buttons"">
            <div class=""player-button chosen-correct"" data-activityrole=""correct-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"" data-hasqtip=""true"">
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>cat</p>
                </div>
              </div>
            </div>
            <div class=""player-button"" data-activityrole=""wrong-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"">
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>cow</p>
                </div>
              </div>
            </div>
            <div class=""player-button"" data-activityrole=""wrong-answer"">
              <div class=""bloom-translationGroup bloom-ignoreOverflow"" data-default-languages=""L1"" style=""font-size: 41.3333px;"">
                <div class=""bloom-editable ButtonText-style bloom-visibility-code-on bloom-content1"" lang=""en"" contenteditable=""true"" tabindex=""0"" spellcheck=""false"" role=""textbox"" aria-label=""false"" data-languagetipcontent=""English"">
                  <p>dog</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </body>
</html>
";
            var storage = GetInitialStorageWithCustomHtml(twoOldActivitiesHtml);
            var assertThatDom = AssertThatXmlIn.Dom(storage.Dom.RawDom);

            assertThatDom.HasSpecifiedNumberOfMatchesForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]",
                2
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class, 'bloom-page') and @data-feature]"
            );

            //SUT
            storage.MigrateToLevel8RemoveEnterpriseOnly();

            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and contains(@class,'enterprise-only')]"
            );
            assertThatDom.HasNoMatchForXpath(
                "//div[contains(@class,'bloom-page') and @data-feature]"
            );
        }
    }
}
