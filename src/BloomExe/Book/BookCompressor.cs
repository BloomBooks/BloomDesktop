using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using Bloom.Collection;
using Bloom.CollectionTab;
using Bloom.ImageProcessing;
using Bloom.SafeXml;
using Bloom.Utils;
using ICSharpCode.SharpZipLib.Core;
using ICSharpCode.SharpZipLib.Zip;
using SIL.IO;
using SIL.Xml;
using AlphaAction = ImageMagick.AlphaAction;

namespace Bloom.Book
{
    public class BookCompressor
    {
        // these image files may need to be reduced before being stored in the compressed output file
        public static readonly string[] CompressableImageFileExtensions =
        {
            ".tif",
            ".tiff",
            ".png",
            ".bmp",
            ".jpg",
            ".jpeg",
        };

        internal static void MakeSizedThumbnail(
            Book book,
            string destinationFolder,
            int heightAndWidth
        )
        {
            // If this fails to create a 'coverImage200.jpg', either the cover image is missing or it's only a placeholder.
            // If this is a new book, the file may exist already, but we want to make sure it's up-to-date.
            // If this is an older book, we need the .bloompub to have it so that Harvester will be able to access it.
            BookThumbNailer.GenerateImageForWeb(book);

            var coverImagePath = book.GetCoverImagePath();
            if (coverImagePath == null || ImageUtils.IsPlaceholderImageFilename(coverImagePath))
            {
                var blankImage = BloomFileLocator.GetFileFromDistFiles("Blank.png");
                if (RobustFile.Exists(blankImage))
                    coverImagePath = blankImage;
            }
            if (coverImagePath != null)
            {
                var thumbPath = Path.Combine(destinationFolder, "thumbnail.png");

                RuntimeImageProcessor.GenerateEBookThumbnail(
                    coverImagePath,
                    thumbPath,
                    heightAndWidth,
                    heightAndWidth,
                    System.Drawing.ColorTranslator.FromHtml(book.GetCoverColor())
                );
            }
        }

        /// <summary>
        /// Zips a directory containing a Bloom collection, along with all files and subdirectories
        /// </summary>
        /// <param name="outputPath">The location to which to create the output zip file</param>
        /// <param name="directoryToCompress">The directory to add recursively</param>
        /// <param name="dirNamePrefix">string to prefix to the zip entry name</param>
        /// <param name="forReaderTools">If True, then some pre-processing will be done to the contents of decodable
        /// and leveled readers before they are added to the ZipStream</param>
        public static void CompressCollectionDirectory(
            string outputPath,
            string directoryToCompress,
            string dirNamePrefix,
            bool forReaderTools
        )
        {
            var overrides = new Dictionary<string, byte[]>();
            var filter = new CollectionFileFilter();
            if (forReaderTools)
            {
                filter = new ReaderToolsBloomPackCollectionFileFilter();

                foreach (var folderPath in Directory.GetDirectories(directoryToCompress))
                {
                    CollectReaderTemplateBookOverrides(folderPath, overrides);
                }

                foreach (
                    var collectionFile in Directory.GetFiles(
                        directoryToCompress,
                        "*.bloomcollection"
                    )
                )
                {
                    overrides[collectionFile] = Encoding.UTF8.GetBytes(
                        GetBloomCollectionModifiedForTemplate(collectionFile)
                    );
                }
            }

            foreach (var bookFolderPath in Directory.GetDirectories(directoryToCompress))
            {
                filter.AddBookFilter(CollectionModel.MakeBloomPackBookFileFilter(bookFolderPath));
            }

            CompressDirectory(outputPath, directoryToCompress, filter, dirNamePrefix, overrides);
        }

        /// <summary>
        /// Zips a directory containing a Bloom book, along with all files and subdirectories
        /// </summary>
        /// <param name="outputPath">The location to which to create the output zip file</param>
        /// <param name="directoryToCompress">The directory to add recursively</param>
        /// <param name="filter">A BookFileFilter configured to accept the desired files</param>
        /// <param name="dirNamePrefix">string to prefix to the zip entry name</param>
        /// <param name="forReaderTools">If True, then some pre-processing will be done to the contents of decodable
        /// and leveled readers before they are added to the ZipStream</param>
        public static void CompressBookDirectory(
            string outputPath,
            string directoryToCompress,
            IFilter filter,
            string dirNamePrefix,
            bool forReaderTools = false,
            bool wrapWithFolder = true
        )
        {
            var overrides = new Dictionary<string, byte[]>();
            if (forReaderTools)
            {
                CollectReaderTemplateBookOverrides(directoryToCompress, overrides);
            }

            CompressDirectory(
                outputPath,
                directoryToCompress,
                filter,
                dirNamePrefix,
                overrides,
                wrapWithFolder
            );
        }

