using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;
using SIL.IO;
using SIL.Reporting;
using SIL.Windows.Forms.ImageToolbox;

namespace Bloom.ImageProcessing
{
    /// <summary>
    /// Currently the only processing we're doing is to make PNGs with lots of whitespace look good against our colored background pages
    /// Previously, we also shrunk images to improve performance when we were handing out file paths. Now that we are giving images
    /// over http, gecko may do well enough without the shrinking.
    /// </summary>
    public class RuntimeImageProcessor : IDisposable
    {
        private readonly BookRenamedEvent _bookRenamedEvent;
        public int TargetDimension = 500;

        // the ConcurrentDictionary is thread-safe
        private ConcurrentDictionary<string, string> _originalPathToProcessedVersionPath;

        // using a ConcurrentDictionary because there isn't a thread-safe List in .Net 4.0
        private ConcurrentDictionary<string, bool> _imageFilesToReturnUnprocessed;

        // The folder of this processor's cached files, which nothing else uses. Several Blooms can run at
        // once, sharing the temp folder, and each deletes its cache when it closes. The process id in the
        // name is how another Bloom can tell a folder left by one that was killed.
        private readonly string _cacheFolder;
        private const string kCacheFolderPrefix = "ImageCache-";
        private static readonly string s_cacheFoldersParent = Path.Combine(
            Path.GetTempPath(),
            "Bloom"
        );

        public RuntimeImageProcessor(BookRenamedEvent bookRenamedEvent)
        {
            _bookRenamedEvent = bookRenamedEvent;
            _originalPathToProcessedVersionPath = new ConcurrentDictionary<string, string>();
            _imageFilesToReturnUnprocessed = new ConcurrentDictionary<string, bool>();
            // (A folder inside "ImageCache" would not be safe: earlier versions of Bloom, which can be
            // running too, share that one and delete all of it when they close.)
            _cacheFolder = Path.Combine(
                s_cacheFoldersParent,
                $"{kCacheFolderPrefix}{Environment.ProcessId}-{Path.GetRandomFileName()}"
            );
            _bookRenamedEvent.Subscribe(OnBookRenamed);
        }

        private void OnBookRenamed(KeyValuePair<string, string> fromPathAndToPath)
        {
            // Don't pay attention to what the change was; just purge the whole cache.
            ClearAll();
        }

        /// <summary>
        /// Clear all cached image data and delete the cached files. Call when switching books
        /// or renaming a book so the next requests use fresh processing.
        /// </summary>
        public void ClearAll()
        {
            TryToDeleteCachedImages();
            _originalPathToProcessedVersionPath = new ConcurrentDictionary<string, string>();
            _imageFilesToReturnUnprocessed = new ConcurrentDictionary<string, bool>();
        }

        public void Dispose()
        {
            if (_originalPathToProcessedVersionPath == null)
                return;

            TryToDeleteCachedImages();
            _originalPathToProcessedVersionPath = null;

            if (Directory.Exists(_cacheFolder))
                RobustFileIO.TryDeleteDirectory(_cacheFolder, recursive: true);
            DeleteCacheFoldersOfDeadProcesses();

            GC.SuppressFinalize(this);
        }

        /// <summary>
        /// Delete the cache folders that a Bloom which was killed or crashed could not delete itself.
        /// </summary>
        private static void DeleteCacheFoldersOfDeadProcesses()
        {
            if (!Directory.Exists(s_cacheFoldersParent))
                return;
            // List the folders before the processes. The other way round, a Bloom that started in between
            // would have a folder here and no process in the list, and would lose its folder.
            var folders = Directory.GetDirectories(s_cacheFoldersParent, kCacheFolderPrefix + "*");
            var runningProcessIds = new HashSet<int>();
            foreach (var process in Process.GetProcesses())
            {
                using (process)
                    runningProcessIds.Add(process.Id);
            }
            foreach (var folder in folders)
            {
                var idInName = Path.GetFileName(folder)
                    .Substring(kCacheFolderPrefix.Length)
                    .Split('-')[0];
                if (int.TryParse(idInName, out var id) && !runningProcessIds.Contains(id))
                    RobustFileIO.TryDeleteDirectory(folder, recursive: true);
            }
        }

