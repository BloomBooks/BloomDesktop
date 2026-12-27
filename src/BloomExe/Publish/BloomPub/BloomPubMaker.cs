using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Forms;
using System.Xml;
using Bloom;
using Bloom.Book;
using Bloom.FontProcessing;
using Bloom.FreezeDoctor;
using Bloom.ImageProcessing;
using Bloom.Publish.Epub;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using Bloom.web;
using Bloom.web.controllers;
using BloomTemp;
using SIL.IO;
using SIL.Xml;

namespace Bloom.Publish.BloomPub
{
    /// <summary>
    /// This class is the beginnings of a separate place to put code for creating .bloompub files.
    /// Much of the logic is still in BookCompressor. Eventually we might move more of it here,
    /// so that making a bloompub actually starts here and calls BookCompressor.
    /// </summary>
    public static class BloomPubMaker
    {
        public const string BloomPubExtensionWithDot = ".bloompub";
        public const string kQuestionFileName = "questions.json";
        internal const string kDistributionFileName = ".distribution";
        internal const string kDistributionBloomDirect = "bloom-direct";
        internal const string kDistributionBloomWeb = "bloom-web";
        internal const string kCreatorBloom = "bloom";
        internal const string kCreatorHarvester = "harvester";
        public static string HashOfMostRecentlyCreatedBook { get; private set; }

        public static void CreateBloomPub(
            BloomPubPublishSettings settings,
            BookInfo bookInfo,
            string outputFolder,
            BookServer bookServer,
            IWebSocketProgress progress
        )
        {
            var outputPath = Path.Combine(
                outputFolder,
                Path.GetFileName(bookInfo.FolderPath) + BloomPubExtensionWithDot
            );
            BloomPubMaker.CreateBloomPub(
                settings: settings,
                outputPath: outputPath,
                bookFolderPath: bookInfo.FolderPath,
                bookServer: bookServer,
                progress: progress,
                isTemplateBook: bookInfo.IsSuitableForMakingShells
            );
        }

        public static void CreateBloomPub(
            BloomPubPublishSettings settings,
            string outputPath,
            Book.Book book,
            BookServer bookServer,
            IWebSocketProgress progress
        )
        {
            CreateBloomPub(
                settings,
                outputPath,
                bookFolderPath: book.FolderPath,
                bookServer,
                progress: progress,
                isTemplateBook: book.IsTemplateBook
            );
        }

        /// <summary>
        /// Make sure <paramref name="bloomPubPath"/> holds a BloomPUB of <paramref name="book"/>
        /// as it is now, made with <paramref name="settings"/> by <paramref name="creator"/>:
        /// reuse the one already there if it still matches (see <see cref="BloomPubCache"/>),
        /// otherwise make it again and record what it was made from. Normally the path is in
        /// <see cref="BloomPubCache.GetCacheFolder"/>. <paramref name="bookTitle"/> is only for
        /// the progress messages. Returns true if the existing BloomPUB was reused.
        /// </summary>
        public static bool GetOrCreateCachedBloomPub(
            BloomPubPublishSettings settings,
            string bloomPubPath,
            Book.Book book,
            BookServer bookServer,
            IWebSocketProgress progress,
            string bookTitle,
            string creator = kCreatorBloom
        )
        {
            var settingsKey = BloomPubCache.MakeSettingsKey(
                settings,
                creator,
                book.CollectionSettings.Subscription
            );
            if (BloomPubCache.IsCurrent(bloomPubPath, book.FolderPath, settingsKey))
            {
                progress.MessageWithoutLocalizing($"Reusing existing BloomPUB for {bookTitle}...");
                return true;
            }

            progress.MessageWithoutLocalizing($"Creating BloomPUB for {bookTitle}...");
            BloomPubCache.Delete(bloomPubPath);
            Directory.CreateDirectory(Path.GetDirectoryName(bloomPubPath));
            // Taken before making the BloomPUB, so that an edit made meanwhile counts as a change.
            var snapshot = BloomPubCache.TakeSnapshot(book.FolderPath);
            CreateBloomPub(
                settings,
                bloomPubPath,
                book.FolderPath,
                bookServer,
                progress,
                book.IsTemplateBook,
                creator: creator
            );
            BloomPubCache.RecordNewBloomPub(bloomPubPath, snapshot, settingsKey);
            return false;
        }

        // Create a BloomReader book while also creating a staging folder of its own for it and disposing of it
        public static void CreateBloomPub(
            BloomPubPublishSettings settings,
            string outputPath,
            string bookFolderPath,
            BookServer bookServer,
            IWebSocketProgress progress,
            bool isTemplateBook,
            string creator = kCreatorBloom
        )
        {
            using (var temp = PublishStaging.CreateFolder())
            {
                CreateBloomPub(
                    settings,
                    outputPath,
                    bookFolderPath,
                    bookServer,
                    progress,
                    temp,
                    creator,
                    isTemplateBook
                );
            }
        }

        /// <summary>
        /// Create a Bloom Digital book (the zipped .bloompub file) as used by BloomReader (and Bloom Library etc)
        /// </summary>
        /// <param name="settings"></param>
        /// <param name="outputPath">The path to create the zipped .bloompub output file at</param>
        /// <param name="bookFolderPath">The path to the input book</param>
        /// <param name="bookServer"></param>
        /// <param name="progress"></param>
        /// <param name="tempFolder">A temporary folder. This function will not dispose of it when done</param>
        /// <param name="creator">value for &lt;meta name="creator" content="..."/&gt; (defaults to "bloom")</param>
        /// <param name="isTemplateBook"></param>
        /// <returns>Path to the unzipped .bloompub</returns>
        public static string CreateBloomPub(
            BloomPubPublishSettings settings,
            string outputPath,
            string bookFolderPath,
            BookServer bookServer,
            IWebSocketProgress progress,
            TemporaryFolder tempFolder,
            string creator = kCreatorBloom,
            bool isTemplateBook = false
        )
        {
            // Marked at the innermost worker rather than at the publish screens, because every route to a
            // BloomPUB comes through here - including the bulk publisher and app building, which run longest.
            using var _longOperation = FreezeDoctorSupport.LongOperation("making a BloomPUB");

            // PrepareBookForBloomReader is about to modify sTheMostRecentBloomFileLocator.
            // Record the previous value so we can restore it later.
            var previousLocator = BloomFileLocator.sTheMostRecentBloomFileLocator;
            var modifiedBook = PrepareBookForBloomReader(
                settings,
                bookFolderPath,
                bookServer,
                tempFolder,
                progress,
                isTemplateBook,
                creator
            );

            // Hold the temp locator for the rest of this method so BloomServer sees the in-progress copy
            // as long as we need it. The override is disposed at the end of the method which will restore
            // whichever locator was active before we cloned the book.
            using var tempBookLocatorOverride =
                bookServer != null && modifiedBook != null
                    ? BloomFileLocator.OverrideForScope(previousLocator)
                    : null;

            // We want at least 256 for Bloom Reader, because the screens have a high pixel density. And (at the moment) we are asking for
            // 64dp in Bloom Reader.

            BookCompressor.MakeSizedThumbnail(modifiedBook, modifiedBook.FolderPath, 256);

            CreateVersionFileWithSha(
                BookStorage.FindBookHtmlInFolder(bookFolderPath),
                modifiedBook.FolderPath
            );
            CompressImages(
                modifiedBook.FolderPath,
                settings.ImagePublishSettings,
                modifiedBook.RawDom,
                modifiedBook.BookInfo.AppearanceSettings
            );
            SignLanguageApi.ProcessVideos(
                HtmlDom
                    .SelectChildVideoElements(modifiedBook.RawDom.DocumentElement)
                    .Cast<SafeXmlElement>(),
                modifiedBook.FolderPath
            );
            // BL-15848 Deduplication to save space. After publish-time media transforms so we compare the actual bloompub payload,
            // not source files that may still be resized, trimmed, or rewritten later in the pipeline.
            PublishHelper.DeDuplicateMediaFiles(modifiedBook.RawDom, modifiedBook.FolderPath);
            var newContent = XmlHtmlConverter.ConvertDomToHtml5(modifiedBook.RawDom);

            var originalBookHtmlPath = BookStorage.FindBookHtmlInFolder(modifiedBook.FolderPath);
            RobustFile.Delete(originalBookHtmlPath);
            var indexHtmPath = Path.Combine(modifiedBook.FolderPath, "index.htm");
            RobustFile.WriteAllText(indexHtmPath, newContent, Encoding.UTF8);

            BookCompressor.CompressBookDirectory(
                outputPath,
                modifiedBook.FolderPath,
                MakeFilter(modifiedBook.FolderPath),
                "",
                wrapWithFolder: false
            );

            return modifiedBook.FolderPath;
        }

