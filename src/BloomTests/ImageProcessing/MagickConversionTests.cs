using System;
using System.Drawing;
using System.IO;
using System.Text;
using Bloom;
using Bloom.ImageProcessing;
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
        public void ResizeImageFileWithOptionalTransparency_PhotoTurnedByItsOrientation_ScalesThePictureAsItIsShown()
        {
            var path = MakeTurnedPhoto("turned.jpg");

            Assert.That(ResizeFile(path, new Size(50, 100), false), Is.True);

            Assert.That(GetSize(path), Is.EqualTo(new Size(50, 100)));
            using (var resized = new MagickImage(path))
                AssertIsShownUpright(resized);
            AssertMostlyRed(ReadPixel(path, 25, 25), "the top of the picture");
            AssertMostlyBlue(ReadPixel(path, 25, 75), "the bottom of the picture");
        }

        [Test]
        public void BloomImage_FromFile_PhotoTurnedByItsOrientation_IsUpright()
        {
            var path = MakeTurnedPhoto("turned.jpg");

            using var picture = BloomImage.FromFile(path);

            Assert.That(picture.FileIsTurnedByItsOrientation, Is.True);
            Assert.That(picture.Size, Is.EqualTo(new Size(100, 200)));
            using var bitmap = picture.ToBitmap();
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
        public void ProcessAndSaveImageIntoFolder_PhotoTurnedByItsOrientation_SavesItUpright()
        {
            var sourcePath = MakeTurnedPhoto("turned.jpg");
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
            using var bitmap = picture.ToBitmap();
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
        /// a quarter turn clockwise. It is shown 100 wide and 200 high, red above blue.
        /// </summary>
        private string MakeTurnedPhoto(string name)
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
            using (var check = new MagickImage(path))
            {
                Assert.That(
                    check.Orientation,
                    Is.EqualTo(ImageMagick.Orientation.RightTop),
                    "setup: the photo should be turned by its orientation"
                );
                Assert.That(check.Width, Is.EqualTo(200), "setup: the stored pixels are wide");
            }
            return path;
        }

        private static void AssertIsShownUpright(IMagickImage<byte> image)
        {
            Assert.That(
                image.Orientation,
                Is.AnyOf(ImageMagick.Orientation.Undefined, ImageMagick.Orientation.TopLeft),
                "the file should not turn its picture"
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
