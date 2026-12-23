using System.Drawing;
using System.Linq;
using Bloom.ImageProcessing;
using Bloom.Utils;
using ImageMagick;
using NUnit.Framework;

namespace BloomTests.ImageProcessing
{
    [TestFixture]
    public class ThumbnailDrawingTests
    {
        // Bigger than the space: as large as fits, with the proportions kept.
        [TestCase(1024, 768, 70, 52)]
        [TestCase(768, 1024, 52, 70)]
        [TestCase(400, 400, 70, 70)]
        // The exact height would be 0.2.
        [TestCase(3000, 10, 70, 1)]
        // Already fits: never enlarged.
        [TestCase(70, 70, 70, 70)]
        [TestCase(70, 30, 70, 30)]
        [TestCase(20, 10, 20, 10)]
        public void ShrinkToFit_GivesTheLargestSizeThatFitsWithoutEnlarging(
            int width,
            int height,
            int expectedWidth,
            int expectedHeight
        )
        {
            using var image = new MagickImage(MagickColors.Blue, (uint)width, (uint)height);

            ThumbnailDrawing.ShrinkToFit(image, new Size(70, 70));

            Assert.That(image.Width, Is.EqualTo(expectedWidth));
            Assert.That(image.Height, Is.EqualTo(expectedHeight));
        }

        [TestCase(20, 40, 25, 15)]
        [TestCase(70, 30, 0, 20)]
        [TestCase(70, 70, 0, 0)]
        public void CenterOnTransparentCanvas_PutsThePictureInTheMiddle(
            int width,
            int height,
            int expectedX,
            int expectedY
        )
        {
            using var image = new MagickImage(MagickColors.Blue, (uint)width, (uint)height);

            var covered = ThumbnailDrawing.CenterOnTransparentCanvas(image, new Size(70, 70));

            Assert.That(covered, Is.EqualTo(new Rectangle(expectedX, expectedY, width, height)));
            using var bitmap = BloomClipboard.ToBitmap(image);
            Assert.That(bitmap.Size, Is.EqualTo(new Size(70, 70)));
            for (var y = 0; y < 70; y++)
            for (var x = 0; x < 70; x++)
            {
                var expected = covered.Contains(x, y) ? Color.Blue : Color.FromArgb(0, 0, 0, 0);
                Assert.That(
                    bitmap.GetPixel(x, y).ToArgb(),
                    Is.EqualTo(expected.ToArgb()),
                    $"pixel ({x}, {y})"
                );
            }
        }

        /// <summary>
        /// The border of a picture that fills its canvas shows as one pixel of black dashes, six
        /// long with gaps of two, along each edge. The rest of the picture is left alone.
        /// </summary>
        [Test]
        public void AddDashedBorder_AroundTheWholePicture_DashesEachEdge()
        {
            using var image = new MagickImage(MagickColors.Yellow, 80, 50);

            ThumbnailDrawing.AddDashedBorder(image, new Rectangle(0, 0, 80, 50));

            using var bitmap = BloomClipboard.ToBitmap(image);
            AssertIsDashed(Enumerable.Range(0, 80).Select(x => bitmap.GetPixel(x, 0)), "top");
            AssertIsDashed(Enumerable.Range(0, 80).Select(x => bitmap.GetPixel(x, 49)), "bottom");
            AssertIsDashed(Enumerable.Range(0, 50).Select(y => bitmap.GetPixel(0, y)), "left");
            AssertIsDashed(Enumerable.Range(0, 50).Select(y => bitmap.GetPixel(79, y)), "right");
            for (var y = 2; y < 48; y++)
            for (var x = 2; x < 78; x++)
                Assert.That(
                    bitmap.GetPixel(x, y).ToArgb(),
                    Is.EqualTo(Color.Yellow.ToArgb()),
                    $"pixel ({x}, {y}) inside the border"
                );
        }

        /// <summary>
        /// Where there is room around the picture, half of the border is outside it.
        /// </summary>
        [Test]
        public void AddDashedBorder_AroundPartOfTheCanvas_IsHalfInsideThatPart()
        {
            using var image = new MagickImage(MagickColors.Yellow, 80, 50);

            ThumbnailDrawing.AddDashedBorder(image, new Rectangle(0, 10, 80, 30));

            using var bitmap = BloomClipboard.ToBitmap(image);
            Color[] Row(int y) =>
                Enumerable.Range(0, 80).Select(x => bitmap.GetPixel(x, y)).ToArray();
            AssertIsDashed(Row(9), "just above the area");
            AssertIsDashed(Row(10), "the area's top");
            AssertIsDashed(Row(39), "the area's bottom");
            AssertIsDashed(Row(40), "just below the area");
            Assert.That(Row(8).Any(IsBlack), Is.False, "two above the area");
            Assert.That(Row(41).Any(IsBlack), Is.False, "two below the area");
        }

        private static bool IsBlack(Color color) => color.ToArgb() == Color.Black.ToArgb();

        /// <summary>
        /// Check that about three quarters of the pixels are black, and that both dashes and gaps
        /// are found all along the edge.
        /// </summary>
        private static void AssertIsDashed(
            System.Collections.Generic.IEnumerable<Color> edge,
            string name
        )
        {
            var black = edge.Select(IsBlack).ToArray();
            Assert.That(
                black.Count(b => b) / (double)black.Length,
                Is.EqualTo(0.75).Within(0.08),
                name
            );
            for (var i = 4; i + 8 <= black.Length - 4; i++)
                Assert.That(
                    black.Skip(i).Take(8).Count(b => b),
                    Is.EqualTo(6),
                    $"{name}: any eight pixels in a row should have six black ones, from {i}"
                );
        }
    }
}