        /// <summary>
        /// Make a filter suitable for passing the files a BloomPub needs.
        /// </summary>
        public static IFilter MakeFilter(string folderPath)
        {
            var filter = new BookFileFilter(folderPath)
            {
                IncludeFilesNeededForBloomPlayer = true,
                WantMusic = true,
                WantVideo = true,
                NarrationLanguages = null,
            };
            // these are artifacts of uploading book to BloomLibrary.org and not useful in BloomPubs
            filter.AlwaysReject("thumbnail-256.png");
            filter.AlwaysReject("thumbnail-70.png");
            return filter;
        }

        public static void CompressImages(
            string modifiedBookFolderPath,
            ImagePublishSettings imagePublishSettings,
            SafeXmlDocument dom,
            AppearanceSettings appearanceSettings = null
        )
        {
            var imagesToPreserveResolution = FindImagesToPreserveResolution(dom);

            var fullScreenAttr = dom.GetElementsByTagName("body")
                .Cast<SafeXmlElement>()
                .First()
                .GetAttribute("data-bffullscreenpicture");
            // Motion books in landscape mode produce an all-black background; making images
            // transparent on a black background makes line art invisible (BL-6564).
            var fullScreenBlack =
                fullScreenAttr != null
                && fullScreenAttr.IndexOf("bloomReader", StringComparison.InvariantCulture) >= 0;

            // ImagePublishSettings.MaxWidth/MaxHeight are in landscape orientation (width > height),
            // but GetDesiredImageSize expects portrait orientation, so pass Height as maxShortSide.
            var maxShortSide = (int)imagePublishSettings.MaxHeight;
            var maxLongSide = (int)imagePublishSettings.MaxWidth;

            // Cache: (lowercaseFilename, transparencyMode) → new filename, or null if unchanged.
            var processedImages = new Dictionary<(string, ImageTransparencyMode), string>();

            // Original files that have been format-converted (e.g. "photo.jpg" when it became
            // "photo_t.png"). Deletion is deferred until after all elements are processed so
            // that a second element with a different mode can still read the original.
            var pendingDeletions = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            // Files on disk that are still referenced unchanged by an already-processed element.
            // A deferred deletion must not remove a claimed file, because the earlier element's
            // style/src still points to it.
            var claimedFilenames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            using (var tempDir = PublishStaging.CreateFolder())
            {
                foreach (
                    SafeXmlElement pageDiv in dom.SafeSelectNodes(
                            "//div[contains(@class,'bloom-page')]"
                        )
                        .Cast<SafeXmlElement>()
                )
                {
                    var pageNeedsTransparent =
                        !fullScreenBlack
                        && HtmlDom.PageNeedsTransparentImages(pageDiv, appearanceSettings);

                    // Background-image style divs: ConvertImagesToBackground already ran and
                    // copied bloom-transparent/bloom-opaque from the deleted img to the div.
                    foreach (
                        var div in pageDiv
                            .SafeSelectNodes(
                                ".//div[contains(@class,'bloom-background-image-in-style-attr')]"
                            )
                            .Cast<SafeXmlElement>()
                    )
                    {
                        var style = div.GetAttribute("style") ?? "";
                        if (!style.Contains("background-image:url"))
                            continue;
                        var filename = ExtractFilenameFromBackgroundImageStyleUrl(style);
                        if (
                            string.IsNullOrEmpty(filename)
                            || imagesToPreserveResolution.Contains(filename)
                        )
                            continue;

                        var transparencyMode = GetElementTransparencyMode(
                            div,
                            pageNeedsTransparent,
                            fullScreenBlack
                        );
                        var newFilename = ProcessImageFile(
                            filename,
                            transparencyMode,
                            modifiedBookFolderPath,
                            tempDir.FolderPath,
                            maxShortSide,
                            maxLongSide,
                            processedImages,
                            pendingDeletions,
                            claimedFilenames
                        );
                        if (newFilename != null)
                            div.SetAttribute(
                                "style",
                                ReplaceBackgroundImageFilename(style, newFilename)
                            );
                    }

                    // After ConvertImagesToBackground, all content images (inside
                    // bloom-imageContainer / bloom-canvas) are already background-image divs
                    // handled by the loop above. Any remaining img elements (branding, qrcode)
                    // don't need transparency and are small enough not to require resizing here.
                }

                // Delete original files that were format-converted by some mode and are no
                // longer referenced directly. Deletion is deferred to here so that a second
                // element using a different mode can still read the original during processing.
                foreach (var fileToDelete in pendingDeletions)
                {
                    if (!claimedFilenames.Contains(fileToDelete))
                    {
                        var pathToDelete = Path.Combine(modifiedBookFolderPath, fileToDelete);
                        if (RobustFile.Exists(pathToDelete))
                            RobustFile.Delete(pathToDelete);
                    }
                }
            }
        }

