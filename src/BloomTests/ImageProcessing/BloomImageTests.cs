// Copied from libpalaso's SIL.Windows.Forms.Tests/ImageToolbox/PalasoImageTests.cs (https://github.com/sillsdev/libpalaso).
// Copyright (c) 2007-2026 SIL Global
// This software is licensed under the MIT License (http://opensource.org/licenses/MIT)
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using Bloom.ImageProcessing;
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
            using (var pi = BloomImage.FromImage(new Bitmap(10, 10)))
            {
                Assert.IsNull(pi.FileName);
            }
        }

        /// <summary>
        /// now, whether it should give the same image or just a clone is left to the future,
        /// this would just document whatever is true
        /// </summary>
        [Test]
        public void Image_CreatedWithImageOnly_GivesSameImage()
        {
            Bitmap bitmap = new Bitmap(10, 10);
            using (var pi = BloomImage.FromImage(bitmap))
            {
                Assert.AreEqual(bitmap, pi.Image);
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
                    Assert.AreEqual(10, pi.Image.Width);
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
        public void FromImage_NullImage_Throws()
        {
            Assert.Throws<ArgumentNullException>(() => BloomImage.FromImage(null));
        }

        [Test]
        public void ImageSetter_SameValue_NotDisposed()
        {
            using (var pi = BloomImage.FromImage(new Bitmap(1, 1)))
            {
                // System under test
                pi.Image = pi.Image;

                // If disposed of, calling the Width getter should throw an exception
                // Note: Don't check against pi.Disposed. That belongs to the BloomImage class.
                // This test checks for if the BloomImage's Image member has been disposed of,
                // not whether or not the BloomImage is disposed of.
                Assert.DoesNotThrow(() =>
                {
                    _ = pi.Image.Width;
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
                using (var bloomImageToSave = BloomImage.FromImage(originalBitmap))
                {
                    bloomImageToSave.Save(saved.Path);
                }
                using (var bloomImageToSave = BloomImage.FromFile(saved.Path))
                {
                    Assert.AreEqual(
                        pixelFormat,
                        bloomImageToSave.Image.PixelFormat,
                        "Format was lost when loading into BloomImage"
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
