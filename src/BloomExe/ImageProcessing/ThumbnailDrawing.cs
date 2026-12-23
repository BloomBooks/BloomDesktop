using System.Drawing;
using ImageMagick;
using ImageMagick.Drawing;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// The steps of making a thumbnail out of a picture. Each changes the picture it is given.
    /// </summary>
    internal static class ThumbnailDrawing
    {
        /// <summary>
        /// Make the picture small enough to fit in maxSize, keeping its proportions. A picture
        /// that already fits is left alone.
        /// </summary>
        public static void ShrinkToFit(IMagickImage<byte> image, Size maxSize)
        {
            var original = new Size((int)image.Width, (int)image.Height);
            ImageUtils.ScaleTo(image, ImageUtils.GetSizeToFit(original, maxSize));
        }

        /// <summary>
        /// Put the picture, which must fit in size, in the middle of a see-through canvas of that
        /// size. Returns the part of the canvas that the picture covers.
        /// </summary>
        public static Rectangle CenterOnTransparentCanvas(IMagickImage<byte> image, Size size)
        {
            var covered = new Rectangle(
                (size.Width - (int)image.Width) / 2,
                (size.Height - (int)image.Height) / 2,
                (int)image.Width,
                (int)image.Height
            );
            if (covered.Size == size)
                return covered;
            image.Alpha(AlphaAction.Set);
            image.Extent(
                new MagickGeometry(-covered.X, -covered.Y, (uint)size.Width, (uint)size.Height),
                MagickColors.Transparent
            );
            return covered;
        }

        /// <summary>
        /// Draw the dashed black border that marks a template book's thumbnail. It runs along the
        /// edge of area, two pixels wide, half of it inside the area and half outside, so only one
        /// pixel of it shows where the area reaches the edge of the picture.
        /// </summary>
        public static void AddDashedBorder(IMagickImage<byte> image, Rectangle area)
        {
            // ImageMagick counts coordinates from the middle of a pixel, not from its corner.
            const double corner = -0.5;
            new Drawables()
                .DisableStrokeAntialias()
                .StrokeColor(MagickColors.Black)
                .StrokeWidth(2)
                .StrokeDashArray(6, 2)
                .FillColor(MagickColors.None)
                .Rectangle(
                    area.Left + corner,
                    area.Top + corner,
                    area.Right + corner,
                    area.Bottom + corner
                )
                .Draw(image);
        }
    }
}
