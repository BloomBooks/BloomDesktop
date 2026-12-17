// The Windows picture code here (CanGetImageFromWindowsClipboard and the two methods after it)
// is copied from libpalaso's SIL.Windows.Forms/Clipboarding/WindowsClipboard.cs
// (https://github.com/sillsdev/libpalaso).
// Copyright (c) 2025 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Windows.Forms;
using Bloom.ImageProcessing;
using SIL.IO;
using SIL.Reporting;
using SIL.Windows.Forms.Miscellaneous;

namespace Bloom.Utils
{
    /// <summary>
    /// Every clipboard read and write in Bloom's C# goes through this class
    /// (src/BloomExe/BannedSymbols.txt bans the classes it wraps).
    ///
    /// In a normal run it uses the Windows clipboard: text through libpalaso's PortableClipboard,
    /// and pictures through code copied from libpalaso's WindowsClipboard.
    /// Under --e2e (Program.RunningE2eTests) it uses an in-memory clipboard instead, which a test
    /// fills and reads through the e2e/clipboard endpoint (E2eTestingApi). So an e2e run never
    /// touches the clipboard of the Windows session it runs in: it cannot replace what the
    /// developer copied, and two e2e runs on one machine cannot change each other's clipboard.
    ///
    /// The in-memory clipboard answers the way the Windows clipboard answers for the same
    /// contents. In particular, a picture comes either from the picture itself or from a copied
    /// file or text path that names an existing picture file, as in GetImageFromWindowsClipboard.
    /// The page's own clipboard calls go through utils/bloomClipboard.ts, which uses the same
    /// in-memory clipboard under --e2e.
    /// </summary>
    public static class BloomClipboard
    {
#pragma warning disable RS0030 // This class is the one place allowed to use the clipboard classes it wraps.

        /// <summary>
        /// What the in-memory clipboard holds. Each field is one of the forms a Windows clipboard
        /// can offer at once; a field that is null is a form the clipboard does not have.
        /// </summary>
        public class E2eContents
        {
            /// <summary>Plain text.</summary>
            public string Text { get; set; }

            /// <summary>HTML, as a browser's paste event offers it (no CF_HTML header).</summary>
            public string Html { get; set; }

            /// <summary>
            /// The path of a file that holds the picture on the clipboard. A picture copied
            /// without a file (from a canvas, say) is saved to a temporary file first.
            /// </summary>
            public string PicturePath { get; set; }

            /// <summary>Copied files, as Explorer's Copy offers them.</summary>
            public string[] Files { get; set; }
        }

        private static readonly object s_lock = new object();
        private static E2eContents s_e2eContents = new E2eContents();

        // Pictures that CopyImageToClipboard had to save to disk under --e2e, kept until Bloom
        // exits because the in-memory clipboard can still name them.
        private static readonly List<TempFile> s_e2eTempPictures = new List<TempFile>();

        // The extensions CanGetImageFromWindowsClipboard accepts when it looks for a picture in a
        // copied file or a text path. They are the ones that Image.FromFile can be expected to
        // read; svg is not one of them, because System.Drawing.Image does not support it.
        private static readonly HashSet<string> s_imageExtensions = new HashSet<string>(
            StringComparer.OrdinalIgnoreCase
        )
        {
            ".jpg",
            ".jpeg",
            ".gif",
            ".png",
            ".bmp",
            ".tif",
            ".tiff",
        };

        private static bool UseE2eClipboard => Program.RunningE2eTests;

        /// <summary>
        /// Replace what the in-memory clipboard holds. Only for the e2e/clipboard endpoint, and
        /// only meaningful under --e2e.
        /// </summary>
        public static void SetE2eContents(E2eContents contents)
        {
            lock (s_lock)
                s_e2eContents = contents ?? new E2eContents();
        }

        /// <summary>What the in-memory clipboard holds. Only for the e2e/clipboard endpoint.</summary>
        public static E2eContents GetE2eContents()
        {
            lock (s_lock)
                return s_e2eContents;
        }

