// Copied from libpalaso's SIL.Windows.Forms.Tests/ImageToolbox/PalasoImageTests.cs (https://github.com/sillsdev/libpalaso).
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using Bloom.ImageProcessing;
using Bloom.Utils;
using ImageMagick;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.ImageProcessing
{
    [TestFixture]
    public class BloomImageTests
    {
        [Test]
        public void FileName_CreatedWithImageOnly_Null()
        {
            using (var pi = BloomClipboard.ToBloomImage(new Bitmap(10, 10)))
            {
                Assert.IsNull(pi.FileName);
            }
        }

        [Test]
        public void Image_FromFile_GivesImage()
        {
            using (Bitmap bitmap = new Bitmap(10, 10))
            using (var temp = TempFile.CreateAndGetPathButDontMakeTheFile())
            {
                bitmap.Save(temp.Path);
                using (var pi = BloomImage.FromFile(temp.Path))
                {
                    Assert.AreEqual(10, pi.Width);
                }
            }
        }

        [Test]
        public void FromFileTwiceMaintainsCorrectPath()
        {
            using (var bitmap1 = new Bitmap(10, 10))
            using (var bitmap2 = new Bitmap(10, 10))
            using (var tf1 = TempFile.WithExtension(".png"))
            using (var tf2 = TempFile.WithExtension(".png"))
            {
                bitmap1.Save(tf1.Path);
                bitmap2.Save(tf2.Path);
                using (var pi1 = BloomImage.FromFile(tf1.Path))
                using (var pi2 = BloomImage.FromFile(tf2.Path))
                    Assert.AreNotEqual(pi1.OriginalFilePath, pi2.OriginalFilePath);
            }
        }

        [Test]
        public void FromFile_DoesNotLockFile()
        {
            using (var bitmap = new Bitmap(10, 10))
            using (var temp = TempFile.CreateAndGetPathButDontMakeTheFile())
            {
                bitmap.Save(temp.Path, ImageFormat.Png);
                using (BloomImage.FromFile(temp.Path))
                {
                    Assert.DoesNotThrow(() => File.Delete(temp.Path));
                }
            }
        }

        [Test]
        public void Constructor_CreatedWithFileThatDoesNotExist_Throws()
        {
            Assert.Throws<FileNotFoundException>(() => BloomImage.FromFile("not going to find me"));
        }

        [Test]
        public void FromPicture_NullPicture_Throws()
        {
            Assert.Throws<ArgumentNullException>(() =>
                BloomImage.FromPicture(null, ImageFileFormat.Png)
            );
        }

        [Test]
        public void FromBytes_Png_HasItsPixelsAndFormatButNoFile()
        {
            byte[] png;
            using (var red = new MagickImage(MagickColors.Red, 3, 2))
                png = red.ToByteArray(MagickFormat.Png);

            using var image = BloomImage.FromBytes(png, "a test");

            Assert.That(image.Size, Is.EqualTo(new Size(3, 2)));
            Assert.That(image.Format, Is.EqualTo(ImageFileFormat.Png));
            Assert.That(image.OriginalFilePath, Is.Null);
            using (var pixels = image.Picture.GetPixels())
                Assert.That(pixels.GetPixel(1, 1).ToColor(), Is.EqualTo(MagickColors.Red));
        }

        [Test]
        public void FromBytes_NotAPicture_ThrowsSayingWhereItCameFrom()
        {
            var error = Assert.Throws<NotSupportedException>(() =>
                BloomImage.FromBytes(new byte[] { 1, 2, 3, 4 }, "The clipboard's PNG")
            );
            Assert.That(error.Message, Does.Contain("The clipboard's PNG"));
        }

        [Test]
        public void ReplacePicture_DisposesTheOldPictureAndUsesTheNewOne()
        {
            using (var pi = BloomClipboard.ToBloomImage(new Bitmap(1, 1)))
            {
                var oldPicture = pi.Picture;
                Assert.That(oldPicture.Width, Is.EqualTo(1), "setup");

                pi.ReplacePicture(new MagickImage(MagickColors.Red, 3, 2), ImageFileFormat.Png);

                Assert.That(pi.Size, Is.EqualTo(new Size(3, 2)));
                Assert.That(pi.Format, Is.EqualTo(ImageFileFormat.Png));
                Assert.Throws<ObjectDisposedException>(() =>
                {
                    _ = oldPicture.Width;
                });
            }
        }

        [Test]
        public void LoadAndSave_DeleteAfter_NothingLocked()
        {
            var png = new Bitmap(10, 10);
            using (var temp = TempFile.WithExtension(".png"))
            {
                png.Save(temp.Path);
                using (var pi = BloomImage.FromFile(temp.Path))
                {
                    pi.Metadata.CopyrightNotice = "Copyright 2011 me";
                    Assert.DoesNotThrow(() => pi.Save(temp.Path));
                    Assert.DoesNotThrow(() => File.Delete(temp.Path));
                }
            }
        }

        [Test]
        public void GetLoadExceptionTypesToRetry_AdditionalExceptionTypesToRetry_ContainsKnownAndAdditionalTypes()
        {
            var exceptionTypesToRetry = BloomImage.GetLoadExceptionTypesToRetry(
                new HashSet<Type> { typeof(InvalidOperationException) }
            );

            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(IOException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(OutOfMemoryException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(TagLib.CorruptFileException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(KeyNotFoundException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(ApplicationException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(InvalidOperationException)));
        }

        [Test]
        public void GetSaveExceptionTypesToRetry_AdditionalExceptionTypesToRetry_ContainsKnownAndAdditionalTypes()
        {
            var exceptionTypesToRetry = BloomImage.GetSaveExceptionTypesToRetry(
                new HashSet<Type> { typeof(InvalidOperationException) }
            );

            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(IOException)));
            Assert.That(
                exceptionTypesToRetry,
                Does.Contain(typeof(System.Runtime.InteropServices.ExternalException))
            );
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(ApplicationException)));
            Assert.That(exceptionTypesToRetry, Does.Contain(typeof(InvalidOperationException)));
        }

        [Test]
        public void Save_1BitPng_SavedAs1Bit()
        {
            RoundTripImageThenCheckPixelFormat(
                ".png",
                ImageFormat.Png,
                PixelFormat.Format1bppIndexed
            );
        }

        [
            Test,
            Ignore(
                ".net Image.FromFile just can't do this, would take something more complicated to work around"
            )
        ]
        public void Save_8BitPng_SavedAs8Bit()
        {
            //NB: Image.FromFile(some 8 bit or 48 bit png) will always give you a 32 bit image.
            //See http://stackoverflow.com/questions/7276212/reading-preserving-a-pixelformat-format48bpprgb-png-bitmap-in-net
            RoundTripImageThenCheckPixelFormat(
                ".png",
                ImageFormat.Png,
                PixelFormat.Format8bppIndexed
            );
        }

        [Test]
        public void Save_32BitPngImage_SavedAs32Bit()
        {
            RoundTripImageThenCheckPixelFormat(
                ".png",
                ImageFormat.Png,
                PixelFormat.Format32bppArgb
            );
        }

        private static void RoundTripImageThenCheckPixelFormat(
            string extension,
            ImageFormat imageFormat,
            PixelFormat pixelFormat
        )
        {
            using (var originalBitmap = new Bitmap(10, 10, pixelFormat))
            using (var saved = TempFile.WithExtension(extension))
            {
                using (var bloomImageToSave = BloomClipboard.ToBloomImage(originalBitmap))
                {
                    bloomImageToSave.Save(saved.Path);
                }
                using (var bloomImageToSave = BloomImage.FromFile(saved.Path))
                {
                    Assert.AreEqual(
                        (pixelFormat & PixelFormat.Indexed) != 0,
                        bloomImageToSave.IsIndexed,
                        "Palette was lost when loading into BloomImage"
                    );
                }
                using (var loaded = Image.FromFile(saved.Path))
                {
                    Assert.AreEqual(
                        pixelFormat,
                        loaded.PixelFormat,
                        "Format was lost when loading into plain .net Image"
                    );
                }
            }
        }
    }
}
