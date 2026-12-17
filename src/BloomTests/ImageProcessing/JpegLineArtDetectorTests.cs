using System;
using Bloom.ImageProcessing;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;
using SkiaSharp;

namespace BloomTests.ImageProcessing
{
    [TestFixture]
    public class JpegLineArtDetectorTests
    {
        private const int kWidth = 400;
        private const int kHeight = 400;

        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("JpegLineArtDetectorTests");
        }

        [TearDown]
        public void TearDown()
        {
            _folder.Dispose();
        }

        /// <summary>
        /// Makes a picture of kWidth by kHeight filled with the background color, lets the
        /// caller draw on it, saves it as a file of the given format (a JPEG unless the caller
        /// says otherwise) and returns the file's path.
        /// </summary>
        private string WriteJpeg(
            string fileName,
            SKColor background,
            Action<SKCanvas> draw,
            SKEncodedImageFormat format = SKEncodedImageFormat.Jpeg
        )
        {
            var path = _folder.Combine(fileName);
            using (var bitmap = new SKBitmap(kWidth, kHeight, isOpaque: true))
            using (var canvas = new SKCanvas(bitmap))
            {
                canvas.Clear(background);
                draw(canvas);
                using (var data = bitmap.Encode(format, 90))
                    RobustFile.WriteAllBytes(path, data.ToArray());
            }
            return path;
        }

        /// <summary>
        /// Draws black lines that cross every row of the picture, as an ink drawing would.
        /// </summary>
        private static void DrawInkLines(SKCanvas canvas)
        {
            using (
                var ink = new SKPaint
                {
                    Color = SKColors.Black,
                    StrokeWidth = 3,
                    IsAntialias = true,
                }
            )
            {
                canvas.DrawLine(30, 0, 120, kHeight, ink);
                canvas.DrawLine(350, 0, 200, kHeight, ink);
                canvas.DrawLine(0, 40, kWidth, 370, ink);
            }
        }

        [Test]
        public void LooksLikeLineArt_BlackLinesOnWhite_True()
        {
            var path = WriteJpeg("ink-drawing.jpg", SKColors.White, DrawInkLines);

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.True);
        }

        /// <summary>
        /// A progressive JPEG stores the whole picture in several passes, and a CMYK JPEG has four
        /// color channels, so each takes its own path through the decoder. Both files hold a
        /// drawing of black lines on white.
        /// </summary>
        [TestCase("line-drawing-progressive.jpg")]
        [TestCase("line-drawing-cmyk.jpg")]
        public void LooksLikeLineArt_LineDrawingInAnotherKindOfJpeg_True(string fileName)
        {
            var path = FileLocationUtilities.GetFileDistributedWithApplication(
                "src/BloomTests/ImageProcessing/images",
                fileName
            );

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.True);
        }

        [Test]
        public void LooksLikeLineArt_BlackLinesOnDarkBackground_False()
        {
            // The same drawing as the one that counts as line art, but with nothing white in it.
            var path = WriteJpeg("dark-drawing.jpg", new SKColor(60, 60, 60), DrawInkLines);

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.False);
        }

        [Test]
        public void LooksLikeLineArt_MostlyWhiteButWithManyColors_False()
        {
            // The left 60% is white, as in line art, but the rest is a colorful gradient, as in
            // a photograph or color artwork on a white page.
            const int gradientLeft = kWidth * 6 / 10;
            var path = WriteJpeg(
                "color-artwork.jpg",
                SKColors.White,
                canvas =>
                {
                    using (var paint = new SKPaint())
                    using (
                        var shader = SKShader.CreateLinearGradient(
                            new SKPoint(gradientLeft, 0),
                            new SKPoint(kWidth, kHeight),
                            new[]
                            {
                                SKColors.Red,
                                SKColors.Yellow,
                                SKColors.Green,
                                SKColors.Blue,
                                SKColors.Purple,
                            },
                            SKShaderTileMode.Clamp
                        )
                    )
                    {
                        paint.Shader = shader;
                        canvas.DrawRect(
                            SKRect.Create(gradientLeft, 0, kWidth - gradientLeft, kHeight),
                            paint
                        );
                    }
                }
            );
            using (var decoded = SkiaUtils.TryDecodeFile(path))
            {
                Assert.That(
                    (int)decoded.GetPixel(kWidth / 4, kHeight / 2).Green,
                    Is.GreaterThan(253),
                    "sanity check: the left part of the picture is white"
                );
                Assert.That(
                    decoded.GetPixel(kWidth * 7 / 10, kHeight / 2),
                    Is.Not.EqualTo(decoded.GetPixel(kWidth * 9 / 10, kHeight / 2)),
                    "sanity check: the right part of the picture changes color"
                );
            }

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.False);
        }

        /// <summary>
        /// The check looks only at the rows 20%, 50% and 70% of the way down the picture. These
        /// pictures are black except for one white band, so the check should find white only
        /// when the band covers one of those rows.
        /// </summary>
        [TestCase(20, true)]
        [TestCase(50, true)]
        [TestCase(70, true)]
        [TestCase(8, false)]
        [TestCase(35, false)]
        [TestCase(90, false)]
        public void LooksLikeLineArt_WhiteOnlyInOneBand_TrueOnlyWhenTheBandCoversASampledRow(
            int bandCenterPercentage,
            bool expected
        )
        {
            // The band is 8% of the picture's height, so that the row at its center is far from
            // the fuzz that JPEG makes along the band's edges.
            var bandTop = kHeight * (bandCenterPercentage - 4) / 100;
            var bandHeight = kHeight * 8 / 100;
            var path = WriteJpeg(
                $"band-at-{bandCenterPercentage}.jpg",
                SKColors.Black,
                canvas =>
                {
                    using (var white = new SKPaint { Color = SKColors.White })
                        canvas.DrawRect(SKRect.Create(0, bandTop, kWidth, bandHeight), white);
                }
            );
            using (var decoded = SkiaUtils.TryDecodeFile(path))
            {
                var rowInBand = kHeight * bandCenterPercentage / 100;
                var rowAwayFromBand = kHeight * ((bandCenterPercentage + 50) % 100) / 100;
                Assert.That(
                    (int)decoded.GetPixel(kWidth / 2, rowInBand).Green,
                    Is.GreaterThan(253),
                    "sanity check: the middle of the band is white"
                );
                Assert.That(
                    (int)decoded.GetPixel(kWidth / 2, rowAwayFromBand).Green,
                    Is.LessThan(3),
                    "sanity check: the picture is black away from the band"
                );
            }

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.EqualTo(expected));
        }

        [Test]
        public void LooksLikeLineArt_PngContentInFileNamedJpg_False()
        {
            // The same drawing as the one that counts as line art, saved as a PNG. The check is
            // about what JPEG compression does to line art, so a file that is not really a
            // JPEG gets no warning, whatever its name says.
            var path = WriteJpeg(
                "really-a-png.jpg",
                SKColors.White,
                DrawInkLines,
                SKEncodedImageFormat.Png
            );

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.False);
        }

        [Test]
        public void LooksLikeLineArt_NotAPicture_False()
        {
            var path = SkiaTestUtils.WriteUndecodableImage(_folder.Combine("not-a-picture.jpg"));

            Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.False);
        }
    }
}