        /// <summary>True when the clipboard holds plain text that is not empty.</summary>
        public static bool ContainsText()
        {
            if (!UseE2eClipboard)
                return PortableClipboard.ContainsText();
            return !string.IsNullOrEmpty(GetE2eContents().Text);
        }

        /// <summary>The clipboard's plain text, or an empty string when it has none.</summary>
        public static string GetText()
        {
            if (!UseE2eClipboard)
                return PortableClipboard.GetText();
            return GetE2eContents().Text ?? "";
        }

        /// <summary>Replace whatever the clipboard holds with this plain text.</summary>
        public static void SetText(string text)
        {
            if (!UseE2eClipboard)
            {
                PortableClipboard.SetText(text);
                return;
            }
            SetE2eContents(new E2eContents { Text = text });
        }

        /// <summary>
        /// True when the clipboard holds a picture, or a copied file or a text path that names an
        /// existing picture file.
        /// </summary>
        public static bool CanGetImage()
        {
            if (!UseE2eClipboard)
                return CanGetImageFromWindowsClipboard();
            return GetE2ePicturePath(GetE2eContents(), true) != null;
        }

        /// <summary>
        /// The picture on the clipboard (see CanGetImage), or null when there is none. Throws when
        /// there is one but it cannot be loaded.
        /// </summary>
        public static BloomImage GetImageFromClipboardWithExceptions()
        {
            if (!UseE2eClipboard)
                return GetImageFromWindowsClipboard();
            var path = GetE2ePicturePath(GetE2eContents(), false);
            return path == null ? null : BloomImage.FromFileRobustly(path);
        }