        // Deletes the files that this processor has made, but not the folder, which it goes on using.
        private void TryToDeleteCachedImages()
        {
            lock (this)
            {
                foreach (var path in _originalPathToProcessedVersionPath.Values)
                {
                    try
                    {
                        if (RobustFile.Exists(path))
                        {
                            RobustFile.Delete(path);
                            Debug.WriteLine("RuntimeImageProcessor Successfully deleted: " + path);
                        }
                    }
                    catch (Exception e)
                    {
                        Debug.WriteLine("RuntimeImageProcessor Dispose(): " + e.Message);
                    }
                }
                _originalPathToProcessedVersionPath.Clear();
            }
        }

        public string GetPathToAdjustedImage(
            string originalPath,
            bool getThumbnail = false,
            ImageTransparencyMode transparencyMode = ImageTransparencyMode.None,
            bool transparencyOnly = false
        )
        {
            //don't mess with Bloom UI images
            if (new[] { "/img/", "placeHolder", "Button" }.Any(s => originalPath.Contains(s)))
                return originalPath;

            // Each combination of processing flags needs its own cache entry.
            // transparencyOnly (Auto mode that skips resize/JPEG-conversion) gets its own prefix
            // so it doesn't collide with normal Auto entries that may have cached a JPEG conversion.
            var cacheFileName = originalPath;
            if (getThumbnail && transparencyMode == ImageTransparencyMode.Force)
                cacheFileName = "force_thumbnail_" + cacheFileName;
            else if (getThumbnail && transparencyMode == ImageTransparencyMode.Auto)
                cacheFileName = "transparent_thumbnail_" + cacheFileName;
            else if (getThumbnail)
                cacheFileName = "thumbnail_" + cacheFileName;
            else if (transparencyMode == ImageTransparencyMode.Force)
                cacheFileName = "force_" + cacheFileName;
            else if (transparencyMode == ImageTransparencyMode.Auto && transparencyOnly)
                cacheFileName = "transparent_orig_" + cacheFileName;
            else if (transparencyMode == ImageTransparencyMode.Auto)
                cacheFileName = "transparent_" + cacheFileName;

            // check if this image is in the do-not-process list
            bool test;
            if (_imageFilesToReturnUnprocessed.TryGetValue(cacheFileName, out test))
                return originalPath;

            if (getThumbnail)
                return GetPathToThumbnail(originalPath, cacheFileName, transparencyMode);

            return GetPathToAdjustedImageUnlocked(
                originalPath,
                cacheFileName,
                transparencyMode,
                transparencyOnly
            );
        }

        /// <summary>
        /// Non-thumbnail image processing: check cache under lock, run AdjustImageForDisplay
        /// OUTSIDE the lock (so different images are processed concurrently), then store under lock.
        /// If two threads race for the same image the loser discards its file.
        /// </summary>
        private string GetPathToAdjustedImageUnlocked(
            string originalPath,
            string cacheFileName,
            ImageTransparencyMode transparencyMode,
            bool transparencyOnly
        )
        {
            // Step 1: quick cache check under lock
            lock (this)
            {
                if (_originalPathToProcessedVersionPath.TryGetValue(cacheFileName, out var cached))
                {
                    if (
                        RobustFile.Exists(cached)
                        && new FileInfo(originalPath).LastWriteTimeUtc
                            <= new FileInfo(cached).LastWriteTimeUtc
                    )
                    {
                        return cached;
                    }
                    // the file has changed, remove from cache
                    _originalPathToProcessedVersionPath.TryRemove(cacheFileName, out _);
                }
            }

            // Step 2: process OUTSIDE the lock — different images run concurrently.
            var processedPath = ImageUtils.AdjustImageForDisplay(
                originalPath,
                _cacheFolder,
                transparencyMode,
                transparencyOnly: transparencyOnly
            );

            if (processedPath == null)
            {
                _imageFilesToReturnUnprocessed.TryAdd(cacheFileName, true);
                return originalPath;
            }

            // Step 3: store under lock, discarding our file if another thread got there first.
            lock (this)
            {
                if (
                    _originalPathToProcessedVersionPath.TryGetValue(cacheFileName, out var winner)
                    && RobustFile.Exists(winner)
                )
                {
                    RobustFile.Delete(processedPath);
                    return winner;
                }
                _originalPathToProcessedVersionPath.TryAdd(cacheFileName, processedPath);
                return processedPath;
            }
        }

