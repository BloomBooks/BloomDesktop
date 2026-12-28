using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Bloom.Book;
using Bloom.ErrorReporter;
using Bloom.FreezeDoctor;
using Bloom.SafeXml;
using Bloom.ToPalaso;
using Bloom.Utils;
using BloomTemp;
using L10NSharp;
using SIL.Code;
using SIL.CommandLineProcessing;
using SIL.IO;
using SIL.PlatformUtilities;
using SIL.Progress;
using SIL.Windows.Forms.ClearShare;
using SIL.Windows.Forms.ImageToolbox;
using TagLib;
using TagLib.Png;
using TagLib.Xmp;
using Encoder = System.Drawing.Imaging.Encoder;
using Logger = SIL.Reporting.Logger;
using TempFile = SIL.IO.TempFile;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// The image file formats we can recognize from a file's leading ("magic") bytes.
    /// </summary>
    public enum ImageFileFormat
    {
        Unknown,
        Jpeg,
        Png,
        Gif,
        Bmp,
        Tiff,
        WebP,
    }

    /// <summary>
    /// Controls whether (and how) a background-transparency pass is applied to an image.
    /// </summary>
    /// <notes> Should be kept in sync with the definition of TransparencyMode in bloomImages.ts. </notes>
    public enum ImageTransparencyMode
    {
        /// <summary>Do not apply transparency (bloom-opaque class, or white/no page background).</summary>
        None,

        /// <summary>Apply transparency only when the image is detected as line art (transparent=yes).</summary>
        Auto,

        /// <summary>Always apply transparency, bypassing the line-art check (transparent=force).</summary>
        Force,
    }

    static class ImageUtils
    {
        public const int MaxLength = 3840; // equals Ultra HD ("4K") long dimension (max width for landscape, height for portrait)
        public const int MaxBreadth = 2800; // balanced lesser size for print, larger than Ultra HD short dimension (max height for landscape, width for portrait)
        public const double MaxImageAspectPortrait = 3840.0 / 2800.0;
        public const double MaxImageAspectLandscape = 2800.0 / 3840.0;

        public static bool AppearsToBeJpeg(PalasoImage imageInfo)
        {
            // A user experienced a crash due to a null object in this section of the code.
            // I've added a couple of checks to prevent that kind of crash here.
            if (imageInfo == null || imageInfo.Image == null)
                return false;
            /*
             * Note, each guid is VERY SIMILAR. The difference is only in the last 2 digits of the 1st group.
               Undefined  B96B3CA9
                MemoryBMP  B96B3CAA
                BMP    B96B3CAB
                EMF    B96B3CAC
                WMF    B96B3CAD
                JPEG    B96B3CAE
                PNG    B96B3CAF
                GIF    B96B3CB0
                TIFF    B96B3CB1
                EXIF    B96B3CB2
                Icon    B96B3CB5
             */
            if (ImageFormat.Jpeg.Guid == imageInfo.Image.RawFormat.Guid)
                return true;

            // If it's been saved with a current path assigned, it may have been saved as a JPEG file,
            // and the caller will be using the current file, not the in-memory Image.
            var currentPath = imageInfo.GetCurrentFilePath();
            if (!String.IsNullOrEmpty(currentPath))
                return IsJpegFile(currentPath);

            // Don't trust the filename extension if the RawFormat and current file don't tell us.
            return false;
        }

        // Thresholds for the in-process dominant-color line-art check.
        // To be a line-art background, a color must have a perceptual brightness
        // of at least LineArtBackgroundMinBrightness and a chroma (max-min channel) of at
        // most LineArtBackgroundMaxChroma.
        private const double LineArtBackgroundMinBrightness = 235.0;
        private const int LineArtBackgroundMaxChroma = 6;

        // An "ink" palette entry whose chroma (max-min channel) is at or below this counts as
        // grayscale ink, regardless of overall hue. Above this we additionally require that all
        // non-grayscale ink entries share a single hue direction (so e.g. shades of dark green
        // ink on white still qualify, but a mix of red and blue text does not).
        private const int LineArtInkGrayscaleChromaThreshold = 8;

        // Inks with radius (1 - brightness) below this are treated as hue-neutral: they are
        // too pale to meaningfully constrain the ink color, so they pass regardless of direction.
        // sin(15°) ≈ 0.259 was the previous implicit auto-pass radius; 0.12 is stricter.
        private const float LineArtInkAutoPassRadius = 0.12f;

        // Maximum perpendicular distance (from the origin-reference line) that a chromatic ink
        // may have and still be considered the same hue family as the reference ink.
        // Equivalent to sin(~8.6°) at radius 1.  The previous value was sin(15°) ≈ 0.259.
        private const float LineArtInkHueTolerance = 0.15f;

        /// <summary>
        /// Check whether we should try to make the background of this image transparent.
        /// Returns true when the image looks like line art on a (near-)white background: that
        /// is, every dominant color is either near-white or a grayscale ink, or every non-gray
        /// ink shares a single hue (e.g., shades of one dark color).
        /// Returns false if the image already has any transparent pixels.
        /// </summary>
        public static bool ShouldMakeBackgroundTransparent(PalasoImage imageInfo)
        {
            // We want to make the white background of line-art pictures transparent.
            // We support PNG and JPEG input; other formats (BMP, TIFF, etc.) are not line art.
            var appearsToBePng = AppearsToBePng(imageInfo);
            var appearsToBeJpeg = AppearsToBeJpeg(imageInfo);
            if (!appearsToBePng && !appearsToBeJpeg)
                return false;

            if ((imageInfo.Image.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed)
            {
                var palette = imageInfo.Image.Palette;
                if (palette != null && palette.Entries != null)
                    return IsLineArtPalette(palette.Entries.Select(c => (c, 1)));
            }

            if (!(imageInfo.Image is Bitmap bitmapImage))
                return false;

            // If the image already has any even partially transparent pixels, leave it alone.
            if (HasTransparency(bitmapImage))
                return false;

            // Summarize the image as a handful of dominant colors and check whether they
            // look like line art. Bucketing averages out anti-aliasing artifacts and slight
            // channel asymmetries that a strict per-pixel color check would mis-classify.
            return IsLineArtPalette(GetDominantColors(bitmapImage));
        }

        /// <summary>
        /// Decide whether a palette of (color, count) pairs looks like line art on a near-white
        /// background. Used both for indexed-palette images (all counts set to 1) and for the
        /// dominant-color buckets returned by <see cref="GetDominantColors"/>.
        /// </summary>
        private static bool IsLineArtPalette(IEnumerable<(Color color, int count)> paletteEntries)
        {
            var seen = new HashSet<int>();
            var inks = new List<(Color color, int count)>();
            bool whiteFound = false;
            int totalDistinct = 0;
            foreach (var (c, count) in paletteEntries)
            {
                if (c.A < 255)
                    return false; // already has transparent pixels
                int key = (c.R << 16) | (c.G << 8) | c.B;
                if (!seen.Add(key))
                    continue;
                totalDistinct++;
                if (IsLineArtBackground(c))
                {
                    whiteFound = true;
                }
                else
                {
                    inks.Add((c, count));
                }
            }
            if (!whiteFound || totalDistinct < 2)
                return false;
            return InksShareConsistentHue(inks);
        }

        /// <summary>
        /// Returns true if all non-background palette entries look like they belong to a single
        /// line-art ink: every entry must either be grayscale (chroma at or below
        /// <see cref="LineArtInkGrayscaleChromaThreshold"/>) or share the same hue direction as
        /// the other non-grayscale entries.
        /// </summary>
        private static bool InksShareConsistentHue(List<(Color color, int count)> inks)
        {
            // Use 2D hue/brightness geometry:
            // - angle: hue
            // - radius: 1 - brightness (black=1, white=0)
            // Then compare each point to the line through the origin and reference point.
            // This means that the more brilliant the color, the closer it has to be
            // to the reference hue.

            // First, determine a reference color as the basis for deciding whether
            // inks share a hue.
            // Score each candidate reference color by chroma × √(proportion of ink samples),
            // so a dominant ink wins over an equally saturated but rare one, independent
            // of image size (raw counts grow with resolution; proportions don't).
            // The sqrt dampens the weight given to count differences relative to chroma.
            int totalInkSamples = 0;
            foreach (var (_, cnt) in inks)
                totalInkSamples += cnt;

            // Only chromatic inks (those that survive the grayscale and auto-pass-radius
            // filters) are eligible as the reference; pale/neutral inks don't define a hue.
            Color referenceColor = default;
            double bestScore = -1;
            foreach (var (c, count) in inks)
            {
                if (!TryGetHueBrightnessPoint(c, out _, out _))
                    continue;
                int max = Math.Max(c.R, Math.Max(c.G, c.B));
                int min = Math.Min(c.R, Math.Min(c.G, c.B));
                double score = (max - min) * Math.Sqrt((double)count / totalInkSamples);
                if (score > bestScore)
                {
                    bestScore = score;
                    referenceColor = c;
                }
            }

            if (!TryGetHueBrightnessPoint(referenceColor, out var refX, out var refY))
                return true;

            float refLenSq = (refX * refX) + (refY * refY);
            if (refLenSq <= 0)
                return true;

            float threshold = LineArtInkHueTolerance;

            foreach (var (c, _) in inks)
            {
                if (!TryGetHueBrightnessPoint(c, out var x, out var y))
                    continue; // grayscale ink — compatible with any hue

                float dot = (x * refX) + (y * refY);
                float distance;
                if (dot > 0)
                {
                    // Same side as reference: perpendicular distance to origin-reference line.
                    float cross = (x * refY) - (y * refX);
                    distance = Math.Abs(cross) / (float)Math.Sqrt(refLenSq);
                }
                else
                {
                    // Opposite side: measure distance to origin instead.
                    distance = (float)Math.Sqrt((x * x) + (y * y));
                }

                if (distance > threshold)
                    return false;
            }

            return true;

            bool TryGetHueBrightnessPoint(Color color, out float x, out float y)
            {
                int max = Math.Max(color.R, Math.Max(color.G, color.B));
                int min = Math.Min(color.R, Math.Min(color.G, color.B));
                if (max - min <= LineArtInkGrayscaleChromaThreshold)
                {
                    x = y = 0;
                    return false;
                }

                float hueRadians = (float)(color.GetHue() * Math.PI / 180.0);
                float brightness = color.GetBrightness();
                float radius = 1f - brightness;
                if (radius < LineArtInkAutoPassRadius)
                {
                    x = y = 0;
                    return false;
                }
                x = radius * (float)Math.Cos(hueRadians);
                y = radius * (float)Math.Sin(hueRadians);
                return true;
            }
        }

        /// <summary>
        /// Returns true if the color is bright enough (and free of significant hue)
        /// to be considered a line art background.
        /// </summary>
        private static bool IsLineArtBackground(Color c)
        {
            // Perceptual brightness formula: 0.299*R + 0.587*G + 0.114*B
            // Threshold: all channels 235 => brightness = 0.299*235 + 0.587*235 + 0.114*235 = 235
            // So threshold is 235
            double brightness = 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
            int max = Math.Max(c.R, Math.Max(c.G, c.B));
            int min = Math.Min(c.R, Math.Min(c.G, c.B));
            return brightness >= LineArtBackgroundMinBrightness
                && (max - min) <= LineArtBackgroundMaxChroma;
        }

        /// <summary>
        /// Sample 100 pixels scattered across the image and return true iff any of them
        /// are not fully opaque.  This isn't foolproof, but it is much faster than looking
        /// at the whole image and good enough for our purposes in practice.  The transparent
        /// images we care about are usually line art with a transparent background, so they
        /// are more than 50% transparent and should be detected by this sampling.
        /// </summary>
        private static bool HasAnyTransparentSampledPixel(Bitmap bitmap)
        {
            int yDelta = Math.Max(bitmap.Height / 10, 2);
            int xDelta = Math.Max(bitmap.Width / 10, 2);
            var randomXFix = GenerateRandomAdjustments(271828182, xDelta);
            var randomYFix = GenerateRandomAdjustments(271828182, yDelta);
            for (int j = 0, y = yDelta / 2; y < bitmap.Height; y += yDelta, ++j)
            {
                j = Math.Min(j, 9);
                for (int i = 0, x = xDelta / 2; x < bitmap.Width; x += xDelta, ++i)
                {
                    i = Math.Min(i, 9);
                    var y1 = Math.Min(Math.Max(y + randomYFix[j, i], 0), bitmap.Height - 1);
                    var x1 = Math.Min(Math.Max(x + randomXFix[j, i], 0), bitmap.Width - 1);
                    if (bitmap.GetPixel(x1, y1).A < 255)
                        return true;
                }
            }
            return false;
        }

        /// <summary>
        /// Sample the image on an irregular grid, average a 5×5 pixel neighborhood at each
        /// sample point to suppress isolated anti-aliasing color artifacts, bucket the averaged
        /// colors into coarse RGB bins, and return all distinct bins as representative Color values.
        /// Results are roughly equivalent to GraphicsMagick's color quantization but run entirely
        /// in-process with no subprocess or temporary files.
        /// Earlier code ran GM with "convert \"{0}\" -colors {1} +dither -type Palette -depth 8",
        /// but this took ~20x longer, and we still had to do a separate random check for transparency.
        /// For example, on my computer for a 2800x2800 image, this approach takes about 44ms; the old
        /// one took 943ms.
        /// The 5×5 neighborhood average means that isolated 1–4 pixel color artifacts (JPEG
        /// anti-aliasing noise) are pulled toward the surrounding white/black pixels and lose
        /// most of their chroma, while genuine large color regions survive largely unchanged.
        /// Returns a single <see cref="Color.Transparent"/> entry if the center of any sample
        /// window is already transparent, causing <see cref="IsLineArtPalette"/> to return false.
        /// </summary>
        private static (Color color, int count)[] GetDominantColors(Bitmap bitmapImage)
        {
            // Preferred step: sample every Nth pixel in each dimension.
            const int kSampleStep = 10;

            // Minimum steps per dimension: ensures small images still get enough coverage.
            // A 20×20 grid = 400 samples, giving well over one sample per expected bucket
            // even in the worst case where all 512 bins are occupied.
            const int kMinGridSize = 20;

            // Reduce step for small images so neither dimension has fewer than kMinGridSize
            // steps. For a 40×40 image this gives step=2; for a 20×20 image, step=1.
            int step = Math.Min(
                kSampleStep,
                Math.Max(
                    1,
                    Math.Min(bitmapImage.Width / kMinGridSize, bitmapImage.Height / kMinGridSize)
                )
            );

            // Divide the RGB cube into 32-unit bins (5 bits discarded per channel,
            // yielding 8×8×8 = 512 possible bin keys).
            const int kBucketShift = 5; // 2^5 = 32 units per bin
            const int kBitsPerBucket = 8 - kBucketShift; // 3 bits kept per channel

            // Random offsets (deterministic seed) reduce the chance of systematically
            // missing thin features aligned with the sampling grid.
            var randomXFix = GenerateRandomAdjustments(271828182, step);
            var randomYFix = GenerateRandomAdjustments(271828182, step);

            var buckets = new Dictionary<int, (long r, long g, long b, int count)>();

            // LockBits + Marshal.Copy gives direct array access to pixel data, making the
            // 5×5 neighborhood average affordable compared to repeated GetPixel calls.
            int imageWidth = bitmapImage.Width;
            int imageHeight = bitmapImage.Height;
            var bitmapData = bitmapImage.LockBits(
                new Rectangle(0, 0, imageWidth, imageHeight),
                ImageLockMode.ReadOnly,
                PixelFormat.Format32bppArgb
            );
            try
            {
                int stride = bitmapData.Stride;
                byte[] pixels = new byte[stride * imageHeight];
                System.Runtime.InteropServices.Marshal.Copy(
                    bitmapData.Scan0,
                    pixels,
                    0,
                    pixels.Length
                );
                for (int j = 0, y = step / 2; y < imageHeight; y += step, ++j)
                {
                    j = Math.Min(j, 9);
                    for (int i = 0, x = step / 2; x < imageWidth; x += step, ++i)
                    {
                        i = Math.Min(i, 9);
                        var y1 = Math.Min(Math.Max(y + randomYFix[j, i], 0), imageHeight - 1);
                        var x1 = Math.Min(Math.Max(x + randomXFix[j, i], 0), imageWidth - 1);

                        // Check alpha of the center pixel only.
                        if (pixels[y1 * stride + x1 * 4 + 3] < 255)
                            return new[] { (color: Color.Transparent, count: 1) };

                        // Average a 5×5 neighborhood. Isolated 1–4 pixel color noise is pulled
                        // toward the surrounding white/black background and loses most of its
                        // chroma; genuine large-region colors are unaffected.
                        const int kHalfWindow = 2; // (2*2+1)² = 25 pixels
                        long rSum = 0,
                            gSum = 0,
                            bSum = 0;
                        for (int dy = -kHalfWindow; dy <= kHalfWindow; dy++)
                        {
                            int py = Math.Min(Math.Max(y1 + dy, 0), imageHeight - 1);
                            for (int dx = -kHalfWindow; dx <= kHalfWindow; dx++)
                            {
                                int px = Math.Min(Math.Max(x1 + dx, 0), imageWidth - 1);
                                int ofs = py * stride + px * 4;
                                // Format32bppArgb memory layout: B, G, R, A
                                bSum += pixels[ofs];
                                gSum += pixels[ofs + 1];
                                rSum += pixels[ofs + 2];
                            }
                        }
                        const int kWindowArea = (2 * kHalfWindow + 1) * (2 * kHalfWindow + 1);
                        int r = (int)(rSum / kWindowArea);
                        int g = (int)(gSum / kWindowArea);
                        int b = (int)(bSum / kWindowArea);

                        int key =
                            ((r >> kBucketShift) << (2 * kBitsPerBucket))
                            | ((g >> kBucketShift) << kBitsPerBucket)
                            | (b >> kBucketShift);
                        if (buckets.TryGetValue(key, out var entry))
                            buckets[key] = (entry.r + r, entry.g + g, entry.b + b, entry.count + 1);
                        else
                            buckets[key] = (r, g, b, 1);
                    }
                }
            }
            finally
            {
                bitmapImage.UnlockBits(bitmapData);
            }

            if (buckets.Count == 0)
                return Array.Empty<(Color color, int count)>();

            // Drop bins with too few samples — they represent isolated pixels (anti-aliasing
            // or JPEG compression noise) rather than genuine color regions.  A threshold
            // proportional to 1/1700 of total samples filters 1–3 sample noise clusters in
            // large images while the floor of 1 ensures no filtering occurs for small images
            // (where a single sample can represent a genuine but small color region).
            int totalSamples = 0;
            foreach (var b in buckets.Values)
                totalSamples += b.count;
            int minCount = Math.Max(1, totalSamples / 1700);

            return buckets
                .Where(kv => kv.Value.count >= minCount)
                .Select(kv =>
                    (
                        color: Color.FromArgb(
                            (int)(kv.Value.r / kv.Value.count),
                            (int)(kv.Value.g / kv.Value.count),
                            (int)(kv.Value.b / kv.Value.count)
                        ),
                        kv.Value.count
                    )
                )
                .ToArray();
        }

        // To visualize color buckets for any image, uncomment this method and the
        // DiagnoseLineArtColorBuckets test in ImageUtilsTests.cs, then run that test
        // explicitly. It writes an HTML page to the system temp folder showing each
        // bucket as a colored swatch with its hex value, sample count, and BG/INK label.
#if false
        /// <summary>
        /// Diagnostic version of <see cref="GetDominantColors"/> for use from tests.
        /// Uses the same 5×5 neighborhood averaging algorithm as the production method.
        /// Returns all color buckets ordered by pixel count descending, including the count
        /// and whether each color qualifies as a line-art background.
        /// </summary>
        internal static (Color color, int count, bool isBackground)[] GetDominantColorBucketsForDiagnostics(
            Bitmap bitmapImage
        )
        {
            const int kSampleStep = 10;
            const int kMinGridSize = 20;
            int step = Math.Min(
                kSampleStep,
                Math.Max(1, Math.Min(bitmapImage.Width / kMinGridSize, bitmapImage.Height / kMinGridSize))
            );
            const int kBucketShift = 5;
            const int kBitsPerBucket = 8 - kBucketShift;
            var randomXFix = GenerateRandomAdjustments(271828182, step);
            var randomYFix = GenerateRandomAdjustments(271828182, step);
            var buckets = new Dictionary<int, (long r, long g, long b, int count)>();

            var bitmapData = bitmapImage.LockBits(
                new Rectangle(0, 0, bitmapImage.Width, bitmapImage.Height),
                ImageLockMode.ReadOnly,
                PixelFormat.Format32bppArgb);
            try
            {
                int stride = bitmapData.Stride;
                byte[] pixels = new byte[stride * bitmapImage.Height];
                System.Runtime.InteropServices.Marshal.Copy(
                    bitmapData.Scan0, pixels, 0, pixels.Length);

                for (int j = 0, y = step / 2; y < bitmapImage.Height; y += step, ++j)
                {
                    j = Math.Min(j, 9);
                    for (int i = 0, x = step / 2; x < bitmapImage.Width; x += step, ++i)
                    {
                        i = Math.Min(i, 9);
                        var y1 = Math.Min(Math.Max(y + randomYFix[j, i], 0), bitmapImage.Height - 1);
                        var x1 = Math.Min(Math.Max(x + randomXFix[j, i], 0), bitmapImage.Width - 1);

                        if (pixels[y1 * stride + x1 * 4 + 3] < 255)
                            return new[] { (Color.Transparent, 0, false) };

                        const int kHalfWindow = 2;
                        long rSum = 0, gSum = 0, bSum = 0;
                        for (int dy = -kHalfWindow; dy <= kHalfWindow; dy++)
                        {
                            int py = Math.Min(Math.Max(y1 + dy, 0), bitmapImage.Height - 1);
                            for (int dx = -kHalfWindow; dx <= kHalfWindow; dx++)
                            {
                                int px = Math.Min(Math.Max(x1 + dx, 0), bitmapImage.Width - 1);
                                int ofs = py * stride + px * 4;
                                bSum += pixels[ofs];
                                gSum += pixels[ofs + 1];
                                rSum += pixels[ofs + 2];
                            }
                        }
                        const int kWindowArea = (2 * kHalfWindow + 1) * (2 * kHalfWindow + 1);
                        int r = (int)(rSum / kWindowArea);
                        int g = (int)(gSum / kWindowArea);
                        int b = (int)(bSum / kWindowArea);

                        int key = ((r >> kBucketShift) << (2 * kBitsPerBucket))
                                | ((g >> kBucketShift) << kBitsPerBucket)
                                |  (b >> kBucketShift);
                        if (buckets.TryGetValue(key, out var entry))
                            buckets[key] = (entry.r + r, entry.g + g, entry.b + b, entry.count + 1);
                        else
                            buckets[key] = (r, g, b, 1);
                    }
                }
            }
            finally
            {
                bitmapImage.UnlockBits(bitmapData);
            }

            return buckets
                .OrderByDescending(kv => kv.Value.count)
                .Select(kv =>
                {
                    var c = Color.FromArgb(
                        (int)(kv.Value.r / kv.Value.count),
                        (int)(kv.Value.g / kv.Value.count),
                        (int)(kv.Value.b / kv.Value.count));
                    return (c, kv.Value.count, IsLineArtBackground(c));
                })
                .ToArray();
        }
#endif

        private static void ConfigureGraphicsForHighQualityScaling(Graphics g)
        {
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.CompositingQuality = CompositingQuality.HighQuality;
        }

        private static void ConfigureGraphicsForFastScaling(Graphics g)
        {
            // Intended for intermediate bitmaps that will be further downscaled/rendered as thumbnails/buttons.
            // Avoid the more expensive high-quality settings (which can increase CPU and memory usage).
            g.InterpolationMode = InterpolationMode.Bilinear;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.SmoothingMode = SmoothingMode.None;
            g.CompositingQuality = CompositingQuality.HighSpeed;
            // GPT-5.2 suggested these alternative settings for high-quality.
            // However there is some evidence...see comments elsewhere in this file...
            // the memory problems might ensue; if we need high quality probably
            // better to use the ImageMagick approach.
            //g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            //g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            //g.SmoothingMode = SmoothingMode.HighQuality;
            //g.CompositingQuality = CompositingQuality.HighQuality;
        }

        private static int[,] GenerateRandomAdjustments(int seed, int range)
        {
            var rand = new Random(seed);
            var adjustments = new int[10, 10];
            for (var i = 0; i < 10; ++i)
            for (var j = 0; j < 10; ++j)
                adjustments[i, j] = rand.Next(range) - (range / 2);
            return adjustments;
        }

        /// <summary>
        /// Detect the color range that we would consider "white" and make transparent.
        /// </summary>
        internal static bool IsNearWhite(Color color)
        {
            return color.R >= 253
                && color.R <= 255
                && color.G >= 253
                && color.G <= 255
                && color.B >= 253
                && color.B <= 255;
        }

        internal static bool IsGrayish(Color color)
        {
            return color.R == color.G && color.G == color.B;
        }

        internal static bool ShouldMakeTransparentForPageBackground(string pageBackgroundColor)
        {
            if (string.IsNullOrWhiteSpace(pageBackgroundColor))
                return false;

            if (!TryCssColorFromString(pageBackgroundColor, out var color))
                return false;

            return !IsNearWhite(color);
        }

        private static void MakeSavedImageBackgroundTransparent(string destinationPath)
        {
            if (!IsPngFile(destinationPath))
                return;

            using (var tempFile = TempFile.WithExtension(".png"))
            {
                if (MakeTransparentBackgroundIfNeeded(destinationPath, tempFile.Path))
                    RobustFile.Copy(tempFile.Path, destinationPath, true);
            }
        }

        /// <summary>
        /// Check whether the file's content (not its name) is a JPEG image.
        /// </summary>
        public static bool IsJpegFile(string path)
        {
            if (string.IsNullOrEmpty(path) || !RobustFile.Exists(path))
                return false;
            return GetImageFileFormat(path) == ImageFileFormat.Jpeg;
        }

        public static bool HasJpegExtension(string filename)
        {
            return new[] { ".jpg", ".jpeg" }.Contains(
                Path.GetExtension(filename)?.ToLowerInvariant()
            );
        }

        /// <summary>
        /// Check whether the given path represents a placeholder image.
        /// </summary>
        public static bool IsPlaceholderImageFilename(string filename)
        {
            return Path.GetFileName(filename)?.ToLowerInvariant() == "placeholder.png";
        }

        public static bool AppearsToBePng(PalasoImage imageInfo)
        {
            if (imageInfo == null || imageInfo.Image == null)
                return false;
            if (ImageFormat.Png.Guid == imageInfo.Image.RawFormat.Guid)
                return true;

            // If it's been saved with a current path assigned, it may have been saved as a PNG file,
            // and the caller will be using the current file, not the in-memory Image.
            var currentPath = imageInfo.GetCurrentFilePath();
            if (!String.IsNullOrEmpty(currentPath))
                return IsPngFile(currentPath);

            // Don't trust the original filename extension if the RawFormat and current file don't tell us.
            return false;
        }

        /// <summary>
        /// Check whether the file's content (not its name) is a PNG image.
        /// </summary>
        public static bool IsPngFile(string path)
        {
            if (string.IsNullOrEmpty(path) || !RobustFile.Exists(path))
                return false;
            return GetImageFileFormat(path) == ImageFileFormat.Png;
        }

        /// <summary>
        /// Identify an image file's format from its leading bytes, ignoring its name.
        /// </summary>
        public static ImageFileFormat GetImageFileFormat(string path)
        {
            var bytes = new byte[16];
            int count;
            using (var file = RobustFile.OpenRead(path))
            {
                count = file.Read(bytes, 0, bytes.Length);
            }
            return GetImageFileFormat(bytes.Take(count).ToArray());
        }

        /// <summary>
        /// Identify an image's format from its leading bytes. Web servers don't always deliver
        /// the format a URL's extension names (BL-16998: images.rawpixel.com serves WebP from
        /// URLs ending in ".jpg"), so neither the URL nor the file name can be trusted.
        /// See https://en.wikipedia.org/wiki/List_of_file_signatures.
        /// </summary>
        public static ImageFileFormat GetImageFileFormat(byte[] bytes)
        {
            bool HasSignatureAt(int offset, params byte[] signature) =>
                bytes.Length >= offset + signature.Length
                && signature.SequenceEqual(bytes.Skip(offset).Take(signature.Length));

            if (HasSignatureAt(0, 0xFF, 0xD8, 0xFF))
                return ImageFileFormat.Jpeg;
            // "\x89PNG": the first half of the 8-byte signature is distinctive enough.
            if (HasSignatureAt(0, 0x89, 0x50, 0x4E, 0x47))
                return ImageFileFormat.Png;
            if (HasSignatureAt(0, Encoding.ASCII.GetBytes("GIF8")))
                return ImageFileFormat.Gif;
            if (HasSignatureAt(0, Encoding.ASCII.GetBytes("BM")))
                return ImageFileFormat.Bmp;
            if (
                HasSignatureAt(0, 0x49, 0x49, 0x2A, 0x00) // "II*\0", little-endian
                || HasSignatureAt(0, 0x4D, 0x4D, 0x00, 0x2A) // "MM\0*", big-endian
            )
                return ImageFileFormat.Tiff;
            if (
                HasSignatureAt(0, Encoding.ASCII.GetBytes("RIFF"))
                && HasSignatureAt(8, Encoding.ASCII.GetBytes("WEBP"))
            )
                return ImageFileFormat.WebP;
            return ImageFileFormat.Unknown;
        }

        /// <summary>
        /// The file extension (with its period) we use for an image of the given format, or null
        /// if the format is unknown.
        /// </summary>
        public static string GetExtensionForImageFileFormat(ImageFileFormat format)
        {
            switch (format)
            {
                case ImageFileFormat.Jpeg:
                    return ".jpg";
                case ImageFileFormat.Png:
                    return ".png";
                case ImageFileFormat.Gif:
                    return ".gif";
                case ImageFileFormat.Bmp:
                    return ".bmp";
                case ImageFileFormat.Tiff:
                    return ".tif";
                case ImageFileFormat.WebP:
                    return ".webp";
                default:
                    return null;
            }
        }

        /// <summary>
        /// Return true if the bytes are a WebP image that is lossy-compressed and has no
        /// transparency or animation, i.e., the kind of picture (usually a photo) that is best
        /// stored as a JPEG. Lossless, transparent, or animated WebP images are better stored as
        /// PNG: line art in particular must be PNG for Bloom to make its background transparent.
        /// See https://developers.google.com/speed/webp/docs/riff_container for the layout.
        /// </summary>
        internal static bool IsOpaqueLossyWebP(byte[] bytes)
        {
            // Walk the RIFF chunks that follow the 12-byte "RIFF<size>WEBP" header. Each chunk is
            // a 4-character code, a little-endian unsigned 32-bit size, and the data padded to an
            // even length. The bytes come from the internet, so a size may be garbage: offset is a
            // long so that no size can make it overflow, wrap around, or stand still.
            // The spec puts any ALPH chunk before the VP8 chunk, but we don't trust the bytes to
            // follow it, so we walk every chunk and report a lossy image only if no chunk anywhere
            // in the file indicates transparency, losslessness, or animation.
            var sawLossyImageData = false;
            long offset = 12;
            while (offset + 8 <= bytes.Length)
            {
                var chunkType = Encoding.ASCII.GetString(bytes, (int)offset, 4);
                switch (chunkType)
                {
                    case "VP8 ": // lossy image data
                        sawLossyImageData = true;
                        break;
                    case "VP8L": // lossless image data
                    case "ALPH": // alpha channel for lossy image data
                    case "ANMF": // animation frame
                        return false;
                    case "VP8X": // extended format header; its first byte holds feature flags
                        const byte alphaFlag = 0x10;
                        const byte animationFlag = 0x02;
                        if (offset + 8 >= bytes.Length) // truncated: no flags byte
                            return false;
                        if ((bytes[offset + 8] & (alphaFlag | animationFlag)) != 0)
                            return false;
                        break;
                }
                long chunkSize = BitConverter.ToUInt32(bytes, (int)offset + 4);
                offset += 8 + chunkSize + (chunkSize & 1);
            }
            return sawLossyImageData;
        }

        /// <summary>
        /// System.Drawing (and therefore PalasoImage) cannot read some image formats that web
        /// sites commonly serve, currently WebP. If the file at sourcePath is in one of these
        /// formats (judging by its content, not its name), use GraphicsMagick to convert it to a
        /// JPEG (for an opaque lossy image, typically a photo) or else a PNG. The new file goes
        /// in destFolder with the same base name as the source. Returns the new file's path, or
        /// null if the file needs no conversion. Throws if the conversion fails.
        /// </summary>
        public static string ConvertWebpToJpegOrPngAsNeeded(string sourcePath, string destFolder)
        {
            // Sniff just the header first: this runs for every image the user chooses, and some
            // (e.g. large scans) are far too big to read into memory for nothing.
            if (GetImageFileFormat(sourcePath) != ImageFileFormat.WebP)
                return null;
            var extension = IsOpaqueLossyWebP(RobustFile.ReadAllBytes(sourcePath))
                ? ".jpg"
                : ".png";
            var destPath = Path.Combine(
                destFolder,
                Path.GetFileNameWithoutExtension(sourcePath) + extension
            );
            var options = new GraphicsMagickOptions
            {
                Size = new Size(0, 0), // preserve current size (no scaling)
                MakeOpaque = false,
                // Set explicitly because a source named "*.jpg" would otherwise ask
                // GraphicsMagick to preserve JPEG settings that a WebP file does not have.
                JpegQuality = 90,
                ProfilesToStrip = null,
            };
            var result = RunGraphicsMagick(sourcePath, destPath, options);
            if (result.ExitCode != 0)
            {
                LogGraphicsMagickFailure(result);
                throw new ApplicationException(
                    $"Bloom could not convert the WebP image {Path.GetFileName(sourcePath)} to {extension}: {result.StandardError}"
                );
            }
            return destPath;
        }

        /// <summary>
        /// Tell the user that Bloom could not read or write the metadata (copyright, license...)
        /// of the image at filePath, and that the file may be corrupt.
        /// </summary>
        public static void ReportImageMetadataProblem(string filePath, Exception ex)
        {
            var msgFmt = LocalizationManager.GetString(
                "EditTab.ImageMetadata.Corrupt",
                "Bloom had a problem with {0}. The file may be corrupted. Please try another image, or try with Bloom 6.0 or newer."
            );
            NotifyUserOfImageMetadataProblem(string.Format(msgFmt, Path.GetFileName(filePath)), ex);
        }

        /// <summary>
        /// Tell the user that Bloom could not save the copyright and license they just chose in the
        /// Copyright and License dialog for the image at filePath. A file that is merely in use is
        /// not corrupt, so that case gets a message of its own. (BL-17093)
        /// </summary>
        public static void ReportImageMetadataSaveProblem(string filePath, Exception ex)
        {
            if (!RobustFileIO.IsFileInUseError(ex))
            {
                ReportImageMetadataProblem(filePath, ex);
                return;
            }
            // The message must not depend on the user recognizing the file name: names of pictures
            // from Pixabay and the like mean nothing to most users. The user has just
            // clicked OK in the dialog, so "the information you just entered" says which picture;
            // the name comes last, for whoever is helping them.
            Logger.WriteEvent($"Could not save image metadata because {filePath} is in use");
            // We can't tell what has the file open (antivirus, or briefly Bloom itself), so the
            // message says only that it was busy.
            var msgFmt = LocalizationManager.GetString(
                "EditTab.ImageMetadata.CouldNotSaveBecauseFileInUse",
                "Bloom could not save the copyright and license information you just entered, because the picture's file was busy. Please wait a moment, then open Copyright and License for this picture again and enter the information again. If this keeps happening, restarting your computer may help. (The picture's file is {0}.)"
            );
            NotifyUserOfImageMetadataProblem(string.Format(msgFmt, Path.GetFileName(filePath)), ex);
        }

        /// <summary>
        /// Show msg about a problem with an image's metadata, with a button that opens the docs
        /// page about such problems.
        /// </summary>
        private static void NotifyUserOfImageMetadataProblem(string msg, Exception ex)
        {
            var btnLabel = LocalizationManager.GetString(
                "EditTab.ImageMetadata.MoreInfo",
                "More Information"
            );
            var settings = new NotifyUserOfProblemSettings(
                AllowSendReport.Disallow,
                btnLabel,
                (str, ex) =>
                {
                    SIL.Program.Process.SafeStart(
                        "https://docs.bloomlibrary.org/image-license-problem"
                    );
                }
            );
            BloomErrorReport.NotifyUserOfProblem(msg, ex, settings);
        }

        /// <summary>
        /// The log line for a picture saved into a book: where it came from, how big it is, what it became
        /// and how long that took. Bloom's log is often the only record of what happened just before a
        /// freeze, and without these the reader cannot tell a ten-megapixel photo from a small drawing.
        /// </summary>
        /// <param name="chosenFile">The file the picture came from, or null for a picture with none.</param>
        /// <param name="chosenPixels">The picture's size as chosen, before any shrinking on import.</param>
        /// <param name="savedPath">The file the picture became in the book's folder.</param>
        /// <param name="took">How long processing and saving the picture took.</param>
        internal static string DescribePictureSaved(
            string chosenFile,
            Size? chosenPixels,
            string savedPath,
            TimeSpan took
        )
        {
            var source = string.IsNullOrEmpty(chosenFile)
                ? "a picture with no source file"
                : $"{Path.GetFileName(chosenFile)} ({DescribeFileSize(chosenFile)})";
            var pixels =
                chosenPixels == null
                    ? "unknown size"
                    : $"{chosenPixels.Value.Width}x{chosenPixels.Value.Height} pixels";
            return $"Picture saved into book: {source}, {pixels}, saved as {Path.GetFileName(savedPath)} "
                + $"({DescribeFileSize(savedPath)}) in {took.TotalMilliseconds:F0} ms";
        }

        /// <summary>A file's size for the log, or why it could not be read.</summary>
        private static string DescribeFileSize(string path)
        {
            try
            {
                var file = new FileInfo(path);
                return file.Exists ? $"{file.Length} bytes" : "file not found";
            }
            catch (Exception e)
            {
                return $"size unreadable: {e.Message}";
            }
        }

        /// <summary>
        /// Save a copy of the image into the book's folder with minimal processing.
        /// Non-web formats (BMP, TIFF, etc.) are converted to PNG so browsers can display them;
        /// very high-resolution images are downscaled..
        /// All other processing (more resizing, format optimization, transparency) is deferred to
        /// display time via <see cref="AdjustImageForDisplay"/>.
        ///
        /// If the image has a filename, that name is used in creating any new files.
        /// WARNING: imageInfo.Image could be replaced (causing the original to be disposed)
        /// </summary>
        /// <returns>The name of the file, now in the book's folder.</returns>
        public static string ProcessAndSaveImageIntoFolder(
            PalasoImage imageInfo,
            string bookFolderPath,
            bool isSameFile,
            bool resizeFileIfNeeded = true
        )
        {
            // As of BL-15441, we aren't using real placeHolder image files anymore. But if one is there,
            // don't go through all the saving machinations for it.
            if (
                !string.IsNullOrEmpty(imageInfo.OriginalFilePath)
                && IsPlaceholderImageFilename(imageInfo.OriginalFilePath)
            )
            {
                return Path.GetFileName(imageInfo.OriginalFilePath);
            }
            if (!Directory.Exists(bookFolderPath))
                throw new DirectoryNotFoundException(bookFolderPath + " does not exist");
            // Read before processing, which replaces a picture over the import limit with a smaller copy.
            var chosenFile = imageInfo.OriginalFilePath;
            var chosenPixels = imageInfo.Image?.Size;
            var processing = Stopwatch.StartNew();
            bool isEncodedAsJpeg = false;
            try
            {
                isEncodedAsJpeg = AppearsToBeJpeg(imageInfo);
                var isPng = AppearsToBePng(imageInfo);
                var isWebFormat = isEncodedAsJpeg || isPng;
                // Non-web formats get saved as PNG so browsers can display them
                var saveAsJpeg = isEncodedAsJpeg;

                string imageFileName;
                if (isSameFile)
                {
                    var expectedExtension = saveAsJpeg ? ".jpg" : ".png";
                    var hasExpectedExtension = string.Equals(
                        Path.GetExtension(imageInfo.FileName),
                        expectedExtension,
                        StringComparison.InvariantCultureIgnoreCase
                    );
                    imageFileName = hasExpectedExtension
                        ? imageInfo.FileName
                        : GetFileNameToUseForSavingImage(bookFolderPath, imageInfo, saveAsJpeg);
                }
                else
                    imageFileName = GetFileNameToUseForSavingImage(
                        bookFolderPath,
                        imageInfo,
                        saveAsJpeg
                    );

                var sourcePath = imageInfo.GetCurrentFilePath();
                var destinationPath = Path.Combine(bookFolderPath, imageFileName);
                var reusingSameFilename =
                    isSameFile
                    && imageInfo.FileName.Equals(
                        imageFileName,
                        StringComparison.InvariantCultureIgnoreCase
                    );
                var needToStripMetadata = imageInfo.Metadata.ExceptionCaughtWhileLoading != null;

                // I _think_ isSameFile is true only when we copy an image and paste it back in the same place.
                // In that case, we don't need to save it again.
                if (!reusingSameFilename)
                {
                    if (resizeFileIfNeeded)
                    {
                        // Resize if the image is larger than our limit.
                        var importSize = GetDesiredImageSize(
                            imageInfo.Image.Width,
                            imageInfo.Image.Height
                        );
                        if (
                            importSize.Width < imageInfo.Image.Width
                            || importSize.Height < imageInfo.Image.Height
                        )
                        {
                            var resized = TryResizeImageWithGraphicsMagick(imageInfo, importSize);
                            if (resized != null)
                            {
                                imageInfo.Image = resized;
                                sourcePath = imageInfo.GetCurrentFilePath();
                            }
                        }
                    }

                    if (needToStripMetadata)
                    {
                        if (
                            !TryStripMetadataWithGraphicsMagick(
                                imageInfo,
                                sourcePath,
                                destinationPath
                            )
                        )
                            imageInfo.Image.Save(
                                destinationPath,
                                saveAsJpeg ? ImageFormat.Jpeg : ImageFormat.Png
                            );
                    }
                    else if (sourcePath != null && isWebFormat)
                    {
                        // Copy the original file unchanged to preserve full quality
                        RobustFile.Copy(sourcePath, destinationPath);
                    }
                    else
                    {
                        // Clipboard paste (no source file) or non-web format: save from image data
                        imageInfo.Image.Save(
                            destinationPath,
                            saveAsJpeg ? ImageFormat.Jpeg : ImageFormat.Png
                        );
                    }
                }
                if (_createdTempImageFile != null)
                {
                    if (RobustFile.Exists(_createdTempImageFile))
                        RobustFile.Delete(_createdTempImageFile);
                    _createdTempImageFile = null;
                }
                // The caller opened FreezeDoctorSupport.WorkingOnPicture where the user chose the picture.
                FreezeDoctorSupport.NotePictureSavedAs(destinationPath);
                Logger.WriteEvent(
                    DescribePictureSaved(
                        chosenFile,
                        chosenPixels,
                        destinationPath,
                        processing.Elapsed
                    )
                );
                return imageFileName;
            }
            catch (IOException)
            {
                throw; //these are informative on their own
            }
            catch (Exception error)
            {
                if (
                    !string.IsNullOrEmpty(imageInfo.FileName)
                    && RobustFile.Exists(imageInfo.OriginalFilePath)
                )
                {
                    var megs = new FileInfo(imageInfo.OriginalFilePath).Length / (1024 * 1000);
                    if (megs > 2)
                    {
                        var msg = string.Format(
                            "Bloom was not able to prepare that image for including in the book. \r\nThis is a rather large image to be adding to a book --{0} Megs--.",
                            megs
                        );
                        if (isEncodedAsJpeg)
                        {
                            msg +=
                                "\r\nNote, this file is a jpeg, which is normally used for photographs, and complex color artwork. Bloom can handle smallish jpegs, large ones are difficult to handle, especially if memory is limited.";
                        }
                        throw new ApplicationException(msg, error);
                    }
                }

                throw new ApplicationException(
                    "Bloom was not able to prepare that image for including in the book. We'd like to investigate, so if possible, would you please email it to issues@bloomlibrary.org?"
                        + Environment.NewLine
                        + imageInfo.FileName,
                    error
                );
            }
        }

        /// <summary>
        /// Copies a GIF into the book's folder byte for byte, since processing it as a picture would
        /// strip its animation frames, and records the copy for the Freeze Doctor.
        /// </summary>
        /// <returns>The name of the copy, now in the book's folder.</returns>
        public static string CopyGifIntoBookFolder(string sourcePath, string bookFolderPath)
        {
            var destName = GetUnusedFilename(
                bookFolderPath,
                Path.GetFileNameWithoutExtension(sourcePath),
                ".gif",
                "gif"
            );
            var destPath = Path.Combine(bookFolderPath, destName);
            RobustFile.Copy(sourcePath, destPath);
            FreezeDoctorSupport.NotePictureSavedAs(destPath);
            return destName;
        }

        /// <summary>
        /// The 8 bytes every PNG file starts with ("\x89PNG\r\n\x1a\n").
        /// </summary>
        internal static readonly byte[] kPngSignature =
        {
            0x89,
            0x50,
            0x4E,
            0x47,
            0x0D,
            0x0A,
            0x1A,
            0x0A,
        };

        // PNG colour types (the byte after the bit depth in the IHDR chunk).
        private const byte kPngColorTypeIndexed = 3;
        private const byte kPngColorTypeGrayscaleWithAlpha = 4;
        private const byte kPngColorTypeRgbWithAlpha = 6;

        /// <summary>
        /// Whether the file at <paramref name="filePath"/> is a PNG that stores its colours in a
        /// palette. False for anything that isn't a PNG or can't be read.
        /// </summary>
        internal static bool IsIndexedColorPngFile(string filePath)
        {
            var header = new byte[26];
            try
            {
                using (var file = RobustFile.OpenRead(filePath))
                {
                    file.Read(header, 0, 26);
                }

                // Check PNG Signature (First 8 bytes == "\x89PNG\r\n\x1a\n")
                if (!header.Take(kPngSignature.Length).SequenceEqual(kPngSignature))
                    return false;

                // Check Color Type byte from the IHDR chunk (Offset 25)
                return header[25] == kPngColorTypeIndexed;
            }
            catch
            {
                return false;
            }
        }

        /// <summary>
        /// Whether the PNG at <paramref name="path"/> could have transparent pixels, judged from
        /// its header alone, which is cheap even for a huge picture. A PNG can only be transparent
        /// if its colour type includes an alpha channel or it has a tRNS chunk (which must come
        /// before the image data). False means "certainly opaque"; true means only "might be".
        /// Anything we can't make sense of counts as "might be".
        /// </summary>
        internal static bool PngCanHaveTransparency(string path)
        {
            try
            {
                using var stream = RobustFile.OpenRead(path);
                using var reader = new BinaryReader(stream);
                if (!reader.ReadBytes(kPngSignature.Length).SequenceEqual(kPngSignature))
                    return true;
                var sawHeader = false;
                // Each chunk is a 4-byte big-endian length, a 4-byte type, the data, and a 4-byte CRC.
                while (stream.Position + 8 <= stream.Length)
                {
                    var lengthBytes = reader.ReadBytes(4);
                    var length =
                        (lengthBytes[0] << 24)
                        | (lengthBytes[1] << 16)
                        | (lengthBytes[2] << 8)
                        | lengthBytes[3];
                    var type = Encoding.ASCII.GetString(reader.ReadBytes(4));
                    if (length < 0)
                        return true;
                    switch (type)
                    {
                        case "IHDR":
                            if (length < 10)
                                return true;
                            reader.ReadBytes(9); // width, height, bit depth
                            var colorType = reader.ReadByte();
                            if (
                                colorType == kPngColorTypeGrayscaleWithAlpha
                                || colorType == kPngColorTypeRgbWithAlpha
                            )
                                return true;
                            sawHeader = true;
                            stream.Seek(length - 10 + 4, SeekOrigin.Current);
                            break;
                        case "tRNS":
                            return true;
                        case "IDAT":
                        case "IEND":
                            // tRNS can't come after the image data, so we have seen all we need.
                            return !sawHeader;
                        default:
                            // Any other chunk before the image data (PLTE, gAMA, pHYs, text, ...)
                            // can't make the picture transparent: the PNG specification puts
                            // transparency only in the colour type (read from IHDR above) and in
                            // tRNS. That holds even for chunk types we don't know, so we can skip
                            // them and still be sure. Skip the data and the 4-byte CRC.
                            stream.Seek((long)length + 4, SeekOrigin.Current);
                            break;
                    }
                }
                return true;
            }
            catch (Exception error)
                when (error is IOException || error is UnauthorizedAccessException)
            {
                return true;
            }
        }

        /// <summary>
        /// Create a display-ready processed version of an image in <paramref name="destDir"/>:
        /// resize if too large, convert format if beneficial (JPEG→PNG for transparent line art,
        /// PNG→JPEG for photographic content), and optionally make backgrounds transparent.
        /// This may duplicate some processing that is done at import time by
        /// <see cref="ProcessAndSaveImageIntoFolder"/>, but this method is also called when
        /// publishing to possibly adjust the images even further.
        /// After import processing, the book folder always stores something as close as we think
        /// reasonable to the original/unmodified file and that is suitable for good quality print
        /// publication.  The result of this method is not stored in the book folder, but is used
        /// for display in the Bloom UI or for ebook publication.
        /// </summary>
        /// <param name="sourcePath">Path to the image file in the book folder.</param>
        /// <param name="destDir">Directory in which to write the processed copy.</param>
        /// <param name="transparencyMode">
        /// Controls whether to make the background transparent. If <see cref="ImageTransparencyMode.Auto"/>,
        /// the decision is made here based on an attempt to judge whether the image content looks like line art.
        /// </param>
        /// <returns>
        /// Path of the processed image inside <paramref name="destDir"/>, or <c>null</c> if the
        /// original can be served as-is or if processing failed.
        /// </returns>
        /// <remarks>
        /// Care must be taken that any processing here that duplicates what is done at import time does not
        /// slow down the UI.  For example, if the image is already a web format and small enough, we should
        /// use it as-is.  Methods that may process the image with GraphicsMagick should avoid processing if
        /// the result would be the same as the original. (BL-16424)
        /// </remarks>
        public static string AdjustImageForDisplay(
            string sourcePath,
            string destDir,
            ImageTransparencyMode transparencyMode = ImageTransparencyMode.None,
            int maxShortSide = 0,
            int maxLongSide = 0,
            bool transparencyOnly = false
        )
        {
            try
            {
                using var imageInfo = PalasoImage.FromFileRobustly(sourcePath);
                var size =
                    maxShortSide > 0 && maxLongSide > 0
                        ? GetDesiredImageSize(
                            imageInfo.Image.Width,
                            imageInfo.Image.Height,
                            maxShortSide,
                            maxLongSide
                        )
                        : GetDesiredImageSize(imageInfo.Image.Width, imageInfo.Image.Height);
                // When transparencyOnly, we must not resize — we only want to apply transparency.
                var needsResize =
                    !transparencyOnly
                    && (size.Width < imageInfo.Image.Width || size.Height < imageInfo.Image.Height);
                var isJpeg = AppearsToBeJpeg(imageInfo);
                var isPng = AppearsToBePng(imageInfo);
                var isWebFormat = isJpeg || isPng;
                var shouldMakeTransparent =
                    transparencyMode == ImageTransparencyMode.Force
                    || transparencyMode == ImageTransparencyMode.Auto
                        && ShouldMakeBackgroundTransparent(imageInfo);
                // Would a PNG→JPEG size-saving conversion be worth trying? Skip when transparencyOnly
                // because we're here only to apply transparency, not to optimize format.
                // Deliberately NOT gated on needsResize: an oversized photo needs both treatments,
                // and the conversion attempt below the resize is the only one it can reach (the
                // early-return version a few lines down requires !needsResize). Excluding resized
                // images here publishes every large photo as a resized PNG instead of a JPEG,
                // several times bigger than it needs to be, in every ebook and BloomPUB.
                var tryJpegConversion =
                    !transparencyOnly
                    && !shouldMakeTransparent
                    // One or two stray pixels of transparency in a photographic image can be ignored;
                    // the random sampling will usually miss them and allow the image to be converted
                    // to the smaller JPEG format.  The random sampling is fine grained enough to almost
                    // always encounter any major patch of transparency.  (This code has been used for
                    // some time without any user complaints.)
                    && !HasTransparency(imageInfo.Image);

                // When transparencyOnly, skip all processing for images that don't need transparency.
                // The null return causes GetPathToAdjustedImage to cache this as a no-op, so
                // subsequent requests for the same image return immediately without reloading it.
                if (transparencyOnly && !shouldMakeTransparent)
                    return null;

                // If only a JPEG conversion is being considered (no resize, already web format,
                // no transparency), attempt it and bail out either way — no point copying a file
                // that is already optimal.
                if (!needsResize && isWebFormat && !shouldMakeTransparent && tryJpegConversion)
                {
                    if (!Directory.Exists(destDir))
                        Directory.CreateDirectory(destDir);
                    var jpegOnlyPath = Path.Combine(destDir, Path.GetRandomFileName() + ".jpg");
                    return TryChangeFormatToJpegIfHelpful(imageInfo, jpegOnlyPath)
                        ? jpegOnlyPath
                        : null;
                }

                // If nothing needs changing, serve the original.
                if (!needsResize && isWebFormat && !shouldMakeTransparent)
                    return null;

                // Resize if needed, or convert from non-web format (BMP, TIFF, …)
                if (needsResize || !isWebFormat)
                {
                    var resized = TryResizeImageWithGraphicsMagick(imageInfo, size);
                    if (resized != null)
                        imageInfo.Image = resized;
                }

                // JPEG cannot carry transparency; switch to PNG for transparent line art
                var saveAsJpeg = isJpeg && !shouldMakeTransparent;

                if (!Directory.Exists(destDir))
                    Directory.CreateDirectory(destDir);

                // Try PNG→JPEG for photographic content that doesn't need transparency
                if (tryJpegConversion)
                {
                    var jpegPath = Path.Combine(destDir, Path.GetRandomFileName() + ".jpg");
                    if (TryChangeFormatToJpegIfHelpful(imageInfo, jpegPath))
                        return jpegPath;
                }

                var ext = saveAsJpeg ? ".jpg" : ".png";
                var destPath = Path.Combine(destDir, Path.GetRandomFileName() + ext);
                imageInfo.Image.Save(destPath, saveAsJpeg ? ImageFormat.Jpeg : ImageFormat.Png);

                if (shouldMakeTransparent)
                    ApplyBloomTransparencyToFile(destPath);

                return destPath;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// Try to strip the metadata from the image using GraphicsMagick.
        /// </summary>
        /// <returns>true if successful, false if an error occurs or GraphicsMagick can't be found</returns>
        private static bool TryStripMetadataWithGraphicsMagick(
            PalasoImage imageInfo,
            string sourcePath,
            string destinationPath
        )
        {
            var graphicsMagickPath = GetGraphicsMagickPath();
            if (RobustFile.Exists(graphicsMagickPath))
            {
                // http://www.graphicsmagick.org/GraphicsMagick.html#details-profile states:
                // Use +profile profile_name to remove the respective profile.
                // For example, +profile '!icm,*' strips all profiles except for the ICM profile.
                var profiles = "!icm,*"; // strip all metadata except color profile
                if (
                    imageInfo.Metadata?.ExceptionCaughtWhileLoading?.StackTrace != null
                    && imageInfo.Metadata.ExceptionCaughtWhileLoading.StackTrace.Contains(
                        "ReadAPP13Segment"
                    )
                )
                {
                    profiles = "iptc"; // We know taglib-sharp doesn't handle IPTC profiles very well.
                }
                var options = new GraphicsMagickOptions
                {
                    Size = new Size(0, 0),
                    MakeOpaque = false,
                    JpegQuality = 0,
                    ProfilesToStrip = profiles,
                };
                var result = RunGraphicsMagick(sourcePath, destinationPath, options);
                var resultExitCode = result.ExitCode;
                if (resultExitCode != 0)
                {
                    Logger.WriteEvent(
                        $"Failed to strip image metadata from {sourcePath}. ExitCode = {resultExitCode}. StandardError = {result.StandardError}"
                    );
                }
                return resultExitCode == 0;
            }

            Logger.WriteEvent(
                $"Failed to strip image metadata from {sourcePath}. Could not find GraphicsMagick. graphicsMagickPath = {graphicsMagickPath}."
            );
            return false;
        }

        public static void StripMetadataFromImageFile(PalasoImage imageInfo)
        {
            using (
                var tempFile = TempFile.WithExtension(
                    Path.GetExtension(imageInfo.GetCurrentFilePath())
                )
            )
            {
                if (
                    !TryStripMetadataWithGraphicsMagick(
                        imageInfo,
                        imageInfo.GetCurrentFilePath(),
                        tempFile.Path
                    )
                )
                {
                    imageInfo.Image.Save(
                        tempFile.Path,
                        AppearsToBeJpeg(imageInfo) ? ImageFormat.Jpeg : ImageFormat.Png
                    );
                }
                RobustFile.Copy(tempFile.Path, imageInfo.GetCurrentFilePath(), true);
            }
        }

        /// <summary>
        /// Return the largest image size that either matches the original width and height or
        /// is bounded by our predetermined maximums based on Ultra HD and paper sizes at 300dpi.
        /// </summary>
        internal static Size GetDesiredImageSize(int width, int height)
        {
            return GetDesiredImageSize(width, height, MaxBreadth, MaxLength);
        }

        /// <summary>
        /// Determine the largest image size that either matches the original width and height or
        /// fits within the given maximums.  The aspect ratio of the original image is preserved
        /// as closely as whole pixels allow: the non-binding dimension is rounded, not truncated.
        /// (Truncating made GraphicsMagick's fit-inside-the-box -scale treat the truncated dimension
        /// as the tighter constraint and shave a pixel off the other one, BL-16829.)
        /// </summary>
        /// <param name="width">original width (unknown orientation)</param>
        /// <param name="height">original height (unknown orientation)</param>
        /// <param name="maxShortSide">smaller maximum dimension (portrait orientation width)</param>
        /// <param name="maxLongSide">larger maximum dimension (portrait orientation height)</param>
        /// <returns>maximum size of image that fits within given maximums while keeping the aspect ratio</returns>
        internal static Size GetDesiredImageSize(
            int width,
            int height,
            int maxShortSide,
            int maxLongSide
        )
        {
            var aspect = (double)height / (double)width;
            if (height > width)
            {
                // We're going to determine the size based on fitting it on a portrait-oriented page
                var portraitAspect = (double)maxLongSide / (double)maxShortSide;
                if (height > maxLongSide || width > maxShortSide)
                {
                    if (aspect <= portraitAspect)
                        // closer to square than a standard page, the size is limited by the smaller dimension, the width of a portrait page
                        return new Size(
                            maxShortSide,
                            (int)Math.Round(aspect * (double)maxShortSide)
                        );
                    else
                        // Tall, skinny picture's size is limited by the larger dimension, the height of a portrait page
                        return new Size((int)Math.Round((double)maxLongSide / aspect), maxLongSide);
                }
            }
            else if (width > height)
            {
                // We're going to determine the size based on fitting it on a landscape-oriented page
                var landscapeAspect = (double)maxShortSide / (double)maxLongSide;
                if (height > maxShortSide || width > maxLongSide)
                {
                    if (aspect > landscapeAspect)
                        // Closer to square than the page, the size is limited by the smaller dimension of the page, which is the height in landscape
                        return new Size(
                            (int)Math.Round((double)maxShortSide / aspect),
                            maxShortSide
                        );
                    else
                        // Low, wide picture, the size is limited by the larger page dimension, which is the width in landscape.
                        return new Size(maxLongSide, (int)Math.Round(aspect * (double)maxLongSide));
                }
            }
            else
            {
                // square picture
                if (width > maxShortSide)
                    return new Size(maxShortSide, maxShortSide);
            }
            return new Size(width, height);
        }

        private static string GetFileNameToUseForSavingImage(
            string bookFolderPath,
            PalasoImage imageInfo,
            bool isJpeg
        )
        {
            var extension = isJpeg ? ".jpg" : ".png";
            // Some images, like from a scanner or camera, won't have a name yet.  Some will need a number
            // in order to differentiate from what is already there. We don't try and be smart somehow and
            // know when to just replace the existing one with the same name... some other process will have
            // to remove unused images.
            string basename;
            if (
                String.IsNullOrEmpty(imageInfo.FileName)
                || imageInfo.FileName.StartsWith("tmp", StringComparison.Ordinal)
            )
            {
                basename = "image";
            }
            else
            {
                // Even pictures that aren't obviously unnamed or temporary may have the same name.
                // See https://silbloom.myjetbrains.com/youtrack/issue/BL-2627 ("Weird Image Problem").
                basename = Path.GetFileNameWithoutExtension(imageInfo.FileName);
            }
            return GetUnusedFilename(bookFolderPath, basename, extension);
        }

        /// <summary>
        /// Get an unused filename in the given folder based on the basename and extension. "extension" must
        /// start with a period. As well as being unused, the name will be truncated enough to minimize
        /// the danger of exceeding the maximum path length for Windows.  Multiple consecutive spaces will
        /// be collapsed to a single space, and leading and trailing spaces will be removed.
        /// </summary>
        internal static string GetUnusedFilename(
            string bookFolderPath,
            string basenameIn,
            string extension,
            string defaultName = "image"
        )
        {
            if (extension == null)
                extension = "";
            var basename = MiscUtils.TruncateFileBasename(basenameIn, extension, defaultName);
            // basename may already end in one or more digits. Try to strip off digits, parse and increment.
            try
            {
                int i;
                var newBasename = ParseFilename(basename, out i);
                while (
                    RobustFile.Exists(ConstructFilename(bookFolderPath, newBasename, i, extension))
                )
                {
                    ++i;
                }
                return newBasename + GetCounterString(i) + extension;
            }
            catch (System.OverflowException)
            {
                // Image filenames can look like "FB_IMG_1629606288606.jpg", with a huge number at the end.
                // For these files, try appending a hyphen and a number.
                // See https://issues.bloomlibrary.org/youtrack/issue/BL-10307.
                var newBasename = basename + "-";
                int i = 1;
                while (
                    RobustFile.Exists(ConstructFilename(bookFolderPath, newBasename, i, extension))
                )
                {
                    ++i;
                }
                return newBasename + GetCounterString(i) + extension;
            }
        }

        /// <summary>
        /// True when GetUnusedFilename(folder, basenameIn, extension, defaultName) returns
        /// candidate for some folder, that is, when candidate is a name that it gives a file
        /// named after basenameIn.
        /// </summary>
        internal static bool CouldBeUnusedFilenameFor(
            string candidate,
            string basenameIn,
            string extension,
            string defaultName = "image"
        )
        {
            if (extension == null)
                extension = "";
            if (!candidate.EndsWith(extension, StringComparison.OrdinalIgnoreCase))
                return false;
            var candidateBasename = candidate.Substring(0, candidate.Length - extension.Length);
            var basename = MiscUtils.TruncateFileBasename(basenameIn, extension, defaultName);
            string newBasename;
            int first;
            try
            {
                newBasename = ParseFilename(basename, out first);
            }
            catch (System.OverflowException)
            {
                newBasename = basename + "-";
                first = 1;
            }
            if (!candidateBasename.StartsWith(newBasename, StringComparison.OrdinalIgnoreCase))
                return false;
            var counter = candidateBasename.Substring(newBasename.Length);
            if (counter.Length == 0)
                return first == 0;
            return counter[0] != '0'
                && counter.All(c => c >= '0' && c <= '9')
                && int.TryParse(
                    counter,
                    NumberStyles.None,
                    CultureInfo.InvariantCulture,
                    out var number
                )
                && number >= first;
        }

        private static string ConstructFilename(
            string folderPath,
            string basename,
            int currentNum,
            string extension
        )
        {
            return Path.Combine(folderPath, basename + GetCounterString(currentNum) + extension);
        }

        private static string GetCounterString(int currentCounter)
        {
            return currentCounter == 0
                ? string.Empty
                : currentCounter.ToString(CultureInfo.InvariantCulture);
        }

        private static string ParseFilename(string basename, out int versionNumber)
        {
            const string digits = "0123456789";
            var length = basename.Length;
            var i = length;
            while (i > 0 && digits.Contains(basename[i - 1]))
            {
                --i;
            }
            // i will be the index of the first digit
            if (i == length)
            {
                // In this case, there are no digits to be had
                versionNumber = 0;
                return basename;
            }
            if (i == 0)
            {
                // In this case, the whole filename is digits
                versionNumber = int.Parse(basename);
                return string.Empty;
            }
            // We have some combination of letters with digits at the end.
            var newBasename = basename.Substring(0, i);
            versionNumber = int.Parse(basename.Substring(i, length - i));
            return newBasename;
        }

        private static void LogMemoryUsage()
        {
            using (var proc = Process.GetCurrentProcess())
            {
                const int bytesPerMegabyte = 1048576;
                Logger.WriteEvent(
                    "Paged Memory: " + proc.PagedMemorySize64 / bytesPerMegabyte + " MB"
                );
                Logger.WriteEvent(
                    "Peak Paged Memory: " + proc.PeakPagedMemorySize64 / bytesPerMegabyte + " MB"
                );
                Logger.WriteEvent(
                    "Peak Virtual Memory: "
                        + proc.PeakVirtualMemorySize64 / bytesPerMegabyte
                        + " MB"
                );
                Logger.WriteEvent(
                    "GC Total Memory: " + GC.GetTotalMemory(false) / bytesPerMegabyte + " MB"
                );
            }
        }

        /// <summary>
        /// Check whether any images are too big and need to be reduced in size.
        /// </summary>
        public static bool NeedToShrinkImages(string folderPath)
        {
            var startTime = DateTime.Now;
            try
            {
                var filePaths = Directory.GetFiles(folderPath, "*.*");
                var pngFiles = filePaths
                    .Where(path =>
                        path.ToLowerInvariant().EndsWith(".png", StringComparison.Ordinal)
                    )
                    .ToArray();
                var jpgFiles = filePaths
                    .Where(path =>
                        path.ToLowerInvariant().EndsWith(".jpg", StringComparison.Ordinal)
                        || path.ToLowerInvariant().EndsWith(".jpeg", StringComparison.Ordinal)
                    )
                    .ToArray();
                foreach (string path in pngFiles)
                {
                    if (IsPlaceholderImageFilename(path))
                        continue;
                    // Very large PNG files can cause "out of memory" errors here, while making thumbnails,
                    // and when creating ePUBs or BloomPub books.  So, we check for sizes bigger than our
                    // maximum and return true if any are found.
                    try
                    {
                        var tagFile = RobustFileIO.CreateTaglibFile(path);
                        if (
                            tagFile.Properties != null
                            && tagFile.Properties.Description.Contains("PNG")
                        )
                        {
                            if (
                                IsImageSizeTooBig(
                                    tagFile.Properties.PhotoWidth,
                                    tagFile.Properties.PhotoHeight
                                )
                            )
                                return true;
                        }
                    }
                    catch (Exception ex)
                    {
                        Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(ex);
                        continue; // if something goes wrong, well, we'll just hope this image isn't too big.
                    }
                }

                foreach (string path in jpgFiles)
                {
                    // Very large JPG files can cause "out of memory" errors while making thumbnails and
                    // when creating ePUBs or BloomPub books.  So, we check for sizes bigger than our
                    // maximum and return true if any are found.
                    try
                    {
                        var tagFile = RobustFileIO.CreateTaglibFile(path);
                        if (
                            tagFile.Properties != null
                            && tagFile.Properties.Description.Contains("JFIF")
                        )
                        {
                            if (
                                IsImageSizeTooBig(
                                    tagFile.Properties.PhotoWidth,
                                    tagFile.Properties.PhotoHeight
                                )
                            )
                                return true;
                        }
                    }
                    catch (Exception ex)
                    {
                        Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(ex);
                        continue; // if something goes wrong, well, we'll just hope this image isn't too big.
                    }
                }

                return false;
            }
            finally
            {
                var endTime = DateTime.Now;
                Debug.WriteLine(
                    $"DEBUG: ImageUtils.NeedToShrinkImages({folderPath}) took {endTime - startTime}"
                );
            }
        }

        private static bool IsImageSizeTooBig(int width, int height)
        {
            if (height > width) // portrait orientation
            {
                return (height > MaxLength || width > MaxBreadth);
            }
            else if (width > height) // landscape orientation
            {
                return (height > MaxBreadth || width > MaxLength);
            }
            else // square picture
            {
                return (width > MaxBreadth);
            }
        }

        /// <summary>
        /// Shrink any images in the folder that are bigger than our maximum reasonable size (3840x2800)
        /// to fit within that size.
        /// Also remove transparency on desired images (which there usually won't be any).
        /// </summary>
        /// <remarks>
        /// Up through Bloom 3.0, we would make white areas transparent when importing images, in order to make them
        /// look good against the colored background of a book cover.  This caused problems with some PDF viewers, so
        /// in Bloom 3.1, we switched to only making them transparent at runtime.  This method allows us to undo that
        /// transparency-making.
        /// This method also allows to shrink enormous PNG and JPEG files to our desired maximum size (but not
        /// converting PNG files to JPEG as can sometimes happen when initially setting the image files from the
        /// Image Chooser dialog).  Some books have acquired large images that cause frequent "out of memory"
        /// errors, some of which are hidden from the user.
        /// Transparency is removed only from images the caller wants to be fixed. (BL-8819)
        /// None of the current callers will want transparency to be removed. (BL-8846)
        /// </remarks>
        public static void FixSizeAndTransparencyOfImagesInFolder(
            string folderPath,
            IEnumerable<string> namesOfFilesToFixTransparency,
            IProgress progress
        )
        {
            // On Windows, "*.png" and "*.jp?g" would work to collect the desired image files using the
            // Directory.GetFiles method.  These fail on Linux for two reasons: case sensitivity and the ?
            // wildcard character represents a single character on Linux instead of an optional character.
            // So we collect a larger set of file paths and extract the ones we want to the separate lists
            // in a system independent way.
            var filePaths = Directory.GetFiles(folderPath, "*.*");
            var pngFiles = filePaths
                .Where(path => path.ToLowerInvariant().EndsWith(".png", StringComparison.Ordinal))
                .ToArray();
            var jpgFiles = filePaths
                .Where(path =>
                    path.ToLowerInvariant().EndsWith(".jpg", StringComparison.Ordinal)
                    || path.ToLowerInvariant().EndsWith(".jpeg", StringComparison.Ordinal)
                )
                .ToArray();
            int completed = 0;
            int totalFileCount = pngFiles.Length + jpgFiles.Length;
            foreach (string path in pngFiles)
            {
                progress.ProgressIndicator.PercentCompleted = (int)(
                    100.0 * (float)completed / (float)totalFileCount
                );
                if (IsPlaceholderImageFilename(path))
                {
                    ++completed;
                    continue;
                }
                // Very large PNG files can cause "out of memory" errors here, while making thumbnails,
                // and when creating ePUBs or BloomPub books.  So, we check for sizes bigger than our
                // maximum and reduce the image here if needed.
                var tagFile = TryCreateTaglibFileForImage(path);
                if (tagFile == null)
                {
                    ++completed;
                    continue;
                }
                if (tagFile.Properties != null && tagFile.Properties.Description.Contains("PNG"))
                {
                    var size = GetDesiredImageSize(
                        tagFile.Properties.PhotoWidth,
                        tagFile.Properties.PhotoHeight
                    );
                    if (
                        size.Width != tagFile.Properties.PhotoWidth
                        || size.Height != tagFile.Properties.PhotoHeight
                    )
                    {
                        var makeOpaque = namesOfFilesToFixTransparency.Contains(
                            Path.GetFileName(path)
                        );
                        if (
                            ResizeImageFileWithOptionalTransparency(
                                path,
                                size,
                                makeOpaque,
                                false,
                                tagFile,
                                progress
                            )
                        )
                        {
                            ++completed;
                            continue;
                        }
                    }
                }
                // Remove transparency only from images the caller wants to be fixed.
                // (This is largely for the benefit of not changing branding images.  See BL-8819.)
                if (!namesOfFilesToFixTransparency.Contains(Path.GetFileName(path)))
                {
                    ++completed;
                    continue;
                }
                using (var pi = PalasoImage.FromFileRobustly(path))
                {
                    // If the image isn't jpeg (which it shouldn't be), and we can't be sure it's already
                    // opaque, change the image to be opaque.  As explained above, some PDF viewers don't
                    // handle transparent images very well.
                    // But the PDF should not be displaying the thumbnail or placeholder images, so leave
                    // them alone.  See https://issues.bloomlibrary.org/youtrack/issue/BL-8700.
                    if (
                        !AppearsToBeJpeg(pi)
                        && !IsIndexedAndOpaque(pi.Image)
                        && Path.GetFileName(path).ToLowerInvariant() != "thumbnail.png"
                        && !IsPlaceholderImageFilename(path)
                    )
                    {
                        RemoveTransparency(pi, path, progress);
                    }
                }
                completed++;
            }
            foreach (string path in jpgFiles)
            {
                progress.ProgressIndicator.PercentCompleted = (int)(
                    100.0 * (float)completed / (float)totalFileCount
                );
                // Very large JPG files can cause "out of memory" errors while making thumbnails and
                // when creating ePUBs or BloomPub books.  So, we check for sizes bigger than our
                // maximum and reduce the image here if needed.
                var tagFile = TryCreateTaglibFileForImage(path);
                if (tagFile == null)
                {
                    ++completed;
                    continue;
                }
                if (tagFile.Properties != null && tagFile.Properties.Description.Contains("JFIF"))
                {
                    var size = GetDesiredImageSize(
                        tagFile.Properties.PhotoWidth,
                        tagFile.Properties.PhotoHeight
                    );
                    if (
                        size.Width != tagFile.Properties.PhotoWidth
                        || size.Height != tagFile.Properties.PhotoHeight
                    )
                    {
                        ResizeImageFileWithOptionalTransparency(
                            path,
                            size,
                            false,
                            false,
                            tagFile,
                            progress
                        );
                    }
                }
                ++completed;
            }
        }

        /// <summary>
        /// Read a book image's metadata, or return null if the file cannot be read as the kind of
        /// image its extension claims it is.
        /// </summary>
        /// <remarks>
        /// Book folders really do contain mislabeled image files: see the comment on
        /// RobustFileIO.MetadataFromFile, which works around JPEG files that have been given .png
        /// extensions.  TagLib throws on those, and on any file that is not an image at all.
        /// NeedToShrinkImages already shrugs such a file off and carries on; before BL-16647 the
        /// fix-up did not, so one bad file could throw out of the middle of
        /// FixSizeAndTransparencyOfImagesInFolder, leaving the rest of the folder's oversized
        /// images unshrunk and aborting whatever asked for the fix-up (the book-open migration, or
        /// BookProcessor.ProcessBook).  Skipping just the unreadable file is what the caller wants:
        /// we cannot resize an image we cannot read, and it is not worth failing the whole book over.
        /// </remarks>
        private static TagLib.File TryCreateTaglibFileForImage(string path)
        {
            try
            {
                return RobustFileIO.CreateTaglibFile(path);
            }
            catch (Exception e)
            {
                Logger.WriteEvent(
                    $"ImageUtils could not read {path} as an image, so it was left alone: {e.Message}"
                );
                return null;
            }
        }

        /// <summary>
        /// Use GraphicsMagick to replace a PNG (or JPEG) file with one of the given size optionally
        /// having an opaque or transparent background.
        /// </summary>
        /// <returns>true if successful, false if GraphicsMagick doesn't exist or didn't work</returns>
        internal static bool ResizeImageFileWithOptionalTransparency(
            string path,
            Size size,
            bool makeOpaque,
            bool forUseOnColoredBackground,
            TagLib.File oldMetaData,
            IProgress progress = null
        )
        {
            if (progress != null)
            {
                var msgFmt = L10NSharp.LocalizationManager.GetString(
                    "ImageUtils.PreparingImage",
                    "Preparing image: {0}",
                    "{0} is a placeholder for the image file name"
                );
                var msg = string.Format(msgFmt, Path.GetFileName(path));
                progress.WriteStatus(msg);
            }
            var exeGraphicsMagick = GetGraphicsMagickPath();
            if (!RobustFile.Exists(exeGraphicsMagick))
                return false;
            var tempCopy = TempFileUtils.GetTempFilepathWithExtension(Path.GetExtension(path));

            bool makeTransparent = false;
            if (forUseOnColoredBackground)
            {
                try
                {
                    using (var originalImage = PalasoImage.FromFileRobustly(path))
                    {
                        makeTransparent = ShouldMakeBackgroundTransparent(originalImage);
                    }
                }
                catch (Exception e)
                {
                    string messageString =
                        $"Error loading image from {path} for ShouldMakeBackgroundTransparent check. Will not make transparent. "
                        + e.Message;
                    Logger.WriteEvent(messageString);
                    Console.WriteLine(messageString);
                }
            }
            try
            {
                var options = new GraphicsMagickOptions
                {
                    Size = size,
                    MakeOpaque = makeOpaque,
                    JpegQuality = 0,
                    ProfilesToStrip = null,
                };
                var result = RunGraphicsMagick(path, tempCopy, options);
                if (result.ExitCode == 0)
                {
                    RobustFile.Copy(tempCopy, path, true);
                    if (makeTransparent)
                        ApplyBloomTransparencyToFile(path);
                    // Copy metadata from older file to the new one.  GraphicsMagick does a poor job on metadata.
                    // We just rewrote the file, so something may still have it open. (BL-17093)
                    RobustFileIO.RetryOnceIfFileInUse(
                        path,
                        () =>
                        {
                            using (var newMeta = RobustFileIO.CreateTaglibFile(path))
                            {
                                CopyTags(oldMetaData, newMeta);
                                RobustFileIO.SaveTaglibFile(newMeta);
                            }
                        }
                    );
                    if (progress != null)
                        Application.DoEvents(); // allow progress report to work
                    return true;
                }
                else
                {
                    LogGraphicsMagickFailure(result);
                }
            }
            catch (Exception e)
            {
                Console.WriteLine(e);
            }
            finally
            {
                // Ignore any errors deleting temp files.  If we leak, we leak...
                try
                {
                    RobustFile.Delete(tempCopy); // don't need this any longer
                }
                catch (Exception e)
                {
                    // log and ignore
                    Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(e);
                }
            }
            return false;
        }

        /// <summary>
        /// Copy the metadata from one image file to another using TagLib.File objects to represent the two files.
        /// Note that PNG files uses both PNG tags and XMP tags and JPEG files use XMP tags.  (JPEG files may also
        /// use other types of tags, but in practice the XMP tags carry all the intellectual property information
        /// we care about.)
        /// </summary>
        private static void CopyTags(TagLib.File originalTags, TagLib.File newTags)
        {
            if ((originalTags.TagTypes & TagTypes.Png) == TagTypes.Png)
            {
                if (
                    originalTags.GetTag(TagTypes.Png) is PngTag tag
                    && newTags.GetTag(TagTypes.Png, true) is PngTag newTag
                )
                {
                    foreach (KeyValuePair<string, string> kvp in tag)
                        newTag.SetKeyword(kvp.Key, kvp.Value);
                }
            }
            if ((originalTags.TagTypes & TagTypes.XMP) == TagTypes.XMP)
            {
                if (
                    originalTags.GetTag(TagTypes.XMP) is XmpTag tag
                    && newTags.GetTag(TagTypes.XMP, true) is XmpTag newTag
                )
                {
                    // Don't bother copying camera/scanner related information.
                    // We just want the creator/copyright/description type information.
                    foreach (var node in tag.NodeTree.Children)
                    {
                        if (
                            node.Namespace == "http://purl.org/dc/elements/1.1/"
                            || node.Namespace == "http://creativecommons.org/ns#"
                            || node.Namespace
                                == "http://www.metadataworkinggroup.com/schemas/collections/"
                            || (
                                node.Namespace == "http://ns.adobe.com/exif/1.0/"
                                && node.Name == "UserComment"
                            )
                        )
                        {
                            newTag.NodeTree.AddChild(node);
                        }
                    }

                    // For some reason, you have to call `Save()` on the tag to actually commit changes.
                    // In this code path we don't save the tag here; the caller does that.
                }
            }
        }

        /// <summary>
        /// Produce a smaller copy of <paramref name="image"/> based on max/min dimension constraints.
        /// We want to either make the largest dimension <paramref name="idealSize"/>
        /// or the smallest dimension <paramref name="minDim"/>, whichever shrinks it the least.
        /// (In other words, no dimension of the resulting image may be less than minDim,
        /// and subject to that constraint, no dimension should be larger than idealSize.)
        /// Aspect ratio is preserved (to pixel accuracy).
        /// Never upscales. Returns null if no shrinking is needed.
        /// </summary>
        /// <remarks>
        /// Caller owns the returned Bitmap and must dispose it.
        /// This method is subtly different from DrawResizedImage. In that method,
        /// both dimensions of the Size are maximums: the resulting image will fit
        /// in a rectangle that size. Here, we're trying to make an image smaller
        /// than the original, while being careful not to make either dimension
        /// so small that further scaling (typically to a thumbnail of unpredictable
        /// size in real pixels) will have reasonable quality. For very short or
        /// wide images, the returned image may have one dimension larger than idealSize.
        /// This method is not designed to be used to make images that must fit inside
        /// a particular rectangle.
        /// </remarks>
        public static Bitmap TryShrinkImageToApproxSize(Image image, int idealSize, int minDim)
        {
            if (image == null)
                return null;
            if (idealSize <= 0 || minDim <= 0)
                return null;

            var maxOriginal = Math.Max(image.Width, image.Height);
            var minOriginal = Math.Min(image.Width, image.Height);

            var scaleForMax = (double)idealSize / maxOriginal;
            var scaleForMin = (double)minDim / minOriginal;
            var scale = Math.Max(scaleForMax, scaleForMin);
            if (scale > 1.0)
                scale = 1.0;

            if (scale >= 1.0)
                return null;

            var newWidth = Math.Max(1, (int)Math.Round(image.Width * scale));
            var newHeight = Math.Max(1, (int)Math.Round(image.Height * scale));

            return CreateScaledBitmap(image, newWidth, newHeight, 0, 0);
        }

        private static void RemoveTransparency(
            PalasoImage original,
            string path,
            IProgress progress
        )
        {
            progress.WriteStatus("RemovingTransparency from image: " + Path.GetFileName(path));
            using (var b = new Bitmap(original.Image.Width, original.Image.Height))
            {
                DrawImageWithWhiteBackground(original.Image, b);
                original.Image = b;
                PalasoImage.SaveImageRobustly(original, path); // BL-4148: this method preserves existing metadata
            }
        }

        /// <summary>
        /// Check whether this image has an indexed format, and if so, whether all of its colors are totally opaque.
        /// (If so, we won't need to create a copy of the image without any transparency.
        /// </summary>
        /// <remarks>
        /// It's too hard/expensive to check all the pixels in a non-indexed image to see if they're all opaque.
        /// </remarks>
        public static bool IsIndexedAndOpaque(Image image)
        {
            if ((image.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed)
            {
                foreach (var color in image.Palette.Entries)
                {
                    if (color.A != 255)
                        return false; // 255 == opaque, other values varying amount of transparency
                }
                return true;
            }
            // Too hard / expensive to determine transparency/opacity
            return false;
        }

        /// <summary>
        /// Check whether the image has any transparency.
        /// If it becomes too difficult or expensive to determine, we punt and return false.
        /// </summary>
        /// <param name="samplePixels">
        /// True (the default) to answer from a sample: fast, but it can miss a small transparent
        /// patch. False to read every pixel, for a caller that cannot afford a wrong "opaque".
        /// </param>
        /// <remarks>
        /// An indexed image is judged exactly either way, from its palette. For a non-indexed
        /// bitmap the two modes differ in what a "false" is worth:
        /// <para>
        /// Sampling reads the top-left corner block and then up to a hundred more pixels on the
        /// jittered grid <see cref="HasAnyTransparentSampledPixel"/> walks, so a "true" is certain
        /// but a "false" means only "none of the pixels we looked at was transparent" — a picture
        /// transparent in some small patch between the sampled points is reported opaque.
        /// </para>
        /// <para>
        /// The exhaustive mode reads every pixel's alpha byte, so a "false" is definite. It costs
        /// about 10ms on an image at Bloom's maximum size, which is nothing beside the
        /// GraphicsMagick call its callers are deciding whether to make.
        /// </para>
        /// So a caller that does something irreversible on a "false" — the AI image editor deletes
        /// the original once it is told a picture is opaque — should pass samplePixels: false.
        /// </remarks>
        public static bool HasTransparency(Image image, bool samplePixels = true)
        {
            // An indexed image keeps its transparency in its palette, not in an alpha channel, and
            // it has to be asked about FIRST. Every indexed pixel format (Format8bppIndexed and
            // friends, which is how GDI+ loads a PNG-8 or a GIF) leaves the Alpha and PAlpha flags
            // clear, so the "no alpha channel" shortcut below would answer "opaque" for all of them
            // and this palette check would never run at all. That was harmless while the answer
            // only chose a display format, but the AI image editor now deletes the original when
            // told a picture is opaque, so a palette-transparent picture would have been flattened
            // for good (BL-16645).
            if ((image.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed)
            {
                foreach (var color in image.Palette.Entries)
                {
                    if (color.A != 255)
                        return true; // 255 == opaque, other values varying amount of transparency
                }
                return false;
            }
            // If there is no alpha channel, there cannot be any transparency.
            if (
                (image.PixelFormat & PixelFormat.Alpha) != PixelFormat.Alpha
                && (image.PixelFormat & PixelFormat.PAlpha) != PixelFormat.PAlpha
            )
                return false;

            if (image is Bitmap bitmapImage)
            {
                if (samplePixels)
                {
                    // Yes, this is as expensive as it looks. But we take advantage of the fact that almost all
                    // transparent images which someone would use in Bloom would be transparent in the corner.
                    // Leave a little fudge for a non-transparent border.
                    int maxPixelsFromCorner = 15;
                    for (int y = 0; y < bitmapImage.Height && y < maxPixelsFromCorner; ++y)
                    for (int x = 0; x < bitmapImage.Width && x < maxPixelsFromCorner; ++x)
                        if (bitmapImage.GetPixel(x, y).A != 255)
                            return true;

                    // The corner said nothing, but a picture can be transparent only in its interior —
                    // a subject knocked out of an otherwise opaque canvas, for instance. So spend the
                    // hundred-odd pixels this helper samples across the whole image before calling it
                    // opaque. Its jitter seed is hardcoded, which matters here: a caller that deletes
                    // the original on a "no" must get the same answer for the same picture every time,
                    // and an answer that varied between runs would be harder to trust, and to
                    // reproduce, than one that is merely a sample.
                    if (HasAnyTransparentSampledPixel(bitmapImage))
                        return true;
                }
                else
                {
                    // The caller has asked for a definite answer rather than a sample, so look at
                    // every pixel's alpha byte. Reading them through LockBits, a row at a time,
                    // makes that cheap enough not to matter: measured at 10ms for a fully opaque
                    // image at MaxLength x MaxBreadth, which is both the largest we keep and the
                    // worst case, since an opaque image never lets the scan stop early. Set that
                    // against the hundreds of milliseconds of the GraphicsMagick call the callers
                    // are deciding whether to make. (Per-pixel GetPixel would be orders of
                    // magnitude slower, because each call locks and unlocks its own one-pixel
                    // region.)
                    // Locking as Format32bppArgb has GDI+ give us one known layout whatever the
                    // bitmap's own format is: four bytes per pixel, alpha last. Note that asking
                    // for a format the bitmap isn't already in makes GDI+ build a whole converted
                    // copy in unmanaged memory (~43MB at MaxLength x MaxBreadth), so the row buffer
                    // below keeps the *managed* cost to one row, not the total cost. That copy is
                    // transient and GetDominantColors above already does the same thing.
                    var data = bitmapImage.LockBits(
                        new Rectangle(0, 0, bitmapImage.Width, bitmapImage.Height),
                        ImageLockMode.ReadOnly,
                        PixelFormat.Format32bppArgb
                    );
                    try
                    {
                        var bytesPerRow = data.Width * 4;
                        var row = new byte[bytesPerRow];
                        for (int y = 0; y < data.Height; ++y)
                        {
                            // Row y begins at Scan0 + y * Stride. Stride is negative for a
                            // bottom-up bitmap and that arithmetic is still correct when it is;
                            // taking only bytesPerRow also skips any end-of-row padding.
                            Marshal.Copy(data.Scan0 + y * data.Stride, row, 0, bytesPerRow);
                            for (int alpha = 3; alpha < bytesPerRow; alpha += 4)
                            {
                                if (row[alpha] != 255)
                                    return true;
                            }
                        }
                    }
                    finally
                    {
                        bitmapImage.UnlockBits(data);
                    }
                    return false;
                }
            }

            // Too hard / expensive to determine transparency/opacity
            return false;
        }

        /// <summary>
        /// If GraphicsMagick exists, use it to resize the image, optionally making it opaque in the process.
        /// If GraphicsMagick cannot be found, use the C# .Net code for the desired operation.
        /// </summary>
        /// <remarks>
        /// The reason for using GraphicsMagick is that some images are just too big to handle without getting
        /// an "out of memory" error.
        /// </remarks>
        /// <returns>Returns null if the resize wouldn't make the file smaller,
        /// else the new image.</returns>
        private static Image TryResizeImageWithGraphicsMagick(
            PalasoImage imageInfo,
            Size size,
            bool makeOpaque = false
        )
        {
            var sourcePath = imageInfo.GetCurrentFilePath();
            var indexedPNG =
                (imageInfo.Image.RawFormat.Guid == ImageFormat.Png.Guid)
                && (imageInfo.Image.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed;
            // pixel information is not preserved loading from clipboard, so check the file itself.
            if (!indexedPNG && !string.IsNullOrEmpty(sourcePath))
                indexedPNG = IsIndexedColorPngFile(sourcePath);
            if (indexedPNG && !makeOpaque)
            {
                // Don't try to resize indexed PNGs unless we're making them opaque, or unless the shrinkage
                // looks like it will be worthwhile. (BL-16424)
                // GraphicsMagick will convert indexed PNGs to non-indexed PNGs, which can make the file bigger.
                // We compare the raw image sizes based on dimensions and pixel size.  These estimates are very
                // approximate, and may overestimate the size of the indexed PNGs (which may have 1, 2, 4, or 8
                // bits per pixel), but it should be good enough to avoid most unnecessary conversions.
                var currentArea =
                    (long)imageInfo.Image.Size.Height * (long)imageInfo.Image.Size.Width; // 1 byte per pixel for indexed PNGs
                var newArea = (long)size.Height * (long)size.Width * 4; // 4 bytes per pixel for non-indexed PNGs (assume alpha channel)
                if (currentArea <= newArea)
                    return null; // don't bother trying to shrink the image: it probably isn't worth the effort.
            }
            var graphicsMagickPath = GetGraphicsMagickPath();
            if (RobustFile.Exists(graphicsMagickPath))
            {
                var isJpegImage = AppearsToBeJpeg(imageInfo);
                // Track whether we created sourcePath ourselves so we know it's safe to delete.
                // Pre-existing book images (including those in export staging folders under GetTempPath)
                // must never be deleted here.
                var weCreatedSourceFile = false;
                if (String.IsNullOrEmpty(sourcePath) || !RobustFile.Exists(sourcePath))
                {
                    sourcePath = CreateSourceFileForImage(imageInfo, isJpegImage);
                    weCreatedSourceFile = true;
                }
                var destPath = TempFileUtils.GetTempFilepathWithExtension(
                    isJpegImage ? ".jpg" : ".png"
                );
                try
                {
                    var options = new GraphicsMagickOptions
                    {
                        Size = size,
                        MakeOpaque = makeOpaque,
                        JpegQuality = 0,
                        ProfilesToStrip = null,
                    };
                    var result = RunGraphicsMagick(sourcePath, destPath, options);
                    if (result.ExitCode == 0)
                    {
                        if (new FileInfo(destPath).Length > new FileInfo(sourcePath).Length)
                        {
                            // The new file is actually larger (BL-11441) so bail out
                            Debug.WriteLine(
                                $"New file for {Path.GetFileName(sourcePath)} at {size} is larger than original at {imageInfo.Image.Size}."
                            );
                            return null;
                        }
                        imageInfo.SetCurrentFilePath(destPath);
                        return RobustImageIO.GetImageFromFile(destPath);
                    }
                    else
                    {
                        LogGraphicsMagickFailure(result);
                    }
                }
                catch (Exception e)
                {
                    Console.WriteLine(e);
                }
                finally
                {
                    // Ignore any errors deleting temp files.  If we leak, we leak...
                    try
                    {
                        // Only delete sourcePath if WE created it via CreateSourceFileForImage.
                        // Pre-existing book images must not be deleted even if they live under
                        // GetTempPath() (export staging folders live there too).
                        if (weCreatedSourceFile && sourcePath != imageInfo.GetCurrentFilePath())
                            RobustFile.Delete(sourcePath);
                    }
                    catch (Exception e)
                    {
                        // log and ignore
                        Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(e);
                    }
                }
            }
            // GraphicsMagick is not working (or doesn't exist).  Try the old way with System.Drawing operations.
            var bm = new Bitmap(size.Width, size.Height);
            var rect = new Rectangle(Point.Empty, size);
            using (var g = Graphics.FromImage(bm))
            {
                if (makeOpaque)
                    g.Clear(Color.White);
                g.DrawImage(imageInfo.Image, rect);
            }
            return bm;
        }

        static string _createdTempImageFile;

        private static string CreateSourceFileForImage(PalasoImage imageInfo, bool isJpegImage)
        {
            // This must be from a paste instead of the ImageChooser dialog.
            var sourcePath = Path.GetTempFileName();
            RobustFile.Delete(sourcePath);
            if (isJpegImage)
            {
                sourcePath += ".jpg";
                imageInfo.Image.Save(sourcePath, ImageFormat.Jpeg);
            }
            else
            {
                sourcePath += ".png";
                imageInfo.Image.Save(sourcePath, ImageFormat.Png);
            }
            imageInfo.SetCurrentFilePath(sourcePath);
            if (_createdTempImageFile != null)
            {
                if (RobustFile.Exists(_createdTempImageFile))
                    RobustFile.Delete(_createdTempImageFile);
            }
            _createdTempImageFile = sourcePath;
            return sourcePath;
        }

        private static void LogGraphicsMagickFailure(ExecutionResult result)
        {
            var standardOutput = result.StandardOutput;
            var standardError = result.StandardError;
            var msgBldr = new StringBuilder();
            msgBldr.AppendLine("GraphicsMagick failed to convert an image file.");
            msgBldr.AppendFormat("{0} {1}", result.ExePath, result.Arguments);
            msgBldr.AppendLine();
            msgBldr.AppendFormat("GraphicsMagick exit code = {0}", result.ExitCode);
            msgBldr.AppendLine();
            msgBldr.AppendLine("stderr =");
            msgBldr.AppendLine(standardError);
            msgBldr.AppendLine("stdout =");
            msgBldr.AppendLine(standardOutput);
            Logger.WriteEvent(msgBldr.ToString());
            Console.Write(msgBldr.ToString());
        }

        private struct GraphicsMagickOptions
        {
            internal Size Size; // if (0,0), don't resize
            internal bool MakeOpaque;
            internal int JpegQuality; // 0 means use input jpeg's quality
            internal string ProfilesToStrip; // null means don't strip any profiles
            internal Rectangle cropRectangle;

            // Applied before any crop, so the crop rectangle is in the coordinates of the
            // mirrored and rotated image. Default (all zero/false) leaves the pixels alone.
            internal PictureTransform Transform;
        }

        public static bool TryGetImageSize(string path, out Size size)
        {
            size = new Size(0, 0);
            var calculatedSize = new Size(0, 0);

            var result = WithSafeFilePath(
                path,
                safePath =>
                {
                    try
                    {
                        var arguments = "identify -format %P \"" + safePath + "\"";
                        var result = CommandLineRunner.Run(
                            GetGraphicsMagickPath(),
                            arguments,
                            "",
                            600,
                            new NullProgress()
                        );
                        if (result.ExitCode == 0)
                        {
                            var parts = result.StandardOutput.Split('x');
                            if (parts.Length == 2)
                            {
                                calculatedSize.Width = int.Parse(parts[0]);
                                calculatedSize.Height = int.Parse(parts[1]);
                                return true;
                            }
                        }

                        return false;
                    }
                    catch (Exception e)
                    {
                        Console.WriteLine(e);
                        return false;
                    }
                }
            );

            if (result)
                size = calculatedSize;

            return result;
        }

        public static ExecutionResult CropImage(
            string sourcePath,
            string destPath,
            Rectangle cropRectangle
        )
        {
            var options = new GraphicsMagickOptions
            {
                Size = new Size(0, 0), // preserve current size (no scaling)
                MakeOpaque = false,
                JpegQuality = 0, // same as input
                ProfilesToStrip = null,
                cropRectangle = cropRectangle,
            };
            var result = RunGraphicsMagick(sourcePath, destPath, options);
            if (result.ExitCode != 0)
            {
                LogGraphicsMagickFailure(result);
                return result;
            }
            CopyCoreMetadata(sourcePath, destPath);
            return result;
        }

        /// <summary>
        /// Mirror and rotate the image as <paramref name="transform"/> says, then crop the result
        /// to <paramref name="cropRectangle"/> (in the coordinates of the mirrored and rotated
        /// image; Rectangle.Empty means no crop). The output needs no transform to look as the
        /// original did with the transform applied.
        /// </summary>
        public static ExecutionResult TransformAndCropImage(
            string sourcePath,
            string destPath,
            PictureTransform transform,
            Rectangle cropRectangle
        )
        {
            var options = new GraphicsMagickOptions
            {
                Size = new Size(0, 0), // preserve current size (no scaling)
                MakeOpaque = false,
                JpegQuality = 0, // same as input
                ProfilesToStrip = null,
                cropRectangle = cropRectangle,
                Transform = transform,
            };
            var result = RunGraphicsMagick(sourcePath, destPath, options);
            if (result.ExitCode != 0)
            {
                LogGraphicsMagickFailure(result);
                return result;
            }
            CopyCoreMetadata(sourcePath, destPath);
            return result;
        }

        private static ExecutionResult RunGraphicsMagick(
            string sourcePath,
            string destPath,
            GraphicsMagickOptions options
        )
        {
            return WithSafeFilePath(
                sourcePath,
                safeSourcePath =>
                {
                    return WithSafeFilePath(
                        destPath,
                        safeDestPath =>
                        {
                            var argsBldr = new StringBuilder();
                            argsBldr.AppendFormat("convert \"{0}\"", safeSourcePath);
                            if (options.MakeOpaque)
                                argsBldr.Append(" -background white -extent 0x0 +matte");
                            // GraphicsMagick applies these in the order given, which is the order
                            // CSS applies `rotate(...) scale(...)`: mirror first, then rotate.
                            if (options.Transform.FlipX)
                                argsBldr.Append(" -flop");
                            if (options.Transform.FlipY)
                                argsBldr.Append(" -flip");
                            if (options.Transform.QuarterRotations != 0)
                                argsBldr.AppendFormat(
                                    " -rotate {0}",
                                    options.Transform.QuarterRotations * 90
                                );
                            // Rotation can leave a page offset that -crop would measure from.
                            if (!options.Transform.IsIdentity)
                                argsBldr.Append(" +repage");
                            if (options.cropRectangle != Rectangle.Empty)
                            {
                                argsBldr.AppendFormat(
                                    " -crop {0}x{1}+{2}+{3}",
                                    options.cropRectangle.Width,
                                    options.cropRectangle.Height,
                                    options.cropRectangle.X,
                                    options.cropRectangle.Y
                                );
                                // The crop leaves its offset in the page geometry, which PNG then
                                // stores. Output that must need no transform must carry no offset
                                // either. Untransformed crops keep their existing output.
                                if (!options.Transform.IsIdentity)
                                    argsBldr.Append(" +repage");
                            }

                            // http://www.graphicsmagick.org/GraphicsMagick.html#details-profile states:
                            // Use +profile profile_name to remove the respective profile.
                            // For example, +profile '!icm,*' strips all profiles except for the ICM profile.
                            if (!String.IsNullOrEmpty(options.ProfilesToStrip))
                                argsBldr.AppendFormat(" +profile \"{0}\"", options.ProfilesToStrip);

                            // GraphicsMagick quality numbers: http://www.graphicsmagick.org/GraphicsMagick.html#details-quality
                            // For PNG files, "quality" really means "compression".  75 is the default value used in GraphicsMagick
                            // for .png files, and tests out as having a good balance between speed and resulting file size.
                            // See https://issues.bloomlibrary.org/youtrack/issue/BL-11441 for an extensive discussion of this.
                            if (
                                destPath.EndsWith(
                                    ".png",
                                    StringComparison.InvariantCultureIgnoreCase
                                )
                            )
                                argsBldr.Append(" -quality 75"); // no lossage in output, use adaptive filter in changing image dimensions
                            else if (
                                destPath.EndsWith(
                                    ".jpg",
                                    StringComparison.InvariantCultureIgnoreCase
                                )
                            )
                            {
                                if (
                                    options.JpegQuality == 0
                                    && sourcePath.EndsWith(".jpg", StringComparison.Ordinal)
                                )
                                    argsBldr.Append(" -define jpeg:preserve-settings"); // preserve input quality and sampling factor
                                else if (options.JpegQuality > 0)
                                    argsBldr.AppendFormat(" -quality {0}", options.JpegQuality);
                                else
                                    argsBldr.Append(" -quality 90"); // high quality (but not extreme) if we don't know any better
                            }
                            argsBldr.Append(" -density 96"); // GraphicsMagick defaults to 72 dpi, which is rather low
                            if (options.Size.Height > 0 && options.Size.Width > 0)
                                // -resize would do a better job than -scale, but it can be much (~10x) slower on large images.
                                // The trailing "!" makes GraphicsMagick produce exactly this size. Without it the
                                // geometry is a box to fit inside while preserving the aspect ratio, and because our
                                // size is already aspect-preserving to the nearest pixel, that "fit" could only lose
                                // a pixel (3840x2156 came out 3839x2156, BL-16829). The distortion forced by "!" is
                                // under half a pixel.
                                argsBldr.AppendFormat(
                                    " -scale {0}x{1}!",
                                    options.Size.Width,
                                    options.Size.Height
                                );
                            argsBldr.AppendFormat(" \"{0}\"", safeDestPath);
                            var arguments = argsBldr.ToString();

                            var result = CommandLineRunner.Run(
                                GetGraphicsMagickPath(),
                                arguments,
                                "",
                                600,
                                new NullProgress()
                            );

                            if (result.ExitCode == 0 && destPath != safeDestPath)
                                RobustFile.Copy(safeDestPath, destPath, true);
                            return result;
                        },
                        makeCopyIfNeeded: false
                    );
                }
            );
        }

        private static void ApplyBloomTransparencyToFile(string imagePath)
        {
            if (!imagePath.EndsWith(".png", StringComparison.InvariantCultureIgnoreCase))
                return;

            using (var imageInfo = PalasoImage.FromFileRobustly(imagePath))
            using (
                var transparentImage = RuntimeImageProcessor.MakePngBackgroundTransparent(imageInfo)
            )
            using (var tempFile = TempFile.WithExtension(".png"))
            {
                RobustImageIO.SaveImage(transparentImage, tempFile.Path, ImageFormat.Png);
                RobustFile.Copy(tempFile.Path, imagePath, true);
            }
        }

        /// <summary>
        /// Check whether the give file path contains any non-ASCII characters.  We don't know what
        /// the user's default codepage is, and when we spawn a process to run an external program,
        /// the filename characters may not be representable in that codepage.  We have to assume
        /// that ASCII is a subset of every codepage.  (Too much would break if that weren't true!)
        /// </summary>
        private static bool IsAsciiFilepath(string path)
        {
            for (int i = 0; i < path.Length; ++i)
            {
                if (path[i] < 0x20 || path[i] > 0x7E)
                    return false;
            }
            return true;
        }

        private static string GetGraphicsMagickPath()
        {
            if (Platform.IsLinux)
            {
                return "/usr/bin/gm";
            }
            else
            {
                var codeBaseDir = BloomFileLocator.GetCodeBaseFolder();
                return Path.Combine(codeBaseDir, "gm", "gm.exe");
            }
        }

        private static void DrawImageWithWhiteBackground(Image source, Bitmap target)
        {
            // Color.White is not a constant value, so it can't be used as a default method parameter value.
            DrawImageWithOpaqueBackground(source, target, Color.White);
        }

        public static void DrawImageWithOpaqueBackground(Image source, Bitmap target, Color color)
        {
            Rectangle rect = new Rectangle(Point.Empty, source.Size);
            using (Graphics g = Graphics.FromImage(target))
            {
                g.Clear(color);
                g.DrawImageUnscaledAndClipped(source, rect);
            }
        }

        /// <summary>
        /// When images are copied from LibreOffice, images that were jpegs there are converted to bitmaps for the clipboard.
        /// So when we just saved them as bitmaps (pngs), we dramatically inflated the size of user's image files (and
        /// this then led to memory problems).
        /// So the idea here is to detect whether we would be better off saving the image as a jpeg, and to save the
        /// jpeg file at the indicated path if so.
        /// Note that even at 100%, we're still going to lose some quality. So this method is only going to return true
        /// with the file existing at the given path if the file size would be at least 50% smaller as a jpeg.
        /// WARNING: a previously existing file at the given path may cause this method to fail with a GraphicsMagick
        /// failure.  If the process works, but the decision is to not use jpeg, any file at the given path will be
        /// deleted.
        /// </summary>
        public static bool TryChangeFormatToJpegIfHelpful(PalasoImage image, string jpegFilePath)
        {
            try
            {
                var graphicsMagickPath = GetGraphicsMagickPath();
                if (RobustFile.Exists(graphicsMagickPath))
                {
                    var path = image.GetCurrentFilePath();
                    if (path == null || !RobustFile.Exists(path))
                        path = CreateSourceFileForImage(image, false); // already know it's not jpeg
                    var options = new GraphicsMagickOptions
                    {
                        Size = new Size(0, 0), // preserve current size (no scaling)
                        MakeOpaque = false,
                        JpegQuality = 92, // High quality (but not extreme)
                        ProfilesToStrip = null,
                    };

                    var result = RunGraphicsMagick(path, jpegFilePath, options);
                    if (result.ExitCode == 0)
                    {
                        var pngInfo = new FileInfo(path);
                        var jpegInfo = new FileInfo(jpegFilePath);
                        // this is just our heuristic.
                        const double fractionOfTheOriginalThatWouldWarrantChangingToJpeg = .5;
                        if (
                            jpegInfo.Length
                            < (
                                pngInfo.Length
                                * (1.0 - fractionOfTheOriginalThatWouldWarrantChangingToJpeg)
                            )
                        )
                        {
                            return true;
                        }
                        RobustFile.Delete(jpegFilePath); // don't need it after all.
                    }
                    else
                    {
                        LogGraphicsMagickFailure(result);
                    }
                }
                return false;
            }
            catch (Exception e)
            {
                // Don't bother reporting this to the user, but log it in case it might be relevant for a real bug.
                Logger.WriteError(
                    $"ImageUtils.TryChangeFormatToJpegIfHelpful({image.GetCurrentFilePath() ?? _createdTempImageFile}) caught an exception.",
                    e
                );
                return false;
            }
        }

        /// <summary>
        /// Save the image (of any format) to a jpeg file with 100 quality
        /// Note that this is still going to introduce some errors if the input is a bitmap.
        /// </summary>
        /// <remarks>Will throw if the destination is locked and the user tells us to give up. </remarks>
        public static void SaveAsTopQualityJpeg(Image image, string destinationPath)
        {
            var jpgEncoder = ImageCodecInfo
                .GetImageDecoders()
                .First(codec => codec.FormatID == ImageFormat.Jpeg.Guid);
            var encoder = Encoder.Quality;

            //nb: there are cases (notably http://jira.palaso.org/issues/browse/WS-34711, after cropping a jpeg) where we get out of memory if we are not operating on a copy

            if (!Directory.Exists(Path.GetDirectoryName(destinationPath)))
            {
                // Most likely the book is newly created and being renamed. We'll try again later in the right folder.
                return;
            }
            // Use a temporary file pathname in the destination folder.  This is needed to ensure proper permissions are granted
            // to the resulting file later after FileUtils.ReplaceFileWithUserInteractionIfNeeded is called.  That method may call
            // RobustFile.Replace which replaces both the file content and the file metadata (permissions).  The result of that if we use
            // the user's temp directory is described in http://issues.bloomlibrary.org/youtrack/issue/BL-3954.
            using (var temp = TempFile.InFolderOf(destinationPath))
            using (var safetyImage = new Bitmap(image))
            {
                using (var parameters = new EncoderParameters(1))
                {
                    //0 = max compression, 100 = least
                    parameters.Param[0] = new EncoderParameter(encoder, 100L);
                    SIL.IO.RobustImageIO.SaveImage(safetyImage, temp.Path, jpgEncoder, parameters);
                }
                FileUtils.ReplaceFileWithUserInteractionIfNeeded(temp.Path, destinationPath, null);
            }
        }

        /// <summary>
        /// 'input' is usually '#' + 6 hex digits, but could also rarely be a color word, like 'black'.
        /// </summary>
        public static bool TryCssColorFromString(string input, out Color result)
        {
            result = Color.White; // some default in case of error.
            if (input.Length < 3) // I don't think there are any 2-letter color words.
                return false; // arbitrary failure
            try
            {
                result = ColorTranslator.FromHtml(input);
            }
            catch (Exception e)
            {
                Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(e);
                return false;
            }
            return true;
        }

        public static Image ResizeImageIfNecessary(
            Size maxSize,
            Image image,
            bool shouldAddDashedBorder
        )
        {
            return DrawResizedImage(maxSize, image, false, shouldAddDashedBorder);
        }

        public static Image CenterImageIfNecessary(
            Size size,
            Image image,
            bool shouldAddDashedBorder
        )
        {
            return DrawResizedImage(size, image, true, shouldAddDashedBorder);
        }

        /// <summary>
        /// Return a possibly resized and possibly centered image.  If no change is needed,
        /// a new copy of the image is returned. Also possibly add a dashed border (for templates).
        /// </summary>
        /// <remarks>
        /// Always returning a new image simplifies keeping track of when to dispose the original
        /// image.
        /// Note that this method never returns a larger image than the original: only one the
        /// same size or smaller.
        /// This routine is mainly for making thumbnails like those used in the Collection tab,
        /// that need to fit into a shape that is a known size in real pixels; accordingly,
        /// the ideal output image is as large as it can be while fitting in that space
        /// (exactly, in at least one dimension). We also have TryShrinkImageToApproxSize,
        /// which is also useful for making thumbnails, but in that case ones that will
        /// typically be shrunk using object-fit:cover and/or used with an unpredictable
        /// DPI and exact size. Since in that situation we expect the browser to do some
        /// more shrinking, the more important constraint is not to make the minimum
        /// dimension too small.
        /// </remarks>
        private static Image DrawResizedImage(
            Size maxSize,
            Image image,
            bool centerImage,
            bool shouldAddDashedBorder
        )
        {
            // adapted from https://www.c-sharpcorner.com/article/resize-image-in-c-sharp/
            var desiredHeight = maxSize.Height;
            var desiredWidth = maxSize.Width;
            if (image.Width == desiredWidth && image.Height == desiredHeight)
            {
                if (shouldAddDashedBorder)
                    return AddDashedBorderToOtherwiseUnchangedImage(image);
                return new Bitmap(image); // exact match already
            }
            int newHeight;
            int newWidth;
            if (image.Height <= desiredHeight && image.Width <= desiredWidth)
            {
                if (!centerImage)
                {
                    if (shouldAddDashedBorder)
                        return AddDashedBorderToOtherwiseUnchangedImage(image);
                    return new Bitmap(image);
                }
                newHeight = image.Height; // not really new...
                newWidth = image.Width;
            }
            else
            {
                // Try resizing to desired width first
                newHeight = image.Height * desiredWidth / image.Width;
                newWidth = desiredWidth;
                if (newHeight > desiredHeight)
                {
                    // Resize to desired height instead
                    newWidth = image.Width * desiredHeight / image.Height;
                    newHeight = desiredHeight;
                }
            }
            // The following x and y are only non-zero when centering an image and then one or the other will be (non-zero).
            var canvasWidth = centerImage ? desiredWidth : newWidth;
            var canvasHeight = centerImage ? desiredHeight : newHeight;
            var x = (canvasWidth - newWidth) / 2;
            var y = (canvasHeight - newHeight) / 2;
            return CreateScaledBitmap(
                image,
                newWidth,
                newHeight,
                x,
                y,
                canvasWidth,
                canvasHeight,
                shouldAddDashedBorder
            );
        }

        private static Pen GetDashedBlackPen()
        {
            return new Pen(Brushes.Black, 2) { DashStyle = DashStyle.Dash };
        }

        /// <summary>
        /// Create a bitmap with the specified dimensions and draw the source image scaled to fit.
        /// Uses fast scaling settings suitable for thumbnails and intermediate images.
        /// </summary>
        /// <param name="sourceImage">The image to draw</param>
        /// <param name="drawWidth">Width of the source image in the target bitmap</param>
        /// <param name="drawHeight">Height of the source image in the target bitmap</param>
        /// <param name="drawX">X offset where the image should be drawn (for centering)</param>
        /// <param name="drawY">Y offset where the image should be drawn (for centering)</param>
        /// <param name="canvasWidth">Width of the bitmap to create (defaults to drawWidth if 0)</param>
        /// <param name="canvasHeight">Height of the bitmap to create (defaults to drawHeight if 0)</param>
        /// <param name="shouldAddDashedBorder">If true, adds a dashed black border around the drawn image</param>
        /// <returns>A new Bitmap containing the scaled image</returns>
        private static Bitmap CreateScaledBitmap(
            Image sourceImage,
            int drawWidth,
            int drawHeight,
            int drawX = 0,
            int drawY = 0,
            int canvasWidth = 0,
            int canvasHeight = 0,
            bool shouldAddDashedBorder = false
        )
        {
            if (canvasWidth == 0)
                canvasWidth = drawWidth;
            if (canvasHeight == 0)
                canvasHeight = drawHeight;

            var bitmap = new Bitmap(canvasWidth, canvasHeight);
            using (var g = Graphics.FromImage(bitmap))
            {
                ConfigureGraphicsForFastScaling(g);
                g.DrawImage(sourceImage, drawX, drawY, drawWidth, drawHeight);
                if (shouldAddDashedBorder)
                {
                    var pen = GetDashedBlackPen();
                    g.DrawRectangle(pen, new Rectangle(drawX, drawY, drawWidth, drawHeight));
                }
            }
            return bitmap;
        }

        private static Image AddDashedBorderToOtherwiseUnchangedImage(Image source)
        {
            using (var graphic = Graphics.FromImage(source))
            {
                var pen = GetDashedBlackPen();
                graphic.DrawRectangle(pen, new Rectangle(0, 0, source.Width, source.Height));
            }

            return source;
        }

        /// <summary>
        /// Store the current file paths for PalasoImage objects.
        /// </summary>
        static Dictionary<string, string> _currentFilePaths = new Dictionary<string, string>();

        /// <summary>
        /// Extend PalasoImage to store a "current file path" for the image.
        /// </summary>
        public static void SetCurrentFilePath(this PalasoImage image, string filePath)
        {
            var key = image.GetFileKey();
            if (filePath == null)
                _currentFilePaths.Remove(key);
            else
                _currentFilePaths[key] = filePath;
        }

        /// <summary>
        /// Extend PalasoImage to retrieve a "current file path" for the image.
        /// </summary>
        public static string GetCurrentFilePath(this PalasoImage image)
        {
            var key = image.GetFileKey();
            if (_currentFilePaths.TryGetValue(key, out string filePath))
                return filePath;
            return image.OriginalFilePath;
        }

        /// <summary>
        /// Get the key for storing the current file path for a PalasoImage object.
        /// </summary>
        private static string GetFileKey(this PalasoImage image)
        {
            return image.OriginalFilePath == null
                ? image.GetHashCode().ToString()
                : image.OriginalFilePath;
        }

        /// <summary>
        /// Save the Image data to path as a PNG image, or delete the file if image is null.
        /// </summary>
        public static void SaveOrDeletePngImageToPath(System.Drawing.Image image, string imagePath)
        {
            var originalReadOnly = FileAttributes.Normal;
            try
            {
                // Almost all of the reports for BL-3227 that have been generated are for an UnauthorizedAccessException
                // in the FileStream constructor (which is different than the original error reported in BL-3227).  This
                // can happen if the file has become read-only for some reason.  Changing the FileAttribute is easy.  The
                // more complicated permission settings are probably too difficult to fix, and fixing them even likelier
                // to not be allowed.
                if (RobustFile.Exists(imagePath))
                {
                    var originalFileAttributes = RobustFile.GetAttributes(imagePath);
                    originalReadOnly = originalFileAttributes & FileAttributes.ReadOnly;
                    if (originalReadOnly == FileAttributes.ReadOnly)
                        RobustFile.SetAttributes(imagePath, FileAttributes.Normal);
                }
                if (image != null)
                {
                    using (Stream fs = RobustIO.GetFileStream(imagePath, FileMode.Create))
                    {
                        SIL.IO.RobustImageIO.SaveImage(image, fs, ImageFormat.Png);
                    }
                    if (originalReadOnly == FileAttributes.ReadOnly)
                    {
                        // This may be useful to know even if only reported with other issues happening elsewhere.
                        Logger.WriteEvent(
                            $"Updating {imagePath} required turning off the ReadOnly attribute (BL-3227)."
                        );
                    }
                }
                else
                {
                    if (RobustFile.Exists(imagePath))
                        RobustFile.Delete(imagePath);
                }
            }
            catch (Exception error)
            {
                // BL-3227 Occasionally get The process cannot access the file '...\license.png' because it is being used by another process.
                // That's worth a toast, since the user might like a hint why the license image isn't up to date.  Note that these reports
                // don't always involve license.png.  They may involve branding.png, placeHolder.png, or thumbnail.png (or possibly other PNG
                // files).
                // BL-9533: these errors keep happening, but we can't help users who respond to a toast and send in an error report.
                // Logging it will allow us to possibly correlate an error here with another problem that does get reported.
                var details = MiscUtils.GetExtendedFileCopyErrorInformation(
                    imagePath,
                    out var likelyCause
                );
                var message = $"Could not update PNG image (BL-3227) at {imagePath}";
                if (likelyCause != null)
                    message += " " + likelyCause;
                NonFatalProblem.Report(
                    ModalIf.None,
                    PassiveIf.All,
                    message,
                    details,
                    exception: error,
                    showSendReport: false,
                    showRequestDetails: true
                );
            }
        }

        public static void SaveImageMetadataIfNeeded(
            Metadata metadata,
            string folderPath,
            string filename
        )
        {
            using (
                var imageBeingModified = ImageUpdater.GetImageInfoSafelyFromFilePath(
                    folderPath,
                    filename
                )
            )
            {
                imageBeingModified.Metadata = metadata;
                imageBeingModified.Metadata.StoreAsExemplar(Metadata.FileCategory.Image);
                RobustFileIO.RetryOnceIfFileInUse(
                    Path.Combine(folderPath, filename),
                    () =>
                    {
                        try
                        {
                            imageBeingModified.SaveUpdatedMetadataIfItMakesSense();
                        }
                        catch (Exception e) when (e.Source == "TagLibSharp")
                        {
                            // The metadata is corrupt in a way that prevents writing it back to the file.
                            // Try to remove the old, corrupt metadata from the file and write the new metadata.
                            ImageUtils.StripMetadataFromImageFile(imageBeingModified);
                            imageBeingModified.SaveUpdatedMetadataIfItMakesSense();
                        }
                    }
                );
            }
        }

        public static void SaveImageMetadata(PalasoImage imageInfo, string imagePath)
        {
            RobustFileIO.RetryOnceIfFileInUse(
                imagePath,
                () =>
                {
                    try
                    {
                        // It would seem more natural to use a metadata-saving method on imageInfo,
                        // but the imageInfo has the source file's path locked into it, and the API
                        // gives us no way to change it, so such a save would go to the wrong file.
                        imageInfo.Metadata.Write(imagePath);
                    }
                    catch (Exception ex) when (ex.Source == "TagLibSharp")
                    {
                        // We must have bad metadata in the original file.
                        // The metadata is corrupt in a way that prevents writing it back to the file.
                        // Try to remove the old, corrupt metadata from the file and write the new metadata.
                        imageInfo.SetCurrentFilePath(imagePath);
                        ImageUtils.StripMetadataFromImageFile(imageInfo);
                        imageInfo.Metadata.Write(imagePath);
                    }
                }
            );
        }

        /// <summary>
        /// Executes an action with a file path that is guaranteed to be ASCII-only, creating a temporary
        /// copy if needed. This ensures GraphicsMagick and other external processes can handle the path.
        /// </summary>
        /// <param name="originalPath">The original file path that might contain non-ASCII characters</param>
        /// <param name="action">The action to execute with the safe path</param>
        /// <typeparam name="T">The return type of the action</typeparam>
        /// <returns>The result of the action</returns>
        private static T WithSafeFilePath<T>(
            string originalPath,
            Func<string, T> action,
            bool makeCopyIfNeeded = true
        )
        {
            var safePath = originalPath;

            try
            {
                if (!IsAsciiFilepath(originalPath))
                {
                    safePath = TempFileUtils.GetTempFilepathWithExtension(
                        Path.GetExtension(originalPath)
                    );
                    if (makeCopyIfNeeded)
                        RobustFile.Copy(originalPath, safePath);
                }

                return action(safePath);
            }
            finally
            {
                if (originalPath != safePath)
                {
                    try
                    {
                        RobustFile.Delete(safePath);
                    }
                    catch (Exception e)
                    {
                        MiscUtils.SuppressUnusedExceptionVarWarning(e);
                    }
                }
            }
        }

        /// <summary>
        /// Permanently remove the cropped areas from all image files, saving any cropped images to the given folder.
        /// Source and destination folders CAN be the same (in which case the original images can be overwritten, if
        /// there is any cropping to do). When folders are the same, original image files that are no longer referenced
        /// will be deleted.
        /// </summary>
        public static void ReallyCropImages(
            SafeXmlDocument bookDom,
            string imageSourceFolder,
            string imageDestFolder,
            bool alsoTrimMetadataForUncroppedImages = false,
            bool preserveCropStyleForUpload = false
        )
        {
            var images = bookDom.SafeSelectElements("//img").ToList();
            var bloomDataDivEntriesByDataBook = bookDom
                .SafeSelectElements("//div[@id='bloomDataDiv']/*[@data-book]")
                .GroupBy(x => x.GetAttribute("data-book"))
                .ToDictionary(group => group.Key, group => group.First());
            // src values that occur in uncropped images. Note, it is NOT the case that an img whose src
            // is in this set never cropped; it just means that at least one occurrence of it is not
            // cropped, which makes the image name unavailable to use for a cropped image.
            var uncroppedSrcNames = new HashSet<string>();
            // key is a combination of src, style, and canvas element style height and width that determines
            // the name of an image file that should be used for this combination, which is the value.
            var cropped = new Dictionary<string, string>();
            // If an image file is used more than once, we may need to crop it differently in
            // different places.  We certainly don't want to crop it once and crop the result again
            // for an additional use.  So we need to know if an image file is used more than once.
            var srcUsageCount = new Dictionary<string, int>();
            // Track which original files were replaced with new cropped versions (for cleanup)
            var replacedOriginals = new HashSet<string>();

            foreach (var img in images)
            {
                var src = img.GetAttribute("src");
                // We don't want to crop placeHolder.png, just not display it.  (BL-15201)
                if (string.IsNullOrWhiteSpace(src) || IsPlaceholderImageFilename(src))
                    continue;
                var style = img.GetAttribute("style");
                // A mirrored or rotated picture gets a new file just as a cropped one does.
                if (!SignifiesCropping(style) && GetPictureTransform(style).IsIdentity)
                {
                    uncroppedSrcNames.Add(src);
                }
                if (srcUsageCount.ContainsKey(src))
                    srcUsageCount[src]++;
                else
                    srcUsageCount[src] = 1;
            }

            foreach (var img in images)
            {
                var src = img.GetAttribute("src");
                if (string.IsNullOrWhiteSpace(src) || IsPlaceholderImageFilename(src))
                    continue; // we still don't want to crop placeHolder.png (BL-15229)
                var style = img.GetAttribute("style");
                var imgContainer = img.ParentNode as SafeXmlElement;
                var canvasElement = imgContainer?.ParentNode as SafeXmlElement;
                var canvasElementStyle = canvasElement?.GetAttribute("style");
                var isTransformed = !GetPictureTransform(style).IsIdentity;
                if (!isTransformed && (!SignifiesCropping(style) || canvasElementStyle == null))
                {
                    if (alsoTrimMetadataForUncroppedImages)
                        TrimTheMetadata(
                            imageSourceFolder,
                            imageDestFolder,
                            cropped,
                            img,
                            src,
                            style,
                            bloomDataDivEntriesByDataBook
                        );
                }
                else
                {
                    CropTheImageAndMetadata(
                        imageSourceFolder,
                        imageDestFolder,
                        uncroppedSrcNames,
                        cropped,
                        srcUsageCount,
                        replacedOriginals,
                        preserveCropStyleForUpload,
                        img,
                        src,
                        style,
                        // A mirrored or rotated picture outside a canvas element has no crop,
                        // but its pixels still need mirroring and rotating.
                        canvasElementStyle ?? "",
                        bloomDataDivEntriesByDataBook
                    );
                }
            }
            DeleteOrphanedImageFiles(imageSourceFolder, imageDestFolder, images, replacedOriginals);
        }

        private static void TrimTheMetadata(
            string imageSourceFolder,
            string imageDestFolder,
            Dictionary<string, string> cropped,
            SafeXmlElement img,
            string src,
            string style,
            Dictionary<string, SafeXmlElement> bloomDataDivEntriesByDataBook
        )
        {
            var key = $"{src}|{style}|0|0";
            if (cropped.TryGetValue(key, out string fileName))
            {
                // This is a duplicate. We can use the same metadata-cropped image file.
                SetImageSrcAndSyncDataDiv(img, fileName, bloomDataDivEntriesByDataBook);
                return;
            }
            TrimMetadataInImage(img, imageSourceFolder, imageDestFolder);
            cropped[key] = src;
        }

        private static void CropTheImageAndMetadata(
            string imageSourceFolder,
            string imageDestFolder,
            HashSet<string> uncroppedSrcNames,
            Dictionary<string, string> cropped,
            Dictionary<string, int> srcUsageCount,
            HashSet<string> replacedOriginals,
            bool preserveCropStyleForUpload,
            SafeXmlElement img,
            string src,
            string style,
            string canvasElementStyle,
            Dictionary<string, SafeXmlElement> bloomDataDivEntriesByDataBook
        )
        {
            var canvasElementWidth = GetNumberFromPx("width", canvasElementStyle);
            var canvasElementHeight = GetNumberFromPx("height", canvasElementStyle);

            var key = $"{src}|{style}|{canvasElementWidth}|{canvasElementHeight}";
            if (cropped.TryGetValue(key, out string fileName))
            {
                // This is a duplicate. We can use the same cropped image file.
                SetImageSrcAndSyncDataDiv(img, fileName, bloomDataDivEntriesByDataBook);
                UpdateCropStyleForAlreadyCroppedImage(
                    img,
                    imageDestFolder,
                    fileName,
                    preserveCropStyleForUpload
                );
                SyncDataDivStyle(img, bloomDataDivEntriesByDataBook);
                return;
            }

            var needNewName = uncroppedSrcNames.Contains(src) || srcUsageCount[src] > 1;

            var croppedFileName = ReallyCropImage(
                img,
                imageSourceFolder,
                imageDestFolder,
                needNewName,
                preserveCropStyleForUpload,
                bloomDataDivEntriesByDataBook,
                out var cropSucceeded
            );

            // Track if we replaced an original file with a new one
            if (needNewName && croppedFileName != src)
            {
                replacedOriginals.Add(src);
            }
            // Don't let a duplicate treat a failed crop as done; that would take the duplicate
            // path, which syncs the data-div as if the file had been cropped.
            if (cropSucceeded)
                cropped[key] = croppedFileName;
        }

        private static void UpdateCropStyleForAlreadyCroppedImage(
            SafeXmlElement img,
            string imageDestFolder,
            string src,
            bool preserveCropStyleForUpload
        )
        {
            if (!preserveCropStyleForUpload)
            {
                // With that src, it's already cropped, so remove the style to avoid
                // applying the cropping again to the already-cropped image.
                img.RemoveAttribute("style");
                return;
            }

            var cropMetadata = TryGetCropMetadata(img);
            if (cropMetadata == null)
            {
                img.RemoveAttribute("style");
                return;
            }

            var decodedSrc = src;
            var croppedPath = UrlPathString.GetFullyDecodedPath(imageDestFolder, ref decodedSrc);
            if (!TryGetImageSize(croppedPath, out var croppedImageSize))
            {
                img.RemoveAttribute("style");
                return;
            }

            UpdateStyleToCoverCanvasElement(img, cropMetadata, croppedImageSize);
        }

        private static void DeleteOrphanedImageFiles(
            string imageSourceFolder,
            string imageDestFolder,
            List<SafeXmlElement> images,
            HashSet<string> replacedOriginals
        )
        {
            // Clean up orphaned original files if source and destination are the same folder
            if (imageSourceFolder.Equals(imageDestFolder, StringComparison.OrdinalIgnoreCase))
            {
                // Collect all currently referenced src values after cropping
                var referencedSrcs = new HashSet<string>();
                foreach (var img in images)
                {
                    var currentSrc = img.GetAttribute("src");
                    if (
                        !string.IsNullOrWhiteSpace(currentSrc)
                        && !IsPlaceholderImageFilename(currentSrc)
                    )
                    {
                        referencedSrcs.Add(currentSrc);
                    }
                }
                // Delete original files that were replaced and are no longer referenced
                foreach (var originalSrc in replacedOriginals)
                {
                    if (!referencedSrcs.Contains(originalSrc))
                    {
                        try
                        {
                            // Decode the src to get the actual file path
                            var decodedSrc = originalSrc;
                            var filePath = UrlPathString.GetFullyDecodedPath(
                                imageSourceFolder,
                                ref decodedSrc
                            );
                            if (RobustFile.Exists(filePath))
                            {
                                RobustFile.Delete(filePath);
                                Logger.WriteEvent(
                                    $"Deleted orphaned original image: {originalSrc}"
                                );
                            }
                        }
                        catch (Exception ex)
                        {
                            // Log but don't fail the operation if we can't delete an orphaned file
                            Logger.WriteEvent(
                                $"Failed to delete orphaned image {originalSrc}: {ex.Message}"
                            );
                        }
                    }
                }
            }
        }

        private static bool SignifiesCropping(string imgStyle)
        {
            if (string.IsNullOrEmpty(imgStyle))
                return false;
            var width = GetNumberFromPx("width", imgStyle);
            return width > 0;
        }

        /// <summary>
        /// Replace all the metadata in the image file at path with just the intellectual-property
        /// fields (copyright, license, creator...) of meta. Existing tags are cleared first because
        /// stray tags can trip up TagLib when we write (BL-16058). The file has usually just been
        /// written, so this waits for it if something else still has it open (BL-17093).
        /// </summary>
        public static void ReplaceMetadataWithIntellectualPropertyOnly(Metadata meta, string path)
        {
            RobustFileIO.RetryOnceIfFileInUse(
                path,
                () =>
                {
                    using (var tagFile = RobustFileIO.CreateTaglibFile(path))
                    {
                        tagFile.RemoveTags(TagTypes.AllTags);
                        RobustFileIO.SaveTaglibFile(tagFile);
                    }
                    meta.WriteIntellectualPropertyOnly(path);
                }
            );
        }

        /// <summary>
        /// Copy the handful of intellectual-property and collection fields Bloom cares about from
        /// one image file onto another, discarding everything else the source carried. Used both
        /// when trimming an image on its way into a publication and to carry an image's credits
        /// across a re-encode that would otherwise lose them — GraphicsMagick does not preserve
        /// them when it rewrites a PNG as a JPEG (BL-16645).
        /// </summary>
        /// <remarks>
        /// Never throws: whatever goes wrong is logged, because losing the credits is bad but
        /// failing the operation that was copying them is worse.
        /// </remarks>
        public static string CopyCoreMetadata(string srcPath, string destPath)
        {
            // Try to reduce the metadata to just what we want for intellectual property and
            // collection information.
            try
            {
                var metadata = RobustFileIO.MetadataFromFile(srcPath);
                if (metadata != null && metadata.ExceptionCaughtWhileLoading == null)
                {
                    try
                    {
                        var newMeta = new Metadata
                        {
                            Creator = metadata.Creator,
                            License = metadata.License,
                            CopyrightNotice = metadata.CopyrightNotice,
                            AttributionUrl = metadata.AttributionUrl,
                            CollectionName = metadata.CollectionName,
                            CollectionUri = metadata.CollectionUri,
                        };
                        // Remove all metadata that came from the source file and then restore the
                        // minimal metadata we care about.
                        ReplaceMetadataWithIntellectualPropertyOnly(newMeta, destPath);
                    }
                    catch (Exception e)
                    {
                        Logger.WriteError(
                            $"Error copying metadata from {srcPath} to {destPath}. ",
                            e
                        );
                    }
                }
            }
            catch (Exception e)
            {
                // This can happen in unit tests that have fake data.
                Debug.WriteLine(
                    $"Exception caught while trying to copy metadata from {srcPath} to {destPath}.",
                    e
                );
            }
            return destPath;
        }

        private static string TrimMetadataInImage(
            SafeXmlElement img,
            string imageSourceFolder,
            string imageDestFolder
        )
        {
            var src = img.GetAttribute("src");
            var srcPath = UrlPathString.GetFullyDecodedPath(imageSourceFolder, ref src);
            if (!RobustFile.Exists(srcPath))
                return null;

            var ext = Path.GetExtension(srcPath).ToLowerInvariant();
            if (ext == ".svg")
            {
                // SVG files don't have metadata to trim.
                return null;
            }
            var trimmedFilePath = Path.ChangeExtension(
                Path.Combine(imageDestFolder, Guid.NewGuid().ToString()),
                ext
            );

            // We need an output file even if it's an identical copy.
            RobustFile.Copy(srcPath, trimmedFilePath, true);

            CopyCoreMetadata(srcPath, trimmedFilePath);
            // Capture this before we unencode, since it wants
            // to be a value we can put in a src attribute (if it doesn't get changed)
            // to lead to the file we may put at an unchanged file name.
            var result = img.GetAttribute("src");
            // We don't need the path here, but this function may correct 'src' (e.g.,
            // removing some url encoding to find the actual file). And since we're not
            // using a new name, we want to exactly overwrite the original image file.
            UrlPathString.GetFullyDecodedPath(imageSourceFolder, ref src);
            var destPath = Path.Combine(imageDestFolder, src);
            RobustFile.Move(trimmedFilePath, destPath, true);
            // If it failed, it should have already logged the reason. I think all we can do
            // is leave the image alone.
            return result;
        }

        private static string ReallyCropImage(
            SafeXmlElement img,
            string imageSourceFolder,
            string imageDestFolder,
            bool useNewName,
            bool preserveCropStyleForUpload,
            Dictionary<string, SafeXmlElement> bloomDataDivEntriesByDataBook,
            out bool cropSucceeded
        )
        {
            var cropMetadata = preserveCropStyleForUpload ? TryGetCropMetadata(img) : null;
            var croppedImagePath = MakeCroppedImage(img, imageSourceFolder, imageDestFolder);
            cropSucceeded = croppedImagePath != null;
            var src = img.GetAttribute("src");
            // a good default if we can't produce a cropped image for any reason.
            // (The tests in MakeCroppedImage are a bit more robust than the ones we do before
            // deciding to call this method.) Capture this before we unencode, since it wants
            // to be a value we can put in a src attribute (if it doesn't get changed)
            // to lead to the file we may put at an unchanged file name.
            var result = src;
            // We don't need the path here, but this function may correct 'src' (e.g.,
            // removing some url encoding to find the actual file). And if we're not
            // using a new name, we want to exactly overwrite the original image file.
            UrlPathString.GetFullyDecodedPath(imageSourceFolder, ref src);
            var finalCroppedImagePath = string.Empty;
            if (croppedImagePath != null)
            {
                if (useNewName)
                {
                    // It's tempting to try to come up with a name based on the original image name,
                    // but it's quite tricky (with arbitrary characters possibly in the name)
                    // to be sure that the value we put in the src will actually lead the browser to
                    // the right file. I decided to just stick with the guid that MakeCroppedImage
                    // produces, which contains no characters that need to be encoded.

                    // All images with this name and crop should use this
                    result = Path.GetFileName(croppedImagePath);
                    // Including the current image
                    SetImageSrcAndSyncDataDiv(img, result, bloomDataDivEntriesByDataBook);
                    finalCroppedImagePath = croppedImagePath;
                }
                else
                {
                    var destPath = Path.Combine(imageDestFolder, src);
                    RobustFile.Move(croppedImagePath, destPath, true);
                    // If it failed, it should have already logged the reason. I think all we can do
                    // is leave the image alone.
                    finalCroppedImagePath = destPath;
                }
            }

            if (
                preserveCropStyleForUpload
                && cropMetadata != null
                && !string.IsNullOrEmpty(finalCroppedImagePath)
                && TryGetImageSize(finalCroppedImagePath, out var croppedImageSize)
            )
            {
                UpdateStyleToCoverCanvasElement(img, cropMetadata, croppedImageSize);
            }
            else if (!cropSucceeded && preserveCropStyleForUpload)
            {
                // The file is unchanged, so the crop style is still right; keeping it is the only
                // way the uploaded book shows this image cropped at all.
            }
            else
            {
                // so nothing can possibly think it needs more cropping
                img.RemoveAttribute("style");
            }

            // If the crop failed, the file is unchanged, so leave the data-div's crop style alone.
            if (cropSucceeded)
                SyncDataDivStyle(img, bloomDataDivEntriesByDataBook);

            return result;
        }

        // It's tempting to just remove the style, or at least the cropping-related
        // parts of it, since we've made the image fit almost exactly. And for publishing
        // (Bloompub, etc) we actually do that, though code elsewhere adds a class that
        // makes it use object-fit:cover instead of object-fit:contain, which is
        // important when trying to cover an entire page without a stray pixel.
        // For upload, where further editing is expected, it is better to keep the
        // structure of the cropped canvas element, but adjust it so there is no
        // actual cropping. This also prevents stray lines of uncovered background,
        // but does not put the book into a special state that might complicate
        // continued editing.
        private static void UpdateStyleToCoverCanvasElement(
            SafeXmlElement img,
            CropMetadata cropMetadata,
            Size croppedImageSize
        )
        {
            if (
                cropMetadata.CanvasElementWidth <= 0
                || cropMetadata.CanvasElementHeight <= 0
                || croppedImageSize.Width <= 0
                || croppedImageSize.Height <= 0
            )
            {
                img.RemoveAttribute("style");
                return;
            }

            var coverScale = Math.Max(
                cropMetadata.CanvasElementWidth / croppedImageSize.Width,
                cropMetadata.CanvasElementHeight / croppedImageSize.Height
            );
            var scaledWidth = croppedImageSize.Width * coverScale;
            var scaledHeight = croppedImageSize.Height * coverScale;

            var left = (cropMetadata.CanvasElementWidth - scaledWidth) / 2;
            var top = (cropMetadata.CanvasElementHeight - scaledHeight) / 2;

            // The image file already has any mirror and rotation applied to its pixels.
            var currentStyle = img.GetAttribute("style");
            if (!GetPictureTransform(currentStyle).IsIdentity)
                currentStyle = RemoveTransformFromStyle(currentStyle);
            // It's particularly important that we keep a width, because that's what
            // our CSS looks for to suppress the old object-fit:contain rule.
            var updatedStyle = ReplaceOrAppendPxStyle(currentStyle, "width", scaledWidth);
            updatedStyle = ReplaceOrAppendPxStyle(updatedStyle, "left", left);
            updatedStyle = ReplaceOrAppendPxStyle(updatedStyle, "top", top);
            img.SetAttribute("style", updatedStyle);
        }

        private static string ReplaceOrAppendPxStyle(
            string style,
            string propertyName,
            double value
        )
        {
            var cleanValue = Math.Abs(value) < 0.0005 ? 0 : value;
            var valueText = $"{cleanValue.ToString("0.###", CultureInfo.InvariantCulture)}px";
            if (string.IsNullOrWhiteSpace(style))
            {
                return $"{propertyName}: {valueText};";
            }

            var styleParts = style
                .Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(x => x.Trim())
                .Where(x => !string.IsNullOrWhiteSpace(x))
                .ToList();

            var outputParts = new List<string>();
            var found = false;
            foreach (var part in styleParts)
            {
                var separatorIndex = part.IndexOf(':');
                if (separatorIndex < 0)
                {
                    outputParts.Add(part);
                    continue;
                }

                var key = part.Substring(0, separatorIndex).Trim();
                var currentValue = part.Substring(separatorIndex + 1).Trim();
                if (key.Equals(propertyName, StringComparison.OrdinalIgnoreCase))
                {
                    outputParts.Add($"{propertyName}: {valueText}");
                    found = true;
                }
                else
                {
                    outputParts.Add($"{key}: {currentValue}");
                }
            }

            if (!found)
                outputParts.Add($"{propertyName}: {valueText}");

            return string.Join("; ", outputParts) + ";";
        }

        private static void SetImageSrcAndSyncDataDiv(
            SafeXmlElement img,
            string src,
            Dictionary<string, SafeXmlElement> bloomDataDivEntriesByDataBook
        )
        {
            img.SetAttribute("src", src);
            var dataBook = img.GetAttribute("data-book");
            if (string.IsNullOrWhiteSpace(dataBook))
                return;

            if (bloomDataDivEntriesByDataBook.TryGetValue(dataBook, out var dataDivElement))
            {
                dataDivElement.SetAttribute("src", src);
                dataDivElement.InnerText = src;
            }
        }

        /// <summary>
        /// After cropping has changed or removed the style of an img, give its bloomDataDiv entry
        /// (if any) the same style. Otherwise, the next time the book is opened, the data-div's old
        /// crop style gets copied back onto the img, where it crops the already-cropped image
        /// again (BL-16907).
        /// An img on a custom layout page is different: its style fits the custom layout, while the
        /// data-div entry describes the standard layout's crop of the original file, in a canvas
        /// element sized for the original file's shape (BL-16357). Neither applies to the cropped
        /// file, so the entry loses them. If the book goes back to the standard layout, BookData
        /// then copies only the src onto the template's plain img, and the picture shows whole;
        /// the editor lays it out afresh, as for a newly chosen picture.
        /// </summary>
        private static void SyncDataDivStyle(
            SafeXmlElement img,
            Dictionary<string, SafeXmlElement> bloomDataDivEntriesByDataBook
        )
        {
            var dataBook = img.GetAttribute("data-book");
            if (string.IsNullOrWhiteSpace(dataBook))
                return;

            if (!bloomDataDivEntriesByDataBook.TryGetValue(dataBook, out var dataDivElement))
                return;
            if (HtmlDom.IsInCustomLayoutPage(img))
            {
                dataDivElement.RemoveAttribute("style");
                foreach (var name in HtmlDom.BackgroundImgTupleNames)
                    dataDivElement.RemoveAttribute(name);
            }
            else if (img.HasAttribute("style"))
                dataDivElement.SetAttribute("style", img.GetAttribute("style"));
            else
                dataDivElement.RemoveAttribute("style");
        }

        /// <summary>
        /// If the specified img is cropped, and we can find and successfully crop the
        /// appropriate image file, make a new file containing the cropped image in imageDestFolder
        /// and return the path to it.
        /// If the img's style has a picture rotation or mirror, the new
        /// file is mirrored and rotated as well, cropped to what the element shows, and it is made even
        /// when the img is not cropped.
        /// If anything prevents doing this successfully, including that there is nothing to do, return null.
        /// </summary>
        /// <param name="img">An img element, which might need cropping if we find it in the right context.</param>
        /// <param name="imageSourceFolder">The folder where image files live; can be combined with the src
        /// of the image to find it. Typically the book folder.</param>
        /// <param name="imageDestFolder">The folder where we want the cropped image placed. May be the same
        /// as imageSourceFolder.</param>
        /// Enhance: possibly this wants to live somewhere like ImageUtils? But so far it only has one other use.
        public static string MakeCroppedImage(
            SafeXmlElement img,
            string imageSourceFolder,
            string imageDestFolder
        )
        {
            var cropMetadata = TryGetCropMetadata(img);
            var transform = GetPictureTransform(img.GetAttribute("style"));
            if (cropMetadata == null && transform.IsIdentity)
                return null;

            var src = img.GetAttribute("src");
            var srcPath = UrlPathString.GetFullyDecodedPath(imageSourceFolder, ref src);
            if (!RobustFile.Exists(srcPath))
                return null;

            if (!ImageUtils.TryGetImageSize(srcPath, out Size size))
            {
                Logger.WriteEvent(
                    "Unable to calculate image size for cropping during publication: " + srcPath
                );
                return null; // can't crop the image if we can't get its size.
            }

            var ext = Path.GetExtension(srcPath).ToLowerInvariant();
            var tempPath = Path.ChangeExtension(
                Path.Combine(imageDestFolder, Guid.NewGuid().ToString()),
                ext
            );
            ExecutionResult result;
            if (transform.IsIdentity)
            {
                var cropRectangle = ComputeCropRectangle(cropMetadata, size);
                result = ImageUtils.CropImage(srcPath, tempPath, cropRectangle);
            }
            else
            {
                var cropRectangle =
                    cropMetadata == null
                        ? Rectangle.Empty
                        : ComputeShownCropRectangle(cropMetadata, size, transform);
                result = ImageUtils.TransformAndCropImage(
                    srcPath,
                    tempPath,
                    transform,
                    cropRectangle
                );
            }
            if (result.ExitCode == 0)
                return tempPath;
            return null;
        }

        /// <summary>
        /// Whether the img is in the structure cropping uses and carries the styles that
        /// express one. Cheap — it reads the DOM only — so it is the right question to ask
        /// before anything that opens the image file.
        /// </summary>
        internal static bool HasCropStyles(SafeXmlElement img)
        {
            return TryGetCropMetadata(img) != null;
        }

        /// <summary>
        /// Whether the img's crop styles actually hide part of the image file, rather than
        /// merely sizing it to its canvas element. Bloom writes width/left/top when it fits a
        /// background image to its canvas as well as when the user crops, so the presence of
        /// those styles says nothing on its own: a fitted image's rectangle covers the whole
        /// file. Callers that want to know whether the reader is seeing less than the file
        /// holds — and to avoid the cost of rendering a "crop" that would copy the image
        /// unchanged — should ask this.
        /// </summary>
        /// <param name="imageSize">the file's real pixel size, from <see cref="TryGetImageSize"/></param>
        internal static bool CropHidesPartOfImage(SafeXmlElement img, Size imageSize)
        {
            if (imageSize.Width <= 0 || imageSize.Height <= 0)
                return false;
            var cropMetadata = TryGetCropMetadata(img);
            if (cropMetadata == null)
                return false;
            var rectangle = ComputeCropRectangle(cropMetadata, imageSize);
            // A rectangle with no area shows nothing at all, so it is not a view of part of
            // the image; it means the canvas element is missing one of the dimensions a crop
            // is expressed in (TryGetCropMetadata requires a width, not a height). Answering
            // "cropped" here would send a zero-sized rectangle on to the renderer.
            if (rectangle.Width <= 0 || rectangle.Height <= 0)
                return false;
            // How much slop to allow at each edge. The rounding we are compensating for
            // happened in CSS pixels, while the rectangle is in image pixels, and
            // ComputeCropRectangle magnifies the one into the other by 1/scale — for a 3000px
            // photo shown 300px wide, half a CSS pixel is five image pixels. A flat one-pixel
            // tolerance would therefore call a merely-fitted image cropped, and we would
            // re-encode it at every launch to hand back a few rows short of itself.
            var scale = cropMetadata.ImgWidth / imageSize.Width;
            var tolerance = scale > 0 ? Math.Max(1.0, 1.0 / scale) : 1.0;
            return rectangle.Left > tolerance
                || rectangle.Top > tolerance
                || rectangle.Right < imageSize.Width - tolerance
                || rectangle.Bottom < imageSize.Height - tolerance;
        }

        /// <summary>
        /// A picture's own rotation and mirror, as its img's inline transform expresses them.
        /// The mirrors apply first, along the picture's own axes, and then the rotation.
        /// </summary>
        public struct PictureTransform
        {
            /// <summary>Number of 90-degree clockwise rotations, 0 to 3.</summary>
            public int QuarterRotations;

            /// <summary>Mirrored left to right (negative x scale).</summary>
            public bool FlipX;

            /// <summary>Mirrored top to bottom (negative y scale).</summary>
            public bool FlipY;

            /// <summary>True if the transform leaves the picture as it is.</summary>
            public bool IsIdentity => QuarterRotations == 0 && !FlipX && !FlipY;
        }

        /// <summary>
        /// Holds the cropping metadata extracted from an img element and its containing canvas element.
        /// </summary>
        private class CropMetadata
        {
            public double ImgWidth { get; set; }
            public double ImgLeft { get; set; }
            public double ImgTop { get; set; }
            public double CanvasElementWidth { get; set; }
            public double CanvasElementHeight { get; set; }
        }

        /// <summary>
        /// Extract cropping metadata from an img element if it is cropped.
        /// Returns null if the image is not cropped or not in the expected structure.
        /// </summary>
        private static CropMetadata TryGetCropMetadata(SafeXmlElement img)
        {
            var imgContainer = img.ParentNode as SafeXmlElement;
            var canvasElement = imgContainer?.ParentNode as SafeXmlElement;

            // Cropping is implemented using the interaction between a canvas element
            // which specifies the visible area of the image by its height and width, and the img two levels
            // down which may have adjusted width, left, and top to position part of itself in the canvas element.
            // An image can only be cropped, and we can only know what part of it to remove, if it occurs in
            // this structure.
            if (
                canvasElement == null
                || !canvasElement.HasClass(HtmlDom.kCanvasElementClass)
                || !imgContainer.HasClass("bloom-imageContainer")
            )
                return null;

            var imgStyle = img.GetAttribute("style");
            if (string.IsNullOrEmpty(imgStyle))
                return null;

            var imgWidth = GetNumberFromPx("width", imgStyle);
            var imgLeft = GetNumberFromPx("left", imgStyle);
            var imgTop = GetNumberFromPx("top", imgStyle);

            var canvasElementStyle = canvasElement.GetAttribute("style");
            var canvasElementWidth = GetNumberFromPx("width", canvasElementStyle);
            var canvasElementHeight = GetNumberFromPx("height", canvasElementStyle);

            if (imgWidth == 0 || canvasElementWidth == 0)
                return null;

            return new CropMetadata
            {
                ImgWidth = imgWidth,
                ImgLeft = imgLeft,
                ImgTop = imgTop,
                CanvasElementWidth = canvasElementWidth,
                CanvasElementHeight = canvasElementHeight,
            };
        }

        /// <summary>
        /// Compute the crop rectangle from crop metadata and the actual image size.
        /// </summary>
        private static Rectangle ComputeCropRectangle(CropMetadata cropMetadata, Size imageSize)
        {
            var scale = cropMetadata.ImgWidth / imageSize.Width;
            var selWidth = cropMetadata.CanvasElementWidth / scale;
            var selHeight = cropMetadata.CanvasElementHeight / scale;
            var selLeft = -cropMetadata.ImgLeft / scale;
            var selTop = -cropMetadata.ImgTop / scale;

            return new Rectangle(
                Convert.ToInt32(selLeft),
                Convert.ToInt32(selTop),
                Convert.ToInt32(selWidth),
                Convert.ToInt32(selHeight)
            );
        }

        /// <summary>
        /// Compute the crop rectangle for a mirrored or rotated picture, in the pixel coordinates
        /// of the image after the mirror and rotation are applied to it. This is the arithmetic of
        /// getShownContentRectangle in CanvasElementHandleDragInteractions.ts: the img's box (its
        /// left, top and width, with the height that follows from the image's own shape) rotates
        /// about its centre, so the element shows a rectangle the size of the box with its two
        /// dimensions swapped for 90 and 270 degrees, centred where the box's centre is. A mirror
        /// does not move that rectangle.
        /// </summary>
        private static Rectangle ComputeShownCropRectangle(
            CropMetadata cropMetadata,
            Size imageSize,
            PictureTransform transform
        )
        {
            var scale = cropMetadata.ImgWidth / imageSize.Width;
            var boxWidth = cropMetadata.ImgWidth;
            var boxHeight = boxWidth * imageSize.Height / imageSize.Width;
            var isQuarterRotation = transform.QuarterRotations % 2 == 1;
            var shownWidth = isQuarterRotation ? boxHeight : boxWidth;
            var shownHeight = isQuarterRotation ? boxWidth : boxHeight;
            var shownLeft = cropMetadata.ImgLeft + boxWidth / 2 - shownWidth / 2;
            var shownTop = cropMetadata.ImgTop + boxHeight / 2 - shownHeight / 2;

            return new Rectangle(
                Convert.ToInt32(-shownLeft / scale),
                Convert.ToInt32(-shownTop / scale),
                Convert.ToInt32(cropMetadata.CanvasElementWidth / scale),
                Convert.ToInt32(cropMetadata.CanvasElementHeight / scale)
            );
        }

        private static readonly System.Text.RegularExpressions.Regex kTransformPattern =
            new System.Text.RegularExpressions.Regex(@"(?:^|;)\s*transform\s*:\s*([^;]*)");
        private static readonly System.Text.RegularExpressions.Regex kRotatePattern =
            new System.Text.RegularExpressions.Regex(@"rotate\(\s*(-?[0-9]*\.?[0-9]+)deg\s*\)");
        private static readonly System.Text.RegularExpressions.Regex kScalePattern =
            new System.Text.RegularExpressions.Regex(
                @"scale\(\s*(-?[0-9]*\.?[0-9]+)\s*(?:,\s*(-?[0-9]*\.?[0-9]+)\s*)?\)"
            );

        /// <summary>
        /// Read the picture's own rotation and mirror from an img's inline style, in the grammar
        /// that getImageContentTransform in imageContentTransform.ts reads:
        /// `transform: rotate(Ndeg) scale(sx, sy)`, the rotation rounded to a multiple of 90
        /// degrees and each mirror given by the sign of its scale factor.
        /// </summary>
        internal static PictureTransform GetPictureTransform(string imgStyle)
        {
            var result = new PictureTransform();
            if (string.IsNullOrEmpty(imgStyle))
                return result;
            var transformMatch = kTransformPattern.Match(imgStyle);
            if (!transformMatch.Success)
                return result;
            var transform = transformMatch.Groups[1].Value;
            var rotateMatch = kRotatePattern.Match(transform);
            if (rotateMatch.Success)
            {
                var degrees = double.Parse(
                    rotateMatch.Groups[1].Value,
                    CultureInfo.InvariantCulture
                );
                result.QuarterRotations = (((int)Math.Round(degrees / 90) % 4) + 4) % 4;
            }
            var scaleMatch = kScalePattern.Match(transform);
            if (scaleMatch.Success)
            {
                var sx = double.Parse(scaleMatch.Groups[1].Value, CultureInfo.InvariantCulture);
                // A one-argument scale() scales both axes by the same amount.
                var sy = scaleMatch.Groups[2].Success
                    ? double.Parse(scaleMatch.Groups[2].Value, CultureInfo.InvariantCulture)
                    : sx;
                result.FlipX = sx < 0;
                result.FlipY = sy < 0;
            }
            return result;
        }

        /// <summary>
        /// Remove the transform declaration from an inline style, leaving the rest as it was.
        /// </summary>
        private static string RemoveTransformFromStyle(string style)
        {
            var parts = style
                .Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                .Select(p => p.Trim())
                .Where(p => p.Length > 0 && !kTransformPattern.IsMatch(p));
            return string.Join("; ", parts) + ";";
        }

        internal static double GetNumberFromPx(string label, string input)
        {
            var parts = input.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            var part = parts.FirstOrDefault(p =>
                p.Trim().StartsWith(label + ":", StringComparison.Ordinal)
            );
            if (part == null)
                return 0;
            var number = part.Trim().Substring(label.Length + 1);
            number = number.Substring(0, number.Length - 2); // remove "px"
            if (
                double.TryParse(
                    number,
                    System.Globalization.NumberStyles.Any,
                    System.Globalization.CultureInfo.InvariantCulture,
                    out double result
                )
            )
                return result;
            return 0;
        }

        /// <summary>
        /// If <paramref name="imgElement"/> represents an image cropped using Bloom's inline styles,
        /// return a Bitmap cropped from <paramref name="fullImagePath"/>. Otherwise return null.
        /// </summary>
        /// <remarks>
        /// Cropping is detected by checking the img element's style for left/top/width and its
        /// parent's parent style for left/top/width/height. Values must be in px.
        /// The caller owns the returned Bitmap and must dispose it.
        /// This routine is useful when you want the cropped image in memory, for example,
        /// to directly return to the browser. Use MakeCroppedImage when you want to produce
        /// a new, cropped file. This method is several times faster than making a temp file
        /// with MakeCroppedImage and reading it.
        /// </remarks>
        public static Bitmap TryGetCroppedImageFromImgElement(
            string fullImagePath,
            SafeXmlElement imgElement
        )
        {
            if (string.IsNullOrEmpty(fullImagePath) || imgElement == null)
                return null;

            var cropMetadata = TryGetCropMetadata(imgElement);
            if (cropMetadata == null)
                return null;

            try
            {
                using (var sourceImage = Image.FromFile(fullImagePath))
                {
                    var cropRectangle = ComputeCropRectangle(
                        cropMetadata,
                        new Size(sourceImage.Width, sourceImage.Height)
                    );

                    var srcX = cropRectangle.X;
                    var srcY = cropRectangle.Y;
                    var srcW = cropRectangle.Width;
                    var srcH = cropRectangle.Height;
                    // These checks shouldn't be necessary, but AI thought we should have
                    // them. They may prevent rounding errors causing out-of-bounds errors
                    // in DrawImage.
                    if (srcX < 0)
                    {
                        srcW += srcX;
                        srcX = 0;
                    }
                    if (srcY < 0)
                    {
                        srcH += srcY;
                        srcY = 0;
                    }
                    if (srcX + srcW > sourceImage.Width)
                        srcW = sourceImage.Width - srcX;
                    if (srcY + srcH > sourceImage.Height)
                        srcH = sourceImage.Height - srcY;

                    if (srcW <= 0 || srcH <= 0)
                        return null;

                    var cropped = new Bitmap(srcW, srcH);
                    using (var g = Graphics.FromImage(cropped))
                    {
                        ConfigureGraphicsForFastScaling(g);
                        g.DrawImage(
                            sourceImage,
                            new Rectangle(0, 0, srcW, srcH),
                            new Rectangle(srcX, srcY, srcW, srcH),
                            GraphicsUnit.Pixel
                        );
                    }

                    return cropped;
                }
            }
            catch
            {
                return null;
            }
        }

        /// <summary>
        /// Apply the transparency algorithm to a copy of the image at destinationPath (which must be
        /// a .png path) if the image looks like line art on a white background; otherwise do nothing
        /// and return false. Handles a JPEG source the same way the display pipeline does: the
        /// line-art check accepts JPEGs, and the copy is re-saved as PNG so it can carry the alpha.
        /// </summary>
        internal static bool MakeTransparentBackgroundIfNeeded(
            string sourcePath,
            string destinationPath
        )
        {
            using (var imageInfo = PalasoImage.FromFileRobustly(sourcePath))
            {
                if (!ShouldMakeBackgroundTransparent(imageInfo))
                    return false;
            }
            return MakeTransparentBackground(sourcePath, destinationPath);
        }

        /// <summary>
        /// Like <see cref="MakeTransparentBackgroundIfNeeded"/> but always applies the
        /// transparency algorithm, bypassing the line-art detection check.
        /// Used when an image has the <c>bloom-transparent</c> class (<c>transparent=force</c>).
        /// The destination must be a .png path: only a PNG can carry the alpha channel, and
        /// ApplyBloomTransparencyToFile does nothing to any other extension. A source that is not
        /// itself a PNG (a JPEG cover, say) is re-saved as PNG there rather than copied.
        /// </summary>
        internal static bool MakeTransparentBackground(string sourcePath, string destinationPath)
        {
            if (sourcePath.EndsWith(".png", StringComparison.InvariantCultureIgnoreCase))
            {
                RobustFile.Copy(sourcePath, destinationPath, true);
            }
            else
            {
                using (var imageInfo = PalasoImage.FromFileRobustly(sourcePath))
                {
                    RobustImageIO.SaveImage(imageInfo.Image, destinationPath, ImageFormat.Png);
                }
            }
            ApplyBloomTransparencyToFile(destinationPath);
            return true;
        }
    }
}
