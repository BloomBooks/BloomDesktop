using System;
using System.Collections.Generic;
using System.Diagnostics;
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
    /// - <see cref="Apply"/> changes the book, which takes a moment. It happens in the Bloom that has the
    ///   collection open, if one has.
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

        /// <summary>The answer when an exception stopped the work.</summary>
        internal static AiImagesReply MakeErrorReply(Exception e)
        {
            if (e is RefusedException refusal)
                return refusal.ToReply();
            Logger.WriteError("aiImages failed", e);
            Console.Error.WriteLine(e);
            return new AiImagesReply { Error = e.Message };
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
            if (
                request.Action is "run" or "apply"
                && CollectionChooserApi.IsTeamCollectionFolder(Path.GetDirectoryName(folder))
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
                () =>
                    Path.Combine(
                        FindBook(request.BookFolder, book.ID),
                        AiImageEditorApi.kWorkingFolderName
                    )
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
                var folder = FindBook(request.BookFolder, book.ID);
                if (folder != request.BookFolder)
                    reply.NewBookFolder = folder;
                AddResults(reply, answer, folder);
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
        /// <param name="started">when the run started, in universal time</param>
        internal static AiImagesReply MakeReplyToBrokenRun(
            Exception e,
            string bookFolder,
            string bookId,
            DateTime started
        )
        {
            var reply = MakeErrorReply(e);
            var folder = FindBook(bookFolder, bookId);
            if (folder != bookFolder)
                reply.NewBookFolder = folder;
            var history = GetHistoryFolder(folder);
            if (!Directory.Exists(history))
                return reply;
            // By the .json files, which "apply" needs. Those of the editor's window have no fingerprint.
            var finished = FindResultFiles(
                folder,
                Directory
                    .EnumerateFiles(history, "*.json")
                    .Where(path =>
                        RobustFile.GetLastWriteTimeUtc(path) >= started
                        && ReadSidecar(path)?.sourceFingerprint != null
                    )
                    .Select(Path.GetFileNameWithoutExtension)
            );
            if (finished.Count > 0)
                reply.ResultFiles = finished;
            return reply;
        }

        private static string GetHistoryFolder(string bookFolder) =>
            Path.Combine(bookFolder, AiImageEditorApi.kWorkingFolderName, "history");

        /// <summary>
        /// The folder that a book is in now: another than <paramref name="bookFolder"/> if the person has
        /// given the book another title since. Another book can then have the old name. If the book is
        /// nowhere, <paramref name="bookFolder"/>, so that finished pictures have a place to go.
        /// </summary>
        internal static string FindBook(string bookFolder, string bookId) =>
            // Not with FromFolder, which can restore meta.json from its backup. Another Bloom can have this
            // book open, and be writing the file.
            BookMetaData.GetRepairedMetaDataWithIdOnly(BookMetaData.MetaDataPath(bookFolder))?.Id
            == bookId
                ? bookFolder
                : BookInfo.FindRenamedFolder(bookFolder, bookId) ?? bookFolder;

        /// <summary>
        /// Add to the reply what a run made and what it could not make.
        /// </summary>
        internal static void AddResults(AiImagesReply reply, JObject answer, string bookFolder)
        {
            var ids = answer["results"].Select(result => (string)result["resultId"]).ToList();
            reply.ResultFiles = FindResultFiles(bookFolder, ids);
            var failures = answer["failures"].Count();
            if (failures > 0)
                reply.Error =
                    $"{failures} of {reply.Pictures.Count} pictures could not be made. See editor.failures.";
            else if (reply.ResultFiles.Count < ids.Count)
                reply.Error =
                    "Some pictures were made, but are not in the history of the book. See editor.results.";
        }

        /// <summary>The image files, by id, of those results that a book has in its history.</summary>
        private static Dictionary<string, string> FindResultFiles(
            string bookFolder,
            IEnumerable<string> resultIds
        )
        {
            var files = new Dictionary<string, string>();
            foreach (var id in resultIds)
                if (
                    AiImageEditorApi.TryFindHistoryResultFile(
                        Path.Combine(bookFolder, AiImageEditorApi.kWorkingFolderName),
                        id,
                        out var path
                    )
                )
                    files[id] = path;
            return files;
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
        internal static string GetFingerprint(
            AiImageEditorApi.BookImage image,
            string bookFolder
        ) => GetFingerprints(image, bookFolder).usual;

        /// <summary>
        /// The usual fingerprint of what a slot shows, and one that tells apart two crops which differ at
        /// all. The usual one stays as it was when the page is laid out again.
        /// </summary>
        private static (string usual, string exact) GetFingerprints(
            AiImageEditorApi.BookImage image,
            string bookFolder
        )
        {
            var hash = MiscUtils.GetMd5HashOfFile(Path.Combine(bookFolder, image.FileName));
            return AiImageEditorApi.IsShownCroppedOrTurned(bookFolder, image.Element)
                ? (
                    $"{hash} {DescribeCrop(image.Element, 1000)}",
                    $"{hash} {DescribeCrop(image.Element, 100000)}"
                )
                : (hash, hash);
        }

        /// <summary>
        /// The visible part of a cropped img, measured in parts of the width of the picture, and how it is
        /// turned. So it stays the same when only the size of the frame on the page changes.
        /// </summary>
        private static string DescribeCrop(SafeXmlElement img, int partsOfWidth)
        {
            var style = img.GetAttribute("style");
            var frameStyle = (img.ParentNode?.ParentNode as SafeXmlElement)?.GetAttribute("style");
            var pictureWidth = ImageUtils.GetNumberFromPx("width", style);
            long Share(double pixels) =>
                pictureWidth > 0 ? (long)Math.Round(pixels / pictureWidth * partsOfWidth) : 0;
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
                .Select(image => (image, fingerprints: GetFingerprints(image, bookFolder)))
                // Not by the name of the file, because after "apply" each slot has a file of its own.
                .GroupBy(pair => pair.fingerprints.exact)
                .Select(group =>
                {
                    var slots = group.Select(pair => pair.image).ToList();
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
                        Fingerprint = group.First().fingerprints.usual,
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
        private static string FindResultFile(string bookFolder, string resultId) =>
            FindResultFiles(bookFolder, new[] { resultId }).GetValueOrDefault(resultId)
            ?? throw new RefusedException(
                $"This book has no result \"{resultId}\" in its history."
            );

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
                || Directory
                    .EnumerateFiles(GetHistoryFolder(bookFolder), "*.json")
                    .Select(ReadSidecar)
                    .Any(other =>
                        other?.sourceFingerprint == sourceFingerprint
                        && other.placedFingerprints?.Contains(shownNow) == true
                    )
            );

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
                var path = Path.Combine(GetHistoryFolder(book.FolderPath), ofResult.Key + ".json");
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
            // First to see whether to refuse, because EnsureUpToDate can save the book, and a refusal must
            // leave it as it was.
            FindWhatToReplace(book, resultIds, replaceChanged);
            book.EnsureUpToDate();
            // Again, because that can give an id of a page to another page of the front or back matter.
            var targets = FindWhatToReplace(book, resultIds, replaceChanged);
            var commit = AiImageEditorApi.ApplyReplacements(
                book,
                targets.Select(target => target.replacement).ToList(),
                currentPageId: null
            );
            var outcomes = commit
                .results.Zip(targets, (result, target) => (result, target))
                .ToList();
            var applied = outcomes.Where(outcome => outcome.result.ok).ToList();
            foreach (var _ in applied)
                AnalyticsApi.TrackChangePicture("ai-editor", book.ID);

            try
            {
                RecordPlacedFingerprints(
                    book,
                    applied.Select(outcome => outcome.target.replacement)
                );
            }
            catch (Exception e)
            {
                // The pictures are in the book, and the reply must say so. All that is lost is that a
                // later result of the same picture then needs the person's word to take its place.
                Logger.WriteError("aiImages could not record what it put into the book", e);
            }

            var problems = outcomes
                .Where(outcome => !outcome.result.ok)
                .Select(outcome => $"{outcome.target.slot.pageLabel}: {outcome.result.error}")
                .ToList();
            return new AiImagesReply
            {
                NewBookFolder = book.FolderPath,
                Error = problems.Count == 0 ? null : string.Join("; ", problems),
                Applied = applied
                    .Select(outcome => new AiImagesApplied
                    {
                        Result = outcome.target.replacement.resultId,
                        Where = outcome.target.slot.pageLabel,
                        OldFile = outcome.result.oldSrc,
                        NewFile = outcome.result.newSrc,
                    })
                    .ToList(),
            };
        }

        /// <summary>
        /// Which slot gets which result, and the credits that the editor decided on for it.
        /// </summary>
        private static List<(
            AiImageEditorApi.BookImage slot,
            AiImageEditorApi.CommitReplacement replacement
        )> FindWhatToReplace(Book.Book book, List<string> resultIds, bool replaceChanged)
        {
            var bookFolder = book.FolderPath;
            var pictures = GroupByPicture(
                AiImageEditorApi.EnumerateBookImages(book.OurHtmlDom, bookFolder),
                bookFolder
            );
            var targets =
                new List<(
                    AiImageEditorApi.BookImage slot,
                    AiImageEditorApi.CommitReplacement replacement
                )>();
            foreach (var resultId in resultIds)
            {
                var sidecar =
                    ReadSidecar(Path.ChangeExtension(FindResultFile(bookFolder, resultId), "json"))
                    ?? throw new RefusedException(
                        $"The history of this book does not say where result \"{resultId}\" belongs."
                    );
                var picture =
                    pictures.Find(p => p.Slots.Any(slot => slot.id == sidecar.incomingSlotId))
                    ?? throw new RefusedException(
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
                targets.AddRange(
                    slots.Select(slot =>
                        (
                            slot,
                            new AiImageEditorApi.CommitReplacement
                            {
                                incomingId = slot.id,
                                resultId = resultId,
                                credits = sidecar.credits,
                            }
                        )
                    )
                );
            }
            var twice = targets
                .GroupBy(target => target.slot.id)
                .FirstOrDefault(group => group.Count() > 1);
            if (twice != null)
                throw new RefusedException(
                    $"Results \"{string.Join("\" and \"", twice.Select(target => target.replacement.resultId))}\" are for the same picture. Choose one of them."
                );
            return targets;
        }
    }
}
