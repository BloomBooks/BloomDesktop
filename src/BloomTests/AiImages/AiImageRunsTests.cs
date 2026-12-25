using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using Bloom.AiImages;
using Bloom.CLI;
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

        private void MakePicture(string relativePath, Color color, ImageFormat format = null)
        {
            var path = Path.Combine(BookFolder, relativePath);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using var bitmap = new Bitmap(20, 10);
            using (var graphics = Graphics.FromImage(bitmap))
                graphics.Clear(color);
            RobustImageIO.SaveImage(bitmap, path, format ?? ImageFormat.Png);
        }

        private void MakeResult(string id, string slotId, Color color, object credits = null)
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
                    }
                )
            );
        }

        private static AiImageEditorApi.BookImage Slot(
            string id,
            string file,
            double share = 0.5,
            bool isPlaceholder = false
        ) =>
            new AiImageEditorApi.BookImage
            {
                id = id,
                pageLabel = "Label of " + id,
                FileName = file,
                ServedRelativePath = file,
                isPlaceholder = isPlaceholder,
                fractionOfPage = new AiImageEditorApi.FractionOfPage
                {
                    width = share,
                    height = share,
                },
            };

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
            Assert.That(pictures[0].SlotIds, Is.EqualTo(new[] { "cover:0", "p1:0" }));
            Assert.That(
                pictures[0].Where,
                Is.EqualTo(new[] { "Label of cover:0", "Label of p1:0" })
            );
        }

        [Test]
        public void ChoosePictures_ByFileNameOrSlot_AllWhenNoneNamed()
        {
            var cat = new AiImagesPicture
            {
                Id = "p1:0",
                File = "cat.png",
                SlotIds = new List<string> { "p1:0", "cover:0" },
            };
            var dog = new AiImagesPicture
            {
                Id = "p2:0",
                File = "dog.png",
                SlotIds = new List<string> { "p2:0" },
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
            Assert.That(result["useFreeTestModel"], Is.Null);

            request.MaxCostUsd = 2.5;
            result = AiImageRuns.MakeEditorRequest(request, new JObject(), pictures);
            Assert.That((double)result["maxCostUsd"], Is.EqualTo(2.5));
        }

        [Test]
        public void MakeRefusal_OverLimitOrNotConnected_SaysThatThePersonMustAct()
        {
            Assert.That(AiImageRuns.MakeRefusal("over-limit", "x").PersonMustAct, Is.True);
            Assert.That(AiImageRuns.MakeRefusal("not-connected", "x").PersonMustAct, Is.True);
            Assert.That(AiImageRuns.MakeRefusal(null, "x").PersonMustAct, Is.False);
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
        public void NewHistory_CopiesOnlyNewAndCompleteEntries()
        {
            var copy = Path.Combine(_testFolder.Path, "copy history");
            var real = Path.Combine(_testFolder.Path, "real history");
            Directory.CreateDirectory(copy);
            RobustFile.WriteAllText(Path.Combine(copy, "old.png"), "old");
            RobustFile.WriteAllText(Path.Combine(copy, "old.json"), "{}");
            var newHistory = new AiImageRuns.NewHistory(copy, real);

            RobustFile.WriteAllText(Path.Combine(copy, "new.png"), "new");
            newHistory.CopyToRealBook();
            Assert.That(Directory.Exists(real), Is.False, "new.json is not there yet");

            RobustFile.WriteAllText(Path.Combine(copy, "new.json"), "{}");
            newHistory.CopyToRealBook();
            Assert.That(
                Directory.GetFiles(real).Select(Path.GetFileName),
                Is.EquivalentTo(new[] { "new.png", "new.json" })
            );
        }

        [Test]
        public void ReadReply_NothingPrinted_GivesTheExitCodeAndErrors()
        {
            Assert.That(
                AiImagesJob.ReadReply(" ", 3, "It broke.").Error,
                Is.EqualTo("Bloom stopped with exit code 3. It broke.")
            );
            var reply = AiImagesJob.ReadReply(
                JsonConvert.SerializeObject(
                    new AiImagesReply { Error = "No.", PersonMustAct = true }
                ),
                2,
                ""
            );
            Assert.That(reply.Error, Is.EqualTo("No."));
            Assert.That(reply.PersonMustAct, Is.True);
        }

        [Test]
        public void CopyBookWithCollection_LeavesRecordingsBehind()
        {
            var collection = Path.Combine(_testFolder.Path, "My Books");
            var book = Path.Combine(collection, "Cat");
            Directory.CreateDirectory(Path.Combine(book, "audio"));
            var settingsPath = Path.Combine(collection, "My Books.bloomCollection");
            RobustFile.WriteAllText(settingsPath, "<Collection/>");
            RobustFile.WriteAllText(Path.Combine(collection, "customCollectionStyles.css"), "");
            RobustFile.WriteAllText(Path.Combine(book, "Cat.htm"), "<html/>");
            RobustFile.WriteAllText(Path.Combine(book, "audio", "1.mp3"), "sound");

            var bookCopy = AiImagesCommand.CopyBookWithCollection(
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
                }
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

        [Test]
        public void Apply_UnknownResultOrTwoForOnePicture_ChangesNothing()
        {
            var book = MakeBookWithPictures();
            MakeResult("abc", kPage1 + ":0", Color.Black);
            // The other place that shows the same picture.
            MakeResult("def", kPage2 + ":1", Color.White);
            MakeResult("gone", "nosuchpage:0", Color.White);

            var messages = new List<string>();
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