        /// <summary>
        /// Returns the path to an 80-pixel-wide thumbnail, generating it if not cached.
        /// GenerateThumbnail runs OUTSIDE the global lock so different images can be processed
        /// concurrently. If two threads race for the same image the loser discards its file.
        /// </summary>
        private string GetPathToThumbnail(
            string originalPath,
            string cacheFileName,
            ImageTransparencyMode transparencyMode
        )
        {
            // Step 1: quick cache check under lock
            lock (this)
            {
                if (
                    _originalPathToProcessedVersionPath.TryGetValue(cacheFileName, out var cached)
                    && RobustFile.Exists(cached)
                    && new FileInfo(originalPath).LastWriteTimeUtc
                        <= new FileInfo(cached).LastWriteTimeUtc
                )
                {
                    return cached;
                }
                // stale or missing — remove so the store step can write the fresh version
                _originalPathToProcessedVersionPath.TryRemove(cacheFileName, out _);
            }

            // Step 2: generate thumbnail OUTSIDE the lock — different images run concurrently.
            // BL-1112: page thumbnail div is 80px wide, so resize to 80px.
            // Always use .png so the thumbnail file can carry an alpha channel; JPEG cannot.
            // ApplyBloomTransparencyToFile (called below) also requires a .png path.
            var pathToProcessedImage = Path.Combine(
                _cacheFolder,
                Path.GetRandomFileName() + ".png"
            );
            if (!Directory.Exists(Path.GetDirectoryName(pathToProcessedImage)))
                Directory.CreateDirectory(Path.GetDirectoryName(pathToProcessedImage));

            if (!GenerateThumbnail(originalPath, pathToProcessedImage, 80))
            {
                _imageFilesToReturnUnprocessed.TryAdd(cacheFileName, true);
                return originalPath;
            }

            if (transparencyMode != ImageTransparencyMode.None)
            {
                // Apply transparency to the PNG thumbnail in-place.
                // Force: always apply; Auto: apply only if line art.
                using var tempFile = TempFile.WithExtension(".png");
                var applied =
                    transparencyMode == ImageTransparencyMode.Force
                        ? ImageUtils.MakeTransparentBackground(pathToProcessedImage, tempFile.Path)
                        : ImageUtils.MakeTransparentBackgroundIfNeeded(
                            pathToProcessedImage,
                            tempFile.Path
                        );
                if (applied)
                    RobustFile.Copy(tempFile.Path, pathToProcessedImage, true);
            }

            // Step 3: store under lock, discarding our file if another thread got there first.
            lock (this)
            {
                if (
                    _originalPathToProcessedVersionPath.TryGetValue(cacheFileName, out var winner)
                    && RobustFile.Exists(winner)
                )
                {
                    RobustFile.Delete(pathToProcessedImage);
                    return winner;
                }
                _originalPathToProcessedVersionPath.TryAdd(cacheFileName, pathToProcessedImage);
                return pathToProcessedImage;
            }
        }

        /// <summary>
        /// Resize the image at <paramref name="originalPath"/> to at most <paramref name="newWidth"/>
        /// pixels wide, preserving aspect ratio, and save the result to
        /// <paramref name="pathToProcessedImage"/>. Transparency handling is left to the caller.
        /// </summary>
        /// <returns>false if the image is already no wider than <paramref name="newWidth"/> (no file written).</returns>
        public static bool GenerateThumbnail(
            string originalPath,
            string pathToProcessedImage,
            int newWidth
        )
        {
            using (var originalImage = PalasoImage.FromFileRobustly(originalPath))
            {
                if (originalImage.Image.Width <= newWidth)
                    return false;

                var newW = newWidth;
                // allow for proper rounding from the division
                var newH =
                    (newW * originalImage.Image.Height + (originalImage.Image.Width / 2))
                    / originalImage.Image.Width;

                using (var thumbnail = new Bitmap(newW, newH))
                using (var g = Graphics.FromImage(thumbnail))
                {
                    g.DrawImage(
                        originalImage.Image,
                        new Rectangle(0, 0, newW, newH),
                        new Rectangle(0, 0, originalImage.Image.Width, originalImage.Image.Height),
                        GraphicsUnit.Pixel
                    );
                    RobustImageIO.SaveImage(thumbnail, pathToProcessedImage);
                }
            }

            return true;
        }