        /// <summary>
        /// The picture on the clipboard (see CanGetImage), or null when there is none or it cannot
        /// be loaded.
        /// </summary>
        public static BloomImage GetImageFromClipboard()
        {
            try
            {
                return GetImageFromClipboardWithExceptions();
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// Replace whatever the clipboard holds with this picture. When the picture came from a
        /// file, the file's path goes on the clipboard beside it as text.
        /// </summary>
        public static void CopyImageToClipboard(BloomImage image)
        {
            if (!UseE2eClipboard)
            {
                CopyImageToWindowsClipboard(image);
                return;
            }
            if (image == null)
                return;
            var originalPath = image.OriginalFilePath;
            if (image.Image == null)
            {
                if (!string.IsNullOrEmpty(originalPath))
                    SetE2eContents(new E2eContents { Files = new[] { originalPath } });
                return;
            }
            if (!string.IsNullOrEmpty(originalPath))
            {
                SetE2eContents(new E2eContents { PicturePath = originalPath, Text = originalPath });
                return;
            }
            var temp = TempFile.WithExtension(".png");
            image.Image.Save(temp.Path, System.Drawing.Imaging.ImageFormat.Png);
            lock (s_lock)
                s_e2eTempPictures.Add(temp);
            SetE2eContents(new E2eContents { PicturePath = temp.Path });
        }

        /// <summary>True when the clipboard holds copied files, as Explorer's Copy puts there.</summary>
        public static bool ContainsFileDropList()
        {
            if (!UseE2eClipboard)
                return Clipboard.ContainsFileDropList();
            return GetE2eContents().Files?.Length > 0;
        }

        /// <summary>The paths of the files on the clipboard; empty when there are none.</summary>
        public static string[] GetFileDropList()
        {
            if (!UseE2eClipboard)
                return Clipboard.GetFileDropList().Cast<string>().ToArray();
            return GetE2eContents().Files ?? Array.Empty<string>();
        }

        /// <summary>
        /// Where the in-memory clipboard's picture is, looked for in the order
        /// GetImageFromWindowsClipboard looks: the picture itself, then a copied file, then a text
        /// path to a file. Null when none of these names an existing file, so a picture whose file
        /// has gone counts as no picture. As with the Windows clipboard, CanGetImage
        /// (`requirePictureExtension` true) counts only a file with a picture's extension, while
        /// pasting takes any existing file and fails if it is not a picture.
        /// </summary>
        private static string GetE2ePicturePath(E2eContents contents, bool requirePictureExtension)
        {
            if (
                !string.IsNullOrEmpty(contents.PicturePath)
                && RobustFile.Exists(contents.PicturePath)
            )
                return contents.PicturePath;
            bool Qualifies(string path) =>
                !string.IsNullOrEmpty(path)
                && path.IndexOfAny(Path.GetInvalidPathChars()) < 0
                && (!requirePictureExtension || s_imageExtensions.Contains(Path.GetExtension(path)))
                && RobustFile.Exists(path);
            var file = contents.Files?.FirstOrDefault(Qualifies);
            if (file != null)
                return file;
            return Qualifies(contents.Text) ? contents.Text : null;
        }

        /// <summary>
        /// This attempts to answer whether GetImageFromWindowsClipboard() will find something,
        /// without actually duplicating image files or filling memory with images or throwing.
        /// The idea is to have something that is fast enough to be reasonably used when polling
        /// to decide whether a Paste button should be enabled or not. Since we don't actually
        /// attempt to load files, it is not totally reliable (e.g., it will return true if the
        /// clipboard contains the text of a path to a file that claims to be
        /// a jpg but whose contents are not really), but it is a better basis for enabling a
        /// Paste button than Clipboard.ContainsImage().
        /// </summary>
        private static bool CanGetImageFromWindowsClipboard()
        {
            try
            {
                var dataObject = Clipboard.GetDataObject();
                if (dataObject == null)
                    return false;
                if (Clipboard.ContainsImage())
                {
                    return true;
                }

                // the ContainsImage() returns false when copying a PNG from MS Word
                // so here we explicitly ask for a PNG.
                if (dataObject.GetDataPresent("PNG"))
                {
                    return true;
                }

                // People can do a "copy" from the Windows Photo Viewer but what it puts on the System.Windows.Forms.Clipboard is a path, not an image
                // This is also what makes it work when the user has simply "copied" an image file in Windows Explorer.
                if (dataObject.GetDataPresent(DataFormats.FileDrop))
                {
                    // This line gets all the file paths that were selected in explorer
                    string[] files = dataObject.GetData(DataFormats.FileDrop) as string[];
                    if (files == null)
                        return false;

                    return files.Any(f =>
                        s_imageExtensions.Contains(Path.GetExtension(f)) && RobustFile.Exists(f)
                    );
                }

                if (Clipboard.ContainsText())
                {
                    var text = Clipboard.GetText();
                    var badChars = Path.GetInvalidPathChars();
                    // if path contains invalid characters, we can't get an image from it
                    // We could just let Path.GetExtension() throw an exception and catch it below, but it's a
                    // perfectly valid situation for the clipboard to contain text that is not
                    // in any way intended to be a file path, and I don't like throwing exceptions
                    // for non-exceptional situations.
                    if (text.Any(c => badChars.Contains(c)))
                        return false;
                    return !String.IsNullOrEmpty(text)
                        && s_imageExtensions.Contains(Path.GetExtension(text))
                        && RobustFile.Exists(text);
                }
            }
            catch (Exception)
            {
                // If anything goes wrong, we'll just treat it as not having an image.
                // GetImageFromWindowsClipboard would probably fail too.
                return false;
            }
            return false;
        }

        /// <summary>
        /// Put a picture on the Windows clipboard. When the picture came from a file, the file's
        /// path goes on the clipboard beside it as text; when there is a path but no picture, the
        /// path goes on as a copied file.
        /// </summary>
        private static void CopyImageToWindowsClipboard(BloomImage image)
        {
            // N.B.: BloomImage does not handle .svg files
            if (image == null)
                return;

            if (image.Image == null)
            {
                // no image, but maybe a path
                if (!string.IsNullOrEmpty(image.OriginalFilePath))
                    Clipboard.SetFileDropList(new StringCollection() { image.OriginalFilePath });
                return;
            }
            if (string.IsNullOrEmpty(image.OriginalFilePath))
            {
                Clipboard.SetImage(image.Image);
                return;
            }
            IDataObject clips = new DataObject();
            clips.SetData(DataFormats.UnicodeText, image.OriginalFilePath);
            clips.SetData(DataFormats.Bitmap, image.Image);
            // true here means that the image should remain on the System.Windows.Forms.Clipboard if the application exits
            Clipboard.SetDataObject(clips, true);
        }

        /// <summary>
        /// Try to get an image from the System.Windows.Forms.Clipboard. If there simply isn't anything on the System.Windows.Forms.Clipboard that
        /// can reasonably be interpreted as an image, return null. If there is something that makes sense
        /// as an image, but trying to load it causes an exception, let the exception propagate.
        /// Try to keep CanGetImageFromWindowsClipboard() consistent with this method, so that iff it returns true, this method will return an image.
        /// </summary>
        private static BloomImage GetImageFromWindowsClipboard()
        {
            // N.B.: BloomImage does not handle .svg files
            var dataObject = Clipboard.GetDataObject();
            if (dataObject == null)
                return null;
            Exception ex = null;
            var textData = string.Empty;
            if (dataObject.GetDataPresent(DataFormats.UnicodeText))
                textData = dataObject.GetData(DataFormats.UnicodeText) as string;

            // The order of operations here is a bit tricky.
            // We want to maintain transparency in the original image, so we need to use the PNG format.
            // Clipboard.ContainsImage() and Clipboard.GetImage() use the plain bitmap format which loses
            // transparency.  So here we explicitly ask for a PNG, and see if we can get it.
            if (dataObject.GetDataPresent("PNG"))
            {
                var o = dataObject.GetData("PNG") as Stream;
                try
                {
                    return BloomImage.FromImage(Image.FromStream(o));
                }
                catch (Exception e)
                {
                    ex = e;
                }
            }
            if (Clipboard.ContainsImage())
            {
                BloomImage plainImage = null;
                try
                {
                    plainImage = BloomImage.FromImage(Clipboard.GetImage()); // this method won't copy any metadata
                    var haveFileUrl =
                        !string.IsNullOrEmpty(textData) && RobustFile.Exists(textData);

                    // If we have an image on the System.Windows.Forms.Clipboard, and we also have text that is a valid url to an image file,
                    // use the url to create a BloomImage (which will pull in any metadata associated with the image too)
                    if (haveFileUrl)
                    {
                        var imageWithPathAndMaybeMetadata = BloomImage.FromFileRobustly(textData);
                        plainImage.Dispose(); // important: don't do this until we've successfully created the imageWithPathAndMaybeMetadata
                        return imageWithPathAndMaybeMetadata;
                    }

                    return plainImage;
                }
                catch (Exception e)
                {
                    Logger.WriteEvent(
                        "BloomClipboard.GetImageFromWindowsClipboard() failed with message "
                            + e.Message
                    );
                    if (plainImage != null)
                        return plainImage; // at worst, we should return null; if FromFile() failed, we return an image
                    throw;
                }
            }

            // People can do a "copy" from the Windows Photo Viewer but what it puts on the System.Windows.Forms.Clipboard is a path, not an image
            // This is also what makes it work when the user has simply "copied" an image file in Windows Explorer.
            if (dataObject.GetDataPresent(DataFormats.FileDrop))
            {
                // This line gets all the file paths that were selected in explorer
                string[] files = dataObject.GetData(DataFormats.FileDrop) as string[];

                return files
                    ?.Where(RobustFile.Exists)
                    .Select(path => BloomImage.FromFileRobustly(path))
                    .FirstOrDefault();
            }

            if (Clipboard.ContainsText())
            {
                var clipboardText = Clipboard.GetText();
                // robustfile-hook: allow FileStream
                // This is libpalaso's code as Bloom has always run it. The stream is never closed,
                // so the pasted file stays locked while the image lives.
                if (RobustFile.Exists(clipboardText))
                    return BloomImage.FromImage(
                        Image.FromStream(new FileStream(clipboardText, FileMode.Open))
                    );
            }

            if (ex != null)
                throw ex;

            return null;
        }
#pragma warning restore RS0030
    }
}
