using System;
using System.IO;
using System.Linq;
using Bloom.ImageProcessing;
using Bloom.Publish.Rab;
using BloomTests.ImageProcessing;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;
using SkiaSharp;

namespace BloomTests.Publish.Rab
{
    /// <summary>
    /// Tests for generating the RAB launcher icons, in particular the BL-16467 case where the
    /// chosen icon image cannot be decoded. The build must then stop with an error that names
    /// the file.
    /// </summary>
    [TestFixture]
    public class RabLauncherIconTests
    {
        // The sizes EnsureLauncherIcons is expected to produce (see RabProjectService).
        private static readonly int[] kExpectedIconSizes = { 36, 48, 72, 96, 144, 192, 512 };

        /// <summary>
        /// Minimal RabProjectService that just exposes EnsureLauncherIcons for direct testing.
        /// </summary>
        private class TestableRabProjectService : RabProjectService
        {
            public TestableRabProjectService()
                : base(null, null, null, null, null) { }

            public string[] RunEnsureLauncherIcons(RabWorkspacePaths paths, RabAppSettings settings)
            {
                return EnsureLauncherIcons(paths, settings);
            }
        }

        // Writes a valid square PNG of the given size and returns its path. A disk of the given
        // color fills the square, so its corners are transparent.
        private static string WriteValidPng(string path, int size, SKColor color)
        {
            using (var bitmap = new SKBitmap(size, size))
            using (var canvas = new SKCanvas(bitmap))
            using (var paint = new SKPaint { Color = color, IsAntialias = true })
            {
                canvas.Clear(SKColors.Transparent);
                canvas.DrawCircle(size / 2f, size / 2f, size / 2f, paint);
                RobustFile.WriteAllBytes(path, SkiaUtils.EncodePng(bitmap));
            }
            return path;
        }

        private static TestableRabProjectService MakeService(
            TemporaryFolder folder,
            out RabWorkspacePaths paths
        )
        {
            var collectionRoot = Path.Combine(folder.Path, "collection");
            Directory.CreateDirectory(collectionRoot);
            paths = new RabWorkspacePaths(collectionRoot);
            // EnsureLauncherIcons writes into LauncherIconRoot; the real flow creates it first.
            Directory.CreateDirectory(paths.LauncherIconRoot);

            return new TestableRabProjectService();
        }

        [Test]
        public void EnsureLauncherIcons_UndecodableIcon_ThrowsClearErrorNamingTheFile()
        {
            using (var folder = new TemporaryFolder("RabLauncherIcon_BadIcon"))
            {
                var service = MakeService(folder, out var paths);
                // A .png file whose bytes are not a decodable image is the BL-16467 trigger.
                var badIcon = SkiaTestUtils.WriteUndecodableImage(
                    Path.Combine(folder.Path, "bad-icon.png")
                );
                var settings = new RabAppSettings() { IconPath = badIcon };

                // Sanity: confirm the chosen icon really is one that cannot be decoded, so we know
                // the test is exercising the failure path rather than passing for an unrelated
                // reason.
                Assert.That(
                    SkiaUtils.TryDecodeFile(badIcon),
                    Is.Null,
                    "sanity check: the icon file should not be decodable"
                );

                // The build must fail (we do not silently substitute a generic icon), with an
                // actionable message that names the offending file.
                var exception = Assert.Throws<ApplicationException>(() =>
                    service.RunEnsureLauncherIcons(paths, settings)
                );
                Assert.That(
                    exception.Message,
                    Does.Contain(badIcon),
                    "The error should name the icon file that could not be read."
                );
            }
        }

        [Test]
        public void EnsureLauncherIcons_ValidIcon_ResizesToAllSizes()
        {
            using (var folder = new TemporaryFolder("RabLauncherIcon_Valid"))
            {
                var service = MakeService(folder, out var paths);
                var goodIcon = WriteValidPng(
                    Path.Combine(folder.Path, "good-icon.png"),
                    300,
                    SKColors.CornflowerBlue
                );
                var settings = new RabAppSettings() { IconPath = goodIcon };

                // Sanity: the chosen icon really is a decodable image.
                using (var probe = SkiaUtils.TryDecodeFile(goodIcon))
                    Assert.That(probe.Width, Is.EqualTo(300));

                var iconPaths = service.RunEnsureLauncherIcons(paths, settings);

                Assert.That(
                    iconPaths.Length,
                    Is.EqualTo(kExpectedIconSizes.Length),
                    "Should have produced one icon per requested size."
                );
                foreach (
                    var (iconPath, expectedSize) in iconPaths.Zip(
                        kExpectedIconSizes,
                        (p, s) => (p, s)
                    )
                )
                {
                    Assert.That(RobustFile.Exists(iconPath), $"Expected icon to exist: {iconPath}");
                    using (var icon = SkiaUtils.TryDecodeFile(iconPath))
                    {
                        Assert.That(icon, Is.Not.Null, $"{iconPath} should be a decodable PNG");
                        Assert.That(icon.Width, Is.EqualTo(expectedSize));
                        Assert.That(icon.Height, Is.EqualTo(expectedSize));
                        // The source is a blue disk on a transparent square, and each icon
                        // should be one too.
                        SkiaTestUtils.AssertIsNearly(
                            SKColors.CornflowerBlue,
                            icon.GetPixel(expectedSize / 2, expectedSize / 2),
                            $"the center of {iconPath} should have the source's color"
                        );
                        Assert.That(
                            icon.GetPixel(0, 0).Alpha,
                            Is.EqualTo(0),
                            $"the corner of {iconPath} should still be transparent"
                        );
                    }
                }
            }
        }

        [Test]
        public void EnsureLauncherIcons_MissingIcon_Throws()
        {
            using (var folder = new TemporaryFolder("RabLauncherIcon_Missing"))
            {
                var service = MakeService(folder, out var paths);
                var settings = new RabAppSettings()
                {
                    IconPath = Path.Combine(folder.Path, "does-not-exist.png"),
                };

                Assert.That(
                    () => service.RunEnsureLauncherIcons(paths, settings),
                    Throws.InstanceOf<ApplicationException>()
                );
            }
        }
    }
}
