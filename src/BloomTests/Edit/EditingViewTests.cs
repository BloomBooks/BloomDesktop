using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.CompilerServices;
using System.Text;
using Bloom;
using Bloom.Book;
using Bloom.Edit;
using Bloom.ImageProcessing;
using Bloom.web;
using Bloom.web.controllers;
using BloomTests.web.controllers;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.TestUtilities;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests for the parts of EditingView's Paste Image that run without a clipboard:
    /// ClipboardContentsSuggestImage, which decides (when the clipboard yielded no loadable
    /// image) whether the user nevertheless probably intended to paste an image, so we can show
    /// the more helpful "Bloom failed to interpret..." message instead of the generic "copy an
    /// image onto your clipboard first" one; and MakePngVersion, which converts a pasted TIFF or
    /// BMP file to PNG.
    /// </summary>
    [TestFixture]
    public class EditingViewTests
    {
        [TestCase("corrupt image.png")]
        [TestCase("photo.JPG")]
        [TestCase("drawing.webp")]
        public void ClipboardContentsSuggestImage_FileDropWithImageExtension_ReturnsTrue(
            string fileName
        )
        {
            var paths = new[]
            {
                @"C:\Users\someone\Documents\notes.txt",
                @"C:\Users\someone\Downloads\" + fileName,
            };
            Assert.That(EditingView.ClipboardContentsSuggestImage(paths, null), Is.True);
        }

        [Test]
        public void ClipboardContentsSuggestImage_FileDropWithoutImageExtension_ReturnsFalse()
        {
            var paths = new[] { @"C:\Users\someone\Documents\report.docx" };
            Assert.That(EditingView.ClipboardContentsSuggestImage(paths, null), Is.False);
        }

        [TestCase(@"C:\pictures\bird.png")]
        [TestCase(@"""C:\pictures\my bird.jpg""")] // Explorer "Copy as path" wraps in quotes
        [TestCase("https://example.com/images/bird.gif")]
        [TestCase("https://example.com/images/bird.png?width=800")] // URL query string ignored
        [TestCase("https://example.com/images/bird.gif#preview")] // URL fragment ignored
        [TestCase(@"C:\pictures\my#photo.png")] // '#' is legal in a Windows file name
        [TestCase(@"  C:\pictures\bird.tif  ")]
        public void ClipboardContentsSuggestImage_TextLooksLikeImagePath_ReturnsTrue(string text)
        {
            Assert.That(EditingView.ClipboardContentsSuggestImage(null, text), Is.True);
        }

        [TestCase("Just some ordinary text somebody copied")]
        [TestCase(@"C:\documents\story.docx")]
        [TestCase("https://example.com/some/page")]
        [TestCase("")]
        [TestCase(null)]
        public void ClipboardContentsSuggestImage_TextNotImageLike_ReturnsFalse(string text)
        {
            Assert.That(EditingView.ClipboardContentsSuggestImage(null, text), Is.False);
        }

        [Test]
        public void ClipboardContentsSuggestImage_NoFilesNoText_ReturnsFalse()
        {
            Assert.That(EditingView.ClipboardContentsSuggestImage(null, null), Is.False);
        }

        /// <summary>
        /// The Freeze Doctor records the picture a paste is about before Bloom decodes the clipboard,
        /// so ClipboardPictureFile finds it among the copied files, skipping files that are not
        /// pictures or do not exist.
        /// </summary>
        [Test]
        public void ClipboardPictureFile_CopiedFiles_ReturnsTheFirstExistingPicture()
        {
            using (var folder = new SIL.TestUtilities.TemporaryFolder("ClipboardPictureFile files"))
            {
                var notes = folder.Combine("notes.txt");
                var picture = folder.Combine("bird.png");
                System.IO.File.WriteAllText(notes, "not a picture");
                System.IO.File.WriteAllText(picture, "stands in for a picture");
                var paths = new[] { notes, folder.Combine("gone.jpg"), picture };

                Assert.That(EditingView.ClipboardPictureFile(paths, null), Is.EqualTo(picture));
            }
        }

        /// <summary>A text path, quoted as Explorer's "Copy as path" leaves it, names the picture.</summary>
        [Test]
        public void ClipboardPictureFile_QuotedTextPath_ReturnsThePath()
        {
            using (var folder = new SIL.TestUtilities.TemporaryFolder("ClipboardPictureFile text"))
            {
                var picture = folder.Combine("my bird.gif");
                System.IO.File.WriteAllText(picture, "stands in for a picture");

                Assert.That(
                    EditingView.ClipboardPictureFile(null, $" \"{picture}\" "),
                    Is.EqualTo(picture)
                );
            }
        }

        /// <summary>A screenshot, a URL or a path to a missing file names no picture file.</summary>
        [TestCase(null)]
        [TestCase("https://example.com/images/bird.png")]
        [TestCase(@"C:\no such folder\bird.png")]
        public void ClipboardPictureFile_NoPictureFile_ReturnsNull(string text)
        {
            Assert.That(EditingView.ClipboardPictureFile(null, text), Is.Null);
        }

        /// <summary>
        /// BL-17218: Paste Image converts a pasted TIFF (or BMP) file to PNG. The picture that
        /// goes into the book must still name the TIFF's creator, as a pasted JPEG does.
        /// </summary>
        [Test]
        public void MakePngVersion_TiffNamesCreatorOnlyInXmp_PictureInBookKeepsCreator()
        {
            const string creator = "Some Photographer";
            using (var src = new TemporaryFolder("BL-17218 paste source"))
            using (var dest = new TemporaryFolder("BL-17218 paste book"))
            {
                var tiffPath = src.Combine("photo.tif");
                WriteTiffWithXmpCreator(tiffPath, creator);

                // Paste Image loads a copied file this way (BloomClipboard).
                using (var pasted = BloomImage.FromFileRobustly(tiffPath))
                {
                    Assert.That(
                        pasted.Metadata.Creator,
                        Is.EqualTo(creator),
                        "setup: the TIFF should carry its creator"
                    );

                    using (var png = EditingView.MakePngVersion(pasted, src.Combine("photo.png")))
                    {
                        var result = PageEditingModel.ChangePicture(
                            dest.Path,
                            "pretendImageId",
                            UrlPathString.CreateFromUnencodedString("old.png"),
                            png
                        );

                        Assert.That(result.src, Is.EqualTo("photo.png"));
                        Assert.That(result.creator, Is.EqualTo(creator));
                        Assert.That(
                            MetadataCore
                                .CreateMetadataCoreFromFile(dest.Combine("photo.png"))
                                .Creator,
                            Is.EqualTo(creator),
                            "the PNG in the book should carry the creator too"
                        );
                    }
                }
            }
        }

        /// <summary>
        /// Write a small TIFF that names its creator only in its XMP (TIFF tag 700), as photo
        /// software writes it. Metadata.Write would also put the creator in the EXIF Artist tag,
        /// which GDI+ carries into a PNG saved from the bitmap, so it cannot make such a file.
        /// </summary>
        private static void WriteTiffWithXmpCreator(string path, string creator)
        {
            var xmp =
                "<?xpacket begin=\"\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>"
                + "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">"
                + "<rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">"
                + "<rdf:Description rdf:about=\"\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\">"
                + $"<dc:creator><rdf:Seq><rdf:li>{creator}</rdf:li></rdf:Seq></dc:creator>"
                + "</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end=\"w\"?>";
            var bytes = Encoding.UTF8.GetBytes(xmp);
            // PropertyItem has no public constructor.
            var xmpItem = (PropertyItem)RuntimeHelpers.GetUninitializedObject(typeof(PropertyItem));
            xmpItem.Id = 700; // XMP
            xmpItem.Type = 1; // bytes
            xmpItem.Len = bytes.Length;
            xmpItem.Value = bytes;
            using (var bitmap = new Bitmap(5, 5, PixelFormat.Format24bppRgb))
            {
                bitmap.SetPropertyItem(xmpItem);
                bitmap.Save(path, ImageFormat.Tiff);
            }
        }

        /// <summary>
        /// BookRenamedEvent outlives the collection an EditingView belongs to (BL-17411).
        /// </summary>
        [Test]
        public void Dispose_UnsubscribesFromTheApplicationWideBookRenamedEvent()
        {
            var bookRenamedEvent = new BookRenamedEvent();
            var bookSelection = new BookSelection();
            var view = new EditingView(
                EditingModelTests.CreateModel(bookSelection),
                null,
                new CutCommand(),
                new CopyCommand(),
                new PasteCommand(),
                new UndoCommand(),
                new ControlKeyEvent(),
                new SignLanguageApi(bookSelection, new PageSelection()),
                new CommonApi(bookSelection),
                new EditingViewApi(),
                new AiImageEditorApi(bookSelection),
                new ImageGalleryApi(),
                new PageListApi(bookSelection, null),
                bookRenamedEvent,
                new CopyrightAndLicenseApi(),
                new ToolboxApi(bookSelection),
                new LocalizationChangedEvent()
            );
            Assert.That(
                bookRenamedEvent.HasSubscribers,
                Is.True,
                "test setup: a new EditingView should listen for book renames"
            );

            view.Dispose();

            Assert.That(
                bookRenamedEvent.HasSubscribers,
                Is.False,
                "a disposed EditingView must not go on answering renames"
            );
        }
    }
}
