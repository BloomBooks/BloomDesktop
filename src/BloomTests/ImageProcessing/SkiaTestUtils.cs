using System.Linq;
using NUnit.Framework;
using SIL.IO;
using SkiaSharp;

namespace BloomTests.ImageProcessing
{
    /// <summary>
    /// What the tests of Bloom's SkiaSharp picture code share.
    /// </summary>
    static class SkiaTestUtils
    {
        /// <summary>
        /// Writes a file whose bytes are not a picture in any format, and returns its path.
        /// </summary>
        public static string WriteUndecodableImage(string path)
        {
            var garbage = Enumerable.Range(0, 512).Select(i => (byte)(i % 256)).ToArray();
            RobustFile.WriteAllBytes(path, garbage);
            return path;
        }

        /// <summary>
        /// Asserts that two colors are the same to within a few shades. Resampling a picture
        /// can change a color by a shade, so a resized pixel is compared loosely.
        /// </summary>
        public static void AssertIsNearly(SKColor expected, SKColor actual, string message = null)
        {
            Assert.That(
                new[] { (int)actual.Red, actual.Green, actual.Blue, actual.Alpha },
                Is.EqualTo(
                        new[] { (int)expected.Red, expected.Green, expected.Blue, expected.Alpha }
                    )
                    .Within(3),
                message
            );
        }
    }
}
