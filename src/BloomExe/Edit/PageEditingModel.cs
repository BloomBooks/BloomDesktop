using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Xml;
using Bloom.Api;
using Bloom.Book;
using Bloom.ImageProcessing;
using Bloom.web.controllers;
using SIL.IO;
using SIL.Progress;
using SIL.Reporting;
using SIL.Windows.Forms.ImageToolbox;
using static Bloom.Edit.PageEditingModel;
using Application = System.Windows.Forms.Application;

namespace Bloom.Edit
{
    // enhance: this is really just a single static method, so the file should be renamed
    public static class PageEditingModel
    {
        // NB: don't rename any of this without also changing the javascript recipient
        public class ImageInfoForJavascript
        {
            public string imageId;
            public string src;
            public string copyright;
            public string creator;
            public string license;
            public string undoable;
        }

        public static ImageInfoForJavascript ChangePicture(
            string bookFolderPath,
            string imageId,
            UrlPathString priorImageSrc,
            PalasoImage imageInfo,
            string pageBackgroundColor = null,
            bool undoable = false
        )
        {
            var isSameFile = IsSameFilePath(bookFolderPath, priorImageSrc, imageInfo);
            // Read before processing, which replaces a picture over the import limit with a smaller copy.
            var chosenFile = imageInfo.OriginalFilePath;
            var chosenPixels = imageInfo.Image?.Size;
            var processing = Stopwatch.StartNew();
            var imageFileName = ImageUtils.ProcessAndSaveImageIntoFolder(
                imageInfo,
                bookFolderPath,
                isSameFile
            );
            try
            {
                ImageUtils.SaveImageMetadata(
                    imageInfo,
                    Path.Combine(bookFolderPath, imageFileName)
                );
            }
            catch (Exception e)
            {
                ImageUtils.ReportImageMetadataProblem(
                    Path.Combine(bookFolderPath, imageFileName),
                    e
                );
            }
            Logger.WriteEvent(
                DescribePictureChange(
                    chosenFile,
                    chosenPixels,
                    Path.Combine(bookFolderPath, imageFileName),
                    processing.Elapsed
                )
            );
            return new ImageInfoForJavascript()
            {
                imageId = imageId,
                // imageFileName is the name of the file we just put in the book folder, so it is
                // certainly not URL-encoded. This is where BL-16669 went wrong: a real file name
                // that merely looks encoded ("photo%41.jpg") was decoded to "photoA.jpg", and the
                // src we handed the browser pointed at a file that doesn't exist.
                src = UrlPathString.CreateFromUnencodedString(imageFileName).UrlEncoded,
                copyright = imageInfo.Metadata.CopyrightNotice ?? "",
                creator = imageInfo.Metadata.Creator ?? "",
                license = imageInfo.Metadata.License?.ToString() ?? "",
                undoable = undoable.ToString().ToLowerInvariant(),
            };
        }

        /// <summary>
        /// The log line for a picture put into a book: where it came from, how big it is, what it became
        /// and how long that took. Bloom's log is often the only record of what happened just before a
        /// freeze, and without these the reader cannot tell a ten-megapixel photo from a small drawing.
        /// </summary>
        /// <param name="chosenFile">The file the person chose, or null for a picture with none.</param>
        /// <param name="chosenPixels">The picture's size as chosen, before any shrinking on import.</param>
        /// <param name="savedPath">The file the picture became in the book's folder.</param>
        /// <param name="took">How long processing and saving the picture and its metadata took.</param>
        internal static string DescribePictureChange(
            string chosenFile,
            System.Drawing.Size? chosenPixels,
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
            return $"ChangePicture: {source}, {pixels}, saved as {Path.GetFileName(savedPath)} "
                + $"({DescribeFileSize(savedPath)}) in {took.TotalMilliseconds:F0} ms";
        }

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
        /// Check whether the new image file is the same as the one we already have chosen.
        /// (or at least the same pathname in the filesystem)
        /// </summary>
        /// <remarks>
        /// See https://silbloom.myjetbrains.com/youtrack/issue/BL-2776.
        /// If the user goes out of his way to choose the exact same picture file from the
        /// original location again, a copy will still be created with a slightly revised
        /// name.  Cropping a picture also results in a new copy of the file with the
        /// revised name.  We still need a tool to remove unused picture files from a
        /// book's folder.  (ie, BL-2351)
        /// </remarks>
        private static bool IsSameFilePath(
            string bookFolderPath,
            UrlPathString src,
            PalasoImage imageInfo
        )
        {
            if (src != null)
            {
                var path = Path.Combine(bookFolderPath, src.PathOnly.NotEncoded);
                if (path == imageInfo.OriginalFilePath)
                    return true;
            }
            return false;
        }
    }
}
