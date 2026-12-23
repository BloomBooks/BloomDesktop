using Bloom.Edit;
using Bloom.ImageProcessing;
using ImageMagick;
using ImageMagick.Drawing;
using NUnit.Framework;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests of whether Bloom warns that a JPEG looks like line art, which would be better as a PNG.
    /// </summary>
    [TestFixture]
    public class JpegWarningDialogTests
    {
        [Test]
        public void ShouldWarnAboutJpeg_BlackLinesOnWhite_True()
        {
            using var image = MakeJpeg(picture =>
                new Drawables()
                    .StrokeColor(MagickColors.Black)
                    .StrokeWidth(4)
                    .Line(0, 0, 200, 100)
                    .Draw(picture)
            );
            Assert.That(JpegWarningDialog.ShouldWarnAboutJpeg(image), Is.True);
        }

        [Test]
        public void ShouldWarnAboutJpeg_NoWhite_False()
        {
            using var image = MakeJpeg(picture =>
                picture.Opaque(MagickColors.White, MagickColors.Navy)
            );
            Assert.That(JpegWarningDialog.ShouldWarnAboutJpeg(image), Is.False);
        }

        /// <summary>
        /// A photo of something on white is mostly white, but has far more colors than a drawing.
        /// </summary>
        [Test]
        public void ShouldWarnAboutJpeg_MostlyWhiteButWithManyColors_False()
        {
            using var image = MakeJpeg(picture =>
            {
                picture.Extent(400, 100, Gravity.West, MagickColors.White);
                using var gradient = new MagickImage("gradient:red-blue", 100, 180);
                gradient.Rotate(90);
                picture.Composite(gradient, 0, 0, CompositeOperator.Over);
            });
            Assert.That(JpegWarningDialog.ShouldWarnAboutJpeg(image), Is.False);
        }

        /// <summary>
        /// A 200 x 100 white picture, changed by draw, that has been through a JPEG file.
        /// </summary>
        private static BloomImage MakeJpeg(System.Action<MagickImage> draw)
        {
            using var picture = new MagickImage(MagickColors.White, 200, 100);
            draw(picture);
            picture.Quality = 95;
            return BloomImage.FromBytes(picture.ToByteArray(MagickFormat.Jpeg), "a test");
        }
    }
}
