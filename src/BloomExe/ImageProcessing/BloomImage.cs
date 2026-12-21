// Copied from libpalaso's SIL.Windows.Forms/ImageToolbox/PalasoImage.cs (https://github.com/sillsdev/libpalaso).
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using SIL.Code;
using SIL.Core.ClearShare;
using SIL.IO;

namespace Bloom.ImageProcessing
{
    public sealed class BloomImage : IDisposable
    {
        private MetadataCore _metadata;

        private string _tempFilePath;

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

        private BloomImage()
        {
            Metadata = new MetadataCore();
        }

        /// <summary>
        /// Wrap an image that came from somewhere other than a file, such as the clipboard.
        /// The BloomImage takes ownership of the image and disposes it.
        /// </summary>
        public static BloomImage FromImage(Image image)
        {
            Guard.AgainstNull(image, "image");
            return new BloomImage() { Image = image };
        }

        private Image _image;

        /// <summary>
        /// The decoded picture. Setting it disposes the picture it replaces.
        /// </summary>
        public Image Image
        {
            get
            {
                ThrowIfDisposedOfAlready();
                return _image;
            }
            set
            {
                // Note: If being re-assigned to same value as before, you don't want to dispose it, otherwise {value} will basically be gone
                if (_image != null && _image != value)
                {
                    _image.Tag = "**** Disposed by BloomImage";
                    _image.Dispose();
                }
                _image = value;
            }
        }

        private void ThrowIfDisposedOfAlready()
        {
            Guard.Against(_disposed, "This BloomImage was used after being disposed of.");
        }

        /// <summary>
        /// Really, just the name, not the path.  Use if you want to save the image somewhere.
        /// Will be null if the BloomImage was created via an Image instead of a file.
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
        public int Width => Image.Width;

        /// <summary>The picture's height in pixels.</summary>
        public int Height => Image.Height;

        /// <summary>The picture's width and height in pixels.</summary>
        public Size Size => Image.Size;

        // The System.Drawing format that stands for each file format we decode and save.
        private static readonly (ImageFileFormat format, ImageFormat gdiFormat)[] s_gdiFormats =
        {
            (ImageFileFormat.Jpeg, ImageFormat.Jpeg),
            (ImageFileFormat.Png, ImageFormat.Png),
            (ImageFileFormat.Gif, ImageFormat.Gif),
            (ImageFileFormat.Bmp, ImageFormat.Bmp),
            (ImageFileFormat.Tiff, ImageFormat.Tiff),
        };

        /// <summary>
        /// The format the picture was decoded from, or Unknown for one that was not decoded
        /// from a file in a format we recognize (such as a picture from the clipboard).
        /// </summary>
        public ImageFileFormat Format
        {
            get
            {
                var rawFormat = Image.RawFormat.Guid;
                foreach (var (format, gdiFormat) in s_gdiFormats)
                {
                    if (gdiFormat.Guid == rawFormat)
                        return format;
                }
                return ImageFileFormat.Unknown;
            }
        }

