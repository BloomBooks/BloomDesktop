using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using SkiaSharp;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// Decides whether a JPEG file looks like black and white line art. JPEG compression makes
    /// line art fuzzy and its file large, so Bloom shows the JPEG Warning box
    /// (JpegWarningDialog) for such a file.
    /// </summary>
    static class JpegLineArtDetector
    {
        // The rows of the picture that get examined, as percentages of its height.
        private static readonly int[] kSampleLinePercentages = { 20, 50, 70 };

        // Each pixel of a row is four bytes: red, green, blue, and an alpha that is not used.
        private const int kBytesPerPixel = 4;

        /// <summary>
        /// Tells whether the JPEG file looks suspiciously like a file that
        /// would be better off as a PNG. Not particularly smart, but fast: it decodes only a
        /// few rows of the picture. Returns false for a file that is not a JPEG that Skia can
        /// decode.
        /// </summary>
        public static bool LooksLikeLineArt(string jpegPath)
        {
            var rows = ReadSampleRows(jpegPath);
            return rows.Any(HasLotsOfWhiteSpace) && !rows.Any(HasLotsOfColor);
        }

        /// <summary>
        /// Decodes the rows of the JPEG file that kSampleLinePercentages names, each as red,
        /// green, blue and alpha bytes for every pixel. The list is empty when the file is not
        /// a JPEG that Skia can decode, and it is short when the file is cut off before a row.
        /// </summary>
        private static List<byte[]> ReadSampleRows(string jpegPath)
        {
            var rows = new List<byte[]>();
            using (var data = SkiaUtils.ReadFile(jpegPath))
            using (var codec = SKCodec.Create(data))
            {
                if (codec == null || codec.EncodedFormat != SKEncodedImageFormat.Jpeg)
                    return rows;
                // With no color space named, Skia gives the file's own color values, converted
                // only to red, green and blue.
                var info = new SKImageInfo(
                    codec.Info.Width,
                    codec.Info.Height,
                    SKColorType.Rgba8888,
                    SKAlphaType.Opaque
                );
                if (codec.StartScanlineDecode(info) != SKCodecResult.Success)
                    return rows;

                // A scanline decoder gives a JPEG's rows from the top down and cannot go back,
                // so the rows are taken in ascending order, each one once.
                var lineNumbers = kSampleLinePercentages
                    .Select(percentage => (int)(info.Height * (percentage / 100.0)))
                    .Distinct()
                    .OrderBy(lineNumber => lineNumber);
                foreach (var lineNumber in lineNumbers)
                {
                    var linesToSkip = lineNumber - codec.NextScanline;
                    if (linesToSkip > 0 && !codec.SkipScanlines(linesToSkip))
                        break;
                    var row = new byte[info.RowBytes];
                    var rowHandle = GCHandle.Alloc(row, GCHandleType.Pinned);
                    int linesRead;
                    try
                    {
                        linesRead = codec.GetScanlines(
                            rowHandle.AddrOfPinnedObject(),
                            1,
                            info.RowBytes
                        );
                    }
                    finally
                    {
                        rowHandle.Free();
                    }
                    if (linesRead != 1)
                        break;
                    rows.Add(row);
                }
            }
            return rows;
        }

        /// <summary>
        /// True if the row of pixels has more distinct colors than line art would have.
        /// </summary>
        private static bool HasLotsOfColor(byte[] row)
        {
            //what's a good threshold?
            //Higher than one would think, as we want to detect pictures that don't have color just because they were
            //mistakenly made into a jpeg.
            //A  drawing with just 4 colors had 62 once ran through jpeg.
            // Just turning the bloom placeholder flower into jpeg gives us 10 "colors" (different shades of grey)
            const int threshold = 100;
            var colors = new HashSet<int>();
            for (var i = 0; i < row.Length; i += kBytesPerPixel)
                colors.Add((row[i] << 16) | (row[i + 1] << 8) | row[i + 2]);
            return colors.Count > threshold;
        }

        /// <summary>
        /// True if more than half of the row's pixels are white or nearly white.
        /// </summary>
        private static bool HasLotsOfWhiteSpace(byte[] row)
        {
            const double threshold = .5; // we'll warn if any of the samples we take of the image show > 50% white
            const int maxCombinedRgbValueToBeConsideredWhite = 3 * 253; // true white is 255. We'll count off-white as well
            var whiteCount = 0;
            for (var i = 0; i < row.Length; i += kBytesPerPixel)
            {
                //we'll add up the R, G, and B
                if (row[i] + row[i + 1] + row[i + 2] > maxCombinedRgbValueToBeConsideredWhite)
                    ++whiteCount;
            }
            return (double)whiteCount / (row.Length / kBytesPerPixel) > threshold;
        }
    }
}
