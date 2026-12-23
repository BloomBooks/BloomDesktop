using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using Bloom;
using Bloom.ImageProcessing;
using Bloom.Utils;
using BloomTests.Book;
using ImageMagick;
using NUnit.Framework;
using SIL.Core.ClearShare;
using SIL.Extensions;
using SIL.IO;
using SIL.Progress;

namespace BloomTests
{
    [TestFixture]
    class BookThumbnailerTests : BookTestsBase
    {
        private Bloom.Book.Book SetupBook(
            string coverImageFilename,
            int coverImageWidth,
            int coverImageHeight
        )
        {
            var imgTag =
                $"<img style='width: {coverImageWidth};' src='{coverImageFilename}' height='{coverImageHeight}' alt='missing'></img>";
            SetDom(
                @"<div id='bloomDataDiv'>
						<div data-book='coverImage' lang='*'>
							"
                    + imgTag
                    + @"
						</div>
					</div>
					<div class='bloom-page bloom-frontMatter'>
						<div class='marginBox'>
							<div class='bloom-canvas' data-book='coverImage'>
							</div>
						</div>
					</div>"
            );
            var book = CreateBook();
            var imagePath = book.FolderPath.CombineForPath(coverImageFilename);
            MakeSamplePngImageWithMetadata(imagePath, coverImageWidth, coverImageHeight);
            book.BringBookUpToDate(new NullProgress());

            return book;
        }

        /// <summary>
        /// BL-16819: the book thumbnail is composed directly from the cover image file, and it must
        /// honor the user's Transparency choice for that image just as the browser does: Auto makes
        /// the background of line art transparent (so the cover color shows behind the drawing),
        /// Transparent always does, and Opaque never does.
        /// </summary>
        [TestCase("", true, "png")]
        [TestCase("bloom-transparent", true, "png")]
        [TestCase("bloom-opaque", false, "png")]
        // A JPEG cannot carry transparency itself, so Auto and Transparent go through a PNG copy.
        [TestCase("", true, "jpg")]
        [TestCase("bloom-transparent", true, "jpg")]
        [TestCase("bloom-opaque", false, "jpg")]
        public void CreateThumbnailOfCoverImage_HonorsTransparencyChoice(
            string transparencyClass,
            bool expectCoverColorBehindImage,
            string imageExtension
        )
        {
            var coverImageFilename = "lineArt." + imageExtension;
            SetDom(
                @"<div id='bloomDataDiv'>
						<div data-book='coverImage' lang='*'>"
                    + coverImageFilename
                    + @"</div>
					</div>
					<div class='bloom-page bloom-frontMatter frontCover outsideFrontCover coverColor'>
						<div class='marginBox'>
							<div class='bloom-canvas' data-book='coverImage'>
							</div>
						</div>
					</div>"
            );
            var book = CreateBook();
            // Black lines on a white background: the line-art detection treats this as line art.
            using (var bitmap = new Bitmap(100, 100))
            {
                using (var gfx = Graphics.FromImage(bitmap))
                using (var pen = new Pen(Color.Black, 6))
                {
                    gfx.Clear(Color.White);
                    gfx.DrawEllipse(pen, 25, 25, 50, 50);
                    gfx.DrawLine(pen, 20, 80, 80, 20);
                }
                RobustImageIO.SaveImage(
                    bitmap,
                    book.FolderPath.CombineForPath(coverImageFilename),
                    imageExtension == "png"
                        ? System.Drawing.Imaging.ImageFormat.Png
                        : System.Drawing.Imaging.ImageFormat.Jpeg
                );
            }
            book.BringBookUpToDate(new NullProgress());
            book.SetCoverColor("#FF0000");
            var coverImg = (Bloom.SafeXml.SafeXmlElement)
                book.RawDom.SelectSingleNodeHonoringDefaultNS(
                    "//div[contains(@class,'bloom-page')]//img[@data-book='coverImage']"
                );
            Assert.That(
                coverImg,
                Is.Not.Null,
                "sanity check: the cover image should be on the page"
            );
            if (transparencyClass != "")
                coverImg.AddClass(transparencyClass);

            var options = BookThumbNailer.GetCoverThumbnailOptions(-1, Guid.Empty);
            var made = BookThumbNailer.CreateThumbnailOfCoverImage(book, options);
            Assert.That(made, Is.True, "sanity check: the thumbnail should be created");

            var thumbnailPath = book.FolderPath.CombineForPath(options.FileName);
            Assert.That(RobustFile.Exists(thumbnailPath), Is.True, "sanity check: thumbnail file");
            using (var thumbnail = new Bitmap(thumbnailPath))
            {
                // A pixel of the white background, well away from the drawing and from the edges
                // that resizing may blur.
                var background = thumbnail.GetPixel(3, 3);
                Assert.That(background.A, Is.EqualTo(255), "the thumbnail itself should be opaque");
                var isCoverColor = background.R > 200 && background.G < 60 && background.B < 60;
                var isWhite = background.R > 200 && background.G > 200 && background.B > 200;
                Assert.That(
                    isCoverColor || isWhite,
                    Is.True,
                    $"expected the cover color or white behind the drawing but got {background}"
                );
                Assert.That(
                    isCoverColor,
                    Is.EqualTo(expectCoverColorBehindImage),
                    expectCoverColorBehindImage
                        ? $"with '{transparencyClass}' the image background should be transparent, showing the cover color; got {background}"
                        : $"with '{transparencyClass}' the image background should stay white; got {background}"
                );
            }
        }

