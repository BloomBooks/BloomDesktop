using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using Bloom.AiImages;
using Bloom.Book;
using Bloom.CLI;
using Bloom.SafeXml;
using Bloom.web.controllers;
using BloomTests.Book;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.AiImages
{
    /// <summary>
    /// Tests what Bloom does around a run of the AI Image Editor without its window. What the editor
    /// itself does (prices, limits, the pictures) is tested in bloom-ai-image-tools.
    /// </summary>
    [TestFixture]
    public class AiImageRunsTests : BookTestsBase
    {
        private const string kPage1 = "11111111-aaaa-bbbb-cccc-000000000001";
        private const string kPage2 = "11111111-aaaa-bbbb-cccc-000000000002";

        private string BookFolder => _tempFolder.Path;

        private void MakePicture(string relativePath, Color color)
        {
            var path = Path.Combine(BookFolder, relativePath);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using var bitmap = new Bitmap(20, 10);
            using (var graphics = Graphics.FromImage(bitmap))
                graphics.Clear(color);
            RobustImageIO.SaveImage(bitmap, path, ImageFormat.Png);
        }

        private void MakeResult(
            string id,
            string slotId,
            Color color,
            object credits = null,
            string source = null
        )
        {
            MakePicture($".ai-image-editor/history/{id}.png", color);
            RobustFile.WriteAllText(
                Path.Combine(BookFolder, ".ai-image-editor", "history", id + ".json"),
                JsonConvert.SerializeObject(
                    new
                    {
                        id,
                        toolId = "change_style",
                        incomingSlotId = slotId,
                        credits,
                        sourceFingerprint = source,
                    }
                )
            );
        }

        private static AiImageEditorApi.BookImage Slot(
            string id,
            string file,
            double share = 0.5,
            bool isPlaceholder = false,
            int left = 0
        ) =>
            new AiImageEditorApi.BookImage
            {
                id = id,
                pageLabel = "Label of " + id,
                FileName = file,
                isPlaceholder = isPlaceholder,
                fractionOfPage = new AiImageEditorApi.FractionOfPage(share, share),
                Element = MakeImg(file, left),
            };

        // An img in a frame that shows only part of it, unless left is 0.
        private static SafeXmlElement MakeImg(string file, int left) =>
            ImgOf(
                new HtmlDom(
                    $@"<html><body><div id='page'><div class='bloom-canvas-element' style='width: 20px; height: 10px'>
                        <div class='bloom-imageContainer'><img src='{Uri.EscapeDataString(file)}' style='width: {(left == 0 ? 20 : 40)}px; left: {left}px; top: 0px'/></div>
                    </div></div></body></html>"
                ),
                "page"
            );

        [Test]
        public void GroupByPicture_SameContentInTwoFiles_IsOnePicture_NamedForItsLargestPlace()
        {
            MakePicture("cat.png", Color.Red);
            MakePicture("cat on cover.png", Color.Red);
            MakePicture("dog.png", Color.Blue);

            var pictures = AiImageRuns.GroupByPicture(
                new List<AiImageEditorApi.BookImage>
                {
                    Slot("cover:0", "cat on cover.png", 0.3),
                    Slot("p1:0", "cat.png", 0.9),
                    Slot("p2:0", "dog.png"),
                    Slot("p3:0", "placeHolder.png", isPlaceholder: true),
                    Slot("p4:0", "a file that is gone.png"),
                },
                BookFolder
            );

            Assert.That(pictures.Select(p => p.File), Is.EqualTo(new[] { "cat.png", "dog.png" }));
            Assert.That(pictures[0].Id, Is.EqualTo("p1:0"));
            Assert.That(
                pictures[0].Slots.Select(s => s.id),
                Is.EqualTo(new[] { "cover:0", "p1:0" })
            );
            Assert.That(
                pictures[0].Where,
                Is.EqualTo(new[] { "Label of cover:0", "Label of p1:0" })
            );
            // Either file can be asked for.
            foreach (var file in new[] { "cat.png", "cat on cover.png" })
                Assert.That(
                    AiImageRuns.ChoosePictures(pictures, new List<string> { file }),
                    Is.EqualTo(new[] { pictures[0] })
                );
        }

        [Test]
        public void GroupByPicture_SamePictureCroppedInTwoWays_IsTwoPictures()
        {
            MakePicture("cat.png", Color.Red);
            var pictures = AiImageRuns.GroupByPicture(
                new List<AiImageEditorApi.BookImage>
                {
                    Slot("p1:0", "cat.png", left: -5),
                    Slot("p2:0", "cat.png", left: -15),
                    Slot("p3:0", "cat.png", left: -5),
                },
                BookFolder
            );

            Assert.That(
                pictures.Select(p => string.Join(" ", p.Slots.Select(s => s.id))),
                Is.EqualTo(new[] { "p1:0 p3:0", "p2:0" })
            );
        }

        [Test]
        public void EnumerateBookImages_OldBookNamesAFileWithEncodingLeftIn_NamesTheFileThatIsThere()
        {
            var book = MakeBookWithPictures();
            MakePicture("my pic.png", Color.Green);
            // Decoded once, as for any src, this is still "my%20pic.png".
            ImgOf(book, kPage1).SetAttribute("src", "my%2520pic.png");
            // Here a file really has that name.
            MakePicture("100%25.png", Color.Yellow);
            ImgOf(book, kPage2).SetAttribute("src", "100%2525.png");

            var images = AiImageEditorApi.EnumerateBookImages(book.OurHtmlDom, book.FolderPath);

            Assert.That(images[0].FileName, Is.EqualTo("my pic.png"));
            Assert.That(images[0].src, Does.EndWith("/my%20pic.png"));
            Assert.That(images[1].FileName, Is.EqualTo("100%25.png"));
            Assert.That(images[1].src, Does.EndWith("/100%2525.png"));
            // So work on the book, and on a cropped picture of that kind, can go on.
            Assert.That(
                AiImageRuns.GroupByPicture(images, book.FolderPath).Select(p => p.File),
                Is.EqualTo(new[] { "my pic.png", "100%25.png", "cat.png" })
            );
        }

        [Test]
        public void FollowRenamedBook_BringsTheHistoryToTheBook()
        {
            var collection = Path.Combine(_testFolder.Path, "Renamed");
            var oldFolder = Path.Combine(collection, "My Story");
            var newFolder = Path.Combine(collection, "Our Story");
            var oldHistory = Path.Combine(oldFolder, ".ai-image-editor", "history");
            Directory.CreateDirectory(oldHistory);
            Directory.CreateDirectory(newFolder);
            RobustFile.WriteAllText(Path.Combine(oldHistory, "abc.png"), "x");
            RobustFile.WriteAllText(
                Path.Combine(newFolder, "meta.json"),
                "{\"bookInstanceId\":\"the-id\"}"
            );
            RobustFile.WriteAllText(Path.Combine(newFolder, "Our Story.htm"), "<html/>");

            Assert.That(
                AiImageRuns.FollowRenamedBook(newFolder, "the-id"),
                Is.Null,
                "it is where it was"
            );
            Assert.That(AiImageRuns.FollowRenamedBook(oldFolder, "the-id"), Is.EqualTo(newFolder));
            Assert.That(
                RobustFile.Exists(
                    Path.Combine(newFolder, ".ai-image-editor", "history", "abc.png")
                ),
                Is.True
            );
            Assert.That(Directory.Exists(oldFolder), Is.False);
        }

        [Test]
        public void ChoosePictures_ByFileNameOrSlot_AllWhenNoneNamed()
        {
            var cat = new AiImagesPicture
            {
                Id = "p1:0",
                File = "cat.png",
                Slots = new List<AiImageEditorApi.BookImage>
                {
                    Slot("p1:0", "cat.png"),
                    Slot("cover:0", "cat.png"),
                },
            };
            var dog = new AiImagesPicture
            {
                Id = "p2:0",
                File = "dog.png",
                Slots = new List<AiImageEditorApi.BookImage> { Slot("p2:0", "dog.png") },
            };
            var both = new List<AiImagesPicture> { cat, dog };

            Assert.That(AiImageRuns.ChoosePictures(both, null), Is.EqualTo(both));
            Assert.That(AiImageRuns.ChoosePictures(both, new List<string>()), Is.EqualTo(both));
            Assert.That(
                // The same picture named twice must not be paid for twice.
                AiImageRuns.ChoosePictures(both, new List<string> { "CAT.png", "cover:0" }),
                Is.EqualTo(new[] { cat })
            );
            var refusal = Assert.Throws<AiImageRuns.RefusedException>(() =>
                AiImageRuns.ChoosePictures(both, new List<string> { "bird.png" })
            );
            Assert.That(refusal.Message, Does.Contain("cat.png, dog.png"));
            Assert.Throws<AiImageRuns.RefusedException>(() =>
                AiImageRuns.ChoosePictures(new List<AiImagesPicture>(), null)
            );
        }

        [Test]
        public void MakeEditorRequest_NoLimitGiven_LimitsToWhatNeedsNoApproval()
        {
            var pictures = new List<AiImagesPicture> { new AiImagesPicture { Id = "p1:0" } };
            var request = new AiImagesRequest { Action = "run", Tool = "change_style" };

            var result = AiImageRuns.MakeEditorRequest(request, new JObject(), pictures);
            Assert.That((double)result["maxCostUsd"], Is.EqualTo(1.0));
            Assert.That(result["imageIds"].Select(id => (string)id), Is.EqualTo(new[] { "p1:0" }));

            request.MaxCostUsd = 2.5;
            result = AiImageRuns.MakeEditorRequest(request, new JObject(), pictures);
            Assert.That((double)result["maxCostUsd"], Is.EqualTo(2.5));
        }

        [Test]
        public void MakeRefusal_OverLimitOrNotConnected_SaysThatThePersonMustAct()
        {
            AiImagesReply Refuse(string reason) => AiImageRuns.MakeRefusal(reason, "x").ToReply();
            Assert.That(Refuse("over-limit").PersonMustAct, Is.True);
            Assert.That(Refuse("not-connected").PersonMustAct, Is.True);
            Assert.That(Refuse(null).PersonMustAct, Is.False);
            Assert.That(Refuse("no-price").Reason, Is.EqualTo("no-price"));
        }

        [Test]
        public void CheckBookFolder_TeamCollection_RefusesOnlyWhatWritesInTheBook()
        {
            var collection = Path.Combine(_testFolder.Path, "Team Books");
            var book = Path.Combine(collection, "Cat");
            Directory.CreateDirectory(book);
            RobustFile.WriteAllText(Path.Combine(book, "meta.json"), "{}");
            RobustFile.WriteAllText(Path.Combine(book, "Cat.htm"), "<html/>");
            var request = new AiImagesRequest { Action = "run", BookFolder = book + "\\" };
            Assert.Throws<AiImageRuns.RefusedException>(
                () => AiImageRuns.CheckBookFolder(request),
                "it is not in a collection yet"
            );

            RobustFile.WriteAllText(
                Path.Combine(collection, "Team Books.bloomCollection"),
                "<Collection/>"
            );
            Assert.DoesNotThrow(() => AiImageRuns.CheckBookFolder(request));
            Assert.That(request.BookFolder, Is.EqualTo(book));
            var currentDirectory = Environment.CurrentDirectory;
            try
            {
                Environment.CurrentDirectory = collection;
                request.BookFolder = "Cat";
                AiImageRuns.CheckBookFolder(request);
            }
            finally
            {
                Environment.CurrentDirectory = currentDirectory;
            }
            Assert.That(request.BookFolder, Is.EqualTo(book));

            RobustFile.WriteAllText(Path.Combine(collection, "TeamCollectionLink.txt"), "there");
            foreach (var action in new[] { "run", "apply" })
            {
                request.Action = action;
                Assert.Throws<AiImageRuns.RefusedException>(() =>
                    AiImageRuns.CheckBookFolder(request)
                );
            }
            request.Action = "estimate";
            Assert.DoesNotThrow(() => AiImageRuns.CheckBookFolder(request));
        }

        [Test]
        public void CopyWithItsCollection_LeavesOutWhatTheEditorDoesNotNeed()
        {
            var collection = Path.Combine(_testFolder.Path, "My Books");
            var book = Path.Combine(collection, "Cat");
            Directory.CreateDirectory(Path.Combine(book, "audio"));
            var settingsPath = Path.Combine(collection, "My Books.bloomCollection");
            RobustFile.WriteAllText(settingsPath, "<Collection/>");
            RobustFile.WriteAllText(Path.Combine(collection, "customCollectionStyles.css"), "");
            RobustFile.WriteAllText(Path.Combine(book, "Cat.htm"), "<html/>");
            RobustFile.WriteAllText(Path.Combine(book, "audio", "1.mp3"), "sound");

            var bookCopy = AiImagesCommand.CopyWithItsCollection(
                book,
                settingsPath,
                Path.Combine(_testFolder.Path, "temp"),
                out var settingsCopy
            );

            Assert.That(RobustFile.Exists(settingsCopy), Is.True);
            Assert.That(RobustFile.Exists(Path.Combine(bookCopy, "Cat.htm")), Is.True);
            Assert.That(
                RobustFile.Exists(
                    Path.Combine(Path.GetDirectoryName(bookCopy), "customCollectionStyles.css")
                ),
                Is.True
            );
            Assert.That(RobustFile.Exists(Path.Combine(bookCopy, "audio", "1.mp3")), Is.False);
        }

        // A book that shows cat.png on both pages, and dog.png on the second too.
        private Bloom.Book.Book MakeBookWithPictures()
        {
            string Picture(string file) =>
                $@"<div class='bloom-canvas'>
                    <div class='bloom-canvas-element bloom-backgroundImage' style='width: 200px; height: 100px'>
                        <div class='bloom-imageContainer'><img src='{file}' data-creator='Old'/></div>
                    </div></div>";
            var book = CreateBookWithPhysicalFile(
                $@"<div class='bloom-page numberedPage' id='{kPage1}' data-page-number='1'>
                    <div class='marginBox'>{Picture("cat.png")}</div></div>
                <div class='bloom-page numberedPage' id='{kPage2}' data-page-number='2'>
                    <div class='marginBox'>{Picture("dog.png")}{Picture("cat.png")}</div></div>"
            );
            MakePicture("cat.png", Color.Red);
            MakePicture("dog.png", Color.Blue);
            return book;
        }

        [Test]
        public void Apply_PutsTheResultWhereverThePictureShows_WithItsCredits()
        {
            var book = MakeBookWithPictures();
            MakeResult(
                "abc",
                kPage1 + ":0",
                Color.Black,
                new
                {
                    creator = "Ann",
                    copyrightNotice = "Copyright © 2020, Ann",
                    licenseUrl = "http://creativecommons.org/licenses/by/4.0/",
                },
                Shown(book, kPage1 + ":0")
            );

            var reply = AiImageRuns.Apply(book, new List<string> { "abc" });

            Assert.That(reply.Error, Is.Null);
            Assert.That(
                reply.Applied.Select(a => a.Where),
                Is.EqualTo(new[] { "Page 1", "Page 2 - Image 2" })
            );
            Assert.That(reply.Applied.Select(a => a.OldFile), Is.All.EqualTo("cat.png"));
            // Read it again, to see what was saved.
            var html = RobustFile.ReadAllText(book.GetPathHtmlFile());
            Assert.That(html, Does.Not.Contain("src=\"cat.png\""));
            Assert.That(html, Does.Contain("src=\"dog.png\""));
            foreach (var applied in reply.Applied)
            {
                Assert.That(html, Does.Contain($"src=\"{applied.NewFile}\""));
                var credits = AiImageEditorApi.GetCreditsForImageFile(
                    book.FolderPath,
                    applied.NewFile
                );
                Assert.That(credits.creator, Is.EqualTo("Ann"));
                Assert.That(credits.copyrightNotice, Is.EqualTo("Copyright © 2020, Ann"));
                Assert.That(credits.licenseUrl, Does.Contain("licenses/by/4.0"));
            }
        }

        // What a slot of the book shows now, as a run would record it in a result.
        private string Shown(Bloom.Book.Book book, string slotId) =>
            AiImageRuns.GetFingerprint(
                AiImageEditorApi
                    .EnumerateBookImages(book.OurHtmlDom, book.FolderPath)
                    .Single(image => image.id == slotId),
                book.FolderPath
            );

        private static SafeXmlElement ImgOf(Bloom.Book.Book book, string pageId) =>
            ImgOf(book.OurHtmlDom, pageId);

        private static SafeXmlElement ImgOf(HtmlDom dom, string pageId) =>
            dom.SelectSingleNode($"//div[@id='{pageId}']//img");

        private static void AssertRefusedAsChanged(Bloom.Book.Book book, string resultId)
        {
            var refusal = Assert.Throws<AiImageRuns.RefusedException>(() =>
                AiImageRuns.Apply(book, new List<string> { resultId })
            );
            Assert.That(refusal.ToReply().Reason, Is.EqualTo("changed"));
            Assert.That(refusal.ToReply().PersonMustAct, Is.True);
        }

        [Test]
        public void Apply_AnotherPictureIsThereNow_IsRefusedUntilThePersonSaysSo()
        {
            var book = MakeBookWithPictures();
            // Made from a dog.png that was there before, for the place that shows cat.png now.
            MakeResult("abc", kPage1 + ":0", Color.Black, source: Shown(book, kPage2 + ":0"));

            AssertRefusedAsChanged(book, "abc");

            var reply = AiImageRuns.Apply(book, new List<string> { "abc" }, replaceChanged: true);
            // Only there: the other place that shows cat.png was never part of this.
            Assert.That(reply.Applied.Single().Where, Is.EqualTo("Page 1"));
            Assert.That(reply.Applied.Single().OldFile, Is.EqualTo("cat.png"));
        }

        [Test]
        public void Apply_ResultDoesNotSayWhatItWasMadeFrom_IsRefused()
        {
            var book = MakeBookWithPictures();
            MakeResult("fromWindow", kPage1 + ":0", Color.Black);
            AssertRefusedAsChanged(book, "fromWindow");
        }

        [Test]
        public void Apply_PictureCroppedSince_IsRefused_ButNotOneCroppedBefore()
        {
            var book = MakeBookWithPictures();
            MakeResult("whole", kPage1 + ":0", Color.Black, source: Shown(book, kPage1 + ":0"));
            const string kCrop = "width: 400px; left: -100px; top: -20px;";
            ImgOf(book, kPage1).SetAttribute("style", kCrop);
            var cropped = Shown(book, kPage1 + ":0");
            Assert.That(cropped, Does.Contain(" -0.250 -0.050 0.500 0.250"));

            AssertRefusedAsChanged(book, "whole");

            MakeResult("ofPart", kPage1 + ":0", Color.Black, source: cropped);
            ImgOf(book, kPage1).SetAttribute("style", kCrop.Replace("-100px", "-140px"));
            AssertRefusedAsChanged(book, "ofPart");

            ImgOf(book, kPage1).SetAttribute("style", kCrop);
            Assert.That(AiImageRuns.Apply(book, new List<string> { "ofPart" }).Error, Is.Null);
        }

        [Test]
        public void OfferCroppedImagesAsShown_ChangesOnlyTheCroppedOne()
        {
            var book = MakeBookWithPictures();
            ImgOf(book, kPage1).SetAttribute("style", "width: 400px; left: -100px; top: -20px;");
            var images = AiImageEditorApi.EnumerateBookImages(book.OurHtmlDom, book.FolderPath);
            Assert.That(images[0].src, Does.EndWith("/cat.png"));

            AiImageEditorApi.OfferCroppedImagesAsShown(images, book.FolderPath);

            Assert.That(images[0].src, Does.EndWith($"/cropped/{kPage1}-0.png"));
            Assert.That(images[1].src, Does.EndWith("/dog.png"));
            Assert.That(images[2].src, Does.EndWith("/cat.png"));
        }

        [Test]
        public void Apply_CroppedPictureCannotBeRendered_IsStillKnownToBeUnchanged()
        {
            var book = MakeBookWithPictures();
            ImgOf(book, kPage1).SetAttribute("style", "width: 400px; left: -100px; top: -20px;");
            MakeResult("abc", kPage1 + ":0", Color.Black, source: Shown(book, kPage1 + ":0"));
            // A file where the folder for the renderings should be.
            var croppedViews = Path.Combine(
                BookFolder,
                AiImageEditorApi.kWorkingFolderName,
                AiImageEditorApi.kCroppedViewFolderName
            );
            if (Directory.Exists(croppedViews))
                Directory.Delete(croppedViews, true);
            RobustFile.WriteAllText(croppedViews, "");

            Assert.That(AiImageRuns.Apply(book, new List<string> { "abc" }).Error, Is.Null);
        }

        [Test]
        public void Apply_AnotherResultOfTheSamePicture_IsAllowedUntilSomebodyChangesTheFirst()
        {
            var book = MakeBookWithPictures();
            var source = Shown(book, kPage2 + ":0");
            MakeResult("abc", kPage2 + ":0", Color.Black, source: source);
            MakeResult("def", kPage2 + ":0", Color.White, source: source);
            Assert.That(AiImageRuns.Apply(book, new List<string> { "abc" }).Error, Is.Null);

            var reply = AiImageRuns.Apply(book, new List<string> { "def" });

            Assert.That(reply.Error, Is.Null);
            // The person crops the result that is there now.
            ImgOf(book, kPage2).SetAttribute("style", "width: 400px; left: -100px; top: -20px;");
            AssertRefusedAsChanged(book, "abc");

            // Or puts one of their own there, whatever its name.
            ImgOf(book, kPage2).RemoveAttribute("style");
            MakePicture(reply.Applied.Single().NewFile, Color.Green);
            AssertRefusedAsChanged(book, "abc");
        }

        [Test]
        public void ApplyReplacements_BookCannotBeSaved_SaysSo_AndKeepsTheFilesThatItNames()
        {
            // Bloom deletes a picture with such a name once the book no longer uses it.
            SetDom(
                $@"<div class='bloom-page numberedPage' id='{kPage1}'><div class='marginBox'>
                    <div class='bloom-imageContainer'><img src='ai-image1.png'/></div></div></div>"
            );
            MakePicture("ai-image1.png", Color.Red);
            MakeResult("abc", kPage1 + ":0", Color.Black);
            var oldPicture = Path.Combine(BookFolder, "ai-image1.png");
            AiImageEditorApi.CommitReply Commit(Bloom.Book.Book book) =>
                AiImageEditorApi.ApplyReplacements(
                    book,
                    new List<AiImageEditorApi.CommitReplacement>
                    {
                        new AiImageEditorApi.CommitReplacement
                        {
                            incomingId = kPage1 + ":0",
                            resultId = "abc",
                        },
                    },
                    currentPageId: null
                );

            _storage.Setup(storage => storage.Save()).Throws(new UnauthorizedAccessException());
            var reply = Commit(CreateBook());

            Assert.That(reply.ok, Is.False);
            Assert.That(reply.appliedCount, Is.EqualTo(0));
            Assert.That(reply.results.Single().ok, Is.False);
            Assert.That(reply.results.Single().error, Does.Contain("could not save"));
            Assert.That(RobustFile.Exists(oldPicture), Is.True);

            // The same commit when the book can be saved, to see that the old picture then goes.
            ImgOf(_bookDom, kPage1).SetAttribute("src", "ai-image1.png");
            _storage.Setup(storage => storage.Save());
            Assert.That(Commit(CreateBook()).ok, Is.True);
            Assert.That(RobustFile.Exists(oldPicture), Is.False);
        }

        [Test]
        public void Apply_ReadOnlyBook_IsRefusedAtOnce()
        {
            var book = MakeBookWithPictures();
            MakeResult("abc", kPage1 + ":0", Color.Black, source: Shown(book, kPage1 + ":0"));
            var htm = book.GetPathHtmlFile();
            File.SetAttributes(htm, FileAttributes.ReadOnly);
            try
            {
                var refusal = Assert.Throws<AiImageRuns.RefusedException>(() =>
                    AiImageRuns.Apply(book, new List<string> { "abc" })
                );
                Assert.That(refusal.Message, Does.Contain("cannot write"));
            }
            finally
            {
                File.SetAttributes(htm, FileAttributes.Normal); // so that TearDown can delete it
            }
        }

        [Test]
        public void Apply_UnknownResultOrTwoForOnePicture_ChangesNothing()
        {
            var book = MakeBookWithPictures();
            var source = Shown(book, kPage1 + ":0");
            MakeResult("abc", kPage1 + ":0", Color.Black, source: source);
            // The other place that shows the same picture.
            MakeResult("def", kPage2 + ":1", Color.White, source: source);
            MakeResult("gone", "nosuchpage:0", Color.White);

            var messages = new List<string>();
            var htmlBefore = RobustFile.ReadAllText(book.GetPathHtmlFile());
            foreach (
                var results in new[]
                {
                    new List<string> { "abc", "nosuchresult" },
                    new List<string> { "abc", "def" },
                    new List<string> { "abc", "gone" },
                    new List<string>(),
                    null,
                }
            )
            {
                var refusal = Assert.Throws<AiImageRuns.RefusedException>(() =>
                    AiImageRuns.Apply(book, results)
                );
                messages.Add(refusal.Message);
            }
            Assert.That(RobustFile.ReadAllText(book.GetPathHtmlFile()), Is.EqualTo(htmlBefore));
            // Each for its own reason.
            Assert.That(messages[0], Does.Contain("no result \"nosuchresult\""));
            Assert.That(messages[1], Does.Contain("for the same picture"));
            Assert.That(messages[2], Does.Contain("no longer in the book"));

            var files = AiImageEditorApi.CollectReferencedImageFileNames(book.OurHtmlDom);
            Assert.That(files, Does.Contain("cat.png").And.Contain("dog.png"));
            Assert.That(
                files.Where(file => file.StartsWith("ai-image", StringComparison.Ordinal)),
                Is.Empty
            );
        }
    }
}
