using SIL.IO;
using SkiaSharp;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// The SkiaSharp operations that Bloom's picture code shares. SkiaSharp runs on Windows,
    /// Linux and macOS, so picture code written with it does not tie Bloom to Windows the way
    /// System.Drawing does.
    /// </summary>
    static class SkiaUtils
    {
        /// <summary>
        /// Reads and decodes a picture file. Returns null when the file's content is not a
        /// picture that Skia can decode (it decodes PNG, JPEG, GIF, BMP, WebP and ICO, and no
        /// TIFF). A failure to read the file throws, as RobustFile does. The caller disposes of
        /// the bitmap.
        /// </summary>
        public static SKBitmap TryDecodeFile(string path)
        {
            using (var data = ReadFile(path))
            using (var codec = SKCodec.Create(data))
            {
                // Skia makes no codec for content that it does not recognize as a picture.
                return codec == null ? null : SKBitmap.Decode(codec);
            }
        }

        /// <summary>
        /// Reads a file's content for Skia to decode. Reading the bytes ourselves gets
        /// RobustFile's retries, and it keeps Skia's own file code, which is native, away from
        /// paths that have non-ASCII characters. The caller disposes of the data.
        /// </summary>
        public static SKData ReadFile(string path)
        {
            return SKData.CreateCopy(RobustFile.ReadAllBytes(path));
        }

        /// <summary>
        /// Makes a copy of the picture at the given size, stretching it when the size has a
        /// different shape. The caller disposes of the copy.
        /// </summary>
        public static SKBitmap Resize(SKBitmap source, int width, int height)
        {
            // Skia's samplers read only the few source pixels around each pixel that they make,
            // so a large reduction made in one step skips most of the picture and comes out
            // jagged. Halving a picture with linear sampling averages each two-by-two block of
            // its pixels, so the picture is halved until less than a halving remains. (Skia can
            // also reduce through mipmaps, but small pictures made that way are blurred.)
            var linear = new SKSamplingOptions(SKFilterMode.Linear);
            var current = source;
            try
            {
                while (current.Width >= 2 * width || current.Height >= 2 * height)
                {
                    var halfSize = new SKSizeI(
                        current.Width >= 2 * width ? current.Width / 2 : current.Width,
                        current.Height >= 2 * height ? current.Height / 2 : current.Height
                    );
                    var smaller = current.Resize(halfSize, linear);
                    if (current != source)
                        current.Dispose();
                    current = smaller;
                }
                // Catmull-Rom is the cubic sampler that keeps edges sharp, and it gives back a
                // picture's own pixels when the size does not change.
                return current.Resize(
                    new SKSizeI(width, height),
                    new SKSamplingOptions(SKCubicResampler.CatmullRom)
                );
            }
            finally
            {
                if (current != source)
                    current.Dispose();
            }
        }

        /// <summary>
        /// Returns the picture encoded as a PNG file's content.
        /// </summary>
        public static byte[] EncodePng(SKBitmap bitmap)
        {
            // PNG is lossless, so the quality argument changes nothing.
            using (var data = bitmap.Encode(SKEncodedImageFormat.Png, 100))
                return data.ToArray();
        }
    }
}