        // Make a thumbnail of the input image. newWidth and newHeight are both limits; the image will not be larger than original,
        // but if necessary will be shrunk to fit within the indicated rectangle.
        public static bool GenerateEBookThumbnail(
            string coverImagePath,
            string pathToProcessedImage,
            int thumbnailWidth,
            int thumbnailHeight,
            Color backColor,
            bool padImageToRequestedSize = true
        )
        {
            if (ImageUtils.IsPlaceholderImageFilename(coverImagePath))
            {
                coverImagePath = BloomFileLocator.GetFileFromDistFiles("Blank.png");
            }
            using (var coverImage = PalasoImage.FromFileRobustly(coverImagePath))
            {
                var coverImageWidth = coverImage.Image.Width;
                var coverImageHeight = coverImage.Image.Height;

                // We want to see a small border of background color, even if the image is a photo.
                const int kborder = 1;
                var availableThumbnailWidth = thumbnailWidth - (2 * kborder);
                var availableThumbnailHeight = thumbnailHeight - (2 * kborder);

                // Calculate how big the image can be while keeping its original proportions.
                // First assume the width is the limiting factor
                var targetImageWidth =
                    (coverImageWidth > availableThumbnailWidth)
                        ? availableThumbnailWidth
                        : coverImage.Image.Width;
                var targetImageHeight = targetImageWidth * coverImageHeight / coverImageWidth;

                // if actually the height is the limiting factor, maximize height and re-compute the width
                if (targetImageHeight > availableThumbnailHeight)
                {
                    targetImageHeight = availableThumbnailHeight;
                    targetImageWidth = targetImageHeight * coverImageWidth / coverImageHeight;
                }

                // pad to center the cover image
                var horizontalPadding = (availableThumbnailWidth - targetImageWidth) / 2;
                var verticalPadding = (availableThumbnailHeight - targetImageHeight) / 2;
                if (!padImageToRequestedSize)
                {
                    horizontalPadding = 0;
                    verticalPadding = 0;
                }
                var destRect = new Rectangle(
                    kborder + horizontalPadding,
                    kborder + verticalPadding,
                    targetImageWidth,
                    targetImageHeight
                );

                // the decision here is just a heuristic based on the observation that line-drawings seem to look better in nice square block of color,
                // while full-color (usually jpeg) books look better with a thin (or no) border. We could put this under user control eventually.

                Rectangle backgroundAndBorderRect;
                var appearsToBeJpeg = ImageUtils.AppearsToBeJpeg(coverImage);
                if (appearsToBeJpeg || !padImageToRequestedSize)
                {
                    backgroundAndBorderRect = destRect;
                    backgroundAndBorderRect.Inflate(kborder * 2, kborder * 2);
                }
                else
                {
                    // or, if we decide to always deliver the full thing:
                    backgroundAndBorderRect = new Rectangle(0, 0, thumbnailWidth, thumbnailHeight);
                }
                var newWidth = thumbnailWidth;
                var newHeight = thumbnailHeight;
                if (!padImageToRequestedSize)
                {
                    newWidth = Math.Min(newWidth, targetImageWidth + kborder * 2);
                    newHeight = Math.Min(newHeight, targetImageHeight + kborder * 2);
                }

                using (var thumbnail = new Bitmap(newWidth, newHeight))
                using (var g = Graphics.FromImage(thumbnail))
                using (var brush = new SolidBrush(backColor))
                {
                    g.FillRectangle(brush, backgroundAndBorderRect);

                    var shouldMakeTransparent =
                        !appearsToBeJpeg && ImageUtils.ShouldMakeBackgroundTransparent(coverImage);
                    if (shouldMakeTransparent)
                    {
                        using (
                            var transparentImage = (Bitmap)MakePngBackgroundTransparent(coverImage)
                        )
                        {
                            g.DrawImage(
                                transparentImage,
                                destRect,
                                0,
                                0,
                                transparentImage.Width,
                                transparentImage.Height,
                                GraphicsUnit.Pixel
                            );
                        }
                    }
                    else
                    {
                        g.DrawImage(
                            coverImage.Image,
                            destRect,
                            0,
                            0,
                            coverImageWidth,
                            coverImageHeight,
                            GraphicsUnit.Pixel
                        );
                    }
                    if (!appearsToBeJpeg || Path.GetExtension(pathToProcessedImage) == ".png")
                        ImageUtils.SaveOrDeletePngImageToPath(thumbnail, pathToProcessedImage);
                    else
                        RobustImageIO.SaveImage(thumbnail, pathToProcessedImage);
                    // PNG thumbnails created from jpeg files seem to often be way too big, so try to save them as jpeg
                    // files instead if it saves space.  See https://silbloom.myjetbrains.com/youtrack/issue/BL-5605.
                    if (
                        appearsToBeJpeg
                        && Path.GetFileName(pathToProcessedImage) == "thumbnail.png"
                    )
                    {
                        var jpgPath = Path.ChangeExtension(pathToProcessedImage, "jpg");
                        RobustImageIO.SaveImage(thumbnail, jpgPath, ImageFormat.Jpeg);
                        var infoPng = new FileInfo(pathToProcessedImage);
                        var infoJpg = new FileInfo(jpgPath);
                        //Debug.WriteLine(String.Format("thumbnail.png size={0}; thumbnail.jpg size={1} (using smaller)", infoPng.Length, infoJpg.Length));
                        if (infoJpg.Length < infoPng.Length)
                            RobustFile.Delete(pathToProcessedImage);
                        else
                            RobustFile.Delete(jpgPath);
                    }
                }
            }

            return true;
        }