        /// <summary>
        /// "Collect" (collector pattern) replacements for any files in the book folder that
        /// should be modified for a reader template.
        /// </summary>
        private static void CollectReaderTemplateBookOverrides(
            string bookFolderPath,
            Dictionary<string, byte[]> overrides
        )
        {
            var htmlPath = BookStorage.FindBookHtmlInFolder(bookFolderPath);
            if (string.IsNullOrEmpty(htmlPath))
                return;
            overrides[htmlPath] = Encoding.UTF8.GetBytes(GetBookReplacedWithTemplate(htmlPath));
            var metaPath = Path.Combine(bookFolderPath, "meta.json");
            overrides[metaPath] = Encoding.UTF8.GetBytes(GetMetaJsonModfiedForTemplate(metaPath));
        }

        private static void CompressDirectory(
            string outputPath,
            string directoryToCompress,
            IFilter filter,
            string dirNamePrefix,
            Dictionary<string, byte[]> overrides = null,
            bool wrapWithFolder = true
        )
        {
            using (var fsOut = RobustFile.Create(outputPath))
            {
                using (var zipStream = new ZipOutputStream(fsOut))
                {
                    zipStream.SetLevel(9);

                    int dirNameOffset;
                    if (wrapWithFolder)
                    {
                        // zip entry names will start with the compressed folder name (zip will contain the
                        // compressed folder as a folder...we do this in bloompacks, not sure why).
                        var rootName = Path.GetFileName(directoryToCompress);
                        dirNameOffset = directoryToCompress.Length - rootName.Length;
                    }
                    else
                    {
                        // zip entry names will start with the files or directories at the root of the book folder
                        // (zip root will contain the folder contents...suitable for compressing a single book into
                        // a zip, as with .bloompub files)
                        dirNameOffset = directoryToCompress.Length + 1;
                    }
                    CompressDirectory(
                        directoryToCompress,
                        zipStream,
                        filter,
                        dirNameOffset,
                        dirNamePrefix,
                        overrides
                    );

                    zipStream.IsStreamOwner = true; // makes the Close() also close the underlying stream
                    zipStream.Close();
                }
            }
        }

        /// <summary>
        /// Adds a directory, along with all files and subdirectories, to the ZipStream.
        /// </summary>
        /// <param name="directoryToCompress">The directory to add recursively</param>
        /// <param name="zipStream">The ZipStream to which the files and directories will be added</param>
        /// <param name="dirNameOffset">This number of characters will be removed from the full directory or file path
        /// before creating the zip entry name</param>
        /// <param name="dirNamePrefix">string to prefix to the zip entry name</param>
        /// <param name="overrides">Any file whose path is found in overrides will be entered in the zip with the corresponding
        /// value instead of its actual content</param>
        private static void CompressDirectory(
            string directoryToCompress,
            ZipOutputStream zipStream,
            IFilter filter,
            int dirNameOffset,
            string dirNamePrefix,
            Dictionary<string, byte[]> overrides = null
        )
        {
            var files = Directory.GetFiles(directoryToCompress);

            foreach (var filePath in files)
            {
                if (!filter.ShouldAllow(filePath))
                    continue;

                FileInfo fi = new FileInfo(filePath);

                var entryName = dirNamePrefix + filePath.Substring(dirNameOffset); // Makes the name in zip based on the folder
                entryName = ZipEntry.CleanName(entryName); // Removes drive from name and fixes slash direction
                ZipEntry newEntry = new ZipEntry(entryName)
                {
                    // Don't try to further compress videos, audio, or certain image types, they are already compressed.
                    CompressionMethod = BloomZipFile.ShouldCompressByFiletype(filePath)
                        ? CompressionMethod.Deflated
                        : CompressionMethod.Stored,
                    DateTime = fi.LastWriteTime,
                    IsUnicodeText = true,
                };

                byte[] modifiedContent = null;

                if (overrides != null && overrides.TryGetValue(filePath, out modifiedContent))
                    newEntry.Size = modifiedContent.Length;
                else
                    newEntry.Size = fi.Length;

                zipStream.PutNextEntry(newEntry);

                if (modifiedContent != null)
                {
                    using (var memStream = new MemoryStream(modifiedContent))
                    {
                        // There is some minimum buffer size (44 was too small); I don't know exactly what it is,
                        // but 1024 makes it happy.
                        StreamUtils.Copy(
                            memStream,
                            zipStream,
                            new byte[Math.Max(modifiedContent.Length, 1024)]
                        );
                    }
                }
                else
                {
                    // Zip the file in buffered chunks
                    byte[] buffer = new byte[4096];
                    using (var streamReader = RobustFile.OpenRead(filePath))
                    {
                        StreamUtils.Copy(streamReader, zipStream, buffer);
                    }
                }

                zipStream.CloseEntry();
            }

            var folders = Directory.GetDirectories(directoryToCompress);

            foreach (var folder in folders)
            {
                CompressDirectory(
                    folder,
                    zipStream,
                    filter,
                    dirNameOffset,
                    dirNamePrefix,
                    overrides
                );
            }
        }

