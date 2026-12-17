// Copied from libpalaso's SIL.Windows.Forms.Tests/Miscellaneous/PortableClipboardTests.cs
// (https://github.com/sillsdev/libpalaso), with its test images.
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using Bloom;
using Bloom.ImageProcessing;
using Bloom.Utils;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.Utils
{
    /// <summary>
    /// Covers BloomClipboard's picture code for the real Windows clipboard, which BloomClipboard
    /// uses outside --e2e. These tests replace whatever is on the clipboard of the machine running
    /// them, and two test runs at once would change each other's clipboard, so they are
    /// [Explicit]: run them by name after changing that code.
    /// </summary>
    [TestFixture]
    [Explicit(
        "Uses the real Windows clipboard; run by name after changing BloomClipboard's picture code."
    )]
    public class BloomClipboardWindowsTests
    {
        private const string TestImageDir = "src/BloomTests/Utils/clipboard-images";

        [SetUp]
        public void SetUp()
        {
            Assert.That(
                Program.RunningE2eTests,
                Is.False,
                "Sanity check: these tests need the Windows clipboard, not the e2e one."
            );
        }

        private static string GetPathToImage(string requestedImage)
        {
            return FileLocationUtilities.GetFileDistributedWithApplication(
                TestImageDir,
                requestedImage
            );
        }

        [Test]
        public void ClipboardRoundTripWorks_Png()
        {
            var imagePath = GetPathToImage("LineSpacing.png");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // There is no working BloomImage.Equals(), so just try a few properties
                    Assert.AreEqual(image.FileName, resultingImage.FileName);
                    Assert.AreEqual(image.Image.Size, resultingImage.Image.Size);
                    Assert.AreEqual(image.Image.Flags, resultingImage.Image.Flags);
                }
            }
        }

        [Test]
        public void ClipboardRoundTripWorks_Bmp()
        {
            var imagePath = GetPathToImage("PasteHS.bmp");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // There is no working BloomImage.Equals(), so just try a few properties
                    Assert.AreEqual(image.FileName, resultingImage.FileName);
                    Assert.AreEqual(image.Image.Size, resultingImage.Image.Size);
                    Assert.AreEqual(image.Image.Flags, resultingImage.Image.Flags);
                }
            }
        }

        [Test]
        public void ClipboardRoundTripWorks_GetsExistingMetadata()
        {
            var imagePath = GetPathToImage("AOR_EAG00864.png");
            using (var image = BloomImage.FromFileRobustly(imagePath))
            {
                var preCopyLicense = image.Metadata.License.Token;
                var preCopyCollectionUri = image.Metadata.CollectionUri;
                Assert.That(
                    image.Metadata.IsMinimallyComplete,
                    Is.True,
                    "Sanity check: the test image should come with metadata."
                );
                BloomClipboard.CopyImageToClipboard(image);
                using (var resultingImage = BloomClipboard.GetImageFromClipboard())
                {
                    // Test that the same metadata came through
                    Assert.IsTrue(resultingImage.Metadata.IsMinimallyComplete);
                    Assert.AreEqual(preCopyLicense, resultingImage.Metadata.License.Token);
                    Assert.AreEqual(preCopyCollectionUri, resultingImage.Metadata.CollectionUri);
                    Assert.AreEqual(image.Image.Flags, resultingImage.Image.Flags);
                }
            }
        }
    }
}
