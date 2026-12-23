using ImageMagick;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// Read and write a Magick.NET picture's pixels as one array of bytes, four per pixel in the
    /// order blue, green, red, alpha, row after row with no padding. That is the layout the
    /// pixel loops in ImageUtils and RuntimeImageProcessor were written for.
    /// </summary>
    internal static class MagickPixels
    {
        /// <summary>
        /// The picture's pixels as B, G, R, A bytes. An opaque picture gets alpha 255 throughout.
        /// </summary>
        public static byte[] ToBgra(IMagickImage<byte> image)
        {
            using var pixels = image.GetPixelsUnsafe();
            return pixels.ToByteArray(PixelMapping.BGRA);
        }

        /// <summary>
        /// One row of the picture's pixels as R, G, B bytes, from left to right.
        /// </summary>
        public static byte[] RowToRgb(IMagickImage<byte> image, int row)
        {
            using var pixels = image.GetPixelsUnsafe();
            return pixels.ToByteArray(0, row, image.Width, 1, PixelMapping.RGB);
        }

        /// <summary>
        /// A new picture made from B, G, R, A bytes, such as those ToBgra gives. The caller owns it.
        /// </summary>
        public static MagickImage FromBgra(byte[] bgra, int width, int height)
        {
            var image = new MagickImage();
            image.ReadPixels(
                bgra,
                new PixelReadSettings(
                    (uint)width,
                    (uint)height,
                    StorageType.Char,
                    PixelMapping.BGRA
                )
            );
            return image;
        }
    }
}