        /// <summary>
        /// Determine what transparency processing an image element needs: none at all on a
        /// motion book's all-black backdrop, otherwise whatever HtmlDom.GetImageTransparencyMode
        /// decides from its CSS classes, its page's background, and whether it is a canvas overlay
        /// on a real background image.
        /// </summary>
        internal static ImageTransparencyMode GetElementTransparencyMode(
            SafeXmlElement element,
            bool pageNeedsTransparent,
            bool fullScreenBlack
        )
        {
            // Motion-book all-black backdrop: transparency makes images invisible.
            // This must win even over bloom-transparent.
            if (fullScreenBlack)
                return ImageTransparencyMode.None;
            return HtmlDom.GetImageTransparencyMode(element, pageNeedsTransparent);
        }

        /// <summary>
        /// Compress/resize a single image file, applying transparency if needed. Returns the
        /// new filename when the file format changed (e.g. jpg → png), or null when the filename
        /// is unchanged. Results are cached by (filename, mode) so the same (file, processing)
        /// pair is only handled once. Each (filename, mode) pair always processes from the
        /// original source file, so different modes never interfere with each other. When a
        /// format change occurs (e.g. jpg → png), a mode-specific suffix is added to avoid
        /// filename collisions between modes, and the original is added to
        /// <paramref name="pendingDeletions"/> rather than deleted immediately (so that a
        /// subsequent element with a different mode can still read the original).
        /// </summary>
        private static string ProcessImageFile(
            string filename,
            ImageTransparencyMode mode,
            string bookFolderPath,
            string tempFolderPath,
            int maxShortSide,
            int maxLongSide,
            Dictionary<(string, ImageTransparencyMode), string> processedImages,
            HashSet<string> pendingDeletions,
            HashSet<string> claimedFilenames
        )
        {
            var cacheKey = (filename.ToLowerInvariant(), mode);
            if (processedImages.TryGetValue(cacheKey, out var cached))
                return cached;

            // Each (filename, mode) pair always works from the original source file.
            // Different modes never follow each other's renames, so there is no cross-mode
            // interference.
            var filePath = Path.Combine(bookFolderPath, filename);
            if (
                !RobustFile.Exists(filePath)
                || !BookCompressor.CompressableImageFileExtensions.Contains(
                    Path.GetExtension(filePath).ToLowerInvariant()
                )
            )
            {
                processedImages[cacheKey] = null;
                return null;
            }

            var adjustedPath = ImageUtils.AdjustImageForDisplay(
                filePath,
                tempFolderPath,
                mode,
                maxShortSide,
                maxLongSide
            );

            string result;
            if (adjustedPath == null)
            {
                // No size/transparency change needed; the original file is used as-is.
                claimedFilenames.Add(filename);
                result = null;
            }
            else
            {
                var adjustedExt = Path.GetExtension(adjustedPath).ToLowerInvariant();

                // Whether the extension changed or not, always write to a new mode-specific
                // file and defer deletion of the original. This prevents the same-extension
                // case (e.g. PNG made transparent, or JPEG resized) from overwriting the
                // original before a later (filename, differentMode) pair has processed it.
                var modeSuffix = mode switch
                {
                    ImageTransparencyMode.Force => "_tf",
                    ImageTransparencyMode.Auto => "_t",
                    _ => "_r", // None mode: resize / format-conversion only
                };
                // The mode suffix keeps different modes apart, but two sources whose names
                // differ only by extension (e.g. "photo.jpg" and "photo.png", which the AI image
                // editor readily creates) can both come out as "photo_r.jpg" in the same mode, and
                // the book may already contain a file with that name. So we take an unused name,
                // adding a counter if necessary (e.g. "photo_r1.jpg"). See BL-16954.
                var newFilename = ImageUtils.GetUnusedFilename(
                    bookFolderPath,
                    Path.GetFileNameWithoutExtension(filename) + modeSuffix,
                    adjustedExt
                );
                RobustFile.Copy(adjustedPath, Path.Combine(bookFolderPath, newFilename));
                // Defer deletion: a later element with a different mode may still need
                // the original. The actual delete happens after all elements are processed.
                pendingDeletions.Add(filename);
                result = newFilename;
            }

            processedImages[cacheKey] = result;
            return result;
        }

        private const string kBackgroundImage = "background-image:url('"; // must match format string in HtmlDom.SetImageElementUrl()

        private static List<string> FindImagesToPreserveResolution(SafeXmlDocument dom)
        {
            var preservedImages = new List<string>();
            foreach (
                var div in dom.SafeSelectNodes(
                        "//div[contains(@class,'marginBox')]//div[contains(@class,'bloom-preserveResolution')]"
                    )
                    .Cast<SafeXmlElement>()
            )
            {
                var style = div.GetAttribute("style");
                // See comment above on this unexpected situation
                if (
                    !string.IsNullOrEmpty(style)
                    && (
                        style.Contains("bloom-backgroundImage")
                        || style.Contains("bloom-background-image-in-style-attr")
                    )
                )
                {
                    System.Diagnostics.Debug.Fail(
                        "Should not have images using background-image(url) approach in editor"
                    );
                    preservedImages.Add(ExtractFilenameFromBackgroundImageStyleUrl(style));
                }
            }
            foreach (
                var img in dom.SafeSelectNodes(
                        "//div[contains(@class,'marginBox')]//img[contains(@class,'bloom-preserveResolution')]"
                    )
                    .Cast<SafeXmlElement>()
            )
            {
                // An img @src is URL-encoded (see the encoding conventions in UrlPathString), and
                // must be decoded the matching way; HttpUtility.UrlDecode would eat a literal '+'.
                preservedImages.Add(
                    UrlPathString.CreateFromUrlEncodedString(img.GetAttribute("src")).NotEncoded
                );
            }
            return preservedImages;
        }

        /// <summary>
        /// Get the image file name out of a background-image style, e.g. "cover.jpg" from
        /// "background-image:url('cover.jpg')". Internal so a test can reach it.
        /// </summary>
        internal static string ExtractFilenameFromBackgroundImageStyleUrl(string style)
        {
            // The url in the style is URL-encoded (HtmlDom.SetImageElementUrl wrote it with
            // UrlPathString.UrlEncoded), so decode it the matching way. HttpUtility.UrlDecode is
            // NOT the matching way: it would turn a '+' in a real file name into a space (BL-3259).
            return UrlPathString
                .CreateFromUrlEncodedString(ExtractEncodedUrlFromStyle(style, out _, out _))
                .NotEncoded;
        }

        /// <summary>
        /// Return the encoded url between the quotes of a "background-image:url('...')" style,
        /// along with where in <paramref name="style"/> it starts and ends.
        /// </summary>
        private static string ExtractEncodedUrlFromStyle(string style, out int start, out int end)
        {
            // Both searches must be ordinal. Adding kBackgroundImage.Length is only right if the
            // match consumed exactly that many characters, which a culture-sensitive match need
            // not do; and under th-TH a search for a punctuation-only string such as "'"
            // "matches" right where the search starts, which would leave us with an empty file name.
            start =
                style.IndexOf(kBackgroundImage, StringComparison.Ordinal) + kBackgroundImage.Length;
            end = style.IndexOf("'", start, StringComparison.Ordinal);
            return style.Substring(start, end - start);
        }