        /// <summary>
        /// A template book's thumbnail gets a dashed border, even when the cover picture already
        /// fits the thumbnail.
        /// </summary>
        [TestCase(70, 70)]
        [TestCase(50, 40)]
        public void CreateThumbnailOfCoverImage_DashedBorderOnPictureThatAlreadyFits_MakesTheThumbnail(
            int width,
            int height
        )
        {
            SetDom(
                @"<div id='bloomDataDiv'>
						<div data-book='coverImage' lang='*'>small.png</div>
					</div>
					<div class='bloom-page bloom-frontMatter frontCover outsideFrontCover coverColor'>
						<div class='marginBox'>
							<div class='bloom-canvas' data-book='coverImage'>
							</div>
						</div>
					</div>"
            );
            var book = CreateBook();
            using (var bitmap = new Bitmap(width, height))
            {
                using (var gfx = Graphics.FromImage(bitmap))
                    gfx.Clear(Color.Blue);
                RobustImageIO.SaveImage(
                    bitmap,
                    book.FolderPath.CombineForPath("small.png"),
                    System.Drawing.Imaging.ImageFormat.Png
                );
            }
            book.BringBookUpToDate(new NullProgress());
            var options = BookThumbNailer.GetCoverThumbnailOptions(-1, Guid.Empty);
            options.BorderStyle = HtmlThumbNailer.ThumbnailOptions.BorderStyles.Dashed;
            Assert.That(
                options.CenterImageUsingTransparentPadding,
                Is.False,
                "setup: the picture should not be put on a bigger canvas"
            );
            Assert.That(
                width <= options.Width && height <= options.Height,
                Is.True,
                "setup: the picture should already fit the thumbnail"
            );

            var made = BookThumbNailer.CreateThumbnailOfCoverImage(book, options);

            Assert.That(made, Is.True);
            using (var thumbnail = new Bitmap(book.FolderPath.CombineForPath(options.FileName)))
            {
                Assert.That(thumbnail.Size, Is.EqualTo(new Size(width, height)));
                Assert.That(
                    thumbnail.GetPixel(width / 2, height / 2).ToArgb(),
                    Is.EqualTo(Color.Blue.ToArgb())
                );
            }
        }

