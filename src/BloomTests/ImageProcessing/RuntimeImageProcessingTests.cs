using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using Bloom;
using Bloom.ImageProcessing;
using Bloom.Utils;
using ImageMagick;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.RuntimeImageProcessing
{
    [TestFixture]
    public class RuntimeImageProcessingTests
    {
#if ShrinkLargeImages
        [Test]
        public void GetWideImage_ReturnsShrunkImageWithCorrectProportions()
        {
            using (
                var cache = new RuntimeImageProcessor(new BookRenamedEvent())
                {
                    TargetDimension = 100,
                }
            )
            using (var file = MakeTempPNGImage(200, 80))
            {
                using (
                    var img = ImageUtils.GetImageFromFile(cache.GetPathToAdjustedImage(file.Path))
                )
                {
                    Assert.AreEqual(100, img.Width);
                    Assert.AreEqual(40, img.Height);
                }
            }
        }

        [Test]
        public void GetJPG_ReturnsShrunkJPG()
        {
            using (
                var cache = new RuntimeImageProcessor(new BookRenamedEvent())
                {
                    TargetDimension = 100,
                }
            )
            using (var file = MakeTempJPGImage(200, 80))
            {
                var pathToResizedImage = cache.GetPathToAdjustedImage(file.Path);
                using (var img = ImageUtils.GetImageFromFile(pathToResizedImage))
                {
                    Assert.AreEqual(".jpg", Path.GetExtension(pathToResizedImage));

                    //TODO: why does this always report PNG format? Checks by hand of the file show it as jpg
                    //Assert.AreEqual(ImageFormat.Jpeg.Guid, img.RawFormat.Guid);

                    Assert.AreEqual(100, img.Width);
                    Assert.AreEqual(40, img.Height);
                }
            }
        }
#endif

        [Test]
        public void GetTinyImage_DoesNotChangeSize()
        {
            using (
                var cache = new RuntimeImageProcessor(new BookRenamedEvent())
                {
                    TargetDimension = 100,
                }
            )
            using (var file = MakeTempPNGImage(10, 10))
            {
                using (
                    var img = RobustImageIO.GetImageFromFile(
                        cache.GetPathToAdjustedImage(file.Path)
                    )
                )
                {
                    Assert.AreEqual(10, img.Width);
                }
            }
        }

        /// <summary>
        /// Making the white background of a line drawing transparent treats each pixel as ink over
        /// white paper (BL-16778): white becomes fully transparent, black stays opaque, a light gray
        /// becomes partly transparent black (so on a coloured page it shows as a shade of that
        /// colour, not as a gray tinted towards it), and every pixel drawn over white gives back
        /// the original colour.
        /// </summary>
        [Test]
        public void MakePngBackgroundTransparent_TreatsPixelsAsInkOverWhite()
        {
            var white = Color.FromArgb(255, 255, 255);
            var black = Color.FromArgb(0, 0, 0);
            var lightGray = Color.FromArgb(200, 200, 200);
            var paleRed = Color.FromArgb(255, 155, 155);
            // Its ink's red is 128.8, which comes back over white as 156 only when it is rounded, not truncated.
            var mutedRed = Color.FromArgb(156, 55, 55);
            var colours = new[] { white, black, lightGray, paleRed, mutedRed };
            using (var source = new Bitmap(colours.Length, 1, PixelFormat.Format24bppRgb))
            {
                for (var x = 0; x < colours.Length; x++)
                    source.SetPixel(x, 0, colours[x]);
                Assert.That(
                    source.GetPixel(2, 0).ToArgb(),
                    Is.EqualTo(lightGray.ToArgb()),
                    "setup: the light gray pixel should be in place before processing"
                );
                using (var bloomImage = BloomClipboard.ToBloomImage(source))
                using (
                    var transparent = RuntimeImageProcessor.MakePngBackgroundTransparent(bloomImage)
                )
                using (var result = BloomClipboard.ToBitmap(transparent))
                {
                    Assert.That(
                        result.GetPixel(0, 0).A,
                        Is.EqualTo(0),
                        "white should be fully transparent"
                    );
                    Assert.That(
                        result.GetPixel(1, 0).ToArgb(),
                        Is.EqualTo(Color.FromArgb(255, 0, 0, 0).ToArgb()),
                        "black should stay opaque black"
                    );

                    var gray = result.GetPixel(2, 0);
                    Assert.That(
                        gray.A,
                        Is.EqualTo(55),
                        "light gray 200 should become 55/255 opaque"
                    );
                    Assert.That(
                        new[] { gray.R, gray.G, gray.B },
                        Is.EqualTo(new byte[] { 0, 0, 0 }),
                        "light gray should become partly transparent black ink"
                    );

                    var red = result.GetPixel(3, 0);
                    Assert.That(
                        red.A,
                        Is.EqualTo(100),
                        "pale red's darkest channel (155) should set its opacity to 100/255"
                    );
                    Assert.That(
                        new[] { red.R, red.G, red.B },
                        Is.EqualTo(new byte[] { 255, 0, 0 }),
                        "pale red should become partly transparent pure red ink"
                    );

                    for (var x = 0; x < colours.Length; x++)
                    {
                        var p = result.GetPixel(x, 0);
                        var overWhite = new[] { p.R, p.G, p.B }
                            .Select(c =>
                                (int)System.Math.Round((c * p.A + 255 * (255 - p.A)) / 255.0)
                            )
                            .ToArray();
                        Assert.That(
                            overWhite,
                            Is.EqualTo(
                                new[] { colours[x].R, colours[x].G, colours[x].B }
                                    .Select(c => (int)c)
                                    .ToArray()
                            ),
                            "pixel " + x + " drawn over white should give back the original colour"
                        );
                    }
                }
            }
        }

        /// <summary>
        /// A scan's paper is gray with grain. When most of a picture's light pixels sit at one gray
        /// level from 215 up, that level is its paper: the paper and grain within 10 of it become
        /// fully transparent, and darker pixels are brightened by the same factor first (BL-16778).
        /// </summary>
        [Test]
        public void MakePngBackgroundTransparent_ClearsGrayScannedPaper()
        {
            var paper = Color.FromArgb(232, 232, 232);
            var grain = Color.FromArgb(224, 224, 224);
            var black = Color.FromArgb(0, 0, 0);
            var pencil = Color.FromArgb(120, 120, 120);
            using (var source = new Bitmap(10, 10, PixelFormat.Format24bppRgb))
            {
                for (var x = 0; x < 10; x++)
                for (var y = 0; y < 10; y++)
                    source.SetPixel(x, y, paper);
                source.SetPixel(1, 0, grain);
                source.SetPixel(2, 0, black);
                source.SetPixel(3, 0, pencil);
                Assert.That(
                    source.GetPixel(0, 0).ToArgb(),
                    Is.EqualTo(paper.ToArgb()),
                    "setup: most of the picture should be gray paper"
                );
                using (var bloomImage = BloomClipboard.ToBloomImage(source))
                using (
                    var transparent = RuntimeImageProcessor.MakePngBackgroundTransparent(bloomImage)
                )
                using (var result = BloomClipboard.ToBitmap(transparent))
                {
                    Assert.That(
                        result.GetPixel(0, 0).A,
                        Is.EqualTo(0),
                        "the gray paper should be fully transparent"
                    );
                    Assert.That(
                        result.GetPixel(1, 0).A,
                        Is.EqualTo(0),
                        "grain within 10 of the paper should be fully transparent"
                    );
                    Assert.That(
                        result.GetPixel(2, 0).ToArgb(),
                        Is.EqualTo(Color.FromArgb(255, 0, 0, 0).ToArgb()),
                        "black should stay opaque black"
                    );
                    // 120 * 255 / (232 - 10) = 137.8, which rounds to 138, so its opacity is 255 - 138.
                    Assert.That(
                        result.GetPixel(3, 0).A,
                        Is.EqualTo(117),
                        "pencil gray 120 should be brightened by the same factor as the paper before its opacity is set"
                    );
                }
            }
        }

        /// <summary>
        /// A drawing that is mostly a light gray just darker than 215 is not mistaken for gray paper: it is
        /// not brightened, so its grays keep the opacity that ink over white gives them (BL-16778).
        /// </summary>
        [Test]
        public void MakePngBackgroundTransparent_DoesNotTakeMidGrayForPaper()
        {
            // 214 is the lightest gray that must not count as paper.
            var midGray = Color.FromArgb(214, 214, 214);
            var white = Color.FromArgb(255, 255, 255);
            using (var source = new Bitmap(10, 10, PixelFormat.Format24bppRgb))
            {
                for (var x = 0; x < 10; x++)
                for (var y = 0; y < 10; y++)
                    source.SetPixel(x, y, midGray);
                source.SetPixel(0, 0, white);
                Assert.That(
                    source.GetPixel(5, 5).ToArgb(),
                    Is.EqualTo(midGray.ToArgb()),
                    "setup: most of the picture should be mid gray"
                );
                using (var bloomImage = BloomClipboard.ToBloomImage(source))
                using (
                    var transparent = RuntimeImageProcessor.MakePngBackgroundTransparent(bloomImage)
                )
                using (var result = BloomClipboard.ToBitmap(transparent))
                {
                    Assert.That(
                        result.GetPixel(5, 5).A,
                        Is.EqualTo(41),
                        "gray 214 should keep the 41/255 opacity of ink over white"
                    );
                    Assert.That(
                        result.GetPixel(0, 0).A,
                        Is.EqualTo(0),
                        "white should be fully transparent"
                    );
                }
            }
        }

        /// <summary>
        /// In a palette picture, the pixels of the palette's near-white colors become see-through,
        /// and the result still has only the palette's colors, which keeps its PNG much smaller
        /// than one with an alpha value for every pixel.
        /// </summary>
        [Test]
        public void MakePngBackgroundTransparent_PalettePicture_MakesItsWhitePaletteColorSeeThrough()
        {
            using (var file = TempFile.WithExtension(".png"))
            {
                using (var image = new MagickImage(MagickColors.White, 10, 10))
                using (var black = new MagickImage(MagickColors.Black, 5, 10))
                {
                    image.Composite(black, 0, 0, CompositeOperator.Over);
                    image.Write(file.Path, MagickFormat.Png8);
                }
                using (var bloomImage = BloomImage.FromFile(file.Path))
                {
                    Assert.That(
                        bloomImage.IsIndexedAndOpaque,
                        Is.True,
                        "setup: the picture should be an opaque palette picture"
                    );
                    using (
                        var transparent = RuntimeImageProcessor.MakePngBackgroundTransparent(
                            bloomImage
                        )
                    )
                    using (var result = BloomClipboard.ToBitmap(transparent))
                    {
                        // Byte 25 of a PNG is its color type. Types 4 and 6 keep an alpha value
                        // for every pixel, which makes a much bigger file than a list of
                        // see-through colors.
                        var png = transparent.ToByteArray(MagickFormat.Png);
                        Assert.That(
                            png[25],
                            Is.Not.EqualTo(4).And.Not.EqualTo(6),
                            "a PNG of the result should list its see-through colors"
                        );
                        using (var reread = new MagickImage(png))
                            Assert.That(
                                ImageUtils.HasTransparency(reread, samplePixels: false),
                                Is.True,
                                "a PNG of the result should be see-through"
                            );
                        Assert.That(result.GetPixel(7, 5).A, Is.EqualTo(0), "white");
                        Assert.That(result.GetPixel(2, 5).A, Is.EqualTo(255), "black");
                        Assert.That(result.GetPixel(2, 5).R, Is.EqualTo(0), "black");
                    }
                }
            }
        }

        /// <summary>
        /// A see-through copy of a line drawing's file is at most 1000 pixels wide (BL-2871), though
        /// one made in memory keeps its size, for the caller to shrink as it needs.
        /// </summary>
        [Test]
        public void MakeTransparentBackground_WideLineDrawing_OnlyTheFileIsLimitedTo1000Wide()
        {
            using var source = MakeLineDrawing(".png", 2000, 1000);
            using var destination = TempFile.WithExtension(".png");

            Assert.That(
                ImageUtils.MakeTransparentBackground(source.Path, destination.Path),
                Is.True
            );
            using var image = BloomImage.FromFile(source.Path);
            using var inMemory = RuntimeImageProcessor.MakePngBackgroundTransparent(image);

            using var fromFile = BloomImage.FromFile(destination.Path);
            Assert.That(fromFile.Size, Is.EqualTo(new Size(1000, 500)));
            Assert.That(fromFile.HasTransparency(), Is.True);
            Assert.That(inMemory.Width, Is.EqualTo(2000));
            Assert.That(inMemory.Height, Is.EqualTo(1000));
            Assert.That(ImageUtils.HasTransparency(inMemory), Is.True);
        }

        // The color behind the covers in the GenerateEBookThumbnail tests.
        private static readonly Color kCoverColor = Color.FromArgb(255, 200, 0);

        /// <summary>
        /// Save a picture that is blue all over.
        /// </summary>
        private static TempFile MakeBluePicture(string extension, uint width, uint height)
        {
            var file = TempFile.WithExtension(extension);
            using (var image = new MagickImage(MagickColors.Blue, width, height))
            {
                image.Quality = 95;
                image.Write(file.Path);
            }
            return file;
        }

        /// <summary>
        /// Save a drawing that Bloom takes for line art: a black circle half as high as the picture,
        /// in the middle of a white background.
        /// </summary>
        internal static TempFile MakeLineDrawing(string extension, int width, int height)
        {
            var file = TempFile.WithExtension(extension);
            using (var bitmap = new Bitmap(width, height))
            {
                var diameter = height / 2;
                using (var g = Graphics.FromImage(bitmap))
                using (var pen = new Pen(Color.Black, height / 25f))
                {
                    g.Clear(Color.White);
                    g.DrawEllipse(
                        pen,
                        (width - diameter) / 2,
                        (height - diameter) / 2,
                        diameter,
                        diameter
                    );
                }
                bitmap.Save(file.Path, extension == ".png" ? ImageFormat.Png : ImageFormat.Jpeg);
            }
            return file;
        }

        private static void AssertIsNear(Color actual, Color expected, string where)
        {
            var difference =
                System.Math.Abs(actual.R - expected.R)
                + System.Math.Abs(actual.G - expected.G)
                + System.Math.Abs(actual.B - expected.B)
                + System.Math.Abs(actual.A - expected.A);
            Assert.That(
                difference,
                Is.LessThan(20),
                $"{where} should be {expected} but is {actual}"
            );
        }

        [TestCase(400u, 300u, 60)]
        [TestCase(300u, 400u, 107)]
        // The exact height would be 0.4.
        [TestCase(2000u, 10u, 1)]
        public void GenerateThumbnail_WidePicture_WritesAPngOfTheWidthAsked(
            uint width,
            uint height,
            int expectedHeight
        )
        {
            using var source = MakeBluePicture(".jpg", width, height);
            using var destination = TempFile.WithExtension(".png");

            Assert.That(
                RuntimeImageProcessor.GenerateThumbnail(source.Path, destination.Path, 80),
                Is.True
            );

            Assert.That(
                ImageUtils.GetImageFileFormat(destination.Path),
                Is.EqualTo(ImageFileFormat.Png)
            );
            using var thumbnail = new Bitmap(destination.Path);
            Assert.That(thumbnail.Size, Is.EqualTo(new Size(80, expectedHeight)));
            AssertIsNear(thumbnail.GetPixel(40, expectedHeight / 2), Color.Blue, "the middle");
        }

        [Test]
        public void GenerateThumbnail_PictureNoWiderThanAsked_WritesNothing()
        {
            using var source = MakeBluePicture(".png", 80, 200);
            using var destination = TempFile.WithExtension(".png");
            RobustFile.Delete(destination.Path);

            Assert.That(
                RuntimeImageProcessor.GenerateThumbnail(source.Path, destination.Path, 80),
                Is.False
            );

            Assert.That(RobustFile.Exists(destination.Path), Is.False);
        }

        [Test]
        public void GenerateThumbnail_PhotoWithCameraData_LeavesItOut()
        {
            using var source = TempFile.WithExtension(".jpg");
            using (var image = new MagickImage(MagickColors.Blue, 200, 100))
            {
                var exif = new ExifProfile();
                exif.SetValue(ExifTag.Model, "Some Camera");
                image.SetProfile(exif);
                image.Write(source.Path);
            }
            using (var check = new MagickImage(source.Path))
                Assert.That(check.GetExifProfile(), Is.Not.Null, "setup: the photo has EXIF data");
            using var destination = TempFile.WithExtension(".png");

            RuntimeImageProcessor.GenerateThumbnail(source.Path, destination.Path, 80);

            using var thumbnail = new MagickImage(destination.Path);
            Assert.That(thumbnail.ProfileNames, Is.Empty);
        }

        [Test]
        public void GenerateEBookThumbnail_PngPadded_FillsTheSquareWithTheCoverColor()
        {
            using var source = MakeBluePicture(".png", 400, 200);
            using var folder = new TemporaryFolder("GenerateEBookThumbnail_PngPadded");
            var path = folder.Combine("thumbnail.png");

            RuntimeImageProcessor.GenerateEBookThumbnail(source.Path, path, 100, 100, kCoverColor);

            using var thumbnail = new Bitmap(path);
            Assert.That(thumbnail.Size, Is.EqualTo(new Size(100, 100)));
            // The picture is 98 x 49, which leaves a border of 1 at the sides and 25 or 26 above
            // and below.
            AssertIsNear(thumbnail.GetPixel(0, 0), kCoverColor, "the corner");
            AssertIsNear(thumbnail.GetPixel(0, 50), kCoverColor, "the left border");
            AssertIsNear(thumbnail.GetPixel(99, 50), kCoverColor, "the right border");
            AssertIsNear(thumbnail.GetPixel(50, 24), kCoverColor, "above the picture");
            AssertIsNear(thumbnail.GetPixel(50, 25), Color.Blue, "the top of the picture");
            AssertIsNear(thumbnail.GetPixel(1, 50), Color.Blue, "the left of the picture");
            AssertIsNear(thumbnail.GetPixel(98, 73), Color.Blue, "the picture's bottom corner");
            AssertIsNear(thumbnail.GetPixel(50, 74), kCoverColor, "below the picture");
        }

        [Test]
        public void GenerateEBookThumbnail_NotPadded_IsThePictureWithAThinBorder()
        {
            using var source = MakeBluePicture(".png", 400, 200);
            using var folder = new TemporaryFolder("GenerateEBookThumbnail_NotPadded");
            var path = folder.Combine("thumbnail.png");

            RuntimeImageProcessor.GenerateEBookThumbnail(
                source.Path,
                path,
                100,
                100,
                kCoverColor,
                padImageToRequestedSize: false
            );

            using var thumbnail = new Bitmap(path);
            Assert.That(thumbnail.Size, Is.EqualTo(new Size(100, 51)));
            AssertIsNear(thumbnail.GetPixel(0, 0), kCoverColor, "the corner");
            AssertIsNear(thumbnail.GetPixel(99, 50), kCoverColor, "the opposite corner");
            AssertIsNear(thumbnail.GetPixel(1, 1), Color.Blue, "the picture's corner");
            AssertIsNear(thumbnail.GetPixel(98, 49), Color.Blue, "its opposite corner");
        }

        [Test]
        public void GenerateEBookThumbnail_LineDrawing_ShowsTheCoverColorThroughItsWhite()
        {
            using var source = MakeLineDrawing(".png", 400, 400);
            using var folder = new TemporaryFolder("GenerateEBookThumbnail_LineDrawing");
            var path = folder.Combine("thumbnail.png");

            RuntimeImageProcessor.GenerateEBookThumbnail(source.Path, path, 102, 102, kCoverColor);

            using var thumbnail = new Bitmap(path);
            AssertIsNear(thumbnail.GetPixel(10, 10), kCoverColor, "the drawing's white");
            AssertIsNear(thumbnail.GetPixel(51, 26), Color.Black, "the top of the circle");
        }

        /// <summary>
        /// A photo's thumbnail is saved as a JPEG when that makes the smaller file, and as a PNG
        /// otherwise. Only one of the two is left.
        /// </summary>
        [TestCase(true, "thumbnail.jpg")]
        [TestCase(false, "thumbnail.png")]
        public void GenerateEBookThumbnail_Photo_KeepsTheSmallerOfJpegAndPng(
            bool detailed,
            string expectedFile
        )
        {
            using var source = TempFile.WithExtension(".jpg");
            using (var image = new MagickImage(MagickColors.Blue, 300, 300))
            {
                if (detailed)
                    image.AddNoise(NoiseType.Gaussian);
                image.Quality = 95;
                image.Write(source.Path);
            }
            using var folder = new TemporaryFolder("GenerateEBookThumbnail_Photo");

            RuntimeImageProcessor.GenerateEBookThumbnail(
                source.Path,
                folder.Combine("thumbnail.png"),
                256,
                256,
                kCoverColor
            );

            Assert.That(
                Directory.GetFiles(folder.Path).Select(Path.GetFileName),
                Is.EqualTo(new[] { expectedFile })
            );
            Assert.That(
                ImageUtils.GetImageFileFormat(folder.Combine(expectedFile)),
                Is.EqualTo(detailed ? ImageFileFormat.Jpeg : ImageFileFormat.Png)
            );
        }

        private TempFile MakeTempPNGImage(int width, int height)
        {
            var file = TempFile.WithExtension(".png");
            File.Delete(file.Path);
            using (var x = new Bitmap(width, height))
            {
                x.Save(file.Path, ImageFormat.Png);
            }
            return file;
        }

        private TempFile MakeTempJPGImage(int width, int height)
        {
            var file = TempFile.WithExtension(".jpg");
            File.Delete(file.Path);
            using (var x = new Bitmap(width, height))
            {
                x.Save(file.Path, ImageFormat.Jpeg);
            }
            return file;
        }
    }
}