        public static Image MakePngBackgroundTransparent(PalasoImage originalImage)
        {
            if (ImageUtils.HasTransparency(originalImage.Image))
                return originalImage.Image.Clone() as Image;

            // If the image is indexed and opaque, convert the palette to have a transparent background.  This produces
            // a much smaller image file than the process of redrawing the image with a transparent conversion.  That
            // process always produces a 32-bit RGBA format image.  Changing the palette should also be faster than
            // redrawing in a new size and format.
            // libgdiplus on Linux doesn't handle Alpha (transparency) information for indexed format images.
            if (
                SIL.PlatformUtilities.Platform.IsWindows
                && ImageUtils.IsIndexedAndOpaque(originalImage.Image)
            )
            {
                var revisedBitmap = originalImage.Image.Clone() as Image;
                revisedBitmap.Palette = GivePaletteTransparentBackground(revisedBitmap);
                return revisedBitmap;
            }
            // Keep full resolution for alpha extraction so line-art edges are not softened by pre-scaling.
            var destinationWidth = originalImage.Image.Width;
            var destinationHeight = originalImage.Image.Height;
            using (
                var scaledSource = new Bitmap(
                    destinationWidth,
                    destinationHeight,
                    PixelFormat.Format32bppArgb
                )
            )
            using (var g = Graphics.FromImage(scaledSource))
            {
                g.DrawImage(originalImage.Image, 0, 0, destinationWidth, destinationHeight);
                var transparentImage = RemoveWhiteBackground(scaledSource);

                // Keep the old maximum-size behavior (BL-2871), but scale after alpha extraction.
                var scaledWidth = Math.Min(1000, transparentImage.Width);
                if (scaledWidth >= transparentImage.Width)
                    return transparentImage;

                var scaledHeight = (int)(
                    (float)transparentImage.Height
                    * ((float)scaledWidth / (float)transparentImage.Width)
                );
                var scaledTransparentImage = new Bitmap(
                    scaledWidth,
                    scaledHeight,
                    PixelFormat.Format32bppArgb
                );
                using (var gScaled = Graphics.FromImage(scaledTransparentImage))
                {
                    gScaled.DrawImage(transparentImage, 0, 0, scaledWidth, scaledHeight);
                }
                transparentImage.Dispose();
                return scaledTransparentImage;
            }
        }