        /// <summary>
        /// The cover image that Bloom Library shows is a JPEG, which cannot be see-through, so a
        /// cover drawing's see-through background becomes the cover color. The black and white
        /// drawing must not turn the color gray.
        /// </summary>
        [Test]
        public void GenerateImageForWeb_SeeThroughDrawing_IsAJpegOnTheCoverColor()
        {
            var book = SetupBook("cover.png", 10, 10);
            using (var drawing = new MagickImage(MagickColors.Transparent, 400, 200))
            using (var ink = new MagickImage(MagickColors.Black, 200, 200))
            {
                drawing.Composite(ink, 200, 0, CompositeOperator.Over);
                drawing.Write(book.FolderPath.CombineForPath("cover.png"));
            }
            book.SetCoverColor("#FF0000");

            BookThumbNailer.GenerateImageForWeb(book);

            var path = book.FolderPath.CombineForPath("coverImage200.jpg");
            Assert.That(ImageUtils.GetImageFileFormat(path), Is.EqualTo(ImageFileFormat.Jpeg));
            using var thumbnail = new Bitmap(path);
            Assert.That(thumbnail.Size, Is.EqualTo(new Size(200, 100)));
            var background = thumbnail.GetPixel(30, 50);
            Assert.That(background.R, Is.GreaterThan(240), $"should be red, not {background}");
            Assert.That(background.G + background.B, Is.LessThan(20), $"not red: {background}");
            var drawn = thumbnail.GetPixel(170, 50);
            Assert.That(drawn.R + drawn.G + drawn.B, Is.LessThan(20), $"not black: {drawn}");
        }

        /// <summary>
        /// A thumbnail keeps the picture's credits, but not the data a camera put in the photo,
        /// which can be many times the size of the thumbnail and say where the photo was taken.
        /// </summary>
        [Test]
        public void GenerateCoverImageOfRequestedMaxSize_Photo_KeepsCreditsButNotCameraData()
        {
            var book = SetupBook("cover.png", 10, 10);
            var coverPath = book.FolderPath.CombineForPath("cover.png");
            using (var photo = new MagickImage(MagickColors.Blue, 400, 200))
            {
                var exif = new ExifProfile();
                exif.SetValue(ExifTag.Model, "Some Camera");
                photo.SetProfile(exif);
                photo.Write(coverPath);
            }
            var metadata = new MetadataCore { CopyrightNotice = "Copyright 2026 Somebody" };
            metadata.Write(coverPath);
            using (var check = new MagickImage(coverPath))
                Assert.That(
                    check.GetExifProfile()?.GetValue(ExifTag.Model)?.Value,
                    Is.EqualTo("Some Camera"),
                    "setup: the photo should have camera data"
                );

            var path = BookThumbNailer.GenerateCoverImageOfRequestedMaxSize(book, 100);

            Assert.That(
                RobustFileIO.MetadataFromFile(path).CopyrightNotice,
                Is.EqualTo("Copyright 2026 Somebody")
            );
            using var thumbnail = new MagickImage(path);
            Assert.That(thumbnail.Width, Is.EqualTo(100));
            Assert.That(thumbnail.GetExifProfile()?.GetValue(ExifTag.Model), Is.Null);
        }

        // Bigger images
        [TestCase(70, 1024, 768, 70, 52)]
        [TestCase(256, 1024, 768, 256, 192)]
        [TestCase(70, 768, 1024, 52, 70)]
        [TestCase(256, 768, 1024, 192, 256)]
        [TestCase(100, 400, 400, 100, 100)]
        // Same size - no adjustment
        [TestCase(256, 256, 100, 256, 100)]
        [TestCase(256, 100, 256, 100, 256)]
        [TestCase(100, 100, 100, 100, 100)]
        // Images smaller than requested size - NOT upscaled
        [TestCase(256, 100, 50, 100, 50)]
        [TestCase(256, 50, 100, 50, 100)]
        [TestCase(100, 50, 50, 50, 50)]
        public void GenerateCoverImageOfRequestedMaxSize_GivenVariousThmbnailSizes_ThumbnailIsCorrectSize(
            int requestedSize,
            int originalWidth,
            int originalHeight,
            int expectedWidth,
            int expectedHeight
        )
        {
            // Setup
            var book = SetupBook("coverImage.png", originalWidth, originalHeight);

            // System under test
            BookThumbNailer.GenerateCoverImageOfRequestedMaxSize(book, requestedSize);

            // Verification
            string expectedThumbnailFilename = book.FolderPath.CombineForPath(
                $"thumbnail-{requestedSize}.png"
            );
            Assert.That(
                RobustFile.Exists(expectedThumbnailFilename),
                Is.True,
                "Thumbnail does not exist at expected path"
            );

            using (var image = System.Drawing.Image.FromFile(expectedThumbnailFilename))
            {
                Assert.That(image.Width, Is.EqualTo(expectedWidth), "image width");
                Assert.That(image.Height, Is.EqualTo(expectedHeight), "image height");
            }
        }