        private static string GetMetaJsonModfiedForTemplate(string path)
        {
            var meta = BookMetaData.FromFile(path);
            meta.IsSuitableForMakingShells = true;
            return meta.Json;
        }

        /// <summary>
        /// Remove any SubscriptionCode element content and replace any SubscriptionDescriptor element
        /// content with the text "Default".
        /// </summary>
        /// <remarks>
        /// See https://issues.bloomlibrary.org/youtrack/issue/BL-6938.
        /// </remarks>
        private static string GetBloomCollectionModifiedForTemplate(string filePath)
        {
            var dom = SafeXmlDocument.Create();
            dom.PreserveWhitespace = true;
            dom.Load(filePath);

            // we don't pass subscription info to templates
            foreach (
                var node in dom.SafeSelectNodes("//SubscriptionCode|//BrandProjectName")
                    .Cast<SafeXmlElement>()
                    .ToArray()
            )
            {
                node.RemoveAll(); // should happen at most once
            }
            return dom.OuterXml;
        }

        /// <summary>
        /// Does some pre-processing on reader files
        /// </summary>
        /// <param name="bookPath"></param>
        private static string GetBookReplacedWithTemplate(string bookPath)
        {
            //TODO: the following, which is the original code before late in 3.6, just modified the tags in the HTML
            //Whereas currently, we use the meta.json as the authoritative source.
            //TODO Should we just get rid of these tags in the HTML? Can they be accessed from javascript? If so,
            //then they will be needed eventually (as we involve c# less in the UI)
            var text = RobustFile.ReadAllText(bookPath, Encoding.UTF8);
            // Note that we're getting rid of preceding newline but not following one. Hopefully we cleanly remove a whole line.
            // I'm not sure the </meta> ever occurs in html files, but just in case we'll match if present.
            // Remove the lockedDownAsShell HTML metadata setting if present.
            var regex = new Regex(
                "\\s*<meta\\s+name=(['\\\"])lockedDownAsShell\\1 content=(['\\\"])true\\2>(</meta>)? *"
            );
            var match = regex.Match(text);
            if (match.Success)
                text = text.Substring(0, match.Index) + text.Substring(match.Index + match.Length);

            // BL-2476: Readers made from BloomPacks should have the formatting dialog disabled
            regex = new Regex(
                "\\s*<meta\\s+name=(['\\\"])pageTemplateSource\\1 content=(['\\\"])(Leveled|Decodable) Reader\\2>(</meta>)? *"
            );
            match = regex.Match(text);
            if (match.Success)
            {
                // has the lockFormatting meta tag been added already?
                var regexSuppress = new Regex(
                    "\\s*<meta\\s+name=(['\\\"])lockFormatting\\1 content=(['\\\"])(.*)\\2>(</meta>)? *"
                );
                var matchSuppress = regexSuppress.Match(text);
                if (matchSuppress.Success)
                {
                    // the meta tag already exists, make sure the value is "true"
                    if (matchSuppress.Groups[3].Value.ToLower() != "true")
                    {
                        text =
                            text.Substring(0, matchSuppress.Groups[3].Index)
                            + "true"
                            + text.Substring(
                                matchSuppress.Groups[3].Index + matchSuppress.Groups[3].Length
                            );
                    }
                }
                else
                {
                    // the meta tag has not been added, add it now
                    text = text.Insert(
                        match.Index + match.Length,
                        "\r\n    <meta name=\"lockFormatting\" content=\"true\"></meta>"
                    );
                }
            }

            return text;
        }

