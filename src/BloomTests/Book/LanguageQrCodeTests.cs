using System.Collections;
using System.Collections.Generic;
using System.Linq;
using Bloom.Book;
using NUnit.Framework;
using QRCoder;
using SkiaSharp;

namespace BloomTests.Book
{
    /// <summary>
    /// Tests of the QR code that the "Made with Bloom" badge shows.
    /// </summary>
    [TestFixture]
    public class LanguageQrCodeTests
    {
        /// <summary>
        /// A scanner reads a QR code by where its dark modules are, so the picture must show
        /// each module of the language page's URL in its own place.
        /// </summary>
        [Test]
        public void MakePng_ShowsEachModuleOfTheLanguagePagesUrl()
        {
            // QRCoder's matrix has a quiet zone of four blank modules on every side, which the
            // badge's picture leaves out.
            const int quietZoneModules = 4;
            List<BitArray> expectedModules;
            using (var generator = new QRCodeGenerator())
            using (
                var data = generator.CreateQrCode(
                    "https://bloomlibrary.org/language:xyz?utm_source=qr",
                    QRCodeGenerator.ECCLevel.Q
                )
            )
            {
                // A copy, because disposing of the data discards its matrix.
                expectedModules = data.ModuleMatrix.Select(row => new BitArray(row)).ToList();
            }
            var moduleCount = expectedModules.Count - 2 * quietZoneModules;

            using (var picture = SKBitmap.Decode(LanguageQrCode.MakePng("xyz")))
            {
                Assert.That(picture.Width, Is.EqualTo(picture.Height));
                Assert.That(
                    picture.Width % moduleCount,
                    Is.EqualTo(0),
                    "each module should be a whole number of pixels wide"
                );
                var modulePixels = picture.Width / moduleCount;
                var darkModulesChecked = 0;
                var lightModulesChecked = 0;
                for (var row = 0; row < moduleCount; row++)
                {
                    for (var column = 0; column < moduleCount; column++)
                    {
                        // The Bloom logo covers the modules in the middle of the code, and a
                        // scanner recovers them from the code's error correction.
                        if (
                            IsInMiddleThird(row, moduleCount)
                            && IsInMiddleThird(column, moduleCount)
                        )
                            continue;
                        var center = picture.GetPixel(
                            column * modulePixels + modulePixels / 2,
                            row * modulePixels + modulePixels / 2
                        );
                        // Anything that is not white counts as dark: the gray dots, and the red
                        // centers of the finder patterns.
                        var isDrawnDark =
                            center.Red < 230 || center.Green < 230 || center.Blue < 230;
                        var shouldBeDark = expectedModules[quietZoneModules + row][
                            quietZoneModules + column
                        ];
                        Assert.That(
                            isDrawnDark,
                            Is.EqualTo(shouldBeDark),
                            $"the module at row {row}, column {column}"
                        );
                        if (shouldBeDark)
                            darkModulesChecked++;
                        else
                            lightModulesChecked++;
                    }
                }
                Assert.That(
                    darkModulesChecked,
                    Is.GreaterThan(100),
                    "sanity check: the test should have looked at many dark modules"
                );
                Assert.That(
                    lightModulesChecked,
                    Is.GreaterThan(100),
                    "sanity check: the test should have looked at many light modules"
                );
            }
        }

        // True if the module at this row or column index is in the middle third of the QR code.
        private static bool IsInMiddleThird(int index, int moduleCount)
        {
            return index >= moduleCount / 3 && index <= moduleCount - 1 - moduleCount / 3;
        }
    }
}
