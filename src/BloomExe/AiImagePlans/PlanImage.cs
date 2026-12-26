using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using Bloom.ImageProcessing;
using SIL.IO;

namespace Bloom.AiImagePlans
{
    /// <summary>
    /// A picture of a kind that both the AI Image Editor and the companies' programs can use: PNG, JPEG or WebP. What it is
    /// comes from its first bytes, and never from its name or from what somebody says about it.
    /// </summary>
    internal class PlanImage
    {
        public readonly byte[] Bytes;

        private readonly ImageFileFormat _format;

        private PlanImage(byte[] bytes, ImageFileFormat format)
        {
            Bytes = bytes;
            _format = format;
        }

        private static readonly byte[] kEndOfPng = Encoding.ASCII.GetBytes("IEND");
        private static readonly byte[] kEndOfJpeg = { 0xff, 0xd9 };

        private static readonly Regex kDataUrl = new Regex(@"^data:image/[\w.+-]+;base64,");

        /// <summary>The picture that these bytes are, or null when they are something else.</summary>
        public static PlanImage FromBytes(byte[] bytes)
        {
            var format = ImageUtils.GetImageFileFormat(bytes);
            return format is ImageFileFormat.Png or ImageFileFormat.Jpeg or ImageFileFormat.WebP
                ? new PlanImage(bytes, format)
                : null;
        }

        /// <summary>The picture in a data URL. Throws a PlanException when there is none.</summary>
        public static PlanImage FromDataUrl(string dataUrl)
        {
            PlanImage image = null;
            var start = kDataUrl.Match(dataUrl ?? "");
            if (start.Success)
            {
                try
                {
                    image = FromBytes(Convert.FromBase64String(dataUrl.Substring(start.Length)));
                }
                catch (FormatException)
                {
                    // It is not a picture, as reported below.
                }
            }
            return image
                ?? throw new PlanException(
                    PlanErrorCode.BadInput,
                    "An input image is not a PNG, JPEG or WebP image."
                );
        }

        /// <summary>The picture as the AI Image Editor takes it.</summary>
        public string ToDataUrl() =>
            $"data:image/{_format.ToString().ToLowerInvariant()};base64,{Convert.ToBase64String(Bytes)}";

        /// <summary>
        /// Whether the end of the picture is there too, so that the program is done writing it.
        /// </summary>
        public bool IsWhole
        {
            get
            {
                switch (_format)
                {
                    case ImageFileFormat.Png:
                        return EndOfBytes(64).IndexOf(kEndOfPng) >= 0;
                    case ImageFileFormat.Jpeg:
                        return EndOfBytes(4096).LastIndexOf(kEndOfJpeg) >= 0;
                    default:
                        return true;
                }
            }
        }

        private ReadOnlySpan<byte> EndOfBytes(int count) =>
            Bytes.AsSpan(Math.Max(0, Bytes.Length - count));

        /// <summary>
        /// Write the pictures into a folder, under names of ours, and return their paths in the same order.
        /// </summary>
        public static string[] WriteAll(IEnumerable<PlanImage> images, string folder) =>
            images
                .Select(
                    (image, index) =>
                    {
                        var extension = ImageUtils.GetExtensionForImageFileFormat(image._format);
                        var path = Path.Combine(folder, $"input-{index + 1}{extension}");
                        RobustFile.WriteAllBytes(path, image.Bytes);
                        return path;
                    }
                )
                .ToArray();
    }
}