        /// <summary>
        /// Point a "background-image:url('...')" style at a different file in the same folder,
        /// leaving the rest of the style alone.
        /// </summary>
        /// <remarks>
        /// This replaces the url outright rather than looking for the old name in the style and
        /// substituting, because the search is what used to go wrong: it encoded the old and new
        /// names with HttpUtility.UrlPathEncode, which encodes neither '%' nor '#' nor '&amp;', while
        /// the style itself was written with UrlPathString.UrlEncoded, which encodes all three. So
        /// for any such name nothing matched, the style went on naming the file that the resize
        /// had just replaced, and the image vanished from the published book (BL-16669).
        /// </remarks>
        private static string ReplaceBackgroundImageFilename(string style, string newFilename)
        {
            ExtractEncodedUrlFromStyle(style, out var start, out var end);
            return style.Substring(0, start)
                + UrlPathString.CreateFromUnencodedString(newFilename).UrlEncoded
                + style.Substring(end);
        }

        private static void CreateVersionFileWithSha(string bookFilePath, string outputDirectory)
        {
            var sha = Book.Book.ComputeHashForAllBookRelatedFiles(bookFilePath);
            var name = "version.txt"; // must match what BloomReader is looking for in NewBookListenerService.IsBookUpToDate()
            // We send the straight string without a BOM in our advertisement, so that needs to be what we write
            // in the file, otherwise, BR never recognizes that it already has the current version.
            RobustFile.WriteAllText(
                Path.Combine(outputDirectory, name),
                sha,
                new UTF8Encoding(encoderShouldEmitUTF8Identifier: false)
            );
            HashOfMostRecentlyCreatedBook = sha;
        }

        public static Dictionary<string, HashSet<string>> BloomPubFontsAndLangsUsed = null;