        /// <summary>
        /// True if the picture's pixels are indexes into a palette of colors, rather than colors.
        /// </summary>
        public bool IsIndexed => (Image.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed;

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
            ImageUtils.HasTransparency(Image, samplePixels);

        /// <summary>
        /// Save the picture to path in the given format, trying again if the file is briefly
        /// locked. Unlike Save, this does not write Metadata into the file.
        /// </summary>
        public void SaveAs(string path, ImageFileFormat format) =>
            RobustImageIO.SaveImage(Image, path, GetImageFormat(format));

        private static ImageFormat GetImageFormat(ImageFileFormat format)
        {
            foreach (var (fileFormat, gdiFormat) in s_gdiFormats)
            {
                if (fileFormat == format)
                    return gdiFormat;
            }
            throw new ArgumentException($"Bloom cannot save a picture as {format}.");
        }

        /// <summary>
        /// Save an image to the given path, with the metadata embedded.
        /// Use the file extension of path to determine to format to save.
        /// </summary>
        /// <param name="path"></param>
        public void Save(string path)
        {
            var format = GetImageFormatForExtension(Path.GetExtension(path));
            ThrowIfDisposedOfAlready();
            SaveImageSafely(path, format);
            Metadata.Write(path);
        }

        private void SaveImageSafely(string path, ImageFormat format)
        {
            //related to preserving pixelformat (bit depth):
            //	http://stackoverflow.com/questions/7276212/reading-preserving-a-pixelformat-format48bpprgb-png-bitmap-in-net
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
            if (format.Equals(ImageFormat.Png) || format.Equals(ImageFormat.Bmp))
            {
                //The JPEG indirect saving below isn't needed for pngs and bmps, and
                // keeping it simple here prevents us from losing the bit depth of the original
                //reported in https://silbloom.myjetbrains.com/youtrack/issue/BL-2841
                Image.Save(path, format);
            }
            else
            {
                //nb: there are cases (notably http://jira.palaso.org/issues/browse/WS-34711, after cropping a jpeg) where we get out of memory if we are not operating on a copy
                using (var image = new Bitmap(Image))
                {
                    image.Save(path, format);
                }
            }
        }

        private static ImageFormat GetImageFormatForExtension(string fileExtension)
        {
            if (string.IsNullOrEmpty(fileExtension))
                throw new ArgumentException(string.Format("Bad extension: {0}", fileExtension));

            switch (fileExtension.ToLower())
            {
                case @".bmp":
                    return ImageFormat.Bmp;

                case @".gif":
                    return ImageFormat.Gif;

                case @".jpg":
                case @".jpeg":
                    return ImageFormat.Jpeg;

                case @".png":
                    return ImageFormat.Png;

                case @".tif":
                case @".tiff":
                    return ImageFormat.Tiff;

                default:
                    throw new NotImplementedException();
            }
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
                Metadata.Write(OriginalFilePath);
        }

        /// <summary>Returns if the format of the image file supports metadata</summary>
        public bool FileFormatSupportsMetadata =>
            Metadata.FileFormatSupportsMetadata(OriginalFilePath);

        // see http://www.mikekunz.com/image_file_header.html
        private static readonly (byte[] signature, string extension)[] s_imageSignatures =
        {
            (Encoding.ASCII.GetBytes("BM"), "bmp"),
            (Encoding.ASCII.GetBytes("GIF"), "gif"),
            (new byte[] { 137, 80, 78, 71 }, "png"),
            (new byte[] { 73, 73, 42 }, "tif"),
            (new byte[] { 77, 77, 42 }, "tif"),
            (new byte[] { 255, 216, 255, 224 }, "jpg"),
            (new byte[] { 255, 216, 255, 225 }, "jpg"), // jpeg canon
        };

        // Figure what extension an image file SHOULD have, based on its contents.
        // Adapted from code at https://stackoverflow.com/questions/210650/validate-image-from-file-in-c-sharp
        // by https://stackoverflow.com/users/499558/alex
        private static string GetCorrectImageExtension(string path)
        {
            byte[] bytes = new byte[10];
            using (var file = RobustFile.OpenRead(path))
            {
                file.Read(bytes, 0, 10);
            }
            foreach (var (signature, extension) in s_imageSignatures)
            {
                if (signature.SequenceEqual(bytes.Take(signature.Length)))
                    return extension;
            }

            // We can't guess, keep what it came with.
            return Path.GetExtension(path);
        }

        private static Image LoadImageWithoutLocking(string path, out string tempPath)
        {
            /*          1) Naïve approach:  locks until the image is dispose of some day, which is counter-intuitive to me
                              return Image.FromFile(path);

                        2) Contrary to the docs on Image.FromStream ("You must keep the stream open for the lifetime of the Image."),
                            MSDN http://support.microsoft.com/kb/309482 suggests the following work-around
                            using (var fs = new System.IO.FileStream(path, FileMode.Open, FileAccess.Read))
                            {
                                return Image.FromStream(fs);
                            }
            */

            //But note, it's not clear if (2) will very occasionally die with "out of memory": http://jira.palaso.org/issues/browse/BL-199
            // Note: if the FileStream is closed, attempts to modify the image result in an "out of memory" error.

            //3) Use a temp file, which remains locked, but no one notices because the original file is unlocked.

            var leakMe = TempFile.WithExtension(GetCorrectImageExtension(path));
            RobustFile.Copy(path, leakMe.Path, true);
            //we output the tempPath so that the caller can clean it up later
            tempPath = leakMe.Path;

            //Note, Image.FromFile(some 8 bit or 48 bit png) will always give you a 32 bit image.
            //See http://stackoverflow.com/questions/7276212/reading-preserving-a-pixelformat-format48bpprgb-png-bitmap-in-net
            //There is a second argument here, useEmbeddedColorManagement, that is said to preserve it if set to true, but it doesn't work.

            try
            {
                return Image.FromFile(leakMe.Path, true);
            }
            catch (OutOfMemoryException e)
            {
                // very often means really that the image file is corrupt.
                // We'll try to diagnose that by attempting to get metadata. If that throws (probably TagLib.CorruptFileException),
                // assume it's a better indication of the problem.
                var metadata = RobustFileIO.MetadataFromFileAsNamed(path);
                if (metadata.IsOutOfMemoryPlausible(e))
#pragma warning disable CA2200
                    // ReSharper disable once PossibleIntendedRethrow
                    throw e; // Deliberately NOT just "throw", that loses the extra information IsOutOfMemoryPlausible added to the exception.
#pragma warning restore CA2200
                throw new TagLib.CorruptFileException(
                    "File could not be read and is possibly corrupted",
                    e
                );
            }
        }

        /// <summary>
        /// Load a picture and its metadata from a file, without locking the file: the picture is
        /// read from a temporary copy, which Dispose deletes. A picture whose EXIF data says it is
        /// rotated or mirrored is turned the right way up.
        /// </summary>
        public static BloomImage FromFile(string path)
        {
            string tempPath;
            var i = new BloomImage
            {
                Image = LoadImageWithoutLocking(path, out tempPath),
                OriginalFilePath = path,
                Metadata = RobustFileIO.MetadataFromFileAsNamed(tempPath),
                _tempFilePath = tempPath,
            };
            NormalizeImageOrientation(i);
            return i;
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
                // Odd type to catch... but it seems that Image.FromFile (which is called in the bowels of BloomImage.FromFile)
                // throws OutOfMemoryException when the file is inaccessible.
                // See http://stackoverflow.com/questions/2610416/is-there-a-reason-image-fromfile-throws-an-outofmemoryexception-for-an-invalid-i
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
                // BloomImage.SaveImageSafely can also throw ApplicationExceptions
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
        /// If the image contains metadata indicating that it is mirrored or rotated,
        /// convert it to normal orientation (and remove the metadata).
        /// </summary>
        /// <param name="i"></param>
        private static void NormalizeImageOrientation(BloomImage i)
        {
            var img = i.Image;
            if (Array.IndexOf(img.PropertyIdList, 274) > -1)
            {
                var orientation = (int)img.GetPropertyItem(274).Value[0];
                switch (orientation)
                {
                    case 1:
                        // No rotation required.
                        break;
                    case 2:
                        img.RotateFlip(RotateFlipType.RotateNoneFlipX);
                        break;
                    case 3:
                        img.RotateFlip(RotateFlipType.Rotate180FlipNone);
                        break;
                    case 4:
                        img.RotateFlip(RotateFlipType.Rotate180FlipX);
                        break;
                    case 5:
                        img.RotateFlip(RotateFlipType.Rotate90FlipX);
                        break;
                    case 6:
                        img.RotateFlip(RotateFlipType.Rotate90FlipNone);
                        break;
                    case 7:
                        img.RotateFlip(RotateFlipType.Rotate270FlipX);
                        break;
                    case 8:
                        img.RotateFlip(RotateFlipType.Rotate270FlipNone);
                        break;
                }
                // This EXIF data is now invalid and should be removed.
                img.RemovePropertyItem(274);
            }
            i.Metadata.NormalizeOrientation(); // remove it from metadata too.
        }

        /// <summary>
        /// The file this image was loaded from, if FromFile made it; null otherwise.
        /// Metadata changes are saved back to this file.
        /// </summary>
        public string OriginalFilePath { get; private set; }

        /// <summary>
        /// Release the picture and delete the temporary copy that FromFile made.
        /// </summary>
        public void Dispose()
        {
            if (_disposed)
                return;

            // The Image setter disposes the image it replaces.
            Image = null;

            if (!string.IsNullOrEmpty(_tempFilePath))
            {
                try
                {
                    RobustFile.Delete(_tempFilePath);
                }
                catch (Exception e)
                {
                    Debug.WriteLine("Not able to delete image temp file: " + e);
                }
            }
            _disposed = true;
            GC.SuppressFinalize(this);
        }

        ~BloomImage()
        {
            // An image that holds a picture should be disposed of; one that holds none is no loss.
            // Only note the leak: an assert here would run on the finalizer thread, where it
            // crashes a test host and blocks finalization behind Bloom's assert dialog.
            if (_image != null && !_disposed)
                Debug.WriteLine("BloomImage wasn't disposed of properly: with-image.");
        }
    }
}
