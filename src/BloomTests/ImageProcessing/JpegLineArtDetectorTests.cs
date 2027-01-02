using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using Bloom.ImageProcessing;
using NUnit.Framework;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// Tests of the check that decides whether a JPEG looks like line art, which is what makes
    /// Bloom show the JPEG Warning.
    /// </summary>
    [TestFixture]
    public class JpegLineArtDetectorTests
    {
        private const int kWidth = 400;
        private const int kHeight = 400;

        /// <summary>
        /// Makes a picture of kWidth by kHeight filled with the background color, lets the
        /// caller draw on it, and returns it as it is after being saved as a JPEG and loaded
        /// again, with the fuzz that JPEG compression adds. The caller disposes of it.
        /// </summary>
        private static Bitmap MakeJpeg(Color background, Action<Graphics> draw)
        {
            using (var drawing = new Bitmap(kWidth, kHeight, PixelFormat.Format24bppRgb))
            {
                using (var graphics = Graphics.FromImage(drawing))
                {
                    graphics.Clear(background);
                    draw(graphics);
                }
                var jpegEncoder = ImageCodecInfo
                    .GetImageEncoders()
                    .First(codec => codec.FormatID == ImageFormat.Jpeg.Guid);
                using (var parameters = new EncoderParameters(1))
                {
                    parameters.Param[0] = new EncoderParameter(Encoder.Quality, 90L);
                    // GDI+ reads from the stream for as long as the picture is in use, so the
                    // stream is left open. A MemoryStream holds nothing that needs disposing.
                    var jpeg = new MemoryStream();
                    drawing.Save(jpeg, jpegEncoder, parameters);
                    jpeg.Position = 0;
                    return (Bitmap)Image.FromStream(jpeg);
                }
            }
        }

        /// <summary>
        /// Draws black lines that cross every row of the picture, as an ink drawing would.
        /// </summary>
        private static void DrawInkLines(Graphics graphics)
        {
            graphics.SmoothingMode = SmoothingMode.AntiAlias;
            using (var ink = new Pen(Color.Black, 3))
            {
                graphics.DrawLine(ink, 30, 0, 120, kHeight);
                graphics.DrawLine(ink, 350, 0, 200, kHeight);
                graphics.DrawLine(ink, 0, 40, kWidth, 370);
            }
        }

        /// <summary>
        /// A few black lines on white, the kind of picture that the JPEG Warning is for, counts
        /// as line art.
        /// </summary>
        [Test]
        public void LooksLikeLineArt_BlackLinesOnWhite_True()
        {
            using (var jpeg = MakeJpeg(Color.White, DrawInkLines))
                Assert.That(JpegLineArtDetector.LooksLikeLineArt(jpeg), Is.True);
        }

        /// <summary>
        /// The same drawing as the one that counts as line art, but with nothing white in it,
        /// does not count.
        /// </summary>
        [Test]
        public void LooksLikeLineArt_BlackLinesOnDarkBackground_False()
        {
            using (var jpeg = MakeJpeg(Color.FromArgb(60, 60, 60), DrawInkLines))
                Assert.That(JpegLineArtDetector.LooksLikeLineArt(jpeg), Is.False);
        }

        /// <summary>
        /// A picture whose left 60% is white, as in line art, but whose rest is a colorful
        /// gradient, as in a photograph or color artwork on a white page, does not count.
        /// </summary>
        [Test]
        public void LooksLikeLineArt_MostlyWhiteButWithManyColors_False()
        {
            const int gradientLeft = kWidth * 6 / 10;
            using (
                var jpeg = MakeJpeg(
                    Color.White,
                    graphics =>
                    {
                        var area = new Rectangle(gradientLeft, 0, kWidth - gradientLeft, kHeight);
                        using (
                            var brush = new LinearGradientBrush(
                                new Point(gradientLeft, 0),
                                new Point(kWidth, kHeight),
                                Color.Red,
                                Color.Purple
                            )
                        )
                        {
                            brush.InterpolationColors = new ColorBlend
                            {
                                Colors = new[]
                                {
                                    Color.Red,
                                    Color.Yellow,
                                    Color.Green,
                                    Color.Blue,
                                    Color.Purple,
                                },
                                Positions = new[] { 0f, 0.25f, 0.5f, 0.75f, 1f },
                            };
                            graphics.FillRectangle(brush, area);
                        }
                    }
                )
            )
            {
                Assert.That(
                    (int)jpeg.GetPixel(kWidth / 4, kHeight / 2).G,
                    Is.GreaterThan(253),
                    "sanity check: the left part of the picture is white"
                );
                Assert.That(
                    jpeg.GetPixel(kWidth * 7 / 10, kHeight / 2),
                    Is.Not.EqualTo(jpeg.GetPixel(kWidth * 9 / 10, kHeight / 2)),
                    "sanity check: the right part of the picture changes color"
                );

                Assert.That(JpegLineArtDetector.LooksLikeLineArt(jpeg), Is.False);
            }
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
            using (
                var jpeg = MakeJpeg(
                    Color.Black,
                    graphics =>
                        graphics.FillRectangle(
                            Brushes.White,
                            new Rectangle(0, bandTop, kWidth, bandHeight)
                        )
                )
            )
            {
                var rowInBand = kHeight * bandCenterPercentage / 100;
                var rowAwayFromBand = kHeight * ((bandCenterPercentage + 50) % 100) / 100;
                Assert.That(
                    (int)jpeg.GetPixel(kWidth / 2, rowInBand).G,
                    Is.GreaterThan(253),
                    "sanity check: the middle of the band is white"
                );
                Assert.That(
                    (int)jpeg.GetPixel(kWidth / 2, rowAwayFromBand).G,
                    Is.LessThan(3),
                    "sanity check: the picture is black away from the band"
                );

                Assert.That(JpegLineArtDetector.LooksLikeLineArt(jpeg), Is.EqualTo(expected));
            }
        }
    }
}
