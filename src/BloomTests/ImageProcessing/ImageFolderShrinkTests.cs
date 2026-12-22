using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using Bloom.ImageProcessing;
using ImageMagick;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.Progress;
using SIL.TestUtilities;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// Tests for the folder-wide image shrinking that protects Bloom from oversized images:
    /// ImageUtils.NeedToShrinkImages (the cheap TagLib header scan) and
    /// ImageUtils.FixSizeAndTransparencyOfImagesInFolder (the in-place Magick.NET resize).
    /// This path runs both from the old-book migration (BookStorage.MigrateToMediaLevel1ShrinkLargeImages)
    /// and, since BL-16627, from BookProcessor.ProcessBook on every book with oversized images.
    /// </summary>
    /// <remarks>
    /// These tests exercise the real Magick.NET library that ships with Bloom, just as other tests
    /// in this folder (e.g. the format-conversion tests) do.
    /// The images are generated programmatically rather than committed as binaries, both to keep
    /// the repository small and because a multi-megapixel image is what makes the test meaningful.
    /// </remarks>
    [TestFixture]
    public class ImageFolderShrinkTests
    {
        // Comfortably over ImageUtils.MaxLength x MaxBreadth (3840x2800) in both dimensions, but
        // not so large that generating and resizing the images makes the tests slow.
        private const int kOversizedLongSide = 3900;
        private const int kOversizedShortSide = 2850;

        #region NeedToShrinkImages

        [Test]
        public void NeedToShrinkImages_AllImagesWithinLimits_ReturnsFalse()
        {
            using (var folder = new TemporaryFolder("NeedToShrinkImages_AllImagesWithinLimits"))
            {
                CreateImageFile(folder.Combine("small.png"), 400, 300, ImageFormat.Png);
                CreateImageFile(folder.Combine("small.jpg"), 400, 300, ImageFormat.Jpeg);
                // Exactly at the maximum is not too big.
                CreateImageFile(
                    folder.Combine("exactly-max.png"),
                    ImageUtils.MaxLength,
                    ImageUtils.MaxBreadth,
                    ImageFormat.Png
                );

                Assert.That(ImageUtils.NeedToShrinkImages(folder.Path), Is.False);
            }
        }

        [Test]
        public void NeedToShrinkImages_OversizedPng_ReturnsTrue()
        {
            using (var folder = new TemporaryFolder("NeedToShrinkImages_OversizedPng"))
            {
                CreateImageFile(folder.Combine("small.jpg"), 400, 300, ImageFormat.Jpeg);
                CreateImageFile(
                    folder.Combine("big.png"),
                    kOversizedLongSide,
                    kOversizedShortSide,
                    ImageFormat.Png
                );

                Assert.That(ImageUtils.NeedToShrinkImages(folder.Path), Is.True);
            }
        }

        [Test]
        public void NeedToShrinkImages_OversizedJpeg_ReturnsTrue()
        {
            using (var folder = new TemporaryFolder("NeedToShrinkImages_OversizedJpeg"))
            {
                CreateImageFile(folder.Combine("small.png"), 400, 300, ImageFormat.Png);
                // Portrait orientation, and the ".jpeg" spelling, which the scan also has to catch.
                CreateImageFile(
                    folder.Combine("big.jpeg"),
                    kOversizedShortSide,
                    kOversizedLongSide,
                    ImageFormat.Jpeg
                );

                Assert.That(ImageUtils.NeedToShrinkImages(folder.Path), Is.True);
            }
        }

        [Test]
        public void NeedToShrinkImages_OnlyOversizedImageIsPlaceholder_ReturnsFalse()
        {
            using (var folder = new TemporaryFolder("NeedToShrinkImages_OnlyPlaceholderIsBig"))
            {
                CreateImageFile(folder.Combine("small.png"), 400, 300, ImageFormat.Png);
                CreateImageFile(
                    folder.Combine("placeholder.png"),
                    kOversizedLongSide,
                    kOversizedShortSide,
                    ImageFormat.Png
                );

                Assert.That(
                    ImageUtils.NeedToShrinkImages(folder.Path),
                    Is.False,
                    "The placeholder image is exempt, so nothing here needs shrinking."
                );
            }
        }

        [Test]
        public void NeedToShrinkImages_NonImageFilesInFolder_ReturnsFalse()
        {
            using (var folder = new TemporaryFolder("NeedToShrinkImages_NonImageFiles"))
            {
                // Nothing here is a PNG or JPEG, so the scan should not be upset by any of it.
                File.WriteAllText(folder.Combine("book.htm"), "<html><body>hello</body></html>");
                File.WriteAllText(folder.Combine("meta.json"), "{}");
                File.WriteAllText(folder.Combine("not-really-an-image.png"), "this is not a PNG");

                Assert.That(ImageUtils.NeedToShrinkImages(folder.Path), Is.False);
            }
        }

        #endregion

        #region FixSizeAndTransparencyOfImagesInFolder

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_ShrinksOversizedImagesAndLeavesOthersAlone()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_Shrinks"))
            {
                var landscapePngPath = folder.Combine("big-landscape.png");
                var portraitJpgPath = folder.Combine("big-portrait.jpg");
                var landscapeJpegPath = folder.Combine("big-landscape.jpeg");
                var smallPngPath = folder.Combine("small.png");
                var smallJpgPath = folder.Combine("small.jpg");
                var placeholderPath = folder.Combine("placeholder.png");

                CreateImageFile(
                    landscapePngPath,
                    kOversizedLongSide,
                    kOversizedShortSide,
                    ImageFormat.Png
                );
                CreateImageFile(
                    portraitJpgPath,
                    kOversizedShortSide,
                    kOversizedLongSide,
                    ImageFormat.Jpeg
                );
                CreateImageFile(
                    landscapeJpegPath,
                    kOversizedLongSide,
                    kOversizedShortSide,
                    ImageFormat.Jpeg
                );
                CreateImageFile(smallPngPath, 400, 300, ImageFormat.Png);
                CreateImageFile(smallJpgPath, 400, 300, ImageFormat.Jpeg);
                CreateImageFile(
                    placeholderPath,
                    kOversizedLongSide,
                    kOversizedShortSide,
                    ImageFormat.Png
                );

                // Sanity checks: the setup really does have oversized images, and the files we
                // expect to be left alone really are on disk before we start.
                Assert.That(
                    ImageUtils.NeedToShrinkImages(folder.Path),
                    Is.True,
                    "Test setup problem: nothing in the folder was seen as oversized."
                );
                var originalLandscapePngSize = GetImageDimensions(landscapePngPath);
                var originalPortraitJpgSize = GetImageDimensions(portraitJpgPath);
                var originalLandscapeJpegSize = GetImageDimensions(landscapeJpegPath);
                var smallPngBytes = File.ReadAllBytes(smallPngPath);
                var smallJpgBytes = File.ReadAllBytes(smallJpgPath);
                var placeholderBytes = File.ReadAllBytes(placeholderPath);

                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    folder.Path,
                    new List<string>(),
                    new NullProgress()
                );

                Assert.That(
                    ImageUtils.NeedToShrinkImages(folder.Path),
                    Is.False,
                    "After the fix-up, nothing in the folder should still be oversized."
                );
                AssertShrunkToFitWithAspectRatioPreserved(
                    landscapePngPath,
                    originalLandscapePngSize
                );
                AssertShrunkToFitWithAspectRatioPreserved(portraitJpgPath, originalPortraitJpgSize);
                AssertShrunkToFitWithAspectRatioPreserved(
                    landscapeJpegPath,
                    originalLandscapeJpegSize
                );

                Assert.That(
                    File.ReadAllBytes(smallPngPath),
                    Is.EqualTo(smallPngBytes),
                    "A PNG that was already small enough should not have been rewritten."
                );
                Assert.That(
                    File.ReadAllBytes(smallJpgPath),
                    Is.EqualTo(smallJpgBytes),
                    "A JPEG that was already small enough should not have been rewritten."
                );
                Assert.That(
                    File.ReadAllBytes(placeholderPath),
                    Is.EqualTo(placeholderBytes),
                    "The placeholder image is exempt and should not have been rewritten, "
                        + "even though it is oversized."
                );
            }
        }

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_UnreadableImageFiles_StillShrinksTheRest()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_Unreadable"))
            {
                var bigPath = folder.Combine("big.png");
                // Book folders really do contain these: RobustFileIO.MetadataFromFile says JPEG
                // files sometimes get .png extensions. TagLib throws on them (BL-16647).
                var jpegNamedPngPath = folder.Combine("really-a-jpeg.png");
                var pngNamedJpgPath = folder.Combine("really-a-png.jpg");
                var notAnImagePath = folder.Combine("not-an-image.png");

                CreateImageFile(bigPath, kOversizedLongSide, kOversizedShortSide, ImageFormat.Png);
                CreateImageFile(jpegNamedPngPath, 600, 400, ImageFormat.Jpeg);
                CreateImageFile(pngNamedJpgPath, 600, 400, ImageFormat.Png);
                File.WriteAllText(notAnImagePath, "this is not a PNG");

                // Sanity check: the scan tolerates the bad files and still reports the big one.
                Assert.That(
                    ImageUtils.NeedToShrinkImages(folder.Path),
                    Is.True,
                    "Test setup problem: the scan did not see the oversized image."
                );
                var originalBigSize = GetImageDimensions(bigPath);
                var jpegNamedPngBytes = File.ReadAllBytes(jpegNamedPngPath);
                var pngNamedJpgBytes = File.ReadAllBytes(pngNamedJpgPath);
                var notAnImageBytes = File.ReadAllBytes(notAnImagePath);

                // A file we cannot read must not abort the whole folder: before BL-16647 this threw
                // out of the middle of the loop, leaving oversized images behind it unshrunk.
                Assert.DoesNotThrow(
                    () =>
                        ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                            folder.Path,
                            new List<string>(),
                            new NullProgress()
                        ),
                    "An unreadable image file should be skipped, not thrown out of."
                );

                AssertShrunkToFitWithAspectRatioPreserved(bigPath, originalBigSize);
                Assert.That(
                    ImageUtils.NeedToShrinkImages(folder.Path),
                    Is.False,
                    "The oversized image should have been shrunk despite its unreadable neighbours."
                );
                Assert.That(
                    File.ReadAllBytes(jpegNamedPngPath),
                    Is.EqualTo(jpegNamedPngBytes),
                    "A JPEG wrongly named .png should be left exactly as it was."
                );
                Assert.That(
                    File.ReadAllBytes(pngNamedJpgPath),
                    Is.EqualTo(pngNamedJpgBytes),
                    "A PNG wrongly named .jpg should be left exactly as it was."
                );
                Assert.That(
                    File.ReadAllBytes(notAnImagePath),
                    Is.EqualTo(notAnImageBytes),
                    "A file that is not an image at all should be left exactly as it was."
                );
            }
        }

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_NothingOversized_ChangesNothing()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_NothingOversized"))
            {
                var pngPath = folder.Combine("small.png");
                var jpgPath = folder.Combine("small.jpg");
                CreateImageFile(pngPath, 400, 300, ImageFormat.Png);
                CreateImageFile(jpgPath, 400, 300, ImageFormat.Jpeg);
                var pngBytes = File.ReadAllBytes(pngPath);
                var jpgBytes = File.ReadAllBytes(jpgPath);

                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    folder.Path,
                    new List<string>(),
                    new NullProgress()
                );

                Assert.That(File.ReadAllBytes(pngPath), Is.EqualTo(pngBytes));
                Assert.That(File.ReadAllBytes(jpgPath), Is.EqualTo(jpgBytes));
            }
        }

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_PreservesIntellectualPropertyMetadata()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_Metadata"))
            {
                var pngPath = folder.Combine("big.png");
                var jpgPath = folder.Combine("big.jpg");
                CreateImageFile(pngPath, kOversizedLongSide, kOversizedShortSide, ImageFormat.Png);
                CreateImageFile(jpgPath, kOversizedLongSide, kOversizedShortSide, ImageFormat.Jpeg);
                WriteIntellectualPropertyMetadata(pngPath, "Bilha Amos");
                WriteIntellectualPropertyMetadata(jpgPath, "Susanna Krüger");

                // Sanity check: the metadata really is in the files before we shrink them.
                // (The resize code copies TagLib metadata back onto the resized file;
                // if it were never there to begin with, the real assertions below would pass
                // for the wrong reason.)
                AssertHasIntellectualPropertyMetadata(pngPath, "Bilha Amos", "before shrinking");
                AssertHasIntellectualPropertyMetadata(
                    jpgPath,
                    "Susanna Krüger",
                    "before shrinking"
                );

                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    folder.Path,
                    new List<string>(),
                    new NullProgress()
                );

                // Sanity check: the images really were rewritten, so the metadata checks below
                // are testing the copy-back and not merely an untouched file.
                Assert.That(
                    GetImageDimensions(pngPath).Width,
                    Is.LessThan(kOversizedLongSide),
                    "Test problem: the PNG was not actually shrunk."
                );
                Assert.That(
                    GetImageDimensions(jpgPath).Width,
                    Is.LessThan(kOversizedLongSide),
                    "Test problem: the JPEG was not actually shrunk."
                );

                // Report on both files even if the first one has lost something.
                Assert.Multiple(() =>
                {
                    AssertHasIntellectualPropertyMetadata(pngPath, "Bilha Amos", "after shrinking");
                    AssertHasIntellectualPropertyMetadata(
                        jpgPath,
                        "Susanna Krüger",
                        "after shrinking"
                    );
                });
            }
        }

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_OversizedPhotoTurnedByItsOrientation_KeepsItsShape()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_TurnedPhoto"))
            {
                // Stored wide, shown tall: a phone's portrait photo.
                var path = folder.Combine("portrait.jpg");
                using (
                    var image = new MagickImage(
                        MagickColors.Gray,
                        kOversizedLongSide,
                        kOversizedShortSide
                    )
                )
                {
                    var exif = new ExifProfile();
                    exif.SetValue(ExifTag.Orientation, (ushort)6);
                    image.SetProfile(exif);
                    image.Orientation = ImageMagick.Orientation.RightTop;
                    image.Write(path, MagickFormat.Jpeg);
                }
                Assert.That(
                    ImageUtils.TryGetImageSize(path, out var shownBefore),
                    Is.True,
                    "setup"
                );
                Assert.That(
                    shownBefore,
                    Is.EqualTo(new Size(kOversizedShortSide, kOversizedLongSide)),
                    "setup: the photo should be shown tall"
                );

                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    folder.Path,
                    new List<string>(),
                    new NullProgress()
                );

                Assert.That(ImageUtils.TryGetImageSize(path, out var shownAfter), Is.True);
                Assert.That(
                    shownAfter.Height,
                    Is.LessThan(kOversizedLongSide),
                    "Test problem: the photo was not actually shrunk."
                );
                Assert.That(
                    (double)shownAfter.Width / shownAfter.Height,
                    Is.EqualTo((double)kOversizedShortSide / kOversizedLongSide).Within(0.01),
                    $"the shrunk photo should keep its shape, but it is {shownAfter}"
                );
            }
        }

        [Test]
        public void FixSizeAndTransparencyOfImagesInFolder_FileNamedToFix_PutsItsSeeThroughPartsOnWhite()
        {
            using (var folder = new TemporaryFolder("FixSizeOfImagesInFolder_Transparency"))
            {
                var fixPath = folder.Combine("fix.png");
                var keepPath = folder.Combine("keep.png");
                foreach (var path in new[] { fixPath, keepPath })
                {
                    using (var bitmap = new Bitmap(20, 10, PixelFormat.Format32bppArgb))
                    {
                        using (var graphics = Graphics.FromImage(bitmap))
                        {
                            graphics.Clear(Color.Transparent);
                            graphics.FillRectangle(Brushes.Red, 0, 0, 10, 10);
                        }
                        bitmap.Save(path, ImageFormat.Png);
                    }
                }
                WriteIntellectualPropertyMetadata(fixPath, "Bilha Amos");
                var keepBytes = File.ReadAllBytes(keepPath);
                Assert.That(
                    ReadPixel(fixPath, 15, 5).A,
                    Is.EqualTo(0),
                    "setup: the right half should be see-through"
                );

                ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                    folder.Path,
                    new List<string> { "fix.png" },
                    new NullProgress()
                );

                Assert.That(ReadPixel(fixPath, 15, 5).ToArgb(), Is.EqualTo(Color.White.ToArgb()));
                Assert.That(ReadPixel(fixPath, 5, 5).ToArgb(), Is.EqualTo(Color.Red.ToArgb()));
                AssertHasIntellectualPropertyMetadata(fixPath, "Bilha Amos", "after the fix");
                Assert.That(
                    File.ReadAllBytes(keepPath),
                    Is.EqualTo(keepBytes),
                    "a file not named to fix should be left alone"
                );
            }
        }

        #endregion

        #region helpers

        private static Color ReadPixel(string path, int x, int y)
        {
            using (var bitmap = new Bitmap(path))
                return bitmap.GetPixel(x, y);
        }

        /// <summary>
        /// Create an image file of the given size with enough variation in it to be a plausible
        /// stand-in for a real picture (a single flat color would compress to almost nothing and
        /// would not tell us much about resizing).
        /// </summary>
        private static void CreateImageFile(string path, int width, int height, ImageFormat format)
        {
            using (var bitmap = new Bitmap(width, height))
            {
                using (var graphics = Graphics.FromImage(bitmap))
                {
                    graphics.Clear(Color.White);
                    const int shapeCount = 24;
                    for (var i = 0; i < shapeCount; ++i)
                    {
                        var color = Color.FromArgb(
                            255,
                            (i * 37) % 256,
                            (i * 91) % 256,
                            (i * 53) % 256
                        );
                        using (var brush = new SolidBrush(color))
                        {
                            graphics.FillEllipse(
                                brush,
                                i * width / shapeCount,
                                i * height / shapeCount,
                                width / 3,
                                height / 3
                            );
                        }
                    }
                }
                bitmap.Save(path, format);
            }
        }

        /// <summary>
        /// Read the pixel dimensions of an image file without holding a lock on the file
        /// (Image.FromFile would keep the file open for the life of the Image).
        /// </summary>
        private static Size GetImageDimensions(string path)
        {
            using (var stream = new FileStream(path, FileMode.Open, FileAccess.Read))
            using (var image = Image.FromStream(stream, false, false))
                return image.Size;
        }

        /// <summary>
        /// Assert that the image at the given path now fits inside Bloom's maximum image size,
        /// is as large as that limit allows, and has kept the aspect ratio it started with.
        /// </summary>
        private static void AssertShrunkToFitWithAspectRatioPreserved(
            string path,
            Size originalSize
        )
        {
            var label = Path.GetFileName(path);
            var expectedSize = ImageUtils.GetDesiredImageSize(
                originalSize.Width,
                originalSize.Height
            );
            Assert.That(
                expectedSize,
                Is.Not.EqualTo(originalSize),
                $"Test setup problem: {label} was not oversized to begin with."
            );

            var newSize = GetImageDimensions(path);
            // An untouched file is the signature of Magick.NET failing:
            // ResizeImageFileWithOptionalTransparency bails out and leaves the image oversized.
            // Say so, rather than leaving a bare dimension mismatch for someone to decode.
            Assert.That(
                newSize,
                Is.Not.EqualTo(originalSize),
                $"{label} was left at its original size. The usual cause is that Magick.NET "
                    + "(and its native library beside the test assembly) is missing or failed."
            );
            Assert.That(
                Math.Max(newSize.Width, newSize.Height),
                Is.LessThanOrEqualTo(ImageUtils.MaxLength),
                $"{label}: long dimension should now fit within the maximum."
            );
            Assert.That(
                Math.Min(newSize.Width, newSize.Height),
                Is.LessThanOrEqualTo(ImageUtils.MaxBreadth),
                $"{label}: short dimension should now fit within the maximum."
            );
            // The resize asks for exactly this size, so the result must match to the pixel
            // (BL-16829).
            Assert.That(
                newSize.Width,
                Is.EqualTo(expectedSize.Width),
                $"{label}: unexpected width."
            );
            Assert.That(
                newSize.Height,
                Is.EqualTo(expectedSize.Height),
                $"{label}: unexpected height."
            );

            var originalAspect = (double)originalSize.Height / originalSize.Width;
            var newAspect = (double)newSize.Height / newSize.Width;
            Assert.That(
                newAspect,
                Is.EqualTo(originalAspect).Within(0.005),
                $"{label}: aspect ratio should have been preserved."
            );
        }

        private static void WriteIntellectualPropertyMetadata(string path, string creator)
        {
            var metadata = new MetadataCore
            {
                Creator = creator,
                CopyrightNotice = "Copyright © 2026 " + creator,
                License = new CreativeCommonsLicenseInfo(
                    true,
                    true,
                    CreativeCommonsLicenseInfo.DerivativeRules.Derivatives
                ),
            };
            metadata.Write(path);
        }

        private static void AssertHasIntellectualPropertyMetadata(
            string path,
            string expectedCreator,
            string when
        )
        {
            var label = $"{Path.GetFileName(path)} ({when})";
            var metadata = MetadataCore.CreateMetadataCoreFromFile(path);
            Assert.That(metadata.Creator, Is.EqualTo(expectedCreator), $"{label}: creator");
            Assert.That(
                metadata.CopyrightNotice,
                Is.EqualTo("Copyright © 2026 " + expectedCreator),
                $"{label}: copyright"
            );
            Assert.That(metadata.License, Is.Not.Null, $"{label}: license");
            Assert.That(
                metadata.License.Url,
                Is.EqualTo(
                    new CreativeCommonsLicenseInfo(
                        true,
                        true,
                        CreativeCommonsLicenseInfo.DerivativeRules.Derivatives
                    ).Url
                ),
                $"{label}: license url"
            );
        }

        #endregion
    }
}
