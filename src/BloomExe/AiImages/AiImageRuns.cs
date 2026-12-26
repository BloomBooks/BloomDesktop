using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using Bloom.Book;
using Bloom.Collection;
using Bloom.ImageProcessing;
using Bloom.Publish;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using Bloom.Utils;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiImages
{
    /// <summary>
    /// Runs the AI Image Editor's tools on a book's pictures without its window, for a person's own
    /// AI. The editor itself does the work: we load the same app that the window shows, in an
    /// off-screen browser, with ?mode=bloom-headless (see lib/headlessRuns.ts in
    /// bloom-ai-image-tools). So the prompts, the models, the prices, the person's OpenRouter account
    /// and the history in the book's folder are those of the window.
    /// </summary>
    /// <remarks>
    /// A picture takes a minute or so to make, and the person may be using Bloom meanwhile. So the work
    /// is in two parts:
    ///
    /// - <see cref="AskEditor"/> happens in a Bloom of its own that has no window
    ///   (AiImagesCommand), on a temporary copy of the book. The editor saves each picture in the
    ///   .ai-image-editor folder of the real book, which Bloom does not hold in memory.
    /// - <see cref="Apply"/> changes the book, which takes a moment. No other Bloom may have the
    ///   collection open then.
    /// </remarks>
    internal static class AiImageRuns
    {
        /// <summary>The highest cost of a job that the person need not be asked about.</summary>
        public const double kMostWithoutApprovalUsd = 1.0;

        /// <summary>
        /// A developer sets this to anything to try all of this for nothing: the prices are the real
        /// ones, and the pictures come from the AI Image Editor's free test model. We then keep the
        /// person's OpenRouter key to ourselves, so nothing can be spent whatever is asked for.
        /// </summary>
        private const string kFreeTestModelEnvironmentVariable = "BLOOM_AI_IMAGES_FREE_TEST_MODEL";

        // How long the editor may go without finishing another picture. The slowest models take a few
        // minutes for one, and it waits up to 50 seconds and tries again when a service is busy.
        private const int kNoProgressTimeoutMs = 15 * 60 * 1000;

        /// <summary>A refusal in words for the AI that asked, or for the person whom it serves.</summary>
        internal class RefusedException : ApplicationException
        {
            private readonly AiImagesReply _reply;

            /// <param name="reason">see <see cref="AiImagesReply.Reason"/></param>
            public RefusedException(
                string message,
                bool personMustAct = false,
                string reason = null
            )
                : base(message)
            {
                _reply = new AiImagesReply
                {
                    Error = message,
                    PersonMustAct = personMustAct,
                    Reason = reason,
                };
            }

            /// <summary>The refusal as the answer to the request.</summary>
            public AiImagesReply ToReply() => _reply;
        }

        /// <summary>
        /// Refuse a book that a request must not work on, and put the path of its folder in full.
        /// </summary>
        internal static void CheckBookFolder(AiImagesRequest request)
        {
            var folder = string.IsNullOrEmpty(request.BookFolder)
                ? null
                : Path.TrimEndingDirectorySeparator(Path.GetFullPath(request.BookFolder));
            if (
                folder == null
                || !CommandLineBookUploader.IsBookFolder(folder)
                || !RobustFile.Exists(Path.Combine(folder, BookInfo.MetaDataFileName))
                || CollectionSettings.GetSettingsFilePath(Path.GetDirectoryName(folder)) == null
            )
                throw new RefusedException(
                    $"\"{request.BookFolder}\" is not the folder of a book in a collection."
                );
            request.BookFolder = folder;
            var changesTheFolder = request.Action == "run" || request.Action == "apply";
            if (
                changesTheFolder
                && CollectionChooserApi.IsTeamCollectionFolder(
                    Path.GetDirectoryName(request.BookFolder)
                )
            )
                throw new RefusedException(
                    "This book is in a Team Collection. Ask the person to check it out and use the AI Image Editor in Bloom.",
                    personMustAct: true
                );
        }

        /// <summary>
        /// Answer "tools", "estimate" or "run".
        /// </summary>
        /// <param name="projectContext">an open copy of the book's collection</param>
        /// <param name="bookCopy">the folder of a copy of the book there, which we may change</param>
        /// <param name="reportProgress">called with how many pictures are done, of how many</param>
        internal static AiImagesReply AskEditor(
            ProjectContext projectContext,
            AiImagesRequest request,
            string bookCopy,
            Action<int, int> reportProgress
        )
        {
            var book = OpenCopy(projectContext, request, bookCopy);
            var launch = projectContext.AiImageEditorApi.StartSession(
                book,
                Path.Combine(request.BookFolder, AiImageEditorApi.kWorkingFolderName)
            );
            var useFreeTestModel = !string.IsNullOrEmpty(
                Environment.GetEnvironmentVariable(kFreeTestModelEnvironmentVariable)
            );
            if (useFreeTestModel)
                launch.apiKey = null;
            var pictures = GroupByPicture(launch.bookImages, book.FolderPath);
            var init = JObject.FromObject(launch);
            // The editor writes this into each result, as sourceFingerprint.
            foreach (var image in init["bookImages"])
                image["fingerprint"] = pictures
                    .Find(picture => picture.Slots.Any(slot => slot.id == (string)image["id"]))
                    ?.Fingerprint;

            using var browser = new OffScreenBrowser(contactsOnlyBloomServer: false);
            if (request.Action != "tools")
            {
                pictures = ChoosePictures(pictures, request.Pictures);
                init["bookImages"] = GetBookImagesWithSuggestedTargets(browser, book, init);
            }
            var editorRequest = MakeEditorRequest(request, init, pictures);
            editorRequest["useFreeTestModel"] = useFreeTestModel;
            var started = DateTime.UtcNow;
            JObject answer;
            try
            {
                answer = AskEditorPage(browser, launch.editorUrl, editorRequest, reportProgress);
            }
            catch (Exception e) when (request.Action == "run")
            {
                return MakeReplyToBrokenRun(e, request.BookFolder, book.ID, started);
            }
            TrackEditorEvents(answer, book.ID);

            var reply = new AiImagesReply { Pictures = pictures, Editor = answer };
            if (request.Action == "run")
            {
                reply.NewBookFolder = FollowRenamedBook(request.BookFolder, book.ID, started);
                AddResults(reply, answer, reply.NewBookFolder ?? request.BookFolder);
            }
            return reply;
        }

        /// <summary>
        /// Open the copy of the book, and refuse one that the editor must not work on.
        /// </summary>
        private static Book.Book OpenCopy(
            ProjectContext projectContext,
            AiImagesRequest request,
            string bookCopy
        )
        {
            var whyMissing = AiImageEditorApi.WhyEditorIsMissing();
            if (whyMissing != null)
                throw new RefusedException(whyMissing);
            var book = projectContext.BookServer.GetBookFromBookInfo(
                new BookInfo(bookCopy, true, new AlwaysEditSaveContext())
            );
            var feature = FeatureStatus.GetFeatureStatus(
                projectContext.Settings.Subscription,
                FeatureName.AiImageEditing,
                book
            );
            if (!feature.Enabled)
                throw new RefusedException(
                    $"The AI Image Editor needs a Bloom subscription of the {feature.SubscriptionTier} tier or higher, and this collection does not have one. A person can enter a subscription code in Bloom, under Settings.",
                    personMustAct: true
                );
            if (BookProcessor.NeedsPageLayoutUpdate(book))
            {
                // The update gives a picture from an older Bloom its frame, which is how we find it, and
                // records the size of the frame, which the cost depends on. It can also give pages other
                // ids. So if only our copy had it, results would name places that the real book lacks.
                if (request.Action == "run")
                    throw new RefusedException(
                        "Bloom has not laid out this book's pages since they were changed. Have Bloom finish the book first (external/process-book or the processBook command), then try again.",
                        reason: "needs-finish"
                    );
                BookProcessor.ProcessBook(book);
            }
            return book;
        }

        /// <summary>
        /// The answer when a run breaks off: the reason, and the pictures that were finished before, which
        /// may be paid for.
        /// </summary>
        internal static AiImagesReply MakeReplyToBrokenRun(
            Exception e,
            string bookFolder,
            string bookId,
            DateTime started
        )
        {
            Logger.WriteError("aiImages: a run broke off", e);
            var reply =
                (e as RefusedException)?.ToReply() ?? new AiImagesReply { Error = e.Message };
            try
            {
                reply.NewBookFolder = FollowRenamedBook(bookFolder, bookId, started);
            }
            catch (RefusedException)
            {
                // The book is gone. What was finished is still where the editor saved it.
            }
            var history = GetHistoryFolder(reply.NewBookFolder ?? bookFolder);
            var finished = EnumerateFilesSince(history, started)
                .Where(path => Path.GetExtension(path) != ".json")
                .ToDictionary(Path.GetFileNameWithoutExtension);
            if (finished.Count > 0)
                reply.ResultFiles = finished;
            return reply;
        }

        private static string GetHistoryFolder(string bookFolder) =>
            Path.Combine(bookFolder, AiImageEditorApi.kWorkingFolderName, "history");

        private static List<string> EnumerateFilesSince(string folder, DateTime startUtc) =>
            Directory.Exists(folder)
                ? Directory
                    .EnumerateFiles(folder)
                    .Where(path => RobustFile.GetLastWriteTimeUtc(path) >= startUtc)
                    .ToList()
                : new List<string>();

        /// <summary>
        /// If the person gave the book another title during a run, its folder got another name, and the
        /// editor saved the rest of the pictures under the old one. Then bring those to the book, and
        /// return its folder. Otherwise return null.
        /// </summary>
        /// <param name="started">when the run started, in universal time</param>
        internal static string FollowRenamedBook(string bookFolder, string bookId, DateTime started)
        {
            // Another book can have taken the old name since.
            if (BookMetaData.FromFolder(bookFolder)?.Id == bookId)
                return null;
            var newFolder = BookInfo.FindRenamedFolder(bookFolder, bookId);
            if (newFolder == null)
                throw new RefusedException(
                    $"The book is no longer in {bookFolder}. The pictures that were made are in the folder {AiImageEditorApi.kWorkingFolderName} there."
                );
            Directory.CreateDirectory(GetHistoryFolder(newFolder));
            foreach (var file in EnumerateFilesSince(GetHistoryFolder(bookFolder), started))
                RobustFile.Move(
                    file,
                    Path.Combine(GetHistoryFolder(newFolder), Path.GetFileName(file))
                );
            // When the editor saves a picture, it makes the old folder again, for its own files alone.
            if (
                Directory.Exists(bookFolder)
                && Directory
                    .EnumerateFileSystemEntries(bookFolder)
                    .All(path => Path.GetFileName(path) == AiImageEditorApi.kWorkingFolderName)
            )
                SIL.IO.RobustIO.DeleteDirectoryAndContents(bookFolder);
            return newFolder;
        }

        /// <summary>
        /// Add to the reply what a run made and what it could not make.
        /// </summary>
        private static void AddResults(AiImagesReply reply, JObject answer, string bookFolder)
        {
            reply.ResultFiles = answer["results"]
                .Select(result => (string)result["resultId"])
                .ToDictionary(id => id, id => FindResultFile(bookFolder, id));
            var failures = answer["failures"].Count();
            if (failures > 0)
                reply.Error =
                    $"{failures} of {reply.Pictures.Count} pictures could not be made. See editor.failures.";
        }

        /// <summary>
        /// The request in the form that the editor takes (HeadlessRequest in lib/headlessRuns.ts).
        /// </summary>
        internal static JObject MakeEditorRequest(
            AiImagesRequest request,
            JObject init,
            List<AiImagesPicture> pictures
        )
        {
            var result = new JObject { ["action"] = request.Action, ["init"] = init };
            if (request.Action == "tools")
                return result;
            result["toolId"] = request.Tool;
            result["params"] = JObject.FromObject(
                request.Params ?? new Dictionary<string, string>()
            );
            if (!string.IsNullOrEmpty(request.Model))
                result["modelId"] = request.Model;
            result["imageIds"] = new JArray(pictures.Select(picture => picture.Id));
            result["maxCostUsd"] = request.MaxCostUsd ?? kMostWithoutApprovalUsd;
            return result;
        }

        /// <summary>
        /// What a slot shows: the content of the picture's file, its credits included, and which part of
        /// it is visible. It changes when somebody puts another picture there, or changes or crops this one.
        /// The editor writes it into a result as sourceFingerprint, and we compare it when the result is
        /// applied.
        /// </summary>
        /// <remarks>From the file and the crop, and not from the rendering of a cropped picture, which can
        /// fail, and need not come out byte for byte the same.</remarks>
        /// <param name="digits">How exactly to describe a crop. With the usual 3, laying out the page again
        /// leaves the fingerprint as it was.</param>
        internal static string GetFingerprint(
            AiImageEditorApi.BookImage image,
            string bookFolder,
            int digits = 3
        )
        {
            var hash = MiscUtils.GetMd5HashOfFile(Path.Combine(bookFolder, image.FileName));
            return AiImageEditorApi.IsShownCroppedOrTurned(bookFolder, image.Element)
                ? $"{hash} {DescribeCrop(image.Element, digits)}"
                : hash;
        }

        /// <summary>
        /// The visible part of a cropped img, in proportion to the width of the picture, and how it is
        /// turned. So it stays the same when only the size of the frame on the page changes.
        /// </summary>
        private static string DescribeCrop(SafeXmlElement img, int digits)
        {
            var style = img.GetAttribute("style");
            var frameStyle = (img.ParentNode?.ParentNode as SafeXmlElement)?.GetAttribute("style");
            var pictureWidth = ImageUtils.GetNumberFromPx("width", style);
            string Share(double pixels) =>
                pictureWidth > 0
                    // Adding zero makes a zero of a negative zero.
                    ? (Math.Round(pixels / pictureWidth, digits) + 0.0).ToString(
                        "F" + digits,
                        CultureInfo.InvariantCulture
                    )
                    : "";
            var turned = ImageUtils.GetPictureTransform(style);
            return string.Join(
                " ",
                Share(ImageUtils.GetNumberFromPx("left", style)),
                Share(ImageUtils.GetNumberFromPx("top", style)),
                Share(ImageUtils.GetNumberFromPx("width", frameStyle)),
                Share(ImageUtils.GetNumberFromPx("height", frameStyle)),
                turned.QuarterRotations,
                turned.FlipX,
                turned.FlipY
            );
        }

        /// <summary>
        /// The book's pictures: the slots that show the same thing count as one, so that a picture
        /// which is on the cover and on a page is made once and paid for once. Leaves out empty slots.
        /// </summary>
        internal static List<AiImagesPicture> GroupByPicture(
            List<AiImageEditorApi.BookImage> images,
            string bookFolder
        )
        {
            // An image element can name a file that is not there.
            return images
                .Where(image =>
                    !image.isPlaceholder
                    && RobustFile.Exists(Path.Combine(bookFolder, image.FileName))
                )
                // Not by the name of the file, because after "apply" each slot has a file of its own.
                // To five digits, so that two crops of one picture that differ at all stay apart.
                .GroupBy(image => GetFingerprint(image, bookFolder, digits: 5))
                .Select(group =>
                {
                    var slots = group.ToList();
                    // The largest place wants the most pixels.
                    var largest = slots.MaxBy(slot =>
                        slot.fractionOfPage?.width * slot.fractionOfPage?.height ?? 0
                    );
                    return new AiImagesPicture
                    {
                        Id = largest.id,
                        File = largest.FileName,
                        Where = slots.Select(slot => slot.pageLabel).ToList(),
                        Slots = slots,
                        Fingerprint = GetFingerprint(largest, bookFolder),
                    };
                })
                .ToList();
        }

        /// <summary>
        /// The pictures that <paramref name="wanted"/> names, or all of them when it names none.
        /// </summary>
        internal static List<AiImagesPicture> ChoosePictures(
            List<AiImagesPicture> pictures,
            List<string> wanted
        )
        {
            if (pictures.Count == 0)
                throw new RefusedException(
                    "This book has no pictures that the AI Image Editor can work on."
                );
            if (wanted == null || wanted.Count == 0)
                return pictures;
            return wanted
                .SelectMany(name =>
                {
                    var matches = pictures
                        .Where(picture =>
                            picture.Slots.Any(slot =>
                                slot.id == name
                                || slot.FileName.Equals(name, StringComparison.OrdinalIgnoreCase)
                            )
                        )
                        .ToList();
                    if (matches.Count == 0)
                        throw new RefusedException(
                            $"The book has no picture \"{name}\" that the AI Image Editor can work on. It has: {string.Join(", ", pictures.Select(picture => picture.File).Distinct())}."
                        );
                    return matches;
                })
                .Distinct()
                .ToList();
        }

        /// <summary>
        /// The init payload's bookImages with the size that each place wants, which only a browser
        /// with a page of the book in front of it can work out.
        /// </summary>
        private static JArray GetBookImagesWithSuggestedTargets(
            OffScreenBrowser browser,
            Book.Book book,
            JObject init
        )
        {
            // All the pages of a book are the same size.
            BookProcessor.LoadPageForEditing(book, browser, book.GetPages().First());
            var images = browser.RunJavascript(
                $"window.editablePageBundle.getBookImagesWithSuggestedTargets({init["bookImages"].ToString(Formatting.None)}, {init["digitalScreen"].ToString(Formatting.None)})"
            );
            // The browser gives null for a script that throws.
            return JArray.Parse(
                images
                    ?? throw new ApplicationException(
                        "Bloom could not work out how large the pictures of this book should be."
                    )
            );
        }

        /// <summary>
        /// Load the editor into the browser, give it a request, and wait for its answer.
        /// </summary>
        private static JObject AskEditorPage(
            OffScreenBrowser browser,
            string editorUrl,
            JObject editorRequest,
            Action<int, int> onProgress
        )
        {
            browser.NavigateWithoutWaitingForLoad(editorUrl + "?mode=bloom-headless");
            // An editor from before it could work without a window shows its ordinary interface instead.
            if (
                !SpinWait.SpinUntil(
                    () =>
                        browser.RunJavascript("window.bloomAiImageToolsHeadless ? 'yes' : ''")
                        == "yes",
                    30000
                )
            )
                throw new RefusedException(
                    "The AI Image Editor in this Bloom works only in its window. Ask the person to use it there.",
                    personMustAct: true
                );
            browser.RunJavascript(
                $"window.bloomAiImageToolsHeadless.start({editorRequest.ToString(Formatting.None)}); 'started'"
            );
            var lastDone = -1;
            var sinceProgress = Stopwatch.StartNew();
            while (sinceProgress.ElapsedMilliseconds < kNoProgressTimeoutMs)
            {
                var status = JObject.Parse(
                    browser.RunJavascript("window.bloomAiImageToolsHeadless.statusJson()")
                );
                switch ((string)status["state"])
                {
                    case "done":
                        return (JObject)status["reply"];
                    case "failed":
                        throw MakeRefusal((string)status["reason"], (string)status["error"]);
                }
                var done = (int)status["done"];
                if (done != lastDone && (int)status["total"] > 0)
                {
                    lastDone = done;
                    sinceProgress.Restart();
                    onProgress(done, (int)status["total"]);
                }
                Thread.Sleep(200);
            }
            throw new ApplicationException(
                "The AI Image Editor stopped answering. The pictures that it finished are in the book's history."
            );
        }

        /// <summary>
        /// The editor's reason for not doing something, with what a person can do about it in Bloom.
        /// </summary>
        internal static RefusedException MakeRefusal(string reason, string error)
        {
            switch (reason)
            {
                case "not-connected":
                    return new RefusedException(
                        error
                            + " Ask the person to connect it: in Bloom's Edit tab, select a picture, open its menu, choose \"Edit with AI…\", and connect to OpenRouter there.",
                        personMustAct: true,
                        reason
                    );
                case "over-limit":
                    return new RefusedException(
                        error
                            + " Tell the person what the whole job will cost, and when they agree, run it with that amount as the limit.",
                        personMustAct: true,
                        reason
                    );
                default:
                    return new RefusedException(error, reason: reason);
            }
        }

        /// <summary>
        /// Report the editor's analytics events, as aiImageEditorOverlay.ts does for the window, and
        /// take them out of its answer.
        /// </summary>
        private static void TrackEditorEvents(JObject answer, string bookId)
        {
            foreach (var entry in answer["analyticsEvents"] ?? new JArray())
            {
                var properties = AnalyticsApi.GetProperties((JObject)entry["properties"]);
                properties["BookId"] = bookId;
                BloomAnalytics.Track((string)entry["event"], properties);
            }
            answer.Remove("analyticsEvents");
        }

        /// <summary>The image file of a result in a book's history. Throws if it is not there.</summary>
        private static string FindResultFile(string bookFolder, string resultId)
        {
            if (
                AiImageEditorApi.TryFindHistoryResultFile(
                    Path.Combine(bookFolder, AiImageEditorApi.kWorkingFolderName),
                    resultId,
                    out var path
                )
            )
                return path;
            throw new RefusedException($"This book has no result \"{resultId}\" in its history.");
        }

        /// <summary>The part of a history entry's .json that says where the result belongs.</summary>
        private class ResultSidecar
        {
            public string incomingSlotId { get; set; }
            public AiImageEditorApi.ImageCredits credits { get; set; }

            /// <summary>What the slot showed when the result was made from it.</summary>
            public string sourceFingerprint { get; set; }

            /// <summary>
            /// What the places showed right after this result was put there. Bloom adds this.
            /// </summary>
            public List<string> placedFingerprints { get; set; }
        }

        /// <summary>
        /// Whether a slot still shows the picture that a result was made from, or another result that was
        /// made from the same picture, unchanged since we put it there. To go from one result to
        /// another is a choice. Anything else is somebody's work, which we must not replace unasked.
        /// </summary>
        private static bool IsAsWeLeftIt(
            string shownNow,
            string sourceFingerprint,
            string bookFolder
        ) =>
            // Null for a result of the editor's window, which does not say what it was made from.
            sourceFingerprint != null
            && (
                shownNow == sourceFingerprint
                || ReadHistory(bookFolder)
                    .Any(other =>
                        other.sourceFingerprint == sourceFingerprint
                        && other.placedFingerprints?.Contains(shownNow) == true
                    )
            );

        /// <summary>
        /// The .json files of all the results in a book's history that say what they were made from.
        /// </summary>
        private static IEnumerable<ResultSidecar> ReadHistory(string bookFolder) =>
            Directory
                .EnumerateFiles(
                    Path.Combine(bookFolder, AiImageEditorApi.kWorkingFolderName, "history"),
                    "*.json"
                )
                .Select(ReadSidecar)
                .Where(sidecar => sidecar?.sourceFingerprint != null);

        /// <summary>
        /// The .json file of a result. Null if there is none that we can read, as when it was only half
        /// written.
        /// </summary>
        private static ResultSidecar ReadSidecar(string path)
        {
            try
            {
                return JsonConvert.DeserializeObject<ResultSidecar>(RobustFile.ReadAllText(path));
            }
            catch (Exception e) when (e is IOException || e is JsonException)
            {
                return null;
            }
        }

        /// <summary>
        /// Write into each result that was applied what its places show now, so that a later result of the
        /// same picture can take its place; see <see cref="IsAsWeLeftIt"/>.
        /// </summary>
        private static void RecordPlacedFingerprints(
            Book.Book book,
            IEnumerable<AiImageEditorApi.CommitReplacement> applied
        )
        {
            var images = AiImageEditorApi
                .EnumerateBookImages(book.OurHtmlDom, book.FolderPath)
                .ToDictionary(image => image.id);
            foreach (var ofResult in applied.GroupBy(replacement => replacement.resultId))
            {
                var path = Path.ChangeExtension(
                    FindResultFile(book.FolderPath, ofResult.Key),
                    "json"
                );
                var sidecar = JObject.Parse(RobustFile.ReadAllText(path));
                sidecar["placedFingerprints"] = new JArray(
                    ofResult
                        .Select(replacement =>
                            GetFingerprint(images[replacement.incomingId], book.FolderPath)
                        )
                        .Distinct()
                );
                RobustFile.WriteAllText(path, sidecar.ToString(Formatting.None));
            }
        }

        /// <summary>
        /// Put results of a run into the book, as the commit of the editor's window does: in the place
        /// that each was made for, and in every other place that shows the same picture.
        /// </summary>
        /// <param name="book">The real book, read from the disk just now. It must not be open for editing.</param>
        /// <param name="replaceChanged">see <see cref="AiImagesRequest.ReplaceChanged"/></param>
        internal static AiImagesReply Apply(
            Book.Book book,
            List<string> resultIds,
            bool replaceChanged = false
        )
        {
            if (resultIds == null || resultIds.Count == 0 || resultIds.Any(string.IsNullOrEmpty))
                throw new RefusedException("Say which results to put into the book.");
            // Bloom would show a dialog about it, which nobody sees when Bloom has no window.
            if (SIL.IO.RobustIO.IsFileLocked(book.GetPathHtmlFile()))
                throw new RefusedException(
                    "Bloom cannot write to this book's .htm file. It is read-only, or some program has it open.",
                    personMustAct: true
                );
            List<AiImageEditorApi.BookImage> images = null;
            List<AiImageEditorApi.CommitReplacement> replacements = null;
            void FindWhatToReplace()
            {
                images = AiImageEditorApi.EnumerateBookImages(book.OurHtmlDom, book.FolderPath);
                replacements = GetReplacements(
                    resultIds,
                    GroupByPicture(images, book.FolderPath),
                    book.FolderPath,
                    replaceChanged
                );
            }
            FindWhatToReplace();
            // Only now, because this can save the book, and a refusal must leave it as it was.
            book.EnsureUpToDate();
            // Again, because that can give an id of a page to another page of the front or back matter.
            FindWhatToReplace();
            var commit = AiImageEditorApi.ApplyReplacements(
                book,
                replacements,
                currentPageId: null
            );
            var applied = commit.results.Zip(replacements).Where(pair => pair.First.ok).ToList();
            foreach (var _ in applied)
                AnalyticsApi.TrackChangePicture("ai-editor", book.ID);

            try
            {
                RecordPlacedFingerprints(book, applied.Select(pair => pair.Second));
            }
            catch (Exception e)
            {
                // The pictures are in the book, and the reply must say so. All that is lost is that a
                // later result of the same picture then needs the person's word to take its place.
                Logger.WriteError("aiImages could not record what it put into the book", e);
            }

            var labels = images.ToDictionary(image => image.id, image => image.pageLabel);
            var problems = commit
                .results.Where(result => !result.ok)
                .Select(result => $"{labels[result.incomingId]}: {result.error}")
                .ToList();
            return new AiImagesReply
            {
                NewBookFolder = book.FolderPath,
                Error = problems.Count == 0 ? null : string.Join("; ", problems),
                Applied = applied
                    .Select(pair => new AiImagesApplied
                    {
                        Result = pair.Second.resultId,
                        Where = labels[pair.First.incomingId],
                        OldFile = pair.First.oldSrc,
                        NewFile = pair.First.newSrc,
                    })
                    .ToList(),
            };
        }

        /// <summary>
        /// Which slot gets which result, and the credits that the editor decided on for it.
        /// </summary>
        private static List<AiImageEditorApi.CommitReplacement> GetReplacements(
            List<string> resultIds,
            List<AiImagesPicture> pictures,
            string bookFolder,
            bool replaceChanged
        )
        {
            var replacements = new List<AiImageEditorApi.CommitReplacement>();
            foreach (var resultId in resultIds)
            {
                var sidecar =
                    ReadSidecar(Path.ChangeExtension(FindResultFile(bookFolder, resultId), "json"))
                    ?? throw new RefusedException(
                        $"The history of this book does not say where result \"{resultId}\" belongs."
                    );
                var picture = pictures.Find(p =>
                    p.Slots.Any(slot => slot.id == sidecar.incomingSlotId)
                );
                if (picture == null)
                    throw new RefusedException(
                        $"The place that result \"{resultId}\" was made for is no longer in the book, or it is empty."
                    );
                var ownSlot = picture.Slots.Find(slot => slot.id == sidecar.incomingSlotId);
                var isAsWeLeftIt = IsAsWeLeftIt(
                    picture.Fingerprint,
                    sidecar.sourceFingerprint,
                    bookFolder
                );
                if (!isAsWeLeftIt && !replaceChanged)
                    throw new RefusedException(
                        $"The picture that is now on {ownSlot.pageLabel} may not be the one that result \"{resultId}\" was made from: somebody may have changed or replaced it since. Ask the person which one they want. If it is the one in the book, leave it or make the result again.",
                        personMustAct: true,
                        reason: "changed"
                    );
                // What else shows a changed picture has nothing to do with the result.
                var slots = picture.Slots.Where(slot => isAsWeLeftIt || slot == ownSlot);
                replacements.AddRange(
                    slots.Select(slot => new AiImageEditorApi.CommitReplacement
                    {
                        incomingId = slot.id,
                        resultId = resultId,
                        credits = sidecar.credits,
                    })
                );
            }
            var twice = replacements
                .GroupBy(replacement => replacement.incomingId)
                .FirstOrDefault(group => group.Count() > 1);
            if (twice != null)
                throw new RefusedException(
                    $"Results \"{string.Join("\" and \"", twice.Select(r => r.resultId))}\" are for the same picture. Choose one of them."
                );
            return replacements;
        }
    }
}
