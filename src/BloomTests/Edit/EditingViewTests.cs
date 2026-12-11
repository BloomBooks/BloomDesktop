using Bloom;
using Bloom.Book;
using Bloom.Edit;
using Bloom.web;
using Bloom.web.controllers;
using BloomTests.web.controllers;
using NUnit.Framework;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests for EditingView.ClipboardContentsSuggestImage, which decides (when the clipboard
    /// yielded no loadable image) whether the user nevertheless probably intended to paste an
    /// image, so we can show the more helpful "Bloom failed to interpret..." message instead of
    /// the generic "copy an image onto your clipboard first" one.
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