        [TestCase(600, 600)]
        public void GenerateSocialMediaSharingThumbnail_LargerSquareImage_AllOpaque(
            int originalWidth,
            int originalHeight
        )
        {
            int thumbnailSize = 300;
            int thumbnailCenter = thumbnailSize / 2;

            // Define expectations
            var opaquePoints = new List<(int, int)>()
            {
                (0, 0),
                (0, thumbnailSize - 1),
                (thumbnailSize - 1, 0),
                (thumbnailSize - 1, thumbnailSize - 1),
                (thumbnailCenter, thumbnailCenter),
            };

            var transparentPoints = Enumerable.Empty<(int, int)>();

            // Run the test helper
            RunSocialMediaSharingThumbnailTest(
                thumbnailSize,
                originalWidth,
                originalHeight,
                opaquePoints,
                transparentPoints
            );
        }

        [Test]
        public void GenerateSocialMediaSharingThumbnail_LargerLandscapeImage_TransparentTopBottomAdded()
        {
            int originalWidth = 900;
            int originalHeight = 600;

            int thumbnailSize = 300;
            int thumbnailCenter = thumbnailSize / 2;

            // Define expectations
            var opaquePoints = new List<(int, int)>()
            {
                (0, thumbnailCenter), // Left
                (thumbnailSize - 1, thumbnailCenter), // Right
                (thumbnailCenter, 50), // Top
                (thumbnailCenter, 249), // Bottom
                (thumbnailCenter, thumbnailCenter), // Center
            };

            var transparentPoints = new List<(int, int)>()
            {
                (thumbnailCenter, 49), // Top
                (thumbnailCenter, 250), // Bottom
            };

            // Run the test helper
            RunSocialMediaSharingThumbnailTest(
                thumbnailSize,
                originalWidth,
                originalHeight,
                opaquePoints,
                transparentPoints
            );
        }

        [Test]
        public void GenerateSocialMediaSharingThumbnail_LargerPortraitImage_TransparentLeftRightAdded()
        {
            int originalWidth = 600;
            int originalHeight = 900;

            int thumbnailSize = 300;
            int thumbnailCenter = thumbnailSize / 2;

            // Define expectations
            var opaquePoints = new List<(int, int)>()
            {
                (50, thumbnailCenter), // Left
                (249, thumbnailCenter), // Right
                (thumbnailCenter, 0), // Top
                (thumbnailCenter, thumbnailSize - 1), // Bottom
                (thumbnailCenter, thumbnailCenter), // Center
            };

            var transparentPoints = new List<(int, int)>()
            {
                (49, thumbnailCenter), // Left
                (250, thumbnailCenter), // Right
            };

            // Run the test helper
            RunSocialMediaSharingThumbnailTest(
                thumbnailSize,
                originalWidth,
                originalHeight,
                opaquePoints,
                transparentPoints
            );
        }

        [Test]
        public void GenerateSocialMediaSharingThumbnail_SmallerRectangularImage_TransparentOutsideOpaqueInside()
        {
            int originalWidth = 150;
            int originalHeight = 100;

            int thumbnailSize = 300;
            int thumbnailCenter = thumbnailSize / 2;

            // Define expectations
            var opaquePoints = new List<(int, int)>()
            {
                // Test for left
                (75, thumbnailCenter),
                // Test for right
                (224, thumbnailCenter),
                // Test for top
                (thumbnailCenter, 100),
                // Test for bottom
                (thumbnailCenter, 199),
            };

            var transparentPoints = new List<(int, int)>()
            {
                // Test for left
                (75 - 1, thumbnailCenter),
                // Test for right
                (224 + 1, thumbnailCenter),
                // Test for top
                (thumbnailCenter, 100 - 1),
                // Test for bottom
                (thumbnailCenter, 199 + 1),
            };

            // Run the test helper
            RunSocialMediaSharingThumbnailTest(
                thumbnailSize,
                originalWidth,
                originalHeight,
                opaquePoints,
                transparentPoints
            );
        }