        public static Book.Book PrepareBookForBloomReader(
            BloomPubPublishSettings settings,
            string bookFolderPath,
            BookServer bookServer,
            TemporaryFolder temp,
            IWebSocketProgress progress,
            bool isTemplateBook,
            string creator = kCreatorBloom
        )
        {
            // The Publish tab's preview comes straight here, not through CreateBloomPub. ProcessBookApi relies
            // on this mark to keep process-book from moving the file locator that we are about to set.
            using var _longOperation = FreezeDoctorSupport.LongOperation("making a BloomPUB");

            // MakeDeviceXmatterTempBook needs to be able to copy customCollectionStyles.css etc into parent of bookFolderPath
            var htmPath = BookStorage.FindBookHtmlInFolder(bookFolderPath);
            var tentativeBookFolderPath = Path.Combine(
                temp.FolderPath,
                // Windows directory names cannot have trailing periods, but FileNameWithoutExtension can have these.  (BH-6097)
                BookStorage.SanitizeNameForFileSystem(Path.GetFileNameWithoutExtension(htmPath))
            );
            Directory.CreateDirectory(tentativeBookFolderPath);

            // MakeDeviceXmatterTempBook is about to modify sTheMostRecentBloomFileLocator.
            // Record the previous value so we can restore it later.
            var previousLocator = BloomFileLocator.sTheMostRecentBloomFileLocator;
            var modifiedBook = PublishHelper.MakeDeviceXmatterTempBook(
                bookFolderPath,
                bookServer,
                tentativeBookFolderPath,
                isTemplateBook,
                narrationLanguages: settings?.AudioLanguagesToInclude,
                wantMusic: true,
                // bloom-player has its own @font-face declarations built in for Andika which are compatible with ours.
                // Other fonts that BloomDesktop may serve need to be embedded in the .bloompub file.
                wantFontFaceDeclarations: false
            );

            // Hold the temp locator for the rest of this method so BloomServer sees the in-progress copy
            // as long as we need it. The override is disposed at the end of the method which will restore
            // whichever locator was active before we cloned the book.
            using var tempBookLocatorOverride =
                bookServer != null && modifiedBook != null
                    ? BloomFileLocator.OverrideForScope(previousLocator)
                    : null;

            modifiedBook.SetMotionAttributesOnBody(
                settings?.PublishAsMotionBookIfApplicable == true && modifiedBook.HasMotionPages
            );

            if ((settings.PublishingMedium & PublishingMediums.Video) != 0)
            {
                foreach (var page in modifiedBook.OurHtmlDom.GetPageElements())
                    page.AddClass("bloom-publish-video");
            }

            // Although usually tentativeBookFolderPath and modifiedBook.FolderPath are the same, there are some exceptions
            // In the process of bringing a book up-to-date (called by MakeDeviceXmatterTempBook), the folder path may change.
            // For example, it could change if the original folder path contains punctuation marks now deemed dangerous.
            //    The book will be moved to the sanitized version of the file name instead.
            // It can also happen if we end up picking a different version of the title (i.e. in a different language)
            //    than the one written to the .htm file.
            string modifiedBookFolderPath = modifiedBook.FolderPath;

            if (
                FeatureStatus
                    .GetFeatureStatus(
                        modifiedBook.CollectionSettings.Subscription,
                        FeatureName.Game,
                        modifiedBook
                    )
                    .Enabled
            )
                ProcessQuizzes(modifiedBookFolderPath, modifiedBook.RawDom);

            // Right here, let's maintain the history of what the BloomdVersion signifies to a reader.
            // Version 1 (as opposed to no BloomdVersion field): the bookFeatures property may be
            // used to report features analytics (with earlier bloompub's, the reader must use its own logic)
            modifiedBook.Storage.BookInfo.MetaData.BloomdVersion = 1;

            modifiedBook.Storage.BookInfo.UpdateOneSingletonTag(
                "distribution",
                settings?.DistributionTag
            );
            if (!string.IsNullOrEmpty(settings?.BookshelfTag))
            {
                modifiedBook.Storage.BookInfo.UpdateOneSingletonTag(
                    "bookshelf",
                    settings.BookshelfTag
                );
            }

            if (settings?.RemoveInteractivePages ?? false)
            {
                var gameOrWidgetPages = modifiedBook
                    .GetPageElements()
                    .Where(x => x is SafeXmlElement elt && HtmlDom.IsGameOrWidgetPage(elt))
                    .ToArray();
                foreach (var page in gameOrWidgetPages)
                    page.ParentNode.RemoveChild(page);
            }

            var xmatterLangsToKeep = new HashSet<string>(
                modifiedBook.BookData.GetAllBookLanguageCodes(true, true)
            );
            if (settings?.LanguagesToInclude != null)
            {
                PublishModel.RemoveUnwantedLanguageData(
                    modifiedBook.OurHtmlDom,
                    settings.LanguagesToInclude,
                    shouldPruneXmatter: true,
                    xmatterLangsToKeep
                );
                // For 5.3, we wholesale keep all L2/L3 rules even though this might result in incorrect error messages about fonts. (BL-11357)
                // In 5.4, we hope to clean up all this font determination stuff by using a real browser to determine what is used.
                var cssLangsToKeep = new HashSet<string>(settings.LanguagesToInclude);
                cssLangsToKeep.UnionWith(xmatterLangsToKeep);
                PublishModel.RemoveUnwantedLanguageRulesFromCssFiles(
                    modifiedBook.FolderPath,
                    cssLangsToKeep
                );
                UpdatePublicationLanguageMetadataInDataDiv(
                    modifiedBook,
                    settings.LanguagesToInclude
                );
            }
            else if (
                Program.RunningHarvesterMode
                && modifiedBook.OurHtmlDom.SelectSingleNode(BookStorage.ComicalXpath) != null
            )
            {
                // This indicates that we are harvesting a book with canvas elements (Canvas Tool).
                // For books with canvas elements, we only publish a single language. This harks back to a time when we couldn't
                // store different sizes and positions for canvas elements in different languages. Now we can, but a book we're
                // harvesting doesn't necessarily have appropriate locations stored for each language. So for now we'll just
                // publish the first one.
                var languagesToInclude = new string[1] { modifiedBook.BookData.Language1.Tag };
                PublishModel.RemoveUnwantedLanguageData(
                    modifiedBook.OurHtmlDom,
                    languagesToInclude,
                    shouldPruneXmatter: true,
                    xmatterLangsToKeep
                );
                UpdatePublicationLanguageMetadataInDataDiv(modifiedBook, languagesToInclude);
            }

            // Do this after processing interactive pages, as they can satisfy the criteria for being 'blank'
            HashSet<PublishHelper.FontInfo> fontsUsed = null;
            using (var helper = new PublishHelper())
            {
                var omittedPages = new Dictionary<string, int>();
                var modifiedPageMessages = new HashSet<string>();
                helper.RemoveUnwantedContent(
                    modifiedBook.OurHtmlDom,
                    modifiedBook,
                    false,
                    omittedPages,
                    modifiedPageMessages,
                    settings.PublishingMedium,
                    keepPageLabels: settings?.WantPageLabels ?? false
                );
                var warningMessages = PublishHelper.MakePagesRemovedWarnings(omittedPages);
                warningMessages.AddRange(modifiedPageMessages);
                PublishHelper.SendBatchedWarningMessagesToProgress(warningMessages, progress);
                fontsUsed = helper.FontsUsed;
                BloomPubFontsAndLangsUsed = helper.FontsAndLangsUsed;
            }
            if (!modifiedBook.IsTemplateBook)
            {
                if (settings?.LanguagesToInclude == null)
                    modifiedBook.RemoveBlankPages(null);
                else
                {
                    var languagesToInclude = new HashSet<string>(settings.LanguagesToInclude);
                    if (xmatterLangsToKeep != null)
                        languagesToInclude.UnionWith(xmatterLangsToKeep);
                    modifiedBook.RemoveBlankPages(languagesToInclude);
                }
            }

            // See https://issues.bloomlibrary.org/youtrack/issue/BL-6835.
            RemoveInvisibleImageElements(modifiedBook);
            modifiedBook.Storage.CleanupUnusedSupportFiles( /*isForPublish:*/
                true,
                settings?.AudioLanguagesToExclude
            );
            if (
                !modifiedBook.IsTemplateBook
                && RobustFile.Exists(Path.Combine(modifiedBookFolderPath, "placeHolder.png"))
            )
                RobustFile.Delete(Path.Combine(modifiedBookFolderPath, "placeHolder.png"));
            modifiedBook.RemoveObsoleteAudioMarkup();

            // We want these to run after RemoveUnwantedContent() so that the metadata will more accurately reflect
            // the subset of contents that are included in the .bloompub
            // Note that we generally want to disable features here, but not enable them, especially while
            // running harvester!  See https://issues.bloomlibrary.org/youtrack/issue/BL-8995.
            // BloomReader and BloomPlayer are not using the SignLanguage feature, and it's misleading to
            // assume the existence of videos implies sign language.  There is a separate "Video" feature
            // now that gets set automatically.  (Automated setting of the Blind feature is imperfect, but
            // more meaningful than trying to automate sign language just based on one video existing.)
            var enableSignLanguage = modifiedBook.BookInfo.MetaData.Feature_SignLanguage;
            modifiedBook.UpdateMetadataFeatures(
                isSignLanguageEnabled: enableSignLanguage,
                isTalkingBookEnabled: true, // talkingBook is only ever set automatically as far as I can tell.
                allowedLanguages: null // allow all because we've already filtered out the unwanted ones from the dom above.
            );

            modifiedBook.SetAnimationDurationsFromAudioDurations();

            modifiedBook.OurHtmlDom.SetMedia("bloomReader");
            modifiedBook.OurHtmlDom.AddOrReplaceMetaElement("bloom-digital-creator", creator);
            EmbedFonts(
                modifiedBook,
                progress,
                fontsUsed,
                FontFileFinder.GetInstance(Program.RunningUnitTests)
            );

            var bookFile = BookStorage.FindBookHtmlInFolder(modifiedBook.FolderPath);
            StripImgIfWeCannotFindFile(modifiedBook.RawDom, bookFile);
            StripContentEditableAndTabIndex(modifiedBook.RawDom);
            InsertReaderStylesheet(modifiedBook.RawDom);
            RobustFile.Copy(
                FileLocationUtilities.GetFileDistributedWithApplication(
                    BloomFileLocator.BrowserRoot,
                    "publish",
                    "ReaderPublish",
                    "readerStyles.css"
                ),
                Path.Combine(modifiedBookFolderPath, "readerStyles.css"),
                overwrite: true
            );
            ConvertImagesToBackground(modifiedBook.RawDom);
            ConvertCoverLinkToRealPageId(modifiedBook);

            AddDistributionFile(modifiedBookFolderPath, creator, settings);
            modifiedBook.Save(true);

            return modifiedBook;
        }

        private static void UpdatePublicationLanguageMetadataInDataDiv(
            Book.Book modifiedBook,
            IEnumerable<string> languagesToInclude
        )
        {
            var languages = OrderPublicationLanguages(modifiedBook, languagesToInclude);
            if (!languages.Any())
                return;

            var metadataLanguage = modifiedBook.BookData.MetadataLanguage1Tag;
            var languageNames = languages.Select(tag =>
                modifiedBook.CollectionSettings.GetLanguageName(tag, metadataLanguage)
            );
            SetDataBookValueInDataDiv(
                modifiedBook.RawDom,
                "languagesOfBook",
                string.Join(", ", languageNames)
            );
            SetDataBookValueInDataDiv(modifiedBook.RawDom, "contentLanguage1", languages[0]);
            // I'm not sure this is exactly right in every case...for example, I think sometimes
            // we purposely have contentLangauge2 be the same as contentLanguage1,
            // but setting these values at all is 'extra credit' because Bloom Player currently
            // only uses contentLanguage1. It's not obvious to me what they really should be
            // if the publication process has modified the original langauges of the book.
            SetDataBookValueInDataDiv(
                modifiedBook.RawDom,
                "contentLanguage2",
                languages.Length > 1 ? languages[1] : ""
            );
            SetDataBookValueInDataDiv(
                modifiedBook.RawDom,
                "contentLanguage3",
                languages.Length > 2 ? languages[2] : ""
            );
        }

