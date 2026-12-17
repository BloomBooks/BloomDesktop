using Bloom.ImageProcessing;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;
using SkiaSharp;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// Tests of the SkiaSharp helpers that decode, resize and encode pictures.
    /// </summary>
    [TestFixture]
    public class SkiaUtilsTests
    {
        /// <summary>
        /// A picture file decodes to its own size and pixels when its name has characters
        /// outside ASCII.
        /// </summary>
        [Test]
        public void TryDecodeFile_PngWithNonAsciiName_ReturnsItsPicture()
        {
            using (var folder = new TemporaryFolder("SkiaUtilsTests_Decode"))
            {
                var path = folder.Combine("dessin à l'encre 图.png");
                using (var bitmap = new SKBitmap(7, 5))
                {
                    bitmap.Erase(SKColors.Green);
                    RobustFile.WriteAllBytes(path, SkiaUtils.EncodePng(bitmap));
                }

                using (var decoded = SkiaUtils.TryDecodeFile(path))
                {
                    Assert.That(decoded, Is.Not.Null, "the PNG should decode");
                    Assert.That(decoded.Width, Is.EqualTo(7));
                    Assert.That(decoded.Height, Is.EqualTo(5));
                    Assert.That(decoded.GetPixel(3, 2), Is.EqualTo(SKColors.Green));
                }
            }
        }

        /// <summary>
        /// A file that holds no picture gives null, which the caller turns into its own error.
        /// </summary>
        [Test]
        public void TryDecodeFile_NotAPicture_ReturnsNull()
        {
            using (var folder = new TemporaryFolder("SkiaUtilsTests_NotAPicture"))
            {
                var path = SkiaTestUtils.WriteUndecodableImage(folder.Combine("not-a-picture.png"));

                Assert.That(SkiaUtils.TryDecodeFile(path), Is.Null);
            }
        }

        /// <summary>
        /// The PNG holds each pixel as it was, whether opaque, fully transparent or partly so.
        /// </summary>
        [Test]
        public void EncodePng_PictureWithTransparency_KeepsItsPixels()
        {
            var halfTransparentRed = new SKColor(255, 0, 0, 128);
            using (var bitmap = new SKBitmap(4, 4))
            {
                bitmap.Erase(SKColors.Transparent);
                bitmap.SetPixel(1, 2, SKColors.Blue);
                bitmap.SetPixel(3, 0, halfTransparentRed);

                using (var decoded = SKBitmap.Decode(SkiaUtils.EncodePng(bitmap)))
                {
                    Assert.That(decoded.GetPixel(0, 0).Alpha, Is.EqualTo(0));
                    Assert.That(decoded.GetPixel(1, 2), Is.EqualTo(SKColors.Blue));
                    Assert.That(decoded.GetPixel(3, 0), Is.EqualTo(halfTransparentRed));
                }
            }
        }

        /// <summary>
        /// A reduction must average all the source pixels that go into each pixel it makes. The
        /// source here has white stripes exactly where a resize that reads only the pixels around
        /// each sample point would look, so such a resize makes a picture that is nearly white,
        /// though only one eighth of the source is.
        /// </summary>
        [Test]
        public void Resize_LargeReduction_AveragesAllTheSourcePixels()
        {
            const int sourceSize = 512;
            const int resultSize = 16;
            const int reduction = sourceSize / resultSize; // 32
            using (var source = new SKBitmap(sourceSize, sourceSize))
            {
                source.Erase(SKColors.Black);
                for (var x = 0; x < sourceSize; x++)
                {
                    // Four white columns around the middle of every 32, where the sample point is.
                    var offsetInPeriod = x % reduction;
                    if (offsetInPeriod < reduction / 2 - 2 || offsetInPeriod >= reduction / 2 + 2)
                        continue;
                    for (var y = 0; y < sourceSize; y++)
                        source.SetPixel(x, y, SKColors.White);
                }
                Assert.That(
                    source.GetPixel(reduction / 2, 100),
                    Is.EqualTo(SKColors.White),
                    "sanity check: the sample point is in a white stripe"
                );
                Assert.That(
                    source.GetPixel(0, 100),
                    Is.EqualTo(SKColors.Black),
                    "sanity check: the picture is black between the stripes"
                );

                using (var result = SkiaUtils.Resize(source, resultSize, resultSize))
                {
                    Assert.That(result.Width, Is.EqualTo(resultSize));
                    Assert.That(result.Height, Is.EqualTo(resultSize));
                    // One eighth of 255 is 32.
                    const int expectedBrightness = 255 / 8;
                    for (var x = 0; x < resultSize; x++)
                    {
                        for (var y = 0; y < resultSize; y++)
                        {
                            Assert.That(
                                (int)result.GetPixel(x, y).Red,
                                Is.EqualTo(expectedBrightness).Within(8),
                                $"pixel ({x},{y}) should be the average of its part of the source"
                            );
                        }
                    }
                }
            }
        }

        /// <summary>
        /// A resize to a size of another shape stretches the whole picture to fill it, with
        /// nothing cropped and nothing added.
        /// </summary>
        [Test]
        public void Resize_ToADifferentShape_StretchesThePicture()
        {
            using (var source = new SKBitmap(10, 10))
            {
                // Left half red, right half blue.
                source.Erase(SKColors.Red);
                source.Erase(SKColors.Blue, new SKRectI(5, 0, 10, 10));

                using (var result = SkiaUtils.Resize(source, 40, 20))
                {
                    Assert.That(result.Width, Is.EqualTo(40));
                    Assert.That(result.Height, Is.EqualTo(20));
                    // Stretched, the halves are still the left and right halves of the whole
                    // picture. Cropping or padding would move or shrink them.
                    SkiaTestUtils.AssertIsNearly(SKColors.Red, result.GetPixel(2, 10));
                    SkiaTestUtils.AssertIsNearly(SKColors.Red, result.GetPixel(17, 1));
                    SkiaTestUtils.AssertIsNearly(SKColors.Blue, result.GetPixel(22, 18));
                    SkiaTestUtils.AssertIsNearly(SKColors.Blue, result.GetPixel(37, 10));
                }
            }
        }
    }
}