        [Test]
        public void GenerateSocialMediaSharingThumbnail_PlaceholderImageOnCover_ThumbnailStillGenerated()
        {
            int originalWidth = 341;
            int originalHeight = 335;
            var book = SetupBook("placeHolder.png", originalWidth, originalHeight);

            int thumbnailSize = 300;
            int thumbnailCenter = thumbnailSize / 2;

            // Define some basic expectations
            // The main test is that the filename exists at all.
            var opaquePoints = new List<(int, int)>() { (thumbnailCenter, thumbnailCenter) };

            var transparentPoints = new List<(int, int)>()
            {
                // Test for left
                (0, 0),
                // Test for right
                (0, thumbnailSize - 1),
                // Test for top
                (thumbnailSize - 1, 0),
                // Test for bottom
                (thumbnailSize - 1, thumbnailSize - 1),
            };

            // Run the test helper
            RunSocialMediaSharingThumbnailTest(
                thumbnailSize,
                originalWidth,
                originalHeight,
                opaquePoints,
                transparentPoints,
                book
            );
        }

        private void RunSocialMediaSharingThumbnailTest(
            int thumbnailSize,
            int inputWidth,
            int inputHeight,
            IEnumerable<(int, int)> expectedOpaquePoints,
            IEnumerable<(int, int)> expectedTransparentPoints,
            Bloom.Book.Book book = null
        )
        {
            // Setup
            if (book == null)
                book = SetupBook("coverImage.png", inputWidth, inputHeight);

            // System under test
            string thumbnailFilename = BookThumbNailer.GenerateSocialMediaSharingThumbnail(book);

            // Verification
            Assert.That(
                RobustFile.Exists(thumbnailFilename),
                Is.True,
                "Thumbnail does not exist at expected path"
            );
            using (var image = System.Drawing.Image.FromFile(thumbnailFilename))
            {
                Assert.That(image.Width, Is.EqualTo(thumbnailSize), "image width");
                Assert.That(image.Height, Is.EqualTo(thumbnailSize), "image height");

                var bitmap = new Bitmap(image);

                foreach (var (x, y) in expectedOpaquePoints)
                {
                    var pixel = bitmap.GetPixel(x, y);
                    var alphaOpacity = pixel.A;

                    Assert.That(
                        alphaOpacity,
                        Is.EqualTo(255),
                        $"Alpha at point ({x}, {y}) should be opaque."
                    );
                }

                foreach (var (x, y) in expectedTransparentPoints)
                {
                    var pixel = bitmap.GetPixel(x, y);
                    var alphaOpacity = pixel.A;

                    Assert.That(
                        alphaOpacity,
                        Is.EqualTo(0),
                        $"Alpha at point ({x}, {y}) should be transparent."
                    );
                }
            }
        }

        [TestCase("thumbnail.png")]
        [TestCase("thumbnail-70.png")]
        [TestCase("thumbnail-256.png")]
        [TestCase("thumbnail-75x75.png")]
        [TestCase("thumbnail-1027x768.png")]
        public void IsCoverImageSrcValid_PlaceholderImageButScenarioAllowsIt_Valid(
            string newThumbnailFileName
        )
        {
            var options = new HtmlThumbNailer.ThumbnailOptions { FileName = newThumbnailFileName };

            bool isValid = BookThumbNailer.IsCoverImageSrcValid("placeHolder.png", options);

            Assert.That(isValid, Is.True);
        }

        [TestCase("coverImage200.jpg")]
        [TestCase("coverImage-200.png")]
        [TestCase("coverImage-300x300.png")]
        [TestCase("thumbnail.jpg")]
        [TestCase("thumbnailAsdf.png")]
        [TestCase("thumbnail-70Asdf.png")]
        [TestCase("thumbnail-300x300Asdf.png")]
        public void IsCoverImageSrcValid_PlaceholderImageButScenarioDisallowsIt_NotValid(
            string newThumbnailFileName
        )
        {
            var options = new HtmlThumbNailer.ThumbnailOptions { FileName = newThumbnailFileName };

            bool isValid = BookThumbNailer.IsCoverImageSrcValid("placeHolder.png", options);

            Assert.That(isValid, Is.False);
        }
    }
}
