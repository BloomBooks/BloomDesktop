using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using ImageMagick;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// Conversions between Magick.NET pictures and System.Drawing ones, for the code that still
    /// hands pictures to Windows (the clipboard) or draws them with System.Drawing. System.Drawing
    /// works only on Windows, so this file shrinks as that code moves to Magick.NET.
    /// </summary>
    internal static class SystemDrawingBridge
    {
        /// <summary>
        /// A System.Drawing copy of the picture, as 32-bit pixels with alpha. The caller owns it.
        /// </summary>
        public static Bitmap ToBitmap(IMagickImage<byte> image)
        {
            var width = (int)image.Width;
            var height = (int)image.Height;
            var pixels = MagickPixels.ToBgra(image);
            var bitmap = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            var data = bitmap.LockBits(
                new Rectangle(0, 0, width, height),
                ImageLockMode.WriteOnly,
                PixelFormat.Format32bppArgb
            );
            try
            {
                // Format32bppArgb keeps each pixel as B, G, R, A in memory, as the BGRA export
                // does. Copy row by row, because a row of the bitmap may be padded.
                var bytesPerRow = width * 4;
                for (var y = 0; y < height; y++)
                    Marshal.Copy(
                        pixels,
                        y * bytesPerRow,
                        data.Scan0 + y * data.Stride,
                        bytesPerRow
                    );
            }
            finally
            {
                bitmap.UnlockBits(data);
            }
            return bitmap;
        }

        /// <summary>
        /// A Magick.NET copy of a System.Drawing picture, made by way of a PNG so that a picture
        /// whose pixels index a palette keeps its palette. The caller owns the result.
        /// </summary>
        public static MagickImage ToMagickImage(Image image)
        {
            using (var stream = new MemoryStream())
            {
                image.Save(stream, ImageFormat.Png);
                return new MagickImage(stream.ToArray(), MagickFormat.Png);
            }
        }

        // The System.Drawing format that stands for each file format we recognize.
        private static readonly (ImageFileFormat format, ImageFormat gdiFormat)[] s_gdiFormats =
        {
            (ImageFileFormat.Jpeg, ImageFormat.Jpeg),
            (ImageFileFormat.Png, ImageFormat.Png),
            (ImageFileFormat.Gif, ImageFormat.Gif),
            (ImageFileFormat.Bmp, ImageFormat.Bmp),
            (ImageFileFormat.Tiff, ImageFormat.Tiff),
        };

        /// <summary>
        /// The format a System.Drawing picture was decoded from, or Unknown for one that was not
        /// decoded from a file in a format we recognize (such as a bitmap from the clipboard).
        /// </summary>
        public static ImageFileFormat GetFormat(Image image)
        {
            var rawFormat = image.RawFormat.Guid;
            foreach (var (format, gdiFormat) in s_gdiFormats)
            {
                if (gdiFormat.Guid == rawFormat)
                    return format;
            }
            return ImageFileFormat.Unknown;
        }

        /// <summary>
        /// The System.Drawing format that stands for a file format. Throws ArgumentException for a
        /// format System.Drawing cannot write.
        /// </summary>
        public static ImageFormat ToGdiFormat(ImageFileFormat format)
        {
            foreach (var (fileFormat, gdiFormat) in s_gdiFormats)
            {
                if (fileFormat == format)
                    return gdiFormat;
            }
            throw new ArgumentException($"System.Drawing cannot write {format} files");
        }
    }
}
