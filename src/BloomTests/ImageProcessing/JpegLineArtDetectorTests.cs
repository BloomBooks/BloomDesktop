using System;
using System.Drawing;
using System.IO;
using System.Linq;
using Bloom.ImageProcessing;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;
using SIL.Windows.Forms.ImageToolbox;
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
        /// Makes a picture (of kWidth by kHeight unless the caller gives a size) filled with the
        /// background color, lets the caller draw on it, saves it as a file of the given format
        /// (a JPEG unless the caller says otherwise) and returns the file's path.
        /// </summary>
        private string WriteJpeg(
            string fileName,
            SKColor background,
            Action<SKCanvas> draw,
            SKEncodedImageFormat format = SKEncodedImageFormat.Jpeg,
            int width = kWidth,
            int height = kHeight
        )
        {
            var path = _folder.Combine(fileName);
            using (var bitmap = new SKBitmap(width, height, isOpaque: true))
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

        /// <summary>
        /// Fills the right 40% of the picture with a gradient through many colors.
        /// </summary>
        private static void DrawColorGradientOnTheRight(SKCanvas canvas)
        {
            const int gradientLeft = kWidth * 6 / 10;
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
            var path = WriteJpeg("color-artwork.jpg", SKColors.White, DrawColorGradientOnTheRight);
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

        /// <summary>
        /// A camera often stores a photo on its side or upside down, and records in the file's
        /// EXIF orientation which way is up. Bloom shows the photo the right way up, so the
        /// check should look at the rows of the picture as shown. Each stored picture here is
        /// black except for one white band, across it (covering stored rows) or down it
        /// (covering stored columns), centered at the given percentage of that dimension.
        /// </summary>
        // Orientations 1 and 2: the rows as shown are the stored rows.
        [TestCase(1, false, 20, true)]
        [TestCase(1, false, 80, false)]
        [TestCase(2, false, 20, true)]
        [TestCase(2, true, 20, false)]
        // Orientations 3 and 4: the rows as shown are the stored rows, last one first.
        [TestCase(3, false, 80, true)]
        [TestCase(3, false, 20, false)]
        [TestCase(4, false, 80, true)]
        [TestCase(4, false, 20, false)]
        // Orientations 5 and 6: the rows as shown are the stored columns.
        [TestCase(5, true, 20, true)]
        [TestCase(5, false, 20, false)]
        [TestCase(6, true, 20, true)]
        [TestCase(6, true, 80, false)]
        [TestCase(6, false, 20, false)]
        // Orientations 7 and 8: the rows as shown are the stored columns, last one first.
        [TestCase(7, true, 80, true)]
        [TestCase(7, true, 20, false)]
        [TestCase(8, true, 80, true)]
        [TestCase(8, false, 80, false)]
        public void LooksLikeLineArt_PhotoStoredTurned_SamplesTheRowsOfThePictureAsShown(
            int exifOrientation,
            bool bandCoversStoredColumns,
            int bandCenterPercentage,
            bool expected
        )
        {
            // The stored picture is wider than it is tall, so that a row number worked out from
            // the wrong dimension misses the band.
            const int storedWidth = 400;
            const int storedHeight = 200;
            var unturnedPath = WriteJpeg(
                "white-band.jpg",
                SKColors.Black,
                canvas =>
                {
                    // The band is 8% of the dimension it is measured along, so that the line at
                    // its center is far from the fuzz that JPEG makes along the band's edges.
                    var band = bandCoversStoredColumns
                        ? SKRect.Create(
                            storedWidth * (bandCenterPercentage - 4) / 100,
                            0,
                            storedWidth * 8 / 100,
                            storedHeight
                        )
                        : SKRect.Create(
                            0,
                            storedHeight * (bandCenterPercentage - 4) / 100,
                            storedWidth,
                            storedHeight * 8 / 100
                        );
                    using (var white = new SKPaint { Color = SKColors.White })
                        canvas.DrawRect(band, white);
                },
                width: storedWidth,
                height: storedHeight
            );
            var path = _folder.Combine($"white-band-orientation-{exifOrientation}.jpg");
            RobustFile.WriteAllBytes(
                path,
                AddExifOrientation(RobustFile.ReadAllBytes(unturnedPath), exifOrientation)
            );
            // PalasoImage.FromFileRobustly gives the picture as Bloom shows it.
            using (var shown = PalasoImage.FromFileRobustly(path))
            {
                var shownBitmap = (Bitmap)shown.Image;
                Assert.That(
                    shownBitmap.Height,
                    Is.EqualTo(exifOrientation >= 5 ? storedWidth : storedHeight),
                    "sanity check: the picture is shown on its side only for orientations 5 to 8"
                );
                Assert.That(
                    new[] { 20, 50, 70 }.Any(percentage =>
                        IsRowMostlyWhite(shownBitmap, shownBitmap.Height * percentage / 100)
                    ),
                    Is.EqualTo(expected),
                    "sanity check: the picture as shown has a mostly white row among the sampled ones only when the check should find one"
                );

                Assert.That(JpegLineArtDetector.LooksLikeLineArt(path), Is.EqualTo(expected));
                Assert.That(JpegLineArtDetector.LooksLikeLineArt(shown), Is.EqualTo(expected));
            }
        }

        /// <summary>
        /// True if more than half of the pixels in the bitmap's row are white or nearly white.
        /// </summary>
        private static bool IsRowMostlyWhite(Bitmap bitmap, int row)
        {
            var whiteCount = Enumerable
                .Range(0, bitmap.Width)
                .Count(x => bitmap.GetPixel(x, row).G > 253);
            return whiteCount * 2 > bitmap.Width;
        }

        /// <summary>
        /// Returns the JPEG file's bytes with an EXIF segment added that holds only the given
        /// orientation (the EXIF tag 274, with a value from 1 to 8).
        /// </summary>
        private static byte[] AddExifOrientation(byte[] jpeg, int orientation)
        {
            var exifSegment = new byte[]
            {
                // The APP1 marker, then the length of what follows it (including the length).
                0xFF,
                0xE1,
                0x00,
                0x22,
                // "Exif", then two zero bytes.
                0x45,
                0x78,
                0x69,
                0x66,
                0x00,
                0x00,
                // A big-endian TIFF header, whose first directory starts at offset 8.
                0x4D,
                0x4D,
                0x00,
                0x2A,
                0x00,
                0x00,
                0x00,
                0x08,
                // The directory has one entry: tag 0x0112 (orientation), type 3 (a 16-bit
                // number), one value, and the value itself.
                0x00,
                0x01,
                0x01,
                0x12,
                0x00,
                0x03,
                0x00,
                0x00,
                0x00,
                0x01,
                0x00,
                (byte)orientation,
                0x00,
                0x00,
                // No further directory.
                0x00,
                0x00,
                0x00,
                0x00,
            };
            Assert.That(
                jpeg.Take(2),
                Is.EqualTo(new byte[] { 0xFF, 0xD8 }),
                "sanity check: the file starts with the JPEG start-of-image marker"
            );
            // The EXIF segment goes straight after the start-of-image marker.
            return jpeg.Take(2).Concat(exifSegment).Concat(jpeg.Skip(2)).ToArray();
        }

        /// <summary>
        /// Paste image and the Image Chooser hand the check a PalasoImage. One that was loaded
        /// from a file knows the file's path. One that was pasted as the text of a file's path
        /// does not, because libpalaso loads that picture without recording where it came
        /// from. The check should work for both.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void LooksLikeLineArt_PalasoImage_TrueOnlyForLineArt_WhetherOrNotItKnowsItsFile(
            bool knowsItsFile
        )
        {
            var inkDrawing = WriteJpeg("ink-drawing.jpg", SKColors.White, DrawInkLines);
            var colorArtwork = WriteJpeg(
                "color-artwork.jpg",
                SKColors.White,
                DrawColorGradientOnTheRight
            );

            Assert.That(LooksLikeLineArtAsPalasoImage(inkDrawing, knowsItsFile), Is.True);
            Assert.That(LooksLikeLineArtAsPalasoImage(colorArtwork, knowsItsFile), Is.False);
        }

        /// <summary>
        /// Loads the JPEG file as a PalasoImage that knows its file's path, or as one that does
        /// not, and returns what the check says about it.
        /// </summary>
        private static bool LooksLikeLineArtAsPalasoImage(string path, bool knowsItsFile)
        {
            if (knowsItsFile)
            {
                using (var image = PalasoImage.FromFileRobustly(path))
                {
                    Assert.That(
                        image.GetCurrentFilePath(),
                        Is.EqualTo(path),
                        "sanity check: the picture knows its file"
                    );
                    return JpegLineArtDetector.LooksLikeLineArt(image);
                }
            }
            // This is how libpalaso's WindowsClipboard loads a picture whose path is on the
            // clipboard as text. GDI+ needs the stream for as long as the picture is in use.
            using (var stream = new MemoryStream(RobustFile.ReadAllBytes(path)))
            using (var image = PalasoImage.FromImage(Image.FromStream(stream)))
            {
                Assert.That(
                    image.GetCurrentFilePath(),
                    Is.Null.Or.Empty,
                    "sanity check: the picture does not know its file"
                );
                Assert.That(
                    ImageUtils.AppearsToBeJpeg(image),
                    Is.True,
                    "sanity check: Bloom takes the picture for a JPEG, so it gets the check"
                );
                return JpegLineArtDetector.LooksLikeLineArt(image);
            }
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
