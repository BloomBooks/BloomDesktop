using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using Bloom;
using Bloom.Book;
using Bloom.ImageProcessing;
using Bloom.Utils;
using ImageMagick;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// Tests of what ImageUtils does to a picture's file when it resizes, crops, rotates or
    /// strips it, all of which go through Magick.NET. The pictures are made with Magick.NET
    /// itself, so each test can give its picture exactly the property it checks.
    /// </summary>
    [TestFixture]
    public class MagickConversionTests
    {
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("MagickConversionTests");
        }

        [TearDown]
        public void TearDown()
        {
            _folder.Dispose();
        }

        [TestCase("photo.jpg")]
        [TestCase("photo.JPEG")]
        public void ResizeImageFileWithOptionalTransparency_JpegSource_KeepsItsQuality(
            string fileName
        )
        {
            var path = _folder.Combine(fileName);
            using (var image = new MagickImage(MagickColors.SteelBlue, 400, 300))
            {
                image.Quality = 60;
                image.Write(path, MagickFormat.Jpeg);
            }
            Assert.That(ReadQuality(path), Is.EqualTo(60), "setup: the source's quality");

            Assert.That(ResizeFile(path, new Size(200, 150), makeOpaque: false), Is.True);

            Assert.That(GetSize(path), Is.EqualTo(new Size(200, 150)), "the resize did not run");
            Assert.That(ReadQuality(path), Is.EqualTo(60));
        }

        [Test]
        public void ResizeImageFileWithOptionalTransparency_WritesNinetySixDpi()
        {
            var path = _folder.Combine("scan.png");
            using (var image = new MagickImage(MagickColors.SteelBlue, 400, 300))
            {
                image.Density = new Density(300, 300, DensityUnit.PixelsPerInch);
                image.Write(path, MagickFormat.Png);
            }
            Assert.That(ReadDpi(path), Is.EqualTo(300).Within(0.5), "setup: the source's dpi");

            Assert.That(ResizeFile(path, new Size(200, 150), makeOpaque: false), Is.True);

            Assert.That(ReadDpi(path), Is.EqualTo(96).Within(0.5));
        }

        [Test]
        public void ResizeImageFileWithOptionalTransparency_MakeOpaque_PutsTransparencyOnWhite()
        {
            var path = _folder.Combine("cutout.png");
            using (var image = new MagickImage(MagickColors.Transparent, 400, 300))
            {
                using var middle = new MagickImage(MagickColors.Red, 200, 150);
                image.Composite(middle, 100, 75, CompositeOperator.Over);
                image.Write(path, MagickFormat.Png);
            }
            Assert.That(
                ReadPixel(path, 0, 0).A,
                Is.EqualTo(0),
                "setup: the corner should be transparent"
            );

            Assert.That(ResizeFile(path, new Size(200, 150), makeOpaque: true), Is.True);

            Assert.That(ReadPixel(path, 0, 0), Is.EqualTo(MagickColors.White));
            Assert.That(ReadPixel(path, 100, 75), Is.EqualTo(MagickColors.Red));
        }

        [Test]
        public void TransformAndCropImage_NoTransform_TakesTheRectangleAndLeavesNoPageOffset()
        {
            var sourcePath = MakeBlueWithRedRectangle("source.png");
            var destPath = _folder.Combine("cropped.png");

            Assert.That(Crop(sourcePath, destPath, new Rectangle(50, 40, 100, 80)), Is.True);

            using var cropped = new MagickImage(destPath);
            Assert.That(cropped.Width, Is.EqualTo(100));
            Assert.That(cropped.Height, Is.EqualTo(80));
            Assert.That(cropped.Page.X, Is.EqualTo(0), "page offset x");
            Assert.That(cropped.Page.Y, Is.EqualTo(0), "page offset y");
            using var pixels = cropped.GetPixels();
            Assert.That(pixels.GetPixel(0, 0).ToColor(), Is.EqualTo(MagickColors.Red));
            Assert.That(pixels.GetPixel(99, 79).ToColor(), Is.EqualTo(MagickColors.Red));
        }

        [Test]
        public void TransformAndCropImage_NoTransform_PngOutput_CarriesNoTimestamps()
        {
            var sourcePath = MakeBlueWithRedRectangle("source.png");
            var destPath = _folder.Combine("cropped.png");

            Assert.That(Crop(sourcePath, destPath, new Rectangle(50, 40, 100, 80)), Is.True);

            // Timestamps would make each conversion of the same picture a different file.
            var bytes = Encoding.Latin1.GetString(RobustFile.ReadAllBytes(destPath));
            Assert.That(bytes, Does.Contain("IDAT"), "setup: the output should be a PNG");
            Assert.That(bytes, Does.Not.Contain("date:"));
            Assert.That(bytes, Does.Not.Contain("tIME"));
        }

        [Test]
        public void TransformAndCropImage_QuarterTurnAndMirror_IsUprightWithNoPageOffset()
        {
            // A 400x300 picture that is red only in its top-left corner.
            var sourcePath = _folder.Combine("corner.png");
            using (var image = new MagickImage(MagickColors.Blue, 400, 300))
            {
                using var corner = new MagickImage(MagickColors.Red, 40, 30);
                image.Composite(corner, 0, 0, CompositeOperator.Over);
                image.Write(sourcePath, MagickFormat.Png);
            }
            var destPath = _folder.Combine("turned.png");

            // Mirroring left to right puts the red corner at the top right, and a quarter turn
            // clockwise then takes the top right to the bottom right.
            var transform = new ImageUtils.PictureTransform { QuarterRotations = 1, FlipX = true };
            Assert.That(
                ImageUtils.TransformAndCropImage(sourcePath, destPath, transform, Rectangle.Empty),
                Is.True
            );

            using var turned = new MagickImage(destPath);
            Assert.That(turned.Width, Is.EqualTo(300));
            Assert.That(turned.Height, Is.EqualTo(400));
            Assert.That(turned.Page.X, Is.EqualTo(0), "page offset x");
            Assert.That(turned.Page.Y, Is.EqualTo(0), "page offset y");
            using var pixels = turned.GetPixels();
            Assert.That(pixels.GetPixel(299, 399).ToColor(), Is.EqualTo(MagickColors.Red));
            Assert.That(pixels.GetPixel(0, 0).ToColor(), Is.EqualTo(MagickColors.Blue));
        }

        [Test]
        public void TransformAndCropImage_NoTransform_AnimatedGif_CropsEveryFrame()
        {
            var sourcePath = _folder.Combine("animated.gif");
            using (var frames = new MagickImageCollection())
            {
                frames.Add(new MagickImage(MagickColors.Red, 400, 300));
                frames.Add(new MagickImage(MagickColors.Blue, 400, 300));
                foreach (var frame in frames)
                    frame.AnimationDelay = 50;
                frames.Write(sourcePath, MagickFormat.Gif);
            }
            using (var check = new MagickImageCollection(sourcePath))
                Assert.That(check.Count, Is.EqualTo(2), "setup: the GIF should have two frames");
            var destPath = _folder.Combine("cropped.gif");

            Assert.That(Crop(sourcePath, destPath, new Rectangle(50, 40, 100, 80)), Is.True);

            using (var result = new MagickImageCollection(destPath))
            {
                Assert.That(result.Count, Is.EqualTo(2), "the animation should keep both frames");
                var expectedColors = new[] { MagickColors.Red, MagickColors.Blue };
                for (var i = 0; i < result.Count; i++)
                {
                    Assert.That(result[i].Width, Is.EqualTo(100), $"frame {i} width");
                    Assert.That(result[i].Height, Is.EqualTo(80), $"frame {i} height");
                    Assert.That(result[i].Page.X, Is.EqualTo(0), $"frame {i} page offset");
                    Assert.That(result[i].Page.Y, Is.EqualTo(0), $"frame {i} page offset");
                    Assert.That(result[i].AnimationDelay, Is.EqualTo(50), $"frame {i} delay");
                    using var pixels = result[i].GetPixels();
                    Assert.That(
                        pixels.GetPixel(50, 40).ToColor(),
                        Is.EqualTo(expectedColors[i]),
                        $"frame {i} color"
                    );
                }
            }
        }

        [Test]
        public void TransformAndCropImage_AnimatedGifToPng_WritesTheFirstFrame()
        {
            var sourcePath = _folder.Combine("animated-to-png.gif");
            using (var frames = new MagickImageCollection())
            {
                frames.Add(new MagickImage(MagickColors.Red, 400, 300));
                frames.Add(new MagickImage(MagickColors.Blue, 400, 300));
                frames.Write(sourcePath, MagickFormat.Gif);
            }
            var destPath = _folder.Combine("first-frame.png");

            Assert.That(
                ImageUtils.TransformAndCropImage(
                    sourcePath,
                    destPath,
                    new ImageUtils.PictureTransform(),
                    Rectangle.Empty
                ),
                Is.True
            );

            using (var result = new MagickImageCollection(destPath))
            {
                Assert.That(result.Count, Is.EqualTo(1));
                using var pixels = result[0].GetPixels();
                Assert.That(pixels.GetPixel(10, 10).ToColor(), Is.EqualTo(MagickColors.Red));
            }
        }

        [Test]
        public void TransformAndCropImage_Svg_RefusesAndWritesNothing()
        {
            var sourcePath = _folder.Combine("drawing.svg");
            RobustFile.WriteAllText(
                sourcePath,
                "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"400\" height=\"300\">"
                    + "<rect x=\"50\" y=\"40\" width=\"100\" height=\"80\" fill=\"red\"/></svg>"
            );
            Assert.That(
                ImageUtils.TryGetImageSize(sourcePath, out var size),
                Is.True,
                "setup: Magick.NET should read the SVG"
            );
            Assert.That(size, Is.EqualTo(new Size(400, 300)), "setup: the SVG's size");
            var destPath = _folder.Combine("turned.svg");

            var transform = new ImageUtils.PictureTransform { QuarterRotations = 1 };
            Assert.That(
                ImageUtils.TransformAndCropImage(sourcePath, destPath, transform, Rectangle.Empty),
                Is.False,
                "converting would turn the drawing into pixels"
            );
            Assert.That(RobustFile.Exists(destPath), Is.False);
        }

        [Test]
        public void TransformAndCropImage_NoTransform_NonAsciiPaths_Crops()
        {
            var folder = Path.Combine(_folder.Path, "மரியாதை ராமன் கதைகள்");
            Directory.CreateDirectory(folder);
            var sourcePath = Path.Combine(folder, "テスト画像.png");
            RobustFile.Move(MakeBlueWithRedRectangle("source.png"), sourcePath);
            var destPath = Path.Combine(folder, "切り抜き.png");

            Assert.That(Crop(sourcePath, destPath, new Rectangle(50, 40, 100, 80)), Is.True);

            Assert.That(GetSize(destPath), Is.EqualTo(new Size(100, 80)));
        }

        [TestCase("credited.png")]
        [TestCase("credited.jpg")]
        public void ResizeImageFileWithOptionalTransparency_WithCredits_KeepsEachCreditOnce(
            string fileName
        )
        {
            var path = _folder.Combine(fileName);
            using (var image = new MagickImage(MagickColors.Blue, 800, 600))
                image.Write(path);
            const string creator = "Credited Artist BLXV";
            const string copyright = "Copyright 2026 Credit Test BLXV";
            new SIL.Core.ClearShare.MetadataCore
            {
                Creator = creator,
                CopyrightNotice = copyright,
            }.Write(path);
            var creatorCount = CountOccurrences(path, creator);
            var copyrightCount = CountOccurrences(path, copyright);
            Assert.That(
                creatorCount,
                Is.GreaterThan(0),
                "setup: the file should carry the creator"
            );
            Assert.That(
                copyrightCount,
                Is.GreaterThan(0),
                "setup: the file should carry the copyright"
            );

            Assert.That(ResizeFile(path, new Size(400, 300), false), Is.True);

            Assert.That(
                GetSize(path),
                Is.EqualTo(new Size(400, 300)),
                "the file should be resized"
            );
            Assert.That(CountOccurrences(path, creator), Is.EqualTo(creatorCount), "creator");
            Assert.That(CountOccurrences(path, copyright), Is.EqualTo(copyrightCount), "copyright");
        }

        /// <summary>
        /// Write a one-frame GIF whose red 100x50 frame sits at (60,40) on a 400x300 canvas,
        /// covering only part of it.
        /// </summary>
        private string WriteGifWithSmallOffsetFrame(string fileName)
        {
            var path = _folder.Combine(fileName);
            using var frames = new MagickImageCollection();
            var small = new MagickImage(MagickColors.Red, 100, 50);
            small.Page = new MagickGeometry(60, 40, 400, 300);
            frames.Add(small);
            frames.Write(path, MagickFormat.Gif);
            return path;
        }

        private static int CountOccurrences(string path, string text)
        {
            return Encoding.Latin1.GetString(RobustFile.ReadAllBytes(path)).Split(text).Length - 1;
        }

        [Test]
        public void TryGetImageSize_GifWhoseFirstFrameIsSmallerThanItsCanvas_ReturnsTheCanvasSize()
        {
            var path = _folder.Combine("partial-first-frame.gif");
            using (var frames = new MagickImageCollection())
            {
                var small = new MagickImage(MagickColors.Red, 100, 50);
                small.Page = new MagickGeometry(10, 10, 400, 300);
                frames.Add(small);
                var whole = new MagickImage(MagickColors.Blue, 400, 300);
                whole.Page = new MagickGeometry(0, 0, 400, 300);
                frames.Add(whole);
                frames.Write(path, MagickFormat.Gif);
            }
            using (var check = new MagickImageCollection(path))
            {
                Assert.That(
                    check[0].Width,
                    Is.EqualTo(100),
                    "setup: the first frame should be small"
                );
                Assert.That(
                    check[0].Page.Width,
                    Is.EqualTo(400),
                    "setup: the canvas should be wide"
                );
            }

            Assert.That(ImageUtils.TryGetImageSize(path, out var size), Is.True);

            Assert.That(size, Is.EqualTo(new Size(400, 300)));
        }

        [Test]
        public void TransformAndCropImage_GifWhoseFrameIsSmallerThanItsCanvas_CropsInCanvasCoordinates()
        {
            var sourcePath = WriteGifWithSmallOffsetFrame("partial-frame.gif");
            using (var check = new MagickImageCollection(sourcePath))
            {
                Assert.That(check[0].Width, Is.EqualTo(100), "setup: the frame should be small");
                Assert.That(check[0].Page.X, Is.EqualTo(60), "setup: the frame should be offset");
            }
            var destPath = _folder.Combine("partial-frame-cropped.png");

            Assert.That(Crop(sourcePath, destPath, new Rectangle(60, 40, 100, 50)), Is.True);

            using (var result = new MagickImage(destPath))
            {
                Assert.That(result.Width, Is.EqualTo(100));
                Assert.That(result.Height, Is.EqualTo(50));
                using var pixels = result.GetPixels();
                Assert.That(pixels.GetPixel(0, 0).ToColor(), Is.EqualTo(MagickColors.Red));
                Assert.That(pixels.GetPixel(99, 49).ToColor(), Is.EqualTo(MagickColors.Red));
            }
        }

        [Test]
        public void TransformAndCropImage_GifWhoseFrameIsSmallerThanItsCanvas_LeavesTheRestSeeThrough()
        {
            var sourcePath = WriteGifWithSmallOffsetFrame("partial-opaque-frame.gif");
            using (var check = new MagickImage(sourcePath))
                Assert.That(check.HasAlpha, Is.False, "setup: the frame itself should be opaque");
            var destPath = _folder.Combine("partial-opaque-frame-cropped.png");

            // Take in some of the canvas that the frame does not cover.
            Assert.That(Crop(sourcePath, destPath, new Rectangle(0, 0, 200, 100)), Is.True);

            Assert.That(
                ReadPixel(destPath, 10, 10).A,
                Is.EqualTo(0),
                "canvas outside the frame should stay see-through"
            );
            Assert.That(ReadPixel(destPath, 100, 60), Is.EqualTo(MagickColors.Red));
        }

        [Test]
        public void TryGetImageSize_Png_ReturnsItsPixelSize()
        {
            var path = _folder.Combine("plain.png");
            using (var image = new MagickImage(MagickColors.Blue, 320, 240))
                image.Write(path);

            Assert.That(ImageUtils.TryGetImageSize(path, out var size), Is.True);

            Assert.That(size, Is.EqualTo(new Size(320, 240)));
        }

        [Test]
        public void TryGetImageSize_NotAPicture_ReturnsFalse()
        {
            var path = _folder.Combine("notes.png");
            RobustFile.WriteAllText(path, "This is not a picture.");

            Assert.That(ImageUtils.TryGetImageSize(path, out var size), Is.False);
            Assert.That(size, Is.EqualTo(new Size(0, 0)));
        }

        [Test]
        public void StripMetadataFromImageFile_KeepsTheColorProfileAndDropsTheRest()
        {
            var path = _folder.Combine("photo.jpg");
            using (var image = new MagickImage(MagickColors.SteelBlue, 400, 300))
            {
                image.SetProfile(ColorProfiles.SRGB);
                var exif = new ExifProfile();
                exif.SetValue(ExifTag.Artist, "Bilha Amos");
                image.SetProfile(exif);
                image.Write(path, MagickFormat.Jpeg);
            }
            using (var before = new MagickImage(path))
            {
                Assert.That(before.GetColorProfile(), Is.Not.Null, "setup: color profile");
                Assert.That(before.GetExifProfile(), Is.Not.Null, "setup: exif profile");
            }

            using (var imageInfo = BloomImage.FromFileRobustly(path))
                ImageUtils.StripMetadataFromImageFile(imageInfo);

            using var after = new MagickImage(path);
            Assert.That(after.GetColorProfile(), Is.Not.Null, "the color profile should stay");
            Assert.That(after.GetExifProfile(), Is.Null, "the exif profile should go");
        }

        [Test]
        public void TryChangeFormatToJpegIfHelpful_FileAlreadyAtDestination_IsReplaced()
        {
            var pngPath = FileLocationUtilities.GetFileDistributedWithApplication(
                "src/BloomTests/ImageProcessing/images",
                "man.png"
            );
            var jpegPath = _folder.Combine("man.jpg");
            RobustFile.WriteAllText(jpegPath, "left over from something else");

            using (var image = BloomImage.FromFileRobustly(pngPath))
                Assert.That(ImageUtils.TryChangeFormatToJpegIfHelpful(image, jpegPath), Is.True);

            Assert.That(ImageUtils.GetImageFileFormat(jpegPath), Is.EqualTo(ImageFileFormat.Jpeg));
        }

        private string MakeBlueWithRedRectangle(string fileName)
        {
            var path = _folder.Combine(fileName);
            using var image = new MagickImage(MagickColors.Blue, 400, 300);
            using var rectangle = new MagickImage(MagickColors.Red, 100, 80);
            image.Composite(rectangle, 50, 40, CompositeOperator.Over);
            image.Write(path, MagickFormat.Png);
            return path;
        }

        [Test]
        public void TryGetImageSize_PhotoTurnedByItsOrientation_ReturnsTheTurnedSize()
        {
            var path = MakeTurnedPhoto("turned.jpg");

            Assert.That(ImageUtils.TryGetImageSize(path, out var size), Is.True);
            Assert.That(size, Is.EqualTo(new Size(100, 200)));
        }

        [Test]
        public void TransformAndCropImage_PhotoTurnedByItsOrientation_CropsThePictureAsItIsShown()
        {
            var sourcePath = MakeTurnedPhoto("turned.jpg");
            var destPath = _folder.Combine("cropped.png");

            // The top half of the picture as it is shown, which is red.
            Assert.That(Crop(sourcePath, destPath, new Rectangle(0, 0, 100, 100)), Is.True);

            using var cropped = new MagickImage(destPath);
            Assert.That(cropped.Width, Is.EqualTo(100));
            Assert.That(cropped.Height, Is.EqualTo(100));
            AssertIsShownUpright(cropped);
            AssertMostlyRed(ReadPixel(destPath, 50, 50), "the middle of the crop");
        }

        [Test]
        public void ResizeImageFileWithOptionalTransparency_PhotoTurnedByItsOrientation_ScalesThePictureAsItIsShown(
            [Values] bool withCredits
        )
        {
            var path = MakeTurnedPhoto("turned.jpg", withCredits);

            Assert.That(ResizeFile(path, new Size(50, 100), false), Is.True);

            Assert.That(GetSize(path), Is.EqualTo(new Size(50, 100)));
            using (var resized = new MagickImage(path))
                AssertIsShownUpright(resized);
            AssertMostlyRed(ReadPixel(path, 25, 25), "the top of the picture");
            AssertMostlyBlue(ReadPixel(path, 25, 75), "the bottom of the picture");
        }

        /// <summary>
        /// The bytes for a device are of the picture as it is shown, and nothing in them tells a
        /// reader to turn it again, though the original file, whose credits they keep, does.
        /// </summary>
        [Test]
        public void GetImageBytesForElectronicPub_PhotoTurnedByItsOrientation_IsUprightWithItsCredits()
        {
            var path = MakeTurnedPhoto("turned.jpg", withCredits: true);

            var bytes = Bloom.Book.BookCompressor.GetImageBytesForElectronicPub(
                path,
                false,
                new Bloom.Book.ImagePublishSettings { MaxWidth = 100, MaxHeight = 50 }
            );

            var reducedPath = _folder.Combine("reduced.jpg");
            RobustFile.WriteAllBytes(reducedPath, bytes);
            Assert.That(GetSize(reducedPath), Is.EqualTo(new Size(50, 100)));
            using (var reduced = new MagickImage(reducedPath))
                AssertIsShownUpright(reduced);
            AssertMostlyRed(ReadPixel(reducedPath, 25, 25), "the top of the picture");
            AssertMostlyBlue(ReadPixel(reducedPath, 25, 75), "the bottom of the picture");
            Assert.That(
                RobustFileIO.MetadataFromFile(reducedPath).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody")
            );
        }

        [Test]
        public void BloomImage_FromFile_PhotoTurnedByItsOrientation_IsUpright()
        {
            var path = MakeTurnedPhoto("turned.jpg");

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.FileIsTurnedByItsOrientation, Is.True);
            Assert.That(picture.Size, Is.EqualTo(new Size(100, 200)));
            using var bitmap = BloomClipboard.ToBitmap(picture.Picture);
            var top = bitmap.GetPixel(50, 50);
            var bottom = bitmap.GetPixel(50, 150);
            Assert.That(top.R, Is.GreaterThan(200), $"the top should be red, not {top}");
            Assert.That(top.B, Is.LessThan(60), $"the top should be red, not {top}");
            Assert.That(bottom.B, Is.GreaterThan(200), $"the bottom should be blue, not {bottom}");
            Assert.That(bottom.R, Is.LessThan(60), $"the bottom should be blue, not {bottom}");
        }

        [Test]
        public void BloomImage_FromFile_UprightPhoto_IsNotTurned()
        {
            var path = MakeBlueWithRedRectangle("upright.png");

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.FileIsTurnedByItsOrientation, Is.False);
            Assert.That(picture.Size, Is.EqualTo(GetSize(path)));
        }

        [Test]
        public void ProcessAndSaveImageIntoFolder_PhotoTurnedByItsOrientation_SavesItUpright(
            [Values] bool withCredits
        )
        {
            var sourcePath = MakeTurnedPhoto("turned.jpg", withCredits);
            using var bookFolder = new TemporaryFolder(_folder, "book");
            using var picture = BloomImage.FromFile(sourcePath);
            picture.Metadata.CopyrightNotice = "Copyright 2026 Somebody";

            var fileName = ImageUtils.ProcessAndSaveImageIntoFolder(
                picture,
                bookFolder.Path,
                false
            );
            // Changing a picture writes its metadata into the book's copy afterwards, as here, and
            // that metadata says the picture is upright.
            var savedPath = bookFolder.Combine(fileName);
            picture.Metadata.Write(savedPath);

            Assert.That(Path.GetExtension(fileName), Is.EqualTo(".jpg"));
            using (var saved = new MagickImage(savedPath))
            {
                AssertIsShownUpright(saved);
                Assert.That(saved.Width, Is.EqualTo(100));
                Assert.That(saved.Height, Is.EqualTo(200));
            }
            AssertMostlyRed(ReadPixel(savedPath, 50, 50), "the top of the picture");
            AssertMostlyBlue(ReadPixel(savedPath, 50, 150), "the bottom of the picture");
            Assert.That(
                RobustFileIO.MetadataFromFile(savedPath).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody")
            );
        }

        /// <summary>
        /// A program (an older Bloom, for one) that turned a photo upright may have left a file
        /// whose pixels and EXIF are upright but whose XMP still holds the old orientation.
        /// Changing the credits of that file must not turn its picture.
        /// </summary>
        [Test]
        public void BloomImage_WriteMetadataToUprightPhotoWithTurnedXmp_LeavesItUpright()
        {
            var path = MakeTurnedPhoto("turned.jpg", withCredits: true);
            using (var photo = new MagickImage(path))
            {
                photo.AutoOrient();
                photo.Write(path);
            }
            using (var check = new MagickImage(path))
            {
                Assert.That(
                    check.Orientation,
                    Is.EqualTo(ImageMagick.Orientation.TopLeft),
                    "setup: the EXIF should say that the photo is upright"
                );
                Assert.That(
                    GetXmp(check),
                    Does.Match("Orientation.{1,3}6"),
                    "setup: the old orientation should still be in the XMP"
                );
            }

            using (var picture = BloomImage.FromFile(path))
            {
                Assert.That(picture.FileIsTurnedByItsOrientation, Is.False);
                picture.Metadata.CopyrightNotice = "Copyright 2026 Somebody Else";
                picture.Metadata.Write(path);
            }

            using (var written = new MagickImage(path))
                AssertIsShownUpright(written);
            Assert.That(
                RobustFileIO.MetadataFromFile(path).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody Else")
            );
        }

        /// <summary>
        /// An older book can have a photo whose file still turns its picture. Changing its credits
        /// must not leave the picture on its side.
        /// </summary>
        [Test]
        public void SaveImageMetadataIfNeeded_PhotoTurnedByItsOrientation_StillShowsItUpright(
            [Values] bool withCredits,
            [Values] bool newMetadata
        )
        {
            var path = MakeTurnedPhoto("turned.jpg", withCredits);
            // The Copyright and License dialog makes a new MetadataCore for what the user enters.
            var metadata = new MetadataCore();
            if (!newMetadata)
            {
                using var picture = BloomImage.FromFile(path);
                metadata = picture.Metadata;
            }
            metadata.CopyrightNotice = "Copyright 2026 Somebody Else";

            ImageUtils.SaveImageMetadataIfNeeded(metadata, _folder.Path, "turned.jpg");

            using (var file = new MagickImage(path))
                AssertIsShownUpright(file);
            using var saved = BloomImage.FromFile(path);
            Assert.That(saved.Metadata.CopyrightNotice, Is.EqualTo("Copyright 2026 Somebody Else"));
            Assert.That(saved.Size, Is.EqualTo(new Size(100, 200)));
            using var bitmap = BloomClipboard.ToBitmap(saved.Picture);
            var top = bitmap.GetPixel(50, 50);
            Assert.That(top.R, Is.GreaterThan(200), $"the top should be red, not {top}");
            var bottom = bitmap.GetPixel(50, 150);
            Assert.That(bottom.B, Is.GreaterThan(200), $"the bottom should be blue, not {bottom}");
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool CreateHardLink(
            string newName,
            string existingFile,
            IntPtr securityAttributes
        );

        /// <summary>
        /// The photo in the book may be the only copy, so writing its upright pixels must leave the
        /// old file whole until the new one is complete. A second name for the old file (a hard
        /// link) shows that it does: writing into the file would change what that name shows too.
        /// </summary>
        [Test]
        public void SavingATurnedPhotoOverItself_ReplacesTheFileRatherThanWritingIntoIt(
            [Values] bool byPasting
        )
        {
            var path = MakeTurnedPhoto("turned.jpg");
            var oldBytes = RobustFile.ReadAllBytes(path);
            using var otherFolder = new TemporaryFolder("SavingATurnedPhotoOverItself");
            var oldFile = otherFolder.Combine("old.jpg");
            Assert.That(CreateHardLink(oldFile, path, IntPtr.Zero), Is.True, "setup: a hard link");

            if (byPasting)
            {
                using var picture = BloomImage.FromFile(path);
                ImageUtils.ProcessAndSaveImageIntoFolder(picture, _folder.Path, isSameFile: true);
            }
            else
            {
                ImageUtils.SaveImageMetadataIfNeeded(
                    new MetadataCore { CopyrightNotice = "Copyright 2026 Somebody" },
                    _folder.Path,
                    "turned.jpg"
                );
            }

            Assert.That(
                GetSize(path),
                Is.EqualTo(new Size(100, 200)),
                "it should be saved upright"
            );
            Assert.That(RobustFile.ReadAllBytes(oldFile), Is.EqualTo(oldBytes));
            Assert.That(
                Directory.GetFiles(_folder.Path),
                Is.EqualTo(new[] { path }),
                "it should leave no other file in the book"
            );
        }

        /// <summary>
        /// XMP can name the orientation with any prefix or with none, as an element or as an
        /// attribute, and TagLib reads them all. So all of them must be corrected when the pixels are
        /// turned; otherwise writing the credits would turn the picture again.
        /// </summary>
        [TestCase(
            "<rdf:Description xmlns:tiff='http://ns.adobe.com/tiff/1.0/' tiff:Orientation='6'/>"
        )]
        [TestCase(
            "<rdf:Description><tiff:Orientation xmlns:tiff='http://ns.adobe.com/tiff/1.0/'>6</tiff:Orientation></rdf:Description>"
        )]
        [TestCase(
            "<rdf:Description><t:Orientation xmlns:t='http://ns.adobe.com/tiff/1.0/'>6</t:Orientation></rdf:Description>"
        )]
        [TestCase(
            "<rdf:Description><Orientation xmlns='http://ns.adobe.com/tiff/1.0/'>6</Orientation></rdf:Description>"
        )]
        public void WritingCreditsOfTurnedPhoto_HoweverItsXmpNamesTheOrientation_LeavesItUpright(
            string description
        )
        {
            var path = MakeTurnedPhoto("turned.jpg");
            using (var photo = new MagickImage(path))
            {
                var xmp =
                    "<x:xmpmeta xmlns:x='adobe:ns:meta/'>"
                    + "<rdf:RDF xmlns:rdf='http://www.w3.org/1999/02/22-rdf-syntax-ns#'>"
                    + description
                    + "</rdf:RDF></x:xmpmeta>";
                photo.SetProfile(new XmpProfile(Encoding.UTF8.GetBytes(xmp)));
                photo.Write(path);
            }

            using (var picture = BloomImage.FromFile(path))
            {
                Assert.That(picture.FileIsTurnedByItsOrientation, Is.True, "setup: it is turned");
                picture.Metadata.CopyrightNotice = "Copyright 2026 Somebody";
                picture.SaveUpdatedMetadataIfItMakesSense();
            }

            using (var saved = new MagickImage(path))
                AssertIsShownUpright(saved);
            Assert.That(GetSize(path), Is.EqualTo(new Size(100, 200)));
            Assert.That(
                RobustFileIO.MetadataFromFile(path).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody")
            );
        }

        /// <summary>
        /// Publishing trims each picture's metadata down to its credits. A photo that the file
        /// still turns (one that an older Bloom put in the book) must not lose that orientation
        /// while its pixels stay as they are.
        /// </summary>
        [Test]
        public void ReallyCropImages_UncroppedTurnedPhoto_IsStillShownUpright(
            [Values] bool withCredits
        )
        {
            var path = MakeTurnedPhoto("turned.jpg", withCredits);
            var dom = new HtmlDom("<html><body><img src='turned.jpg'/></body></html>");

            ImageUtils.ReallyCropImages(
                dom.RawDom,
                _folder.Path,
                _folder.Path,
                alsoTrimMetadataForUncroppedImages: true
            );

            using var picture = new MagickImage(path);
            picture.AutoOrient(); // as a browser shows it
            Assert.That(picture.Width, Is.EqualTo(100));
            Assert.That(picture.Height, Is.EqualTo(200));
            using var pixels = picture.GetPixels();
            AssertMostlyRed(pixels.GetPixel(50, 50).ToColor(), "the top of the picture");
            AssertMostlyBlue(pixels.GetPixel(50, 150).ToColor(), "the bottom of the picture");
        }

        /// <summary>
        /// When another program keeps a turned photo open, replacing it must fail in the way that
        /// Bloom recognizes as the file being in use (so that it waits and tries again, and tells
        /// the user the right thing), and leave the photo and its folder as they were.
        /// </summary>
        [Test]
        public void SaveOver_FileHeldOpen_FailsWithFileInUseErrorAndLeavesTheFileAlone()
        {
            var path = MakeTurnedPhoto("turned.jpg");
            var oldBytes = RobustFile.ReadAllBytes(path);
            using var picture = BloomImage.FromFile(path);

            using (new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                var error = Assert.Catch(() => picture.SaveOver(path, ImageFileFormat.Jpeg));
                Assert.That(RobustFileIO.IsFileInUseError(error), Is.True, error.ToString());
            }

            Assert.That(RobustFile.ReadAllBytes(path), Is.EqualTo(oldBytes));
            Assert.That(Directory.GetFiles(_folder.Path), Is.EqualTo(new[] { path }));
        }

        /// <summary>
        /// Pasting a picture back in its own place reuses its file. If that file turns its picture,
        /// it must still show it upright once the picture's metadata is written to it.
        /// </summary>
        [Test]
        public void ProcessAndSaveImageIntoFolder_TurnedPhotoOverItself_StaysUpright()
        {
            var path = MakeTurnedPhoto("turned.jpg");
            using (var picture = BloomImage.FromFile(path))
            {
                var fileName = ImageUtils.ProcessAndSaveImageIntoFolder(
                    picture,
                    _folder.Path,
                    isSameFile: true
                );
                Assert.That(fileName, Is.EqualTo("turned.jpg"));
                ImageUtils.SaveImageMetadata(picture, path);
            }

            using (var saved = new MagickImage(path))
                AssertIsShownUpright(saved);
            Assert.That(GetSize(path), Is.EqualTo(new Size(100, 200)));
            AssertMostlyRed(ReadPixel(path, 50, 50), "the top of the picture");
        }

        /// <summary>
        /// The file conversions turn a picture upright too, and must not fail on one because its
        /// XMP is damaged.
        /// </summary>
        [Test]
        public void TurnUpright_XmpIsNotXml_StillTurnsThePicture()
        {
            using var photo = new MagickImage(MakeTurnedPhoto("turned.jpg"));
            photo.SetProfile(new XmpProfile(Encoding.UTF8.GetBytes("<x:xmpmeta> not XML")));

            var xmpMayBeTurned = ImageUtils.TurnUpright(photo);

            Assert.That(xmpMayBeTurned, Is.True, "it cannot tell what the XMP says");
            AssertIsShownUpright(photo);
            Assert.That(photo.Width, Is.EqualTo(100));
            Assert.That(photo.Height, Is.EqualTo(200));
        }

        /// <summary>
        /// TagLib cannot read the metadata of a WebP picture. That must not keep Bloom from
        /// loading one that its orientation turns.
        /// </summary>
        [Test]
        public void BloomImage_FromFile_TurnedPhotoWhoseMetadataCannotBeRead_IsUpright()
        {
            var path = _folder.Combine("turned.webp");
            using (var photo = new MagickImage(MakeTurnedPhoto("turned.jpg")))
                photo.Write(path, MagickFormat.WebP);

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.FileIsTurnedByItsOrientation, Is.True, "setup: it is turned");
            Assert.That(picture.Size, Is.EqualTo(new Size(100, 200)));
        }

        [Test]
        public void BloomImage_FromFile_CmykJpegNamedPng_ReadsItsCreditsAndColors()
        {
            var jpegPath = _folder.Combine("cmyk.jpg");
            using (var image = new MagickImage(MagickColors.Red, 20, 20))
            {
                image.TransformColorSpace(ColorProfiles.SRGB, ColorProfiles.USWebCoatedSWOP);
                image.Write(jpegPath, MagickFormat.Jpeg);
            }
            using (var check = new MagickImage(jpegPath))
                Assert.That(check.ColorSpace, Is.EqualTo(ColorSpace.CMYK), "setup: a CMYK JPEG");
            var metadata = new MetadataCore { CopyrightNotice = "Copyright 2026 Somebody" };
            metadata.Write(jpegPath);
            var path = _folder.Combine("mislabeled.png");
            RobustFile.Move(jpegPath, path);
            var bytesBefore = RobustFile.ReadAllBytes(path);

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.Format, Is.EqualTo(ImageFileFormat.Jpeg));
            Assert.That(picture.Metadata.CopyrightNotice, Is.EqualTo("Copyright 2026 Somebody"));
            using var bitmap = BloomClipboard.ToBitmap(picture.Picture);
            var color = bitmap.GetPixel(10, 10);
            Assert.That(color.R, Is.GreaterThan(200), $"should still be red, not {color}");
            Assert.That(color.G, Is.LessThan(80), $"should still be red, not {color}");
            Assert.That(color.B, Is.LessThan(80), $"should still be red, not {color}");
            Assert.That(
                RobustFile.ReadAllBytes(path),
                Is.EqualTo(bytesBefore),
                "reading the picture should leave its file alone"
            );
        }

        [TestCase(MagickFormat.Jpeg, "adobe.jpg")]
        [TestCase(MagickFormat.Png, "adobe.png")]
        public void BloomImage_FromFile_AdobeRgbPicture_ReadsItsColorsInSrgb(
            MagickFormat format,
            string name
        )
        {
            var path = WriteAdobeRgbGreen(name, format, 20, 20);

            using var picture = BloomImage.FromFile(path);

            AssertIsSrgbGreen(picture.Picture);
        }

        [Test]
        public void BloomImage_FromFile_AdobeRgbPalettePicture_KeepsItsPaletteInSrgb()
        {
            var path = WriteAdobeRgbGreen("drawing.png", MagickFormat.Png8, 20, 20);
            using (var stored = new MagickImage(path))
                Assert.That(stored.ClassType, Is.EqualTo(ClassType.Pseudo), "setup: a palette PNG");

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.IsIndexed, Is.True, "the picture should keep its palette");
            AssertIsSrgbGreen(picture.Picture);
        }

        [TestCase(false)]
        [TestCase(true)]
        public void BloomImage_FromFileThenSave_PaletteTiffWithItsOwnOpacity_KeepsEveryPixelsOpacity(
            bool inAdobeRgb
        )
        {
            var path = _folder.Combine("palette-and-alpha.tif");
            RobustFile.WriteAllBytes(
                path,
                MakePaletteTiffWithOpacity(
                    inAdobeRgb ? ColorProfiles.AdobeRGB1998.ToByteArray() : null
                )
            );
            using (var stored = new MagickImage(path))
            {
                Assert.That(stored.ClassType, Is.EqualTo(ClassType.Pseudo), "setup: a palette");
                Assert.That(
                    stored.TotalColors,
                    Is.EqualTo(1024),
                    "setup: more colors than the palette holds"
                );
            }

            using var picture = BloomImage.FromFile(path);
            var savedPath = _folder.Combine("saved.png");
            picture.Save(savedPath);

            Assert.That(picture.Picture.TotalColors, Is.EqualTo(1024), "as read");
            using var saved = new MagickImage(savedPath);
            Assert.That(saved.TotalColors, Is.EqualTo(1024), "as saved");
            using var pixels = saved.GetPixels();
            Assert.That(pixels.GetPixel(0, 0).ToColor().A, Is.EqualTo(0), "see-through corner");
            Assert.That(
                pixels.GetPixel(31, 31).ToColor().A,
                Is.EqualTo(252),
                "nearly opaque corner"
            );
        }

        /// <summary>
        /// A 32x32 TIFF with an 8-bit palette of 16 colors (one per column) whose pixels each carry
        /// their own opacity as an extra sample (64 levels, by row and half), so it has 1024
        /// different pixels. Magick.NET reads it as a palette picture, but never writes one. It
        /// carries the given color profile, if any.
        /// </summary>
        private static byte[] MakePaletteTiffWithOpacity(byte[] iccProfile)
        {
            const int size = 32;
            var pixels = new byte[size * size * 2];
            for (var y = 0; y < size; y++)
            for (var x = 0; x < size; x++)
            {
                var i = (y * size + x) * 2;
                pixels[i] = (byte)(x % 16);
                pixels[i + 1] = (byte)(y * 8 + x / 16 * 4);
            }
            // TIFF lists all the reds, then all the greens, then all the blues, in 16 bits each.
            var colormap = new ushort[3 * 256];
            for (var c = 0; c < 16; c++)
            {
                colormap[c] = (ushort)(c * 16 * 257);
                colormap[256 + c] = 128 * 257;
                colormap[512 + c] = (ushort)((255 - c * 16) * 257);
            }
            using var stream = new MemoryStream();
            using var writer = new BinaryWriter(stream);
            writer.Write(Encoding.ASCII.GetBytes("II"));
            writer.Write((ushort)42);
            writer.Write(0u); // where the tags start, filled in below
            var pixelsOffset = (uint)stream.Position;
            writer.Write(pixels);
            var colormapOffset = (uint)stream.Position;
            foreach (var value in colormap)
                writer.Write(value);
            var profileOffset = (uint)stream.Position;
            if (iccProfile != null)
                writer.Write(iccProfile);
            if (stream.Position % 2 == 1)
                writer.Write((byte)0);
            var tagsOffset = (uint)stream.Position;
            const ushort shortType = 3,
                longType = 4,
                undefinedType = 7;
            var tags = new List<(ushort tag, ushort type, uint count, uint value)>
            {
                (256, shortType, 1, size), // width
                (257, shortType, 1, size), // height
                (258, shortType, 2, 8 | (8u << 16)), // 8 bits in each of the 2 samples
                (259, shortType, 1, 1), // no compression
                (262, shortType, 1, 3), // palette
                (273, longType, 1, pixelsOffset),
                (277, shortType, 1, 2), // samples per pixel
                (278, shortType, 1, size), // rows per strip
                (279, longType, 1, (uint)pixels.Length),
                (284, shortType, 1, 1), // samples stored together
                (320, shortType, (uint)colormap.Length, colormapOffset),
                (338, shortType, 1, 2), // the extra sample is opacity, not premultiplied
            };
            if (iccProfile != null)
                tags.Add((34675, undefinedType, (uint)iccProfile.Length, profileOffset));
            writer.Write((ushort)tags.Count);
            foreach (var (tag, type, count, value) in tags)
            {
                writer.Write(tag);
                writer.Write(type);
                writer.Write(count);
                // A value that fits in 4 bytes goes in place of the offset; in little-endian
                // order, a short written as a uint lands in the first 2 bytes, where it belongs.
                writer.Write(value);
            }
            writer.Write(0u); // no more images
            stream.Position = 4;
            writer.Write(tagsOffset);
            return stream.ToArray();
        }

        [Test]
        public void ProcessAndSaveImageIntoFolder_OversizedAdobeRgbPhoto_KeepsItsColorsInSrgb()
        {
            var path = WriteAdobeRgbGreen("big.jpg", MagickFormat.Jpeg, 6000, 40);
            using var picture = BloomImage.FromFile(path);
            Assert.That(picture.Width, Is.EqualTo(6000), "setup");
            using var bookFolder = new TemporaryFolder(_folder, "book");

            ImageUtils.ProcessAndSaveImageIntoFolder(picture, bookFolder.Path, false);

            Assert.That(picture.Width, Is.LessThan(6000), "the import should shrink the picture");
            AssertIsSrgbGreen(picture.Picture);
        }

        /// <summary>
        /// Bloom shows pictures as sRGB, so a picture's own profile must turn its stored values
        /// back into the sRGB colors it was made from.
        /// </summary>
        private static readonly MagickColor s_srgbGreen = new MagickColor(0, 180, 90);

        /// <summary>
        /// Write a picture of s_srgbGreen, stored in Adobe RGB with that profile embedded.
        /// </summary>
        private string WriteAdobeRgbGreen(string name, MagickFormat format, uint width, uint height)
        {
            var path = _folder.Combine(name);
            using (var image = new MagickImage(s_srgbGreen, width, height))
            {
                image.SetProfile(ColorProfiles.SRGB);
                image.TransformColorSpace(ColorProfiles.AdobeRGB1998);
                image.Quality = 100;
                image.Write(path, format);
            }
            using (var stored = new MagickImage(path))
                Assert.That(stored.GetColorProfile()?.Description, Does.Contain("Adobe"), "setup");
            var storedGreen = ReadPixel(path, 10, 10);
            Assert.That(
                Math.Abs(storedGreen.R - s_srgbGreen.R),
                Is.GreaterThan(20),
                $"setup: the stored values should differ from sRGB, not be {storedGreen}"
            );
            return path;
        }

        private static void AssertIsSrgbGreen(IMagickImage<byte> picture)
        {
            using var pixels = picture.GetPixels();
            var color = pixels.GetPixel(10, 10).ToColor();
            Assert.That((int)color.R, Is.EqualTo(s_srgbGreen.R).Within(6), $"red of {color}");
            Assert.That((int)color.G, Is.EqualTo(s_srgbGreen.G).Within(6), $"green of {color}");
            Assert.That((int)color.B, Is.EqualTo(s_srgbGreen.B).Within(6), $"blue of {color}");
        }

        [TestCase(false)]
        [TestCase(true)]
        public void TryResizeImageFile_FileThatCannotBeConverted_ResizesThePictureInMemory(
            bool makeOpaque
        )
        {
            // Red on the left half, see-through on the right.
            var path = _folder.Combine("half.png");
            using (var image = new MagickImage(MagickColors.Transparent, 100, 50))
            {
                using (var red = new MagickImage(MagickColors.Red, 50, 50))
                    image.Composite(red, 0, 0, CompositeOperator.Over);
                image.Write(path, MagickFormat.Png32);
            }
            using var picture = BloomImage.FromFile(path);
            Assert.That(picture.IsIndexed, Is.False, "setup: a full-color picture");
            // The picture's current file is one that Magick.NET cannot convert, so the resize
            // falls back to the picture in memory.
            var brokenPath = _folder.Combine("broken.png");
            RobustFile.WriteAllText(brokenPath, "not a picture");
            picture.CurrentFilePath = brokenPath;

            var resized = ImageUtils.TryResizeImageFile(picture, new Size(40, 20), makeOpaque);

            Assert.That(resized, Is.True);
            Assert.That(picture.Size, Is.EqualTo(new Size(40, 20)));
            using var pixels = picture.Picture.GetPixels();
            AssertMostlyRed(pixels.GetPixel(5, 10).ToColor(), "the left of the picture");
            var right = pixels.GetPixel(35, 10).ToColor();
            if (makeOpaque)
                Assert.That(right, Is.EqualTo(MagickColors.White), "made opaque on white");
            else
                Assert.That(right.A, Is.EqualTo(0), "still see-through");
        }

        [Test]
        public void BloomImage_SaveAsPngThenJpeg_KeepsTheJpegsOwnQuality()
        {
            var path = _folder.Combine("photo.jpg");
            using (var image = new MagickImage(MagickColors.Red, 40, 40))
            {
                image.Quality = 50;
                image.Write(path, MagickFormat.Jpeg);
            }
            Assert.That(ReadQuality(path), Is.EqualTo(50), "setup");
            using var picture = BloomImage.FromFile(path);
            var pngPath = _folder.Combine("copy.png");
            var jpegPath = _folder.Combine("copy.jpg");

            picture.SaveAs(pngPath, ImageFileFormat.Png);
            picture.SaveAs(jpegPath, ImageFileFormat.Jpeg);

            Assert.That(ReadQuality(jpegPath), Is.EqualTo(50));
        }

        [Test]
        public void BloomImage_FromFile_Svg_IsRefused()
        {
            var path = _folder.Combine("drawing.svg");
            RobustFile.WriteAllText(
                path,
                "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'><rect width='10' height='10' fill='red'/></svg>"
            );

            Assert.Throws<NotSupportedException>(() => BloomImage.FromFile(path).Dispose());
        }

        [TestCase(MagickFormat.Png, ".png", "mislabeled.jpg")]
        [TestCase(MagickFormat.Jpeg, ".jpg", "mislabeled.png")]
        [TestCase(MagickFormat.Gif, ".gif", "mislabeled.png")]
        public void MetadataFromFile_FileNamedAsAnotherFormat_ReadsItsCredits(
            MagickFormat format,
            string rightExtension,
            string wrongName
        )
        {
            var rightPath = _folder.Combine("picture" + rightExtension);
            using (var image = new MagickImage(MagickColors.Red, 20, 20))
                image.Write(rightPath, format);
            var metadata = new MetadataCore { CopyrightNotice = "Copyright 2026 Somebody" };
            metadata.Write(rightPath);
            Assert.That(
                RobustFileIO.MetadataFromFileAsNamed(rightPath).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody"),
                "setup: the credits are in the file"
            );
            var path = _folder.Combine(wrongName);
            RobustFile.Move(rightPath, path);
            var bytesBefore = RobustFile.ReadAllBytes(path);

            var credits = RobustFileIO.MetadataFromFile(path);

            Assert.That(credits.CopyrightNotice, Is.EqualTo("Copyright 2026 Somebody"));
            Assert.That(
                RobustFile.ReadAllBytes(path),
                Is.EqualTo(bytesBefore),
                "reading the credits should leave the file alone"
            );
        }

        /// <summary>
        /// A 200x100 JPEG, red on the left and blue on the right, whose EXIF orientation turns it
        /// a quarter turn clockwise. It is shown 100 wide and 200 high, red above blue. With
        /// credits, it also has XMP metadata, which holds the orientation a second time.
        /// </summary>
        private string MakeTurnedPhoto(string name, bool withCredits = false)
        {
            var path = _folder.Combine(name);
            using (var image = new MagickImage(MagickColors.Blue, 200, 100))
            using (var red = new MagickImage(MagickColors.Red, 100, 100))
            {
                image.Composite(red, 0, 0, CompositeOperator.Over);
                var exif = new ExifProfile();
                exif.SetValue(ExifTag.Orientation, (ushort)6);
                image.SetProfile(exif);
                image.Orientation = ImageMagick.Orientation.RightTop;
                image.Write(path, MagickFormat.Jpeg);
            }
            if (withCredits)
            {
                var metadata = RobustFileIO.MetadataFromFile(path);
                metadata.CopyrightNotice = "Copyright 2026 Somebody";
                metadata.Write(path);
            }
            using (var check = new MagickImage(path))
            {
                Assert.That(
                    check.Orientation,
                    Is.EqualTo(ImageMagick.Orientation.RightTop),
                    "setup: the photo should be turned by its orientation"
                );
                Assert.That(
                    GetXmp(check).Contains(":Orientation", StringComparison.Ordinal),
                    Is.EqualTo(withCredits),
                    "setup: a photo with credits has its orientation in the XMP too"
                );
                Assert.That(check.Width, Is.EqualTo(200), "setup: the stored pixels are wide");
            }
            return path;
        }

        private static string GetXmp(IMagickImage<byte> image) =>
            Encoding.UTF8.GetString(image.GetXmpProfile()?.ToByteArray() ?? new byte[0]);

        /// <summary>
        /// Check that neither the EXIF nor the XMP tells a program to turn the picture.
        /// </summary>
        private static void AssertIsShownUpright(IMagickImage<byte> image)
        {
            Assert.That(
                image.Orientation,
                Is.AnyOf(ImageMagick.Orientation.Undefined, ImageMagick.Orientation.TopLeft),
                "the file should not turn its picture"
            );
            Assert.That(
                GetXmp(image),
                Does.Not.Match(@"Orientation(=.|[^>]*>)[2-8]"),
                "the XMP should not turn the picture either"
            );
        }

        private static void AssertMostlyRed(IMagickColor<byte> color, string where)
        {
            Assert.That(color.R, Is.GreaterThan(200), $"{where} should be red, not {color}");
            Assert.That(color.B, Is.LessThan(60), $"{where} should be red, not {color}");
        }

        private static void AssertMostlyBlue(IMagickColor<byte> color, string where)
        {
            Assert.That(color.B, Is.GreaterThan(200), $"{where} should be blue, not {color}");
            Assert.That(color.R, Is.LessThan(60), $"{where} should be blue, not {color}");
        }

        private static bool Crop(string sourcePath, string destPath, Rectangle cropRectangle)
        {
            return ImageUtils.TransformAndCropImage(
                sourcePath,
                destPath,
                new ImageUtils.PictureTransform(),
                cropRectangle
            );
        }

        private static bool ResizeFile(string path, Size size, bool makeOpaque)
        {
            using var tagFile = RobustFileIO.CreateTaglibFile(path);
            return ImageUtils.ResizeImageFileWithOptionalTransparency(
                path,
                size,
                makeOpaque,
                false,
                tagFile
            );
        }

        private static Size GetSize(string path)
        {
            using var image = new MagickImage(path);
            return new Size((int)image.Width, (int)image.Height);
        }

        private static uint ReadQuality(string path)
        {
            using var image = new MagickImage(path);
            return image.Quality;
        }

        private static double ReadDpi(string path)
        {
            using var image = new MagickImage(path);
            return image.Density.ChangeUnits(DensityUnit.PixelsPerInch).X;
        }

        private static IMagickColor<byte> ReadPixel(string path, int x, int y)
        {
            using var image = new MagickImage(path);
            using var pixels = image.GetPixels();
            return pixels.GetPixel(x, y).ToColor();
        }
    }
}
