using System.Drawing;
using System.Linq;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// Decides whether a JPEG looks like black and white line art. JPEG compression makes
    /// line art fuzzy and its file large, so Bloom shows the JPEG Warning box
    /// (JpegWarningDialog) for such a picture.
    /// </summary>
    static class JpegLineArtDetector
    {
        // The rows of the picture that get examined, as percentages of its height.
        private static readonly int[] kSampleLinePercentages = { 20, 50, 70 };

        /// <summary>
        /// Tells whether the picture, which the caller has found to be a JPEG, looks
        /// suspiciously like one that would be better off as a PNG. Not particularly smart, but
        /// fast: it looks at three rows of the picture as loaded.
        /// </summary>
        public static bool LooksLikeLineArt(Image jpeg)
        {
            // An Image that is not a bitmap is a metafile, which has no rows of pixels.
            if (jpeg is not Bitmap bitmap)
                return false;
            var rows = kSampleLinePercentages
                .Select(percentage => ReadRow(bitmap, (int)(bitmap.Height * (percentage / 100.0))))
                .ToList();
            return rows.Any(HasLotsOfWhiteSpace) && !rows.Any(HasLotsOfColor);
        }

        /// <summary>
        /// The ARGB values of one row of the bitmap's pixels, from left to right. (An int is
        /// a sixth of the size of a Color, which keeps the row of a wide photo off the large
        /// object heap.)
        /// </summary>
        private static int[] ReadRow(Bitmap bitmap, int rowNumber)
        {
            return Enumerable
                .Range(0, bitmap.Width)
                .Select(x => bitmap.GetPixel(x, rowNumber).ToArgb())
                .ToArray();
        }

        /// <summary>
        /// True if the row of pixels has more distinct colors than line art would have.
        /// </summary>
        private static bool HasLotsOfColor(int[] row)
        {
            //what's a good threshold?
            //Higher than one would think, as we want to detect pictures that don't have color just because they were
            //mistakenly made into a jpeg.
            //A  drawing with just 4 colors had 62 once ran through jpeg.
            // Just turning the bloom placeholder flower into jpeg gives us 10 "colors" (different shades of grey)
            const int threshold = 100;
            return row.Distinct().Count() > threshold;
        }

        /// <summary>
        /// True if more than half of the row's pixels are white or nearly white.
        /// </summary>
        private static bool HasLotsOfWhiteSpace(int[] row)
        {
            const double threshold = .5; // more than half of the row is white
            const int maxCombinedRgbValueToBeConsideredWhite = 3 * 253; // true white is 255. We'll count off-white as well
            //we'll add up the R, G, and B
            var whiteCount = row.Count(argb =>
                ((argb >> 16) & 0xFF) + ((argb >> 8) & 0xFF) + (argb & 0xFF)
                > maxCombinedRgbValueToBeConsideredWhite
            );
            return (double)whiteCount / row.Length > threshold;
        }
    }
}
