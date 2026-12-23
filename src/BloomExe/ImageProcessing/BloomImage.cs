// Copied from libpalaso's SIL.Windows.Forms/ImageToolbox/PalasoImage.cs (https://github.com/sillsdev/libpalaso).
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using ImageMagick;
using SIL.Code;
using SIL.Core.ClearShare;
using SIL.IO;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// A picture, held in memory with Magick.NET, together with its credits and license
    /// (Metadata) and the file it came from.
    /// </summary>
    public sealed class BloomImage : IDisposable
    {
        private MetadataCore _metadata;

        /// <summary>
        /// The picture's credits, license and other metadata. Setting it marks the metadata as
        /// changed, so SaveUpdatedMetadataIfItMakesSense will write it.
        /// </summary>
        public MetadataCore Metadata
        {
            get { return _metadata; }
            set
            {
                _metadata = value;
                _metadata.HasChanges = true; //i.e., we *do* want to save this to disk when we get a chance
            }
        }

        private bool _disposed;

        private MagickImage _picture;

        private ImageFileFormat _format;

        private BloomImage()
        {
            Metadata = new MetadataCore();
        }

        /// <summary>
        /// Wrap a picture that came from somewhere other than a file, such as the clipboard. The
        /// BloomImage then owns the picture. <paramref name="format"/> is the format it was
        /// decoded from, or Unknown if it was not decoded from one.
        /// </summary>
        internal static BloomImage FromPicture(MagickImage picture, ImageFileFormat format)
        {
            Guard.AgainstNull(picture, "picture");
            return new BloomImage { _picture = picture, _format = format };
        }

        /// <summary>
        /// Decode a picture from the bytes of a file in one of the picture formats Bloom knows,
        /// as FromFile does, but with no metadata. Throws NotSupportedException for any other
        /// format. <paramref name="source"/> says where the bytes came from, for error messages.
        /// </summary>
        internal static BloomImage FromBytes(byte[] bytes, string source)
        {
            var format = ImageUtils.GetImageFileFormat(bytes);
            if (format == ImageFileFormat.Unknown)
                throw new NotSupportedException(
                    $"{source} is not in a picture format that Bloom reads."
                );
            return FromPicture(ReadPicture(bytes, source), format);
        }

        /// <summary>
        /// The picture itself, for the image code in Bloom that works on its pixels.
        /// </summary>
        internal MagickImage Picture
        {
            get
            {
                ThrowIfDisposedOfAlready();
                return _picture;
            }
        }

        /// <summary>
        /// Replace the picture with another, which this BloomImage then owns, and dispose the
        /// one it replaces. <paramref name="format"/> is the format of the file the new picture
        /// was read from, or Unknown if it was not read from a file.
        /// </summary>
        internal void ReplacePicture(MagickImage picture, ImageFileFormat format)
        {
            ThrowIfDisposedOfAlready();
            if (picture != _picture)
                _picture?.Dispose();
            _picture = picture;
            _format = format;
        }

        private void ThrowIfDisposedOfAlready()
        {
            Guard.Against(_disposed, "This BloomImage was used after being disposed of.");
        }

        /// <summary>
        /// Really, just the name, not the path.  Use if you want to save the image somewhere.
        /// Will be null if the picture did not come from a file.
        /// </summary>
        public string FileName => Path.GetFileName(OriginalFilePath);

        private string _currentFilePath;

        /// <summary>
        /// The file that holds this picture as it now stands: OriginalFilePath until processing
        /// writes the picture to another file (a resized copy, say), and then that file. Setting
        /// it to null goes back to OriginalFilePath. It is null for a picture that came from
        /// somewhere other than a file and has not been written to one.
        /// </summary>
        public string CurrentFilePath
        {
            get => _currentFilePath ?? OriginalFilePath;
            set => _currentFilePath = value;
        }

        /// <summary>The picture's width in pixels.</summary>
        public int Width => (int)Picture.Width;

        /// <summary>The picture's height in pixels.</summary>
        public int Height => (int)Picture.Height;

        /// <summary>The picture's width and height in pixels.</summary>
        public Size Size => new Size(Width, Height);

        /// <summary>
        /// The format of the file the picture was read from, judged by its content rather than
        /// its name, or Unknown for one that was not read from a file in a format we recognize
        /// (such as a bitmap from the clipboard).
        /// </summary>
        public ImageFileFormat Format
        {
            get
            {
                ThrowIfDisposedOfAlready();
                return _format;
            }
        }

        /// <summary>
        /// True if the picture's pixels are indexes into a palette of colors, rather than colors.
        /// </summary>
        public bool IsIndexed => Picture.ClassType == ClassType.Pseudo;

        /// <summary>
        /// True if the picture is indexed and every color in its palette is fully opaque. False
        /// for a picture that is not indexed, because finding out would mean reading every pixel.
        /// </summary>
        public bool IsIndexedAndOpaque => IsIndexed && !HasTransparency();

        /// <summary>
        /// Whether any of the picture is see-through. See ImageUtils.HasTransparency for what
        /// samplePixels trades away.
        /// </summary>
        public bool HasTransparency(bool samplePixels = true) =>
            ImageUtils.HasTransparency(Picture, samplePixels);

        /// <summary>
        /// True if the file says (in its EXIF orientation) that its pixels are to be shown
        /// rotated or mirrored. BloomImage turns such a picture the right way up as it reads it,
        /// so its pixels differ from the file's; a copy of the file needs that orientation to look
        /// right, and the Metadata no longer carries it.
        /// </summary>
        public bool FileIsTurnedByItsOrientation { get; private set; }

        /// <summary>
        /// Save the picture to path in the given format, trying again if the file is briefly
        /// locked. Unlike Save, this does not write Metadata into the file.
        /// </summary>
        public void SaveAs(string path, ImageFileFormat format)
        {
            var bytes = Encode(GetMagickFormat(format));
            RobustFile.WriteAllBytes(path, bytes);
        }

        private static MagickFormat GetMagickFormat(ImageFileFormat format)
        {
            switch (format)
            {
                case ImageFileFormat.Jpeg:
                    return MagickFormat.Jpeg;
                case ImageFileFormat.Png:
                    return MagickFormat.Png;
                case ImageFileFormat.Gif:
                    return MagickFormat.Gif;
                case ImageFileFormat.Bmp:
                    return MagickFormat.Bmp;
                case ImageFileFormat.Tiff:
                    return MagickFormat.Tiff;
                default:
                    throw new ArgumentException($"Bloom cannot save a picture as {format}.");
            }
        }

        /// <summary>
        /// The picture encoded in the given format. A PNG keeps the kind of pixels the picture
        /// has: a palette if it has one, otherwise full color, with alpha if it has any.
        /// </summary>
        private byte[] Encode(MagickFormat format)
        {
            // The encoding settings go on a copy (which shares the pixels until one of them
            // changes), so that one save does not change how the next one encodes.
            using var picture = Picture.Clone();
            ImageUtils.SetEncodingSettings(
                picture,
                format,
                sourceIsJpeg: _format == ImageFileFormat.Jpeg
            );
            if (format == MagickFormat.Png && !IsIndexed)
                format = picture.HasAlpha ? MagickFormat.Png32 : MagickFormat.Png24;
            return picture.ToByteArray(format);
        }

        /// <summary>
        /// Save an image to the given path, with the metadata embedded.
        /// Use the file extension of path to determine to format to save.
        /// </summary>
        /// <param name="path"></param>
        public void Save(string path)
        {
            var format = GetMagickFormat(ImageUtils.GetImageFileFormatForExtension(path));
            ThrowIfDisposedOfAlready();
            var bytes = Encode(format);
            if (RobustFile.Exists(path))
            {
                try
                {
                    RobustFile.Delete(path);
                }
                catch (System.IO.IOException error)
                {
                    throw new ApplicationException(
                        "The program could not replace the image "
                            + path
                            + ", perhaps because this program or another locked it. Quit and try again. Then restart your computer and try again."
                            + System.Environment.NewLine
                            + error.Message
                    );
                }
            }
            RobustFile.WriteAllBytes(path, bytes);
            Metadata.Write(path);
        }

        /// <summary>
        /// If you edit the metadata, call this. If it happens to have an actual file associated, it will save it.
        /// If not (e.g. the image came from a scanner), it won't do anything.
        ///
        /// Warning. Don't use this on original images. See https://jira.sil.org/browse/BL-1001.
        /// </summary>
        public void SaveUpdatedMetadataIfItMakesSense()
        {
            ThrowIfDisposedOfAlready();
            Guard.AssertThat(
                FileFormatSupportsMetadata,
                "We can't put metadata into images of this format."
            );

            if (
                Metadata.HasChanges
                && !string.IsNullOrEmpty(OriginalFilePath)
                && RobustFile.Exists(OriginalFilePath)
            )
            {
                if (FileIsTurnedByItsOrientation)
                {
                    // The Metadata says that the picture is upright, so the file needs the
                    // upright pixels too.
                    SaveAs(OriginalFilePath, Format);
                    FileIsTurnedByItsOrientation = false;
                }
                Metadata.Write(OriginalFilePath);
            }
        }

        /// <summary>Returns if the format of the image file supports metadata</summary>
        public bool FileFormatSupportsMetadata =>
            Metadata.FileFormatSupportsMetadata(OriginalFilePath);

        /// <summary>
        /// Load a picture and its metadata from a file. The file is read into memory and closed,
        /// so it is not left locked. A picture whose EXIF data says it is rotated or mirrored is
        /// turned the right way up. Of a picture with several frames (an animated GIF), only the
        /// first is kept, drawn on the whole canvas as a browser shows it. A file in any other
        /// format than the picture formats Bloom knows (an SVG drawing, a PDF) is refused with a
        /// NotSupportedException: Magick.NET could read many of them, but only by turning them
        /// into pixels.
        /// </summary>
        public static BloomImage FromFile(string path)
        {
            var image = FromBytes(RobustFile.ReadAllBytes(path), path);
            image.OriginalFilePath = path;
            image.TurnUpright();
            image.Metadata =
                image.FileIsTurnedByItsOrientation || HasTurnedXmp(image._picture)
                    ? RobustFileIO.UprightMetadataFromFile(path, image.Format)
                    : RobustFileIO.MetadataFromFile(path, image.Format);
            return image;
        }

        /// <summary>
        /// Whether the picture's XMP metadata says that it is to be shown rotated or mirrored.
        /// Only the EXIF orientation decides how a picture is shown, but writing the Metadata
        /// copies the XMP one into the EXIF, so a stale one would turn an upright picture.
        /// </summary>
        private static bool HasTurnedXmp(MagickImage picture)
        {
            var xmp = picture.GetXmpProfile()?.ToByteArray();
            return xmp != null
                && Regex.IsMatch(
                    Encoding.UTF8.GetString(xmp),
                    @":Orientation(\s*=\s*[""']|>)\s*[2-8]"
                );
        }

        /// <summary>
        /// Decode a picture as Bloom uses it: its first frame (a GIF's on its whole canvas), in
        /// sRGB. Its EXIF orientation is left for the caller.
        /// </summary>
        internal static MagickImage ReadPicture(byte[] bytes, string path)
        {
            try
            {
                using (
                    var frames = new MagickImageCollection(
                        bytes,
                        new MagickReadSettings { FrameIndex = 0, FrameCount = 1 }
                    )
                )
                {
                    if (frames[0].Format == MagickFormat.Gif)
                        ImageUtils.FillOutGifFrames(frames);
                    var picture = (MagickImage)frames[0];
                    frames.RemoveAt(0); // so that disposing the collection leaves the picture
                    KeepPixelsOwnOpacity(picture);
                    ConvertToSrgb(picture);
                    return picture;
                }
            }
            catch (MagickResourceLimitErrorException e)
            {
                // Report it as running out of memory, as System.Drawing did, so that the user
                // is told the picture is too large rather than corrupt.
                var outOfMemory = new OutOfMemoryException(
                    $"Bloom ran out of memory reading the picture {path}.",
                    e
                );
                if (ImageUtils.TryGetImageSize(path, out var size))
                    outOfMemory.Data["imageSize"] = Tuple.Create(size.Width, size.Height);
                throw outOfMemory;
            }
        }

        /// <summary>
        /// A palette picture's pixels can carry an opacity of their own beside their palette
        /// color (some TIFFs store one as an extra sample). ImageMagick drops that opacity, using
        /// the palette's instead, whenever it copies the picture or turns it into full color. So
        /// put such a picture into full color as it is read, keeping each pixel's own opacity.
        /// </summary>
        private static void KeepPixelsOwnOpacity(MagickImage picture)
        {
            if (
                picture.ClassType != ClassType.Pseudo
                || !picture.HasAlpha
                || !OpacityDiffersFromPalette(picture)
            )
                return;
            var bgra = MagickPixels.ToBgra(picture);
            picture.ClassType = ClassType.Direct;
            picture.ImportPixels(
                bgra,
                new PixelImportSettings(
                    picture.Width,
                    picture.Height,
                    StorageType.Char,
                    PixelMapping.BGRA
                )
            );
        }

        /// <summary>
        /// Whether any pixel of a palette picture has an opacity other than its palette color's.
        /// </summary>
        private static bool OpacityDiffersFromPalette(MagickImage picture)
        {
            var paletteOpacity = new byte[picture.ColormapSize];
            for (var i = 0; i < paletteOpacity.Length; i++)
                paletteOpacity[i] = picture.GetColormapColor(i).A;
            using var pixels = picture.GetPixelsUnsafe();
            var channels = (int)pixels.Channels;
            var index = pixels.GetChannelIndex(PixelChannel.Index).Value;
            var alpha = pixels.GetChannelIndex(PixelChannel.Alpha).Value;
            // A row at a time, so that a large picture needs no copy of all its pixels.
            for (var y = 0; y < picture.Height; y++)
            {
                var row = pixels.GetArea(0, y, picture.Width, 1);
                for (var x = 0; x < row.Length; x += channels)
                {
                    if (row[x + alpha] != paletteOpacity[row[x + index]])
                        return true;
                }
            }
            return false;
        }

        /// <summary>
        /// Bloom shows and saves pictures in sRGB, the colors that a browser assumes. So convert a
        /// picture whose pixels are CMYK (some JPEGs made for printing are), or whose color profile
        /// names another RGB space (Adobe RGB, or Display P3 from a phone), into sRGB, using its
        /// own profile.
        /// </summary>
        private static void ConvertToSrgb(MagickImage picture)
        {
            var profile = picture.GetColorProfile();
            var isCmyk = picture.ColorSpace == ColorSpace.CMYK;
            if (profile != null && (isCmyk || IsOtherRgbSpace(profile)))
            {
                var paletteSize = picture.ClassType == ClassType.Pseudo ? picture.ColormapSize : 0;
                picture.TransformColorSpace(ColorProfiles.SRGB);
                // The transform converts each pixel, so a palette picture comes out in full color,
                // though with no more colors than its palette had. Put them back in a palette:
                // Bloom treats a palette picture differently, making its background see-through
                // in the palette and writing its PNGs with a palette.
                if (paletteSize > 0)
                    picture.Quantize(
                        new QuantizeSettings
                        {
                            Colors = (uint)paletteSize,
                            DitherMethod = DitherMethod.No,
                            // The full depth keeps every color exactly, rather than averaging
                            // colors that share their high bits.
                            TreeDepth = 8,
                        }
                    );
            }
            else if (isCmyk)
                picture.ColorSpace = ColorSpace.sRGB;
        }

        /// <summary>
        /// Whether the profile is for an RGB space other than sRGB, judging by its name.
        /// </summary>
        private static bool IsOtherRgbSpace(IColorProfile profile)
        {
            return profile.ColorSpace == ColorSpace.sRGB
                && !(
                    profile.Description?.Contains("sRGB", StringComparison.OrdinalIgnoreCase)
                    ?? false
                );
        }

        /// <summary>
        /// If the picture's EXIF data says it is mirrored or rotated, turn its pixels the right
        /// way up.
        /// </summary>
        private void TurnUpright()
        {
            var orientation = _picture.Orientation;
            FileIsTurnedByItsOrientation =
                orientation != ImageMagick.Orientation.Undefined
                && orientation != ImageMagick.Orientation.TopLeft;
            if (FileIsTurnedByItsOrientation)
                _picture.AutoOrient();
        }

        /// <summary>
        /// Load a BloomImage from a file, trying several times if needed.
        /// </summary>
        public static BloomImage FromFileRobustly(
            string path,
            int maxRetryAttempts = RetryUtility.kDefaultMaxRetryAttempts,
            int retryDelay = RetryUtility.kDefaultRetryDelay,
            HashSet<Type> additionalExceptionTypesToRetry = null
        )
        {
            var exceptionTypesToRetry = GetLoadExceptionTypesToRetry(
                additionalExceptionTypesToRetry
            );

            try
            {
                return RetryUtility.Retry(
                    () => BloomImage.FromFile(path),
                    maxRetryAttempts,
                    retryDelay,
                    exceptionTypesToRetry
                );
            }
            catch (Exception e)
            {
                // In case something else goes wrong, at least some errors we've seen from here
                // (including TagLib.CorruptFileException) don't tell us WHICH FILE has the
                // problem, so wrap in another layer that does.
                throw new ApplicationException(
                    "Could not make BloomImage from " + path + " because " + e.Message,
                    e
                );
            }
        }

        internal static HashSet<Type> GetLoadExceptionTypesToRetry(
            HashSet<Type> additionalExceptionTypesToRetry = null
        )
        {
            return GetExceptionTypesToRetry(
                additionalExceptionTypesToRetry,
                typeof(System.IO.IOException),
                // A machine short of memory may manage on a later try.
                typeof(System.OutOfMemoryException),
                // Again you'd expect that if it's corrupt, it would stay that way, but
                // experimentally, it seems we can get this if the file can't be read because it is (temporarily?) locked.
                // (The text of the message reads, "File could not be read and is possibly corrupted", which
                // suggests they are using this to cover any case of not being able to read the file."
                typeof(TagLib.CorruptFileException),
                // Bloom saw this one in the wild. BL-16221
                typeof(System.Collections.Generic.KeyNotFoundException),
                // Adding this simply because I'm adding it on the Save side. I'm tempted to just retry everything...
                typeof(System.ApplicationException)
            );
        }

        /// <summary>
        /// Save a BloomImage to a file, trying several times if needed.
        /// </summary>
        public static void SaveImageRobustly(
            BloomImage image,
            string fileName,
            int maxRetryAttempts = RetryUtility.kDefaultMaxRetryAttempts,
            int retryDelay = RetryUtility.kDefaultRetryDelay,
            HashSet<Type> additionalExceptionTypesToRetry = null
        )
        {
            var exceptionTypesToRetry = GetSaveExceptionTypesToRetry(
                additionalExceptionTypesToRetry
            );

            RetryUtility.Retry(
                () => image.Save(fileName),
                maxRetryAttempts,
                retryDelay,
                exceptionTypesToRetry
            );
        }

        internal static HashSet<Type> GetSaveExceptionTypesToRetry(
            HashSet<Type> additionalExceptionTypesToRetry = null
        )
        {
            return GetExceptionTypesToRetry(
                additionalExceptionTypesToRetry,
                typeof(System.IO.IOException),
                typeof(System.Runtime.InteropServices.ExternalException),
                // Save throws an ApplicationException when it cannot replace the file.
                typeof(System.ApplicationException)
            );
        }

        private static HashSet<Type> GetExceptionTypesToRetry(
            IEnumerable<Type> additionalExceptionTypesToRetry,
            params Type[] knownExceptionTypesToRetry
        )
        {
            var exceptionTypesToRetry = new HashSet<Type>(knownExceptionTypesToRetry);
            if (additionalExceptionTypesToRetry != null)
                exceptionTypesToRetry.UnionWith(additionalExceptionTypesToRetry);

            return exceptionTypesToRetry;
        }

        /// <summary>
        /// The file this image was loaded from, if FromFile made it; null otherwise.
        /// Metadata changes are saved back to this file.
        /// </summary>
        public string OriginalFilePath { get; private set; }

        /// <summary>
        /// Release the picture.
        /// </summary>
        public void Dispose()
        {
            if (_disposed)
                return;
            _picture?.Dispose();
            _picture = null;
            _disposed = true;
        }
    }
}