        /// <summary>
        /// Converts a white-background bitmap to one with a transparent background by treating
        /// each pixel as ink laid over white paper. A pixel's opacity is set by its darkest colour
        /// channel (pure white becomes fully transparent, black stays fully opaque), and its colour
        /// becomes the ink that, laid over white, gives back the original pixel. So the picture
        /// looks unchanged on white, and on a coloured page a light gray becomes a lighter shade of
        /// that page colour rather than a gray tinted towards it (BL-16778). Anti-aliased edges
        /// get partial opacity, so no white fringe is left.
        /// A scan's paper is seldom white: it is usually a gray with grain, which ink over white would
        /// keep as a faint wash over the page colour. So the picture's paper is found first (see
        /// <see cref="FindPaperBrightening"/>), and when it is gray every pixel is brightened by the
        /// same factor until the paper and its grain are white.
        /// </summary>
        private static Image RemoveWhiteBackground(Bitmap source)
        {
            var width = source.Width;
            var height = source.Height;
            var result = new Bitmap(width, height, PixelFormat.Format32bppArgb);
            var rect = new Rectangle(0, 0, width, height);
            var srcData = source.LockBits(
                rect,
                ImageLockMode.ReadOnly,
                PixelFormat.Format32bppArgb
            );
            var dstData = result.LockBits(
                rect,
                ImageLockMode.WriteOnly,
                PixelFormat.Format32bppArgb
            );
            var stride = Math.Abs(srcData.Stride);
            var pixels = new byte[stride * height];
            Marshal.Copy(srcData.Scan0, pixels, 0, pixels.Length);
            source.UnlockBits(srcData);
            var brighten = FindPaperBrightening(pixels, width, height, stride);
            // The pixels are converted in place, so a large picture needs no second full-size array.
            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    int idx = y * stride + x * 4;
                    byte b = brighten[pixels[idx]];
                    byte g = brighten[pixels[idx + 1]];
                    byte r = brighten[pixels[idx + 2]];
                    // pixels[idx + 3] is source alpha, always 255 for opaque input.
                    byte minChannel = Math.Min(r, Math.Min(g, b));
                    // alpha is 0 for pure white and 255 for black.
                    int alpha = 255 - minChannel;
                    pixels[idx + 3] = (byte)alpha;
                    if (alpha > 0)
                    {
                        // The ink that gives this pixel over white: pixel = alpha * ink + (1 - alpha) * white,
                        // so ink = (pixel - minChannel) * 255 / alpha, rounded to the nearest level so that
                        // the ink drawn over white gives back the original pixel.
                        pixels[idx] = (byte)Math.Round((b - minChannel) * 255.0 / alpha);
                        pixels[idx + 1] = (byte)Math.Round((g - minChannel) * 255.0 / alpha);
                        pixels[idx + 2] = (byte)Math.Round((r - minChannel) * 255.0 / alpha);
                    }
                    else
                    {
                        // A fully transparent pixel has RGB 0.
                        pixels[idx] = 0;
                        pixels[idx + 1] = 0;
                        pixels[idx + 2] = 0;
                    }
                }
            }
            Marshal.Copy(pixels, 0, dstData.Scan0, pixels.Length);
            result.UnlockBits(dstData);
            return result;
        }

        // The darkest value of a pixel's darkest colour channel that can count as paper. Scans
        // seen so far have paper at 228 to 236; allowing darker values let a drawing that is mostly
        // mid gray be taken for gray paper and washed out.
        private const int kDarkestPossiblePaper = 215;

        // Paper at least this light is treated as white and the picture is not brightened.
        private const int kWhitePaper = 250;

        // How far below the paper's level scanner grain reaches; it is brightened to white too.
        private const int kPaperGrain = 10;

        /// <summary>
        /// Returns a table that maps each channel value of the picture to its brightened value.
        /// The paper is the most common value of the darkest colour channel among the picture's
        /// pixels from <see cref="kDarkestPossiblePaper"/> up. When it is below
        /// <see cref="kWhitePaper"/>, every channel is multiplied by 255 / (paper - grain), the
        /// same factor for all three, and a channel that would pass 255 stops at 255, so a colour
        /// lighter than the paper in some channel loses a little saturation; otherwise the table
        /// changes nothing.
        /// </summary>
        private static byte[] FindPaperBrightening(byte[] pixels, int width, int height, int stride)
        {
            var histogram = new int[256];
            for (int y = 0; y < height; y++)
            {
                for (int x = 0; x < width; x++)
                {
                    int idx = y * stride + x * 4;
                    histogram[Math.Min(pixels[idx], Math.Min(pixels[idx + 1], pixels[idx + 2]))]++;
                }
            }
            int paper = 255;
            for (int v = kDarkestPossiblePaper; v < 256; v++)
            {
                if (histogram[v] > histogram[paper])
                    paper = v;
            }
            double scale = paper < kWhitePaper ? 255.0 / (paper - kPaperGrain) : 1.0;
            var table = new byte[256];
            for (int v = 0; v < 256; v++)
                table[v] = (byte)Math.Min(255, Math.Round(v * scale));
            return table;
        }

        private static ColorPalette GivePaletteTransparentBackground(Image bitmap)
        {
            Debug.Assert((bitmap.PixelFormat & PixelFormat.Indexed) == PixelFormat.Indexed);
            var palette = bitmap.Palette;
            for (var i = 0; i < palette.Entries.Length; i++)
            {
                var color = palette.Entries[i];
                if (ImageUtils.IsNearWhite(color))
                {
                    palette.Entries[i] = Color.FromArgb(0, color.R, color.G, color.B);
                }
            }
            return palette; // assigning this back to the bitmap will actually update it.
        }
    }
}