        internal static string[] OrderPublicationLanguages(
            Book.Book modifiedBook,
            IEnumerable<string> languagesToInclude
        )
        {
            var includedLanguages = languagesToInclude
                .Where(tag => !string.IsNullOrWhiteSpace(tag))
                .Distinct()
                .ToArray();
            if (!includedLanguages.Any())
                return includedLanguages;

            var includedLanguageSet = new HashSet<string>(includedLanguages);
            var preferredLanguages = modifiedBook.BookData.GetAllBookLanguageCodes();
            var orderedLanguages = preferredLanguages
                .Where(includedLanguageSet.Contains)
                .Concat(
                    includedLanguages
                        .Where(tag => !preferredLanguages.Contains(tag))
                        .OrderBy(tag => tag, StringComparer.Ordinal)
                )
                .ToArray();
            return orderedLanguages;
        }

        private static void SetDataBookValueInDataDiv(
            SafeXmlDocument dom,
            string dataBookKey,
            string value
        )
        {
            var dataDiv = dom.SelectSingleNode("//div[@id='bloomDataDiv']") as SafeXmlElement;
            if (dataDiv == null)
                return;

            var dataNode = dataDiv
                .SafeSelectNodes($"div[@data-book='{dataBookKey}']")
                .Cast<SafeXmlElement>()
                .FirstOrDefault();

            if (dataNode == null)
            {
                dataNode = dom.CreateElement("div");
                dataNode.SetAttribute("data-book", dataBookKey);
                dataNode.SetAttribute("lang", "*");
                dataDiv.AppendChild(dataNode);
            }

            dataNode.InnerText = value ?? "";
        }

        private static void ConvertCoverLinkToRealPageId(Book.Book book)
        {
            var coverLinks = book.RawDom.SafeSelectNodes("//a[@href='#cover']");
            if (coverLinks.Length == 0)
                return;
            var coverPage = book.RawDom.SelectSingleNode(
                "//div[@id and contains(@class, 'outsideFrontCover')]"
            );
            if (coverPage == null)
                return;
            var coverPageId = coverPage.GetAttribute("id");
            foreach (var anchor in coverLinks.Cast<SafeXmlElement>())
            {
                anchor.SetAttribute("href", "#" + coverPageId);
            }
        }

        /// <summary>
        /// Add a `.distribution` file to the zip which will be reported on for analytics from Bloom Reader.
        /// See https://issues.bloomlibrary.org/youtrack/issue/BL-8875.
        /// </summary>
        private static void AddDistributionFile(
            string bookFolder,
            string creator,
            BloomPubPublishSettings settings
        )
        {
            string distributionValue;
            switch (creator)
            {
                case kCreatorHarvester:
                    distributionValue = kDistributionBloomWeb;
                    break;
                case kCreatorBloom:
                    distributionValue = kDistributionBloomDirect;
                    if (settings != null && !string.IsNullOrEmpty(settings.DistributionTag))
                        distributionValue = settings.DistributionTag;
                    break;
                default:
                    throw new ArgumentException("Unknown creator", creator);
            }
            RobustFile.WriteAllText(
                Path.Combine(bookFolder, kDistributionFileName),
                distributionValue
            );
        }

        private static void ProcessQuizzes(string bookFolderPath, SafeXmlDocument bookDom)
        {
            var jsonPath = Path.Combine(bookFolderPath, kQuestionFileName);
            var questionPages = bookDom.SafeSelectNodes(
                "//html/body/div[contains(@class, 'bloom-page') and contains(@class, 'questions')]"
            );
            var questions = new List<QuestionGroup>();
            foreach (var page in questionPages.Cast<SafeXmlElement>().ToArray())
            {
                ExtractQuestionGroups(page, questions);
                page.ParentNode.RemoveChild(page);
            }

            var quizPages = bookDom.SafeSelectNodes(
                "//html/body/div[contains(@class, 'bloom-page') and contains(@class, 'simple-comprehension-quiz')]"
            );
            foreach (var page in quizPages.Cast<SafeXmlElement>().ToArray())
                AddQuizQuestionGroup(page, questions);
            var builder = new StringBuilder("[");
            foreach (var question in questions)
            {
                if (builder.Length > 1)
                    builder.Append(",\n");
                builder.Append(question.GetJson());
            }

            builder.Append("]");
            RobustFile.WriteAllText(jsonPath, builder.ToString());
        }

        // Given a page built using the new simple-comprehension-quiz template, generate JSON to produce the same
        // effect (more-or-less) in BloomReader 1.x. These pages are NOT deleted like the old question pages,
        // so we need to mark the JSON onlyForBloomReader1 to prevent BR2 from duplicating them.
        private static void AddQuizQuestionGroup(SafeXmlElement page, List<QuestionGroup> questions)
        {
            var questionElts = page.SafeSelectNodes(
                ".//div[contains(@class, 'bloom-editable') and contains(@class, 'bloom-content1') and contains(@class, 'QuizQuestion-style')]"
            );
            var answerElts = page.SafeSelectNodes(
                    ".//div[contains(@class, 'bloom-editable') and contains(@class, 'bloom-content1') and contains(@class, 'QuizAnswer-style')]"
                )
                .Cast<SafeXmlElement>()
                .Where(a => !string.IsNullOrWhiteSpace(a.InnerText));
            if (questionElts.Length == 0 || !answerElts.Any())
            {
                return;
            }

            var questionElt = questionElts[0];
            if (string.IsNullOrWhiteSpace(questionElt.InnerText))
                return;
            var lang = questionElt.GetAttribute("lang");
            if (string.IsNullOrEmpty(lang))
                return; // paranoia, bloom-editable without lang should not be content1

            var group = new QuestionGroup() { lang = lang, onlyForBloomReader1 = true };
            var question = new Question()
            {
                question = questionElt.InnerText.Trim(),
                answers = answerElts
                    .Select(a => new Answer()
                    {
                        text = a.InnerText.Trim(),
                        correct = (
                            (a.ParentNode?.ParentNode as SafeXmlElement)?.GetAttribute("class")
                            ?? ""
                        ).Contains("correct-answer"),
                    })
                    .ToArray(),
            };
            group.questions = new[] { question };

            questions.Add(group);
        }

