using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using Bloom.ImageProcessing;
using SIL.Code;
using SIL.Core.ClearShare;
using SIL.IO;

namespace Bloom
{
    /// <summary>
    /// Provides a more robust version of various IO methods.
    /// The original intent of this class is to attempt to mitigate issues
    /// where we attempt IO but the file is locked by another application.
    /// Our theory is that some anti-virus software locks files while it scans them.
    ///
    /// There is a similar class in SIL.IO, but that handles more generic calls
    /// which would not require additional dependencies.
    /// </summary>
    public class RobustFileIO
    {
        /// <summary>
        /// True if e says a file could not be opened because something else (another program,
        /// or another part of Bloom) has it open: a Windows sharing or lock violation, as opposed
        /// to the file being bad or missing.
        /// </summary>
        public static bool IsFileInUseError(Exception e)
        {
            const int kErrorSharingViolation = 32;
            const int kErrorLockViolation = 33;
            var win32Error = e.HResult & 0xFFFF;
            return e is IOException
                && (win32Error == kErrorSharingViolation || win32Error == kErrorLockViolation);
        }

        /// <summary>
        /// Run write, which writes to the file at path. If that fails because something else has
        /// the file open, wait for the file to come free and try once more; if it does not come
        /// free, rethrow the in-use error. A file that was written recently (a picture just
        /// pasted, say) may still be held open by something else (antivirus, a thumbnailer, a sync
        /// program) for longer than libpalaso's own retries wait. RobustIO.IsFileLocked waits
        /// about five seconds for the file before saying it is still locked. (BL-17093)
        /// </summary>
        public static void RetryOnceIfFileInUse(string path, Action write)
        {
            try
            {
                write();
            }
            catch (Exception e) when (IsFileInUseError(e))
            {
                SIL.Reporting.Logger.WriteEvent(
                    $"{Path.GetFileName(path)} is in use; waiting for it to come free"
                );
                if (RobustIO.IsFileLocked(path))
                    throw;
                write();
            }
        }

        /// <summary>
        /// True if e, or an exception that e wraps (its InnerException, and so on), says that a
        /// file could not be opened because something else has it open. Libraries often wrap the
        /// error that a file open threw in one of their own.
        /// </summary>
        public static bool IsOrWrapsFileInUseError(Exception e)
        {
            for (var inner = e; inner != null; inner = inner.InnerException)
            {
                if (IsFileInUseError(inner))
                    return true;
            }
            return false;
        }

        /// <summary>
        /// Run action, which reads or writes files that another process may have open for a
        /// moment, and return its result. While it fails because something else has a file open,
        /// wait a little longer each time (up to a second) and run it again, until timeout has
        /// passed; then rethrow the in-use error. Any other error is thrown at once. action must
        /// be safe to run again after it failed. (BL-17383)
        /// </summary>
        /// <param name="what">What action works on, for the log, such as "the Bloom localization files".</param>
        /// <param name="isInUseError">Says whether an error that action threw means that a file was
        /// in use, such as IsOrWrapsFileInUseError, or a test of its own for a library that
        /// reports such an error in its own way.</param>
        public static T RetryWhileFileInUse<T>(
            Func<T> action,
            TimeSpan timeout,
            string what,
            Func<Exception, bool> isInUseError
        )
        {
            var stopwatch = Stopwatch.StartNew();
            var wait = TimeSpan.FromMilliseconds(100);
            for (var tries = 1; ; tries++)
            {
                try
                {
                    var result = action();
                    if (tries > 1)
                        SIL.Reporting.Logger.WriteEvent($"{what}: succeeded on try {tries}");
                    return result;
                }
                catch (Exception e) when (isInUseError(e) && stopwatch.Elapsed < timeout)
                {
                    if (tries == 1)
                        SIL.Reporting.Logger.WriteEvent(
                            $"{what}: a file is in use ({e.Message}); waiting for it"
                        );
                    Thread.Sleep(wait);
                    wait = TimeSpan.FromMilliseconds(Math.Min(wait.TotalMilliseconds * 2, 1000));
                }
            }
        }

        /// <summary>
        /// Get the image metadata from the file as reliably as possible.
        /// </summary>
        public static MetadataCore MetadataFromFile(string path)
        {
            var format = RobustFile.Exists(path)
                ? ImageUtils.GetImageFileFormat(path)
                : ImageFileFormat.Unknown;
            return MetadataFromFile(path, format);
        }

        /// <summary>
        /// Get the image metadata from a file whose bytes are known to be in the given format.
        /// </summary>
        public static MetadataCore MetadataFromFile(string path, ImageFileFormat format)
        {
            // Books sometimes use image files that are mislabeled: JPEG files have been given .png
            // extensions, and PNG files .jpg extensions. TagLib chooses how to read a file by its
            // extension and crashes on such a file, so a mislabeled file is read through a copy
            // with the right extension.
            var rightExtension = ImageUtils.GetExtensionForImageFileFormat(format);
            if (rightExtension == null || ImageUtils.GetImageFileFormatForExtension(path) == format)
                return MetadataFromFileAsNamed(path);
            using (var copy = TempFile.WithExtension(rightExtension))
            {
                RobustFile.Copy(path, copy.Path, true);
                return MetadataFromFileAsNamed(copy.Path);
            }
        }

