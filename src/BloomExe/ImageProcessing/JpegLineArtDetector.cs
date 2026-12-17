using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Runtime.InteropServices;
using SIL.Windows.Forms.ImageToolbox;
using SkiaSharp;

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

        // Each pixel of a row is four bytes: red, green, blue, and an alpha that is not used.
        private const int kBytesPerPixel = 4;

        /// <summary>
        /// Tells whether the JPEG picture looks suspiciously like one that would be better off
        /// as a PNG. It reads the picture's file when the picture has one. A JPEG that was
        /// pasted as the text of its path has none, because libpalaso loads that picture without
        /// recording where it came from, so for that one it reads the pixels in memory.
        /// </summary>
        public static bool LooksLikeLineArt(PalasoImage jpeg)
        {
            var path = jpeg.GetCurrentFilePath();
            return string.IsNullOrEmpty(path)
                ? RowsLookLikeLineArt(ReadSampleRows((Bitmap)jpeg.Image))
                : LooksLikeLineArt(path);
        }

        /// <summary>
        /// Tells whether the JPEG file looks suspiciously like a file that
        /// would be better off as a PNG. Not particularly smart, but fast: for most files it
        /// decodes only a few rows of the picture. Returns false for a file that is not a JPEG
        /// that Skia can decode.
        /// </summary>
        public static bool LooksLikeLineArt(string jpegPath)
        {
            return RowsLookLikeLineArt(ReadSampleRows(jpegPath));
        }

        /// <summary>
        /// The test that both kinds of picture get: one of the sampled rows is mostly white,
        /// and none of them has many colors.
        /// </summary>
        private static bool RowsLookLikeLineArt(List<byte[]> rows)
        {
            return rows.Any(HasLotsOfWhiteSpace) && !rows.Any(HasLotsOfColor);
        }

        /// <summary>
        /// The numbers of the rows that kSampleLinePercentages names in a picture of the given
        /// height, each one once.
        /// </summary>
        private static IEnumerable<int> GetSampleLineNumbers(int height)
        {
            return kSampleLinePercentages
                .Select(percentage => (int)(height * (percentage / 100.0)))
                .Distinct();
        }

        /// <summary>
        /// Copies the sampled rows of the bitmap, each as red, green, blue and alpha bytes for
        /// every pixel.
        /// </summary>
        private static List<byte[]> ReadSampleRows(Bitmap bitmap)
        {
            var rows = new List<byte[]>();
            foreach (var lineNumber in GetSampleLineNumbers(bitmap.Height))
            {
                var row = new byte[bitmap.Width * kBytesPerPixel];
                for (var x = 0; x < bitmap.Width; x++)
                {
                    var pixel = bitmap.GetPixel(x, lineNumber);
                    row[x * kBytesPerPixel] = pixel.R;
                    row[x * kBytesPerPixel + 1] = pixel.G;
                    row[x * kBytesPerPixel + 2] = pixel.B;
                }
                rows.Add(row);
            }
            return rows;
        }

        /// <summary>
        /// Decodes the sampled rows of the JPEG file, each as red, green, blue and alpha bytes
        /// for every pixel. The rows are those of the picture as Bloom shows it: a camera
        /// often stores a photo on its side or upside down and records in the file (as EXIF
        /// orientation) which way is up, and Bloom shows the photo that way up. The list is
        /// empty when the file is not a JPEG that Skia can decode, and it is short when the
        /// file is cut off before a row.
        /// </summary>
        private static List<byte[]> ReadSampleRows(string jpegPath)
        {
            using (var data = SkiaUtils.ReadFile(jpegPath))
            using (var codec = SKCodec.Create(data))
            {
                if (codec == null || codec.EncodedFormat != SKEncodedImageFormat.Jpeg)
                    return new List<byte[]>();
                // With no color space named, Skia gives the file's own color values, converted
                // only to red, green and blue.
                var info = new SKImageInfo(
                    codec.Info.Width,
                    codec.Info.Height,
                    SKColorType.Rgba8888,
                    SKAlphaType.Opaque
                );

                // The decoder gives the picture as the file stores it. A row of the picture as
                // shown is a stored row, or a stored column when the picture is stored on its
                // side. It is counted from the far edge when the top of the picture as shown
                // is the last stored row or column.
                var origin = codec.EncodedOrigin;
                var shownRowsAreStoredColumns =
                    origin
                        is SKEncodedOrigin.LeftTop
                            or SKEncodedOrigin.RightTop
                            or SKEncodedOrigin.RightBottom
                            or SKEncodedOrigin.LeftBottom;
                var countedFromFarEdge =
                    origin
                        is SKEncodedOrigin.BottomRight
                            or SKEncodedOrigin.BottomLeft
                            or SKEncodedOrigin.RightBottom
                            or SKEncodedOrigin.LeftBottom;
                var shownHeight = shownRowsAreStoredColumns ? info.Width : info.Height;
                var storedLineNumbers = GetSampleLineNumbers(shownHeight)
                    .Select(lineNumber =>
                        countedFromFarEdge ? shownHeight - 1 - lineNumber : lineNumber
                    )
                    .OrderBy(lineNumber => lineNumber)
                    .ToList();
                return shownRowsAreStoredColumns
                    ? ReadStoredColumns(codec, info, storedLineNumbers)
                    : ReadStoredRows(codec, info, storedLineNumbers);
            }
        }

        /// <summary>
        /// Decodes the rows of the JPEG that have the given numbers, which are in ascending
        /// order. It decodes no further than the last of them.
        /// </summary>
        private static List<byte[]> ReadStoredRows(
            SKCodec codec,
            SKImageInfo info,
            List<int> rowNumbers
        )
        {
            var rows = new List<byte[]>();
            if (codec.StartScanlineDecode(info) != SKCodecResult.Success)
                return rows;

            // A scanline decoder gives a JPEG's rows from the top down and cannot go back.
            foreach (var rowNumber in rowNumbers)
            {
                var linesToSkip = rowNumber - codec.NextScanline;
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
            return rows;
        }

        /// <summary>
        /// Decodes the columns of the JPEG that have the given numbers. A JPEG can only be
        /// decoded row by row, so this decodes the whole picture.
        /// </summary>
        private static List<byte[]> ReadStoredColumns(
            SKCodec codec,
            SKImageInfo info,
            List<int> columnNumbers
        )
        {
            var columns = new List<byte[]>();
            if (codec.GetPixels(info, out var pixels) != SKCodecResult.Success)
                return columns;
            foreach (var columnNumber in columnNumbers)
            {
                var column = new byte[info.Height * kBytesPerPixel];
                for (var y = 0; y < info.Height; y++)
                {
                    System.Array.Copy(
                        pixels,
                        y * info.RowBytes + columnNumber * kBytesPerPixel,
                        column,
                        y * kBytesPerPixel,
                        kBytesPerPixel
                    );
                }
                columns.Add(column);
            }
            return columns;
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