        private static void StripImgIfWeCannotFindFile(SafeXmlDocument dom, string bookFile)
        {
            var folderPath = Path.GetDirectoryName(bookFile);
            foreach (
                var imgElt in dom.SafeSelectNodes("//img[@src]").Cast<SafeXmlElement>().ToArray()
            )
            {
                // As of BL-15441, we use css rather than real files to display placeholders, but we still mark the img elements with src="placeHolder.png".
                // Don't strip such img elements here - we want them to persist in template books. For other books we
                // are already removing them in PublishHelper.RemoveUnwantedContent.
                string src = imgElt.GetAttribute("src");
                if (ImageUtils.IsPlaceholderImageFilename(src))
                    continue;
                if (src.StartsWith("data:", StringComparison.Ordinal))
                    continue;
                var file = UrlPathString.CreateFromUrlEncodedString(src).PathOnly.NotEncoded;
                if (!RobustFile.Exists(Path.Combine(folderPath, file)))
                {
                    imgElt.ParentNode.RemoveChild(imgElt);
                }
            }
        }

        private static void StripContentEditableAndTabIndex(SafeXmlDocument dom)
        {
            foreach (
                var editableElt in dom.SafeSelectNodes("//div[@contenteditable]")
                    .Cast<SafeXmlElement>()
            )
                editableElt.RemoveAttribute("contenteditable");

            // For some reason Bloom adds tabindex="0" to bloom-editables and for some reason we remove them
            // when we go to publish (neither reason are clear to me; "saving space" for the latter?). In any case,
            // we need to keep the tabindex on translationGroups so we preserve audio playback order.
            const string tabindexXpath =
                "//div[@tabindex and not(contains(concat(' ', @class, ' '), ' bloom-translationGroup '))]";
            foreach (var tabIndexDiv in dom.SafeSelectNodes(tabindexXpath).Cast<SafeXmlElement>())
                tabIndexDiv.RemoveAttribute("tabindex");
        }

        /// <summary>
        /// Find every place in the html file where an img element is nested inside a div with class bloom-imageContainer
        /// or bloom-canvas. (In normal BE operation, bloom-canvases in pages being edited don't have direct img children,
        /// but pages that have never been edited by 6.2 might have, and by the stage
        /// this method is called, we've already converted to the publish format where background images are really cropped
        /// and are direct children of the bloom-canvas).
        /// Convert the img into a background image of the parent div.
        /// Specifically, make the following changes:
        /// - Copy any data-x attributes from the img element to the div
        /// - Convert the src attribute of the img to style="background-image:url('...')" (with the same source) on the parent div
        ///    (any pre-existing style attribute on the div is lost)
        /// - Add the class bloom-background-image-in-style-attr to the div
        ///    (6.1 and earlier used bloom-backgroundImage, but 6.2 started using that class for background canvas elements.
        ///    so we're now using a different one for this publishing change.)
        /// - delete the img element
        /// (See oldImg and newImg in unit test CompressBookForDevice_ImgInImgContainer_ConvertedToBackground for an example).
        /// </summary>
        internal static void ConvertImagesToBackground(SafeXmlDocument dom)
        {
            foreach (
                var imgContainer in dom.SafeSelectNodes(
                        "//div[contains(@class, 'bloom-imageContainer') or contains(@class, 'bloom-canvas')]"
                    )
                    .Cast<SafeXmlElement>()
                    .ToArray()
            )
            {
                var img =
                    imgContainer.ChildNodes.FirstOrDefault(n =>
                        n is SafeXmlElement && n.Name == "img"
                    ) as SafeXmlElement;
                if (img == null || string.IsNullOrEmpty(img.GetAttribute("src")))
                    continue;
                // The filename should be already urlencoded since src is a url.
                var src = img.GetAttribute("src");
                HtmlDom.SetImageElementUrl(
                    imgContainer,
                    UrlPathString.CreateFromUrlEncodedString(src)
                );
                foreach (var attr in img.AttributePairs)
                {
                    if (attr.Name.StartsWith("data-", StringComparison.Ordinal))
                        imgContainer.SetAttribute(attr.Name, attr.Value);
                }

                var classesToAdd = " bloom-background-image-in-style-attr";
                // Preserve the user's explicit transparency overrides so FindImagesNeedingTransparency
                // can still read them after the img element is deleted below.
                if (img.HasClass("bloom-transparent"))
                    classesToAdd += " bloom-transparent";
                else if (img.HasClass("bloom-opaque"))
                    classesToAdd += " bloom-opaque";
                // This is a nasty special case; see BL-11712. This class causes images to grow to
                // cover the container, so when we convert to a background image, somehow we need to
                // do the same thing. If we have other similar classes we will have to do it again,
                // and again have two equivalent rules. Maybe we can eventually get rid of converting
                // to background image? Why did we want to, anyway?? Maybe we can copy all classes from
                // the img? But we'd still need duplicate rules.
                if (img.HasClass("bloom-imageObjectFit-cover"))
                    classesToAdd += " bloom-imageObjectFit-cover";
                else
                {
                    // See BL-16173 for this additional special case which may be even nastier.
                    // If the image is hosted in a bloom-canvas instead of a bloom-imageContainer,
                    // double-check that it is also in a bloom-page with coverColor and bloom-customLayout.
                    // If so, we need to add the same class to the imgContainer div to ensure that the
                    // image will cover the whole canvas.
                    var classes = imgContainer.GetClasses();
                    if (
                        classes.Contains("bloom-canvas")
                        && !classes.Contains("bloom-imageContainer")
                    )
                    {
                        for (
                            var parent = imgContainer.ParentElement;
                            parent != null;
                            parent = parent.ParentElement
                        )
                        {
                            var parentClasses = parent.GetClasses();
                            if (parentClasses.Contains("bloom-page"))
                            {
                                if (
                                    parentClasses.Contains("coverColor")
                                    && parentClasses.Contains("bloom-customLayout")
                                )
                                    classesToAdd += " bloom-imageObjectFit-cover";
                                break; // no reason to go any higher than the page
                            }
                        }
                    }
                }

                imgContainer.SetAttribute(
                    "class",
                    imgContainer.GetAttribute("class") + classesToAdd
                );
                imgContainer.RemoveChild(img);
            }
        }

        private static void InsertReaderStylesheet(SafeXmlDocument dom)
        {
            var link = dom.CreateElement("link");
            dom.GetOrCreateElement("html", "head").AppendChild(link);
            link.SetAttribute("rel", "stylesheet");
            link.SetAttribute("href", "readerStyles.css");
            link.SetAttribute("type", "text/css");
        }

        /// <summary>
        /// Remove image elements that are invisible due to the book's layout orientation.
        /// </summary>
        /// <remarks>
        /// This code is temporary for Version4.5.  Version4.6 extensively refactors the
        /// electronic publishing code to combine ePUB and BloomReader preparation as much
        /// as possible.
        /// </remarks>
        private static void RemoveInvisibleImageElements(Book.Book book)
        {
            var isLandscape = book.GetLayout().SizeAndOrientation.IsLandScape;
            foreach (
                var img in book.RawDom.SafeSelectNodes("//img").Cast<SafeXmlElement>().ToArray()
            )
            {
                var src = img.GetAttribute("src");
                if (string.IsNullOrEmpty(src))
                    continue;
                var classes = img.GetAttribute("class");
                if (string.IsNullOrEmpty(classes))
                    continue;
                if (
                    isLandscape && classes.Contains("portraitOnly")
                    || !isLandscape && classes.Contains("landscapeOnly")
                )
                {
                    // Remove this img element since it shouldn't be displayed.
                    img.ParentNode.RemoveChild(img);
                }
            }
        }