        /// <summary>
        /// Get the image metadata from a file whose bytes are known to be in the given format and
        /// whose XMP says, or may say, that its picture is turned, for a picture whose pixels are
        /// upright: the metadata says so too. MetadataCore.NormalizeOrientation is not enough for
        /// such a file. It resets only the EXIF orientation, and writing the metadata then copies
        /// the XMP one back into the EXIF.
        /// </summary>
        public static MetadataCore MetadataFromFileWithTurnedXmp(
            string path,
            ImageFileFormat format
        )
        {
            using (
                var copy = TempFile.WithExtension(ImageUtils.GetExtensionForImageFileFormat(format))
            )
            {
                RobustFile.Copy(path, copy.Path, true);
                try
                {
                    using (var tagFile = (TagLib.Image.File)CreateTaglibFile(copy.Path))
                    {
                        tagFile.ImageTag.Orientation = TagLib.Image.ImageOrientation.TopLeft;
                        SaveTaglibFile(tagFile);
                    }
                }
                catch (Exception e) when (e.Source == "TagLibSharp")
                {
                    // The metadata is in a form TagLib does not know, or corrupt. The metadata
                    // returned says so in its ExceptionCaughtWhileLoading.
                }
                return MetadataFromFileAsNamed(copy.Path);
            }
        }

        /// <summary>
        /// Get the image metadata from the file, retrying while it is locked. Unlike
        /// MetadataFromFile, this trusts the file's extension, so it throws on a JPEG named .png
        /// or a PNG named .jpg.
        /// </summary>
        public static MetadataCore MetadataFromFileAsNamed(string path)
        {
            return RetryUtility.Retry(() => MetadataCore.CreateMetadataCoreFromFile(path));
        }

        /// <summary>
        /// Create a TagLib file for reading or writing image metadata, retrying if the file is
        /// temporarily locked. TagLib# keeps mutable static state that is not thread-safe (see
        /// MetadataCore.RunUnderTagLibLock in libpalaso), so this serializes the underlying
        /// TagLib.File.Create behind the same process-wide lock that libpalaso's ClearShare
        /// metadata code uses. Any Save() on the returned file must likewise go through
        /// SaveTaglibFile so that it too is serialized against all other TagLib access.
        /// </summary>
        public static TagLib.File CreateTaglibFile(string path)
        {
            return MetadataCore.RunUnderTagLibLock(() =>
                RetryUtility.Retry(() => TagLib.File.Create(path))
            );
        }

        /// <summary>
        /// Save a TagLib file (such as one obtained from <see cref="CreateTaglibFile"/>), retrying
        /// if the file is temporarily locked. Saving renders the metadata, which mutates TagLib's
        /// shared static state, so it runs under the same lock as CreateTaglibFile. Use this rather
        /// than calling file.Save() directly on a TagLib file.
        /// </summary>
        public static void SaveTaglibFile(TagLib.File file)
        {
            MetadataCore.RunUnderTagLibLock(() => RetryUtility.Retry(() => file.Save()));
        }

        /// <summary>
        /// Put the file at newPath, which must be in the same folder, in the place of the one at
        /// path, in one step: whatever goes wrong, the old file is still there, whole. That is more
        /// than RobustFile.Replace and RobustFile.Move promise, which can remove the old file and
        /// then fail to put the new one in its place.
        /// </summary>
        public static void ReplaceInOneStep(string newPath, string path)
        {
            RetryUtility.Retry(
                () =>
                {
                    // Moving over a file that something else has open fails with "access denied".
                    // So open it alone first, which fails in the way that IsFileInUseError
                    // recognizes.
                    using (File.Open(path, FileMode.Open, FileAccess.ReadWrite, FileShare.None)) { }
                    File.Move(newPath, path, overwrite: true);
                },
                memo: "Replace " + path
            );
        }

        /// <summary>
        /// Create a new file and open it for writing, with no sharing, as long as it does not
        /// already exist. Returns null if the file already exists, so callers can use this as an
        /// exclusive claim on a name (another process that tries the same name gets null). Any
        /// other failure, such as a file briefly locked by anti-virus software, is retried, and
        /// if it persists the exception is thrown.
        /// </summary>
        public static FileStream TryCreateNewExclusive(string path)
        {
            return RetryUtility.Retry(
                () =>
                {
                    try
                    {
                        // robustfile-hook: allow FileStream
                        // FileMode.CreateNew is what makes this an exclusive claim, and
                        // FileShare.None keeps every other process out while the caller holds it;
                        // RobustFile has no equivalent.
                        return new FileStream(
                            path,
                            FileMode.CreateNew,
                            FileAccess.Write,
                            FileShare.None
                        );
                    }
                    catch (IOException) when (RobustFile.Exists(path))
                    {
                        // Someone else created it first. Trying again would never succeed.
                        return null;
                    }
                },
                memo: "Create " + path
            );
        }

        /// <summary>
        /// Attempts to delete a directory once. Returns false if an exception prevents deletion,
        /// rather than retrying or throwing — suitable for best-effort cleanup during shutdown.
        /// </summary>
        public static bool TryDeleteDirectory(string path, bool recursive = false)
        {
            try
            {
                Directory.Delete(path, recursive);
                return true;
            }
            catch (Exception ex)
            {
                Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(ex);
                return false;
            }
        }
    }
}
