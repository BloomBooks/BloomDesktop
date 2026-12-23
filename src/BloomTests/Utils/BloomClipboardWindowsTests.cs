// Copied from libpalaso's SIL.Windows.Forms.Tests/Miscellaneous/PortableClipboardTests.cs
// (https://github.com/sillsdev/libpalaso), with its test images.
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Forms;
using Bloom;
using Bloom.ImageProcessing;
using Bloom.Utils;
using ImageMagick;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.Utils
{
    /// <summary>
    /// Covers BloomClipboard's picture code for the real Windows clipboard, which BloomClipboard
    /// uses outside --e2e. These tests replace whatever is on the clipboard of the machine running
    /// them, and two test runs at once would change each other's clipboard, so they are
    /// [Explicit]: run them by name after changing that code.
    /// </summary>
    [TestFixture]
    [Explicit(
        "Uses the real Windows clipboard; run by name after changing BloomClipboard's picture code."
    )]
    public class BloomClipboardWindowsTests
    {
        private const string TestImageDir = "src/BloomTests/Utils/clipboard-images";

        [SetUp]
        public void SetUp()
        {
            Assert.That(
                Program.RunningE2eTests,
                Is.False,
                "Sanity check: these tests need the Windows clipboard, not the e2e one."
            );
        }

        private static string GetPathToImage(string requestedImage)
        {
            return FileLocationUtilities.GetFileDistributedWithApplication(
                TestImageDir,
                requestedImage
            );
        }

        [Test]
        public void ClipboardRoundTripWorks_Png()
        {
            var imagePath = GetPathToImage("LineSpacing.png");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // There is no working BloomImage.Equals(), so just try a few properties
                    Assert.AreEqual(image.FileName, resultingImage.FileName);
                    Assert.AreEqual(image.Size, resultingImage.Size);
                    Assert.AreEqual(image.HasTransparency(), resultingImage.HasTransparency());
                }
            }
        }

        [Test]
        public void ClipboardRoundTripWorks_Bmp()
        {
            var imagePath = GetPathToImage("PasteHS.bmp");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // There is no working BloomImage.Equals(), so just try a few properties
                    Assert.AreEqual(image.FileName, resultingImage.FileName);
                    Assert.AreEqual(image.Size, resultingImage.Size);
                    Assert.AreEqual(image.HasTransparency(), resultingImage.HasTransparency());
                }
            }
        }

        [Test]
        public void ClipboardRoundTripWorks_GetsExistingMetadata()
        {
            var imagePath = GetPathToImage("AOR_EAG00864.png");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                var preCopyLicense = image.Metadata.License.Token;
                var preCopyCollectionUri = image.Metadata.CollectionUri;
                Assert.That(
                    image.Metadata.IsMinimallyComplete,
                    Is.True,
                    "Sanity check: the test image should come with metadata."
                );
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // Test that the same metadata came through
                    Assert.IsTrue(resultingImage.Metadata.IsMinimallyComplete);
                    Assert.AreEqual(preCopyLicense, resultingImage.Metadata.License.Token);
                    Assert.AreEqual(preCopyCollectionUri, resultingImage.Metadata.CollectionUri);
                    Assert.AreEqual(image.HasTransparency(), resultingImage.HasTransparency());
                }
            }
        }

        /// <summary>
        /// Pasting from the text of a copied path to an image file gets the image with its
        /// credits and license, and does not leave the file locked: the user may well want to
        /// move or delete it afterwards.
        /// </summary>
        [Test]
        public void GetImageFromClipboard_TextPathToImage_GetsImageAndMetadataAndDoesNotLockFile()
        {
            // TempFile's Dispose ignores a file that is still locked, so a failure below is not
            // hidden behind a cleanup error.
            using var file = TempFile.WithExtension(".png");
            RobustFile.Copy(GetPathToImage("AOR_EAG00864.png"), file.Path, true);
            BloomClipboard.SetText(file.Path);
            Assert.That(
                BloomClipboard.GetText(),
                Is.EqualTo(file.Path),
                "setup: the path should be on the clipboard"
            );
            using (var resultingImage = BloomClipboard.GetImageFromClipboard())
            {
                Assert.That(resultingImage, Is.Not.Null);
                Assert.That(resultingImage.Width, Is.GreaterThan(0));
                Assert.That(
                    resultingImage.Metadata.IsMinimallyComplete,
                    Is.True,
                    "the file's credits and license should come with the picture"
                );
            }

            Assert.DoesNotThrow(
                () => File.Delete(file.Path),
                "the pasted file should not still be locked"
            );
            Assert.That(File.Exists(file.Path), Is.False);
        }

        /// <summary>
        /// Browsers and other programs put a PNG on the clipboard along with a plain bitmap, which
        /// has lost the picture's transparency, so the PNG is the one to paste.
        /// </summary>
        [Test]
        public void GetImageFromClipboard_PngBesideABitmap_PastesThePngWithItsTransparency()
        {
            using var picture = new MagickImage(MagickColors.Transparent, 6, 4);
            using (var pixels = picture.GetPixels())
                pixels.SetPixel(0, 0, new byte[] { 255, 0, 0, 255 });
            using var bitmap = new Bitmap(6, 4, PixelFormat.Format24bppRgb);
            var data = new DataObject();
            data.SetData("PNG", false, new MemoryStream(picture.ToByteArray(MagickFormat.Png32)));
            data.SetImage(bitmap);
            Clipboard.SetDataObject(data, true);

            using var result = BloomClipboard.GetImageFromClipboard();

            Assert.That(result.Size, Is.EqualTo(new Size(6, 4)));
            Assert.That(result.Format, Is.EqualTo(ImageFileFormat.Png));
            using var pasted = BloomClipboard.ToBitmap(result.Picture);
            Assert.That(pasted.GetPixel(0, 0).ToArgb(), Is.EqualTo(Color.Red.ToArgb()));
            Assert.That(pasted.GetPixel(5, 3).A, Is.EqualTo(0));
        }

        /// <summary>
        /// Text that is the path of a file that is not a picture gives no picture.
        /// </summary>
        [Test]
        public void GetImageFromClipboard_TextPathToNonPicture_GivesNoPicture()
        {
            using var file = TempFile.WithExtension(".txt");
            RobustFile.WriteAllText(file.Path, "not a picture");
            BloomClipboard.SetText(file.Path);
            Assert.That(
                BloomClipboard.GetText(),
                Is.EqualTo(file.Path),
                "setup: the path should be on the clipboard"
            );
            Assert.That(BloomClipboard.GetImageFromClipboard(), Is.Null);
        }
    }
}
