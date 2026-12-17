using Bloom.ImageProcessing;
using QRCoder;
using SkiaSharp;
using Path = System.IO.Path;

namespace Bloom.Book
{
    /// <summary>
    /// The QR code of the "Made with Bloom" badge, which takes a person who scans it to the
    /// page of the book's language on BloomLibrary.org.
    /// </summary>
    static class LanguageQrCode
    {
        // The width and height in pixels of one module (one dot) of the QR code.
        private const int kModulePixels = 20;

        // The number of modules along each side of a finder pattern, one of the three large
        // squares in the corners of a QR code that tell a scanner where the code is.
        private const int kFinderPatternModules = 7;

        /// <summary>
        /// The address of the given language's page on BloomLibrary.org.
        /// </summary>
        public static string GetLanguagePageUrl(string langCode)
        {
            return "https://bloomlibrary.org/language:" + langCode;
        }

        /// <summary>
        /// The QR code whose link goes to the given language's page on BloomLibrary.org, as the
        /// content of a PNG file. BookStorage.UpdateQrCode puts it in a book, and the Collection
        /// Settings dialog shows it in its preview of the badge.
        /// </summary>
        public static byte[] MakePng(string langCode)
        {
            var url = GetLanguagePageUrl(langCode) + "?utm_source=qr";
            using (var qrGenerator = new QRCodeGenerator())
            using (var qrData = qrGenerator.CreateQrCode(url, QRCodeGenerator.ECCLevel.Q))
            using (var qrBitmap = Draw(qrData))
            {
                return SkiaUtils.EncodePng(qrBitmap);
            }
        }

        /// <summary>
        /// Draws the QR code in the badge's style: a round gray dot for each dark module, solid
        /// squares for the three finder patterns with their centers in Bloom red, and the Bloom
        /// logo in the middle. The error correction level that MakePng asks for lets a scanner
        /// recover the modules that the logo covers. The caller disposes of the bitmap.
        /// </summary>
        private static SKBitmap Draw(QRCodeData qrData)
        {
            // QRCoder's matrix includes the "quiet zone", a margin of four blank modules on
            // every side. The badge leaves it out, because the page around the code is blank.
            const int quietZoneModules = 4;
            var moduleCount = qrData.ModuleMatrix.Count - 2 * quietZoneModules;
            var size = moduleCount * kModulePixels;

            var bitmap = new SKBitmap(size, size, isOpaque: true);
            using (var canvas = new SKCanvas(bitmap))
            using (
                var darkPaint = new SKPaint
                {
                    Color = new SKColor(91, 91, 91), // medium dark gray
                    IsAntialias = true,
                }
            )
            using (var redPaint = new SKPaint { Color = new SKColor(206, 85, 70) }) // Bloom red
            using (var whitePaint = new SKPaint { Color = SKColors.White })
            {
                canvas.Clear(SKColors.White);
                for (var row = 0; row < moduleCount; row++)
                {
                    for (var column = 0; column < moduleCount; column++)
                    {
                        if (!qrData.ModuleMatrix[quietZoneModules + row][quietZoneModules + column])
                            continue;
                        // (TODO) Round off the corners of the finder patterns.
                        if (IsInFinderPattern(row, column, moduleCount))
                        {
                            canvas.DrawRect(GetModulesRect(column, row, 1), darkPaint);
                        }
                        else
                        {
                            canvas.DrawCircle(
                                (column + 0.5f) * kModulePixels,
                                (row + 0.5f) * kModulePixels,
                                kModulePixels / 2f,
                                darkPaint
                            );
                        }
                    }
                }

                // The center of each finder pattern is a square of three modules, two modules in
                // from the pattern's edges.
                const int centerOffset = 2;
                const int centerModules = 3;
                var farCenter = moduleCount - kFinderPatternModules + centerOffset;
                canvas.DrawRect(
                    GetModulesRect(centerOffset, centerOffset, centerModules),
                    redPaint
                );
                canvas.DrawRect(GetModulesRect(centerOffset, farCenter, centerModules), redPaint);
                canvas.DrawRect(GetModulesRect(farCenter, centerOffset, centerModules), redPaint);

                // The logo goes in the middle, on a white square that leaves one pixel of white
                // border around it.
                var logoBoxSize = (size / 4) + (size / 32);
                var logoBoxOffset = (size - logoBoxSize) / 2;
                canvas.DrawRect(
                    SKRect.Create(logoBoxOffset, logoBoxOffset, logoBoxSize, logoBoxSize),
                    whitePaint
                );
                var logoPath = Path.Combine(
                    BloomFileLocator.GetBrandingFolder("shared"),
                    "bloom-icon.png"
                );
                using (var logo = SkiaUtils.TryDecodeFile(logoPath))
                using (var resizedLogo = SkiaUtils.Resize(logo, logoBoxSize - 2, logoBoxSize - 2))
                {
                    canvas.DrawBitmap(
                        resizedLogo,
                        logoBoxOffset + 1,
                        logoBoxOffset + 1,
                        SKSamplingOptions.Default
                    );
                }
            }
            return bitmap;
        }

        /// <summary>
        /// True if the module at the given row and column of a QR code is in one of the three
        /// finder patterns, which are in the top left, top right and bottom left corners.
        /// </summary>
        private static bool IsInFinderPattern(int row, int column, int moduleCount)
        {
            var isInFirstRows = row < kFinderPatternModules;
            var isInLastRows = row >= moduleCount - kFinderPatternModules;
            var isInFirstColumns = column < kFinderPatternModules;
            var isInLastColumns = column >= moduleCount - kFinderPatternModules;
            return (isInFirstRows && (isInFirstColumns || isInLastColumns))
                || (isInLastRows && isInFirstColumns);
        }

        /// <summary>
        /// The pixels of a square of QR code modules that is sideModules along each side and has
        /// its top left module at the given column and row.
        /// </summary>
        private static SKRect GetModulesRect(int column, int row, int sideModules)
        {
            return SKRect.Create(
                column * kModulePixels,
                row * kModulePixels,
                sideModules * kModulePixels,
                sideModules * kModulePixels
            );
        }
    }
}
