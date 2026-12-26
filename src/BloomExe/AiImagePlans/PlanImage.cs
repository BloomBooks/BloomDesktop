using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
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

        /// <summary>"png", "jpeg" or "webp".</summary>
        public readonly string Type;

        private PlanImage(byte[] bytes, string type)
        {
            Bytes = bytes;
            Type = type;
        }

        private static readonly byte[] kPng = { 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a };
        private static readonly byte[] kJpeg = { 0xff, 0xd8, 0xff };
        private static readonly byte[] kRiff = Encoding.ASCII.GetBytes("RIFF");
        private static readonly byte[] kWebp = Encoding.ASCII.GetBytes("WEBP");
        private static readonly byte[] kEndOfPng = Encoding.ASCII.GetBytes("IEND");
        private static readonly byte[] kEndOfJpeg = { 0xff, 0xd9 };

        private static readonly Regex kDataUrl = new Regex(@"^data:image/[\w.+-]+;base64,");

        /// <summary>The picture that these bytes are, or null when they are something else.</summary>
        public static PlanImage FromBytes(byte[] bytes)
        {
            bool HasAt(byte[] signature, int start) =>
                bytes.AsSpan(Math.Min(start, bytes.Length)).StartsWith(signature);
            if (HasAt(kPng, 0))
                return new PlanImage(bytes, "png");
            if (HasAt(kJpeg, 0))
                return new PlanImage(bytes, "jpeg");
            if (HasAt(kRiff, 0) && HasAt(kWebp, 8))
                return new PlanImage(bytes, "webp");
            return null;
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

        public string ToDataUrl() => $"data:image/{Type};base64,{Convert.ToBase64String(Bytes)}";

        /// <summary>
        /// Whether the end of the picture is there too, so that the program is done writing it.
        /// </summary>
        public bool IsWhole
        {
            get
            {
                switch (Type)
                {
                    case "png":
                        return EndOfBytes(64).IndexOf(kEndOfPng) >= 0;
                    case "jpeg":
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
                        var extension = image.Type == "jpeg" ? "jpg" : image.Type;
                        var path = Path.Combine(folder, $"input-{index + 1}.{extension}");
                        RobustFile.WriteAllBytes(path, image.Bytes);
                        return path;
                    }
                )
                .ToArray();
    }
}