        internal static void CopyResizedImageFile(
            string srcPath,
            string dstPath,
            ImagePublishSettings imagePublishSettings,
            bool forUseOnColoredBackground
        )
        {
            using (var tagFile = RobustFileIO.CreateTaglibFile(srcPath))
            {
                // ImagePublishSettings.MaxWidth and MaxHeight are in landscape orientation (width > height), but
                // ImageUtils.GetDesiredImageSize() expects portrait orientation (height > width) for the maximums.
                var shownSize = ImageUtils.GetShownSize(tagFile);
                var newSize = ImageUtils.GetDesiredImageSize(
                    shownSize.Width,
                    shownSize.Height,
                    (int)imagePublishSettings.MaxHeight,
                    (int)imagePublishSettings.MaxWidth
                );
                if (srcPath != dstPath)
                    RobustFile.Copy(srcPath, dstPath);
                if (
                    ImageUtils.ResizeImageFileWithOptionalTransparency(
                        dstPath,
                        newSize,
                        false,
                        forUseOnColoredBackground,
                        tagFile
                    )
                )
                    return;
            }
            // Otherwise let BloomImage shrink the image and possibly make it transparent.
            var modifiedContent = BookCompressor.GetImageBytesForElectronicPub(
                srcPath,
                forUseOnColoredBackground,
                imagePublishSettings
            );
            RobustFile.WriteAllBytes(dstPath, modifiedContent);
        }

        /// <summary>
        /// For electronic books, we want to limit the dimensions of images since they'll be displayed
        /// on small screens.  More importantly, we want to limit the size of the image file since it
        /// will often be transmitted over slow network connections.  So rather than merely zipping up
        /// an image file, we set its dimensions to within our desired limit (currently 600x600px) and
        /// generate the bytes in the desired format.  If the original image is already small enough, we
        /// retain its dimensions.  We also make two-color or graysceale png images have transparent backgrounds if requested so
        /// that they will work for cover pages.  If neither is needed, or if transparency is not needed and
        /// the original image file is smaller than the shrunk one, the original image file bytes are returned.
        /// </summary>
        /// <remarks>
        /// A png file that is shrunk or made transparent usually gets 32-bit color even if the original
        /// file used 1-bit, 4-bit, or 8-bit color.  So .png files may come out bigger even when the
        /// dimensions shrink.
        /// </remarks>
        /// <returns>The bytes of the (possibly) adjusted image.</returns>
        internal static byte[] GetImageBytesForElectronicPub(
            string filePath,
            bool forUseOnColoredBackground,
            ImagePublishSettings imagePublishSettings
        )
        {
            var originalBytes = RobustFile.ReadAllBytes(filePath);
            using (var originalImage = BloomImage.FromFileRobustly(filePath))
            {
                var appearsToBeJpeg = ImageUtils.AppearsToBeJpeg(originalImage);
                // Making white pixels transparent for non-two-tone PNG files is not a good idea.  See BL-12570.
                // A JPEG cannot be transparent at all.
                var makeTransparent =
                    forUseOnColoredBackground
                    && !appearsToBeJpeg
                    && ImageUtils.ShouldMakeBackgroundTransparent(originalImage);
                var newSize = ImageUtils.GetDesiredImageSize(
                    originalImage.Width,
                    originalImage.Height,
                    (int)imagePublishSettings.MaxHeight,
                    (int)imagePublishSettings.MaxWidth
                );
                if (newSize == originalImage.Size && !makeTransparent)
                    return originalBytes;

                if (makeTransparent)
                    originalImage.ReplacePicture(
                        RuntimeImageProcessor.MakePngBackgroundTransparent(originalImage),
                        originalImage.Format
                    );
                ImageUtils.ScaleTo(originalImage.Picture, newSize);
                // Give the picture an alpha channel even when it is opaque, so that its PNG has
                // 32-bit color. 24-bit .png files came out in BloomReader with black
                // backgrounds (BL-5740).
                if (!appearsToBeJpeg)
                    originalImage.Picture.Alpha(AlphaAction.Set);
                originalImage.Picture.Strip();
                // Save the file in the same format as the original, and return its bytes.
                using (var tempFile = TempFile.WithExtension(Path.GetExtension(filePath)))
                {
                    originalImage.SaveAs(tempFile.Path, originalImage.Format);
                    // Copy the metadata from the original file to the new file.
                    if (!originalImage.Metadata.IsEmpty)
                        originalImage.Metadata.Write(tempFile.Path);
                    var newBytes = RobustFile.ReadAllBytes(tempFile.Path);
                    if (newBytes.Length < originalBytes.Length || makeTransparent)
                        return newBytes;
                }
            }
            return originalBytes;
        }
    }
}
