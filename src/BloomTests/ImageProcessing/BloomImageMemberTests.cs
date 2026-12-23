using System;
using System.Drawing;
using System.Drawing.Imaging;
using Bloom.ImageProcessing;
using Bloom.Utils;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.IO;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// Tests of what BloomImage reports about its picture and how it saves it, which callers
    /// use instead of reaching into its System.Drawing Image.
    /// </summary>
    [TestFixture]
    public class BloomImageMemberTests
    {
        [Test]
        public void WidthHeightAndSize_AreThePicturesPixels()
        {
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(7, 5)))
            {
                Assert.That(image.Width, Is.EqualTo(7));
                Assert.That(image.Height, Is.EqualTo(5));
                Assert.That(image.Size, Is.EqualTo(new Size(7, 5)));
            }
        }

        [TestCase(ImageFileFormat.Jpeg, ".jpg")]
        [TestCase(ImageFileFormat.Png, ".png")]
        [TestCase(ImageFileFormat.Gif, ".gif")]
        [TestCase(ImageFileFormat.Bmp, ".bmp")]
        [TestCase(ImageFileFormat.Tiff, ".tif")]
        public void Format_FromFile_IsTheFormatTheFileHolds(
            ImageFileFormat format,
            string extension
        )
        {
            using (var file = TempFile.WithExtension(extension))
            {
                SaveBitmap(file.Path, format);
                using (var image = BloomImage.FromFile(file.Path))
                    Assert.That(image.Format, Is.EqualTo(format));
            }
        }

        [Test]
        public void Format_JpegNamedPng_IsJpeg()
        {
            using (var file = TempFile.WithExtension(".png"))
            {
                SaveBitmap(file.Path, ImageFileFormat.Jpeg);
                Assert.That(
                    ImageUtils.GetImageFileFormat(file.Path),
                    Is.EqualTo(ImageFileFormat.Jpeg),
                    "setup: the file should hold a JPEG"
                );
                using (var image = BloomImage.FromFile(file.Path))
                    Assert.That(image.Format, Is.EqualTo(ImageFileFormat.Jpeg));
            }
        }

        [Test]
        public void Format_PictureNotFromAFile_IsUnknown()
        {
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(3, 3)))
                Assert.That(image.Format, Is.EqualTo(ImageFileFormat.Unknown));
        }

        [TestCase(PixelFormat.Format1bppIndexed, true)]
        [TestCase(PixelFormat.Format8bppIndexed, true)]
        [TestCase(PixelFormat.Format24bppRgb, false)]
        [TestCase(PixelFormat.Format32bppArgb, false)]
        public void IsIndexed_IsWhetherThePixelsIndexAPalette(
            PixelFormat pixelFormat,
            bool expected
        )
        {
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(3, 3, pixelFormat)))
                Assert.That(image.IsIndexed, Is.EqualTo(expected));
        }

        [TestCase(PixelFormat.Format1bppIndexed, false, true)]
        [TestCase(PixelFormat.Format1bppIndexed, true, false)]
        [TestCase(PixelFormat.Format24bppRgb, false, false)]
        public void IsIndexedAndOpaque_NeedsAPaletteWithNoSeeThroughColor(
            PixelFormat pixelFormat,
            bool seeThroughPaletteColor,
            bool expected
        )
        {
            var bitmap = new Bitmap(3, 3, pixelFormat);
            if (seeThroughPaletteColor)
            {
                var palette = bitmap.Palette;
                palette.Entries[1] = Color.FromArgb(0, palette.Entries[1]);
                bitmap.Palette = palette;
            }
            using (var image = BloomClipboard.ToBloomImage(bitmap))
                Assert.That(image.IsIndexedAndOpaque, Is.EqualTo(expected));
        }

        [TestCase(true, true)]
        [TestCase(true, false)]
        [TestCase(false, true)]
        [TestCase(false, false)]
        public void HasTransparency_IsWhetherAnyPixelIsSeeThrough(
            bool seeThroughPixel,
            bool samplePixels
        )
        {
            var bitmap = new Bitmap(4, 4, PixelFormat.Format32bppArgb);
            for (var x = 0; x < bitmap.Width; x++)
            for (var y = 0; y < bitmap.Height; y++)
                bitmap.SetPixel(x, y, Color.Red);
            if (seeThroughPixel)
                bitmap.SetPixel(0, 0, Color.Transparent);
            using (var image = BloomClipboard.ToBloomImage(bitmap))
                Assert.That(image.HasTransparency(samplePixels), Is.EqualTo(seeThroughPixel));
        }

        [TestCase(ImageFileFormat.Jpeg)]
        [TestCase(ImageFileFormat.Png)]
        [TestCase(ImageFileFormat.Gif)]
        [TestCase(ImageFileFormat.Bmp)]
        [TestCase(ImageFileFormat.Tiff)]
        public void SaveAs_WritesTheFormatAsked(ImageFileFormat format)
        {
            // The extension deliberately does not match, so only the format argument decides.
            using (var file = TempFile.WithExtension(".dat"))
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(6, 4)))
            {
                image.SaveAs(file.Path, format);
                Assert.That(ImageUtils.GetImageFileFormat(file.Path), Is.EqualTo(format));
                using (var saved = BloomImage.FromFile(file.Path))
                    Assert.That(saved.Size, Is.EqualTo(new Size(6, 4)));
            }
        }

        [Test]
        public void SaveAs_DoesNotWriteMetadata_WhereSaveDoes()
        {
            using (var withSave = TempFile.WithExtension(".png"))
            using (var withSaveAs = TempFile.WithExtension(".png"))
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(4, 4)))
            {
                image.Metadata.Creator = "Some Artist";
                image.Save(withSave.Path);
                image.SaveAs(withSaveAs.Path, ImageFileFormat.Png);
                Assert.That(
                    MetadataCore.CreateMetadataCoreFromFile(withSave.Path).Creator,
                    Is.EqualTo("Some Artist"),
                    "sanity check: Save writes the creator"
                );
                Assert.That(
                    MetadataCore.CreateMetadataCoreFromFile(withSaveAs.Path).Creator,
                    Is.Null.Or.Empty
                );
            }
        }

        [TestCase(ImageFileFormat.WebP)]
        [TestCase(ImageFileFormat.Unknown)]
        public void SaveAs_FormatBloomCannotWrite_Throws(ImageFileFormat format)
        {
            using (var file = TempFile.WithExtension(".dat"))
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(2, 2)))
                Assert.Throws<ArgumentException>(() => image.SaveAs(file.Path, format));
        }

        [Test]
        public void CurrentFilePath_PictureNotFromAFile_IsNull()
        {
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(2, 2)))
                Assert.That(image.CurrentFilePath, Is.Null);
        }

        [Test]
        public void CurrentFilePath_FollowsWhatIsSetThenFallsBackToTheOriginal()
        {
            using (var file = TempFile.WithExtension(".png"))
            {
                SaveBitmap(file.Path, ImageFileFormat.Png);
                using (var image = BloomImage.FromFile(file.Path))
                {
                    Assert.That(image.CurrentFilePath, Is.EqualTo(file.Path));
                    image.CurrentFilePath = "elsewhere.png";
                    Assert.That(image.CurrentFilePath, Is.EqualTo("elsewhere.png"));
                    Assert.That(image.OriginalFilePath, Is.EqualTo(file.Path));
                    image.CurrentFilePath = null;
                    Assert.That(image.CurrentFilePath, Is.EqualTo(file.Path));
                }
            }
        }

        [Test]
        public void CurrentFilePath_TwoImagesOfOneFile_DoNotShareIt()
        {
            using (var file = TempFile.WithExtension(".png"))
            {
                SaveBitmap(file.Path, ImageFileFormat.Png);
                using (var first = BloomImage.FromFile(file.Path))
                using (var second = BloomImage.FromFile(file.Path))
                {
                    first.CurrentFilePath = "resized.png";
                    Assert.That(second.CurrentFilePath, Is.EqualTo(file.Path));
                }
                using (var later = BloomImage.FromFile(file.Path))
                    Assert.That(later.CurrentFilePath, Is.EqualTo(file.Path));
            }
        }

        private static void SaveBitmap(string path, ImageFileFormat format)
        {
            using (var image = BloomClipboard.ToBloomImage(new Bitmap(5, 3)))
                image.SaveAs(path, format);
        }
    }
}