        /// <summary>
        /// Given a book, typically one in a temporary folder made just for exporting (or testing),
        /// and given the set of fonts found while creating that book and removing hidden elements,
        /// find the files needed for those fonts.
        /// Copy the font files for the styles of that font family used in the book from the system font folder,
        /// if permitted; or post a warning in progress if we can't embed them.
        /// Create an extra css file (fonts.css) which tells the book to find the font files for those font families
        /// in the local folder, and insert a link to it into the book.
        /// </summary>
        /// <param name="fontFileFinder">use new FontFinder() for real, or a stub in testing</param>
        public static void EmbedFonts(
            Book.Book book,
            IWebSocketProgress progress,
            HashSet<PublishHelper.FontInfo> fontsWanted,
            IFontFinder fontFileFinder
        )
        {
            // "Andika" already in BR in the standard four faces, don't need to embed or make rule.
            fontsWanted.RemoveWhere(x => x.fontFamily == PublishHelper.DefaultFont);
            // We don't need to embed Andika New Basic, because Andika will handle it.
            fontsWanted.RemoveWhere( // The default Andika font will handle Andika New Basic
                x =>
                x.fontFamily == "Andika New Basic"
            );

            PublishHelper.CheckFontsForEmbedding(
                progress,
                fontsWanted,
                fontFileFinder,
                out List<string> filesToEmbed,
                out HashSet<string> badFonts
            );
            foreach (var file in filesToEmbed)
            {
                // Enhance: do we need to worry about problem characters in font file names?
                var dest = Path.Combine(book.FolderPath, Path.GetFileName(file));
                // A book imported from a .bloompub already holds the font files that it embedded.
                RobustFile.Copy(file, dest, overwrite: true);
            }
            // Create the fonts.css file, which tells the browser where to find the fonts for those families.
            var sb = new StringBuilder();
            var normalFacesAdded = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var font in fontsWanted.OrderBy(x => x.ToString()))
            {
                if (badFonts.Contains(font.fontFamily))
                    continue;
                var group = fontFileFinder.GetGroupForFont(font.fontFamily);
                if (group != null)
                {
                    EpubMaker.AddFontFace(sb, font, group, normalFacesAdded);
                }
                // We don't need (or want) a rule to use Andika instead.
                // The reader typically WILL use Andika, because we have a rule making it the default font
                // for the whole body of the document, and BloomReader always has it available.
                // However, it's possible that although we aren't allowed to embed the desired font,
                // the device actually has it installed. In that case, we want to use it.
            }
            RobustFile.WriteAllText(Path.Combine(book.FolderPath, "fonts.css"), sb.ToString());
            // Tell the document to use the new stylesheet.
            book.OurHtmlDom.EnsureStylesheetLinks("fonts.css");
            // Repair defaultLangStyles.css and other places in the output book if needed.
            if (badFonts.Any())
            {
                PublishHelper.FixCssReferencesForBadFonts(
                    book.FolderPath,
                    PublishHelper.DefaultFont,
                    badFonts
                );
                PublishHelper.FixXmlDomReferencesForBadFonts(
                    book.OurHtmlDom.RawDom,
                    PublishHelper.DefaultFont,
                    badFonts
                );
            }
        }

        /// <summary>
        /// Start with a page, which should appear to the user to contain blocks like this,
        /// separated by blank lines:
        /// Question A
        /// answer1
        /// *correct answer2
        /// answer3
        ///
        /// Question B
        /// *correct answer1
        /// answer2
        /// answer3
        ///
        /// The actual html encoding will vary. Each line may be wrapped as a paragraph, or there might be br-type line breaks.
        /// We want to make json like this for each question:
        /// {"question":"Question", "answers": [{"text":"answer1"}, {"text":"correct answer", "correct":true}, {"text":"answer2"}]},
        /// </summary>
        public static void ExtractQuestionGroups(
            SafeXmlElement page,
            List<QuestionGroup> questionGroups
        )
        {
            foreach (
                SafeXmlElement source in page.SafeSelectNodes(
                    ".//div[contains(@class, 'bloom-editable')]"
                )
            )
            {
                var lang = source.GetAttribute("lang") ?? "";
                if (String.IsNullOrEmpty(lang) || lang == "z")
                    continue;
                var group = new QuestionGroup() { lang = lang };
                // this looks weird, but it's just driven by the test cases which are in turn collected
                // from various ways of getting the questions on the page (typing, pasting).
                // See BookReaderFileMakerTests.ExtractQuestionGroups_ParsesCorrectly()
                var separators = new[]
                {
                    "<br />",
                    "</p>",
                    // now add those may not actually show up in firefox, but are in the pre-existing
                    // unit tests, presumably with written-by-hand html?
                    "</br>",
                    "<p />",
                };
                var lines = source.InnerXml.Split(separators, StringSplitOptions.None);
                var questions = new List<Question>();
                Question question = null;
                var answers = new List<Answer>();
                foreach (var line in lines)
                {
                    var cleanLine = line.Replace("<p>", ""); // our split above just looks at the ends of paragraphs, ignores the starts.
                    // Similarly, our split above just looks at the ends of brs, ignores the starts
                    //(separate start vs. end br elements might not occur in real FF tests, see note above).
                    cleanLine = cleanLine.Replace("<br>", "");
                    cleanLine = cleanLine.Replace("\u200c", "");
                    if (String.IsNullOrWhiteSpace(cleanLine))
                    {
                        // If we've accumulated an actual question and answers, put it in the output.
                        // otherwise, we're probably just dealing with leading white space before the first question.
                        if (answers.Any())
                        {
                            question.answers = answers.ToArray();
                            answers.Clear();
                            questions.Add(question);
                            question = null;
                        }
                    }
                    else
                    {
                        var trimLine = cleanLine.Trim();
                        if (question == null)
                        {
                            // If we don't already have a question being built, this first line is the question.
                            question = new Question() { question = trimLine };
                        }
                        else
                        {
                            // We already got the question, and haven't seen a blank line since,
                            // so this is one of its answers.
                            var correct = trimLine.StartsWith("*", StringComparison.Ordinal);
                            if (correct)
                            {
                                trimLine = trimLine.Substring(1).Trim();
                            }
                            answers.Add(new Answer() { text = trimLine, correct = correct });
                        }
                    }
                }
                if (answers.Any())
                {
                    // Save the final question.
                    question.answers = answers.ToArray();
                    questions.Add(question);
                }
                if (questions.Any())
                {
                    // There may well be editable divs, especially automatically generated for active langauges,
                    // which don't have any questions. Skip them. But if we got at least one, save it.
                    group.questions = questions.ToArray();
                    questionGroups.Add(group);
                }
            }
        }
    }
}
