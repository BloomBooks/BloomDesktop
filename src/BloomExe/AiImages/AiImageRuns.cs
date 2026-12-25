using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Publish;
using Bloom.SubscriptionAndFeatures;
using Bloom.TeamCollection;
using Bloom.web.controllers;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;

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
    ///   (AiImagesCommand), on a temporary copy of the book. All that it adds to the real book is files in
    ///   .ai-image-editor/history, which Bloom does not hold in memory.
    /// - <see cref="Apply"/> changes the book, which takes a moment. It happens in the Bloom that has the
    ///   collection open, if one has.
    /// </remarks>
    public static class AiImageRuns
    {
        /// <summary>The highest cost of a job that the person need not be asked about.</summary>
        public const double kMostWithoutApprovalUsd = 1.0;

        /// <summary>
        /// A developer sets this to anything to try all of this for nothing: the prices are the real
        /// ones, and the pictures come from the AI Image Editor's free test model. We then keep the
        /// person's OpenRouter key to ourselves, so nothing can be spent whatever is asked for.
        /// </summary>
        internal const string kFreeTestModelEnvironmentVariable = "BLOOM_AI_IMAGES_FREE_TEST_MODEL";

        // How long the editor may go without finishing another picture. The slowest models take a few
        // minutes for one, and it waits up to 50 seconds and tries again when a service is busy.
        private const int kNoProgressTimeoutMs = 15 * 60 * 1000;

        /// <summary>A refusal in words for the AI that asked, or for the person whom it serves.</summary>
        internal class RefusedException : ApplicationException
        {
            public readonly bool PersonMustAct;

            public RefusedException(string message, bool personMustAct = false)
                : base(message)
            {
                PersonMustAct = personMustAct;
            }
        }

        /// <summary>
        /// Refuse a book that a request must not work on, and put the path of its folder in full.
        /// </summary>
        internal static void CheckBookFolder(AiImagesRequest request)
        {
            var folder = request.BookFolder;
            if (
                string.IsNullOrEmpty(folder)
                || !Directory.Exists(folder)
                || !CLI.ProcessBookCommand.IsBookFolder(folder)
                || GetCollectionSettingsPath(folder) == null
            )
                throw new RefusedException(
                    $"{folder} is not the folder of a book in a collection."
                );
            request.BookFolder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(folder));
            var changesTheFolder = request.Action == "run" || request.Action == "apply";
            if (changesTheFolder && TeamCollectionManager.IsBookFolderInTeamCollection(folder))
                throw new RefusedException(
                    "This book is in a Team Collection. Ask the person to check it out and use the AI Image Editor in Bloom.",
                    personMustAct: true
                );
        }

        /// <summary>The .bloomCollection file of the collection that a book folder is in, or null.</summary>
        internal static string GetCollectionSettingsPath(string bookFolder) =>
            CollectionSettings.GetSettingsFilePath(
                Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(bookFolder))
            );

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
                        "Bloom has not laid out this book's pages since they were changed. Have Bloom finish the book first (external/process-book or the processBook command), then try again."
                    );
                BookProcessor.ProcessBook(book);
            }

            // The editor's own endpoints, which it saves history through, work on the selected book.
            projectContext.BookSelection.SelectBook(book);
            var launch = projectContext.AiImageEditorApi.StartSession(book);
            var useFreeTestModel = !string.IsNullOrEmpty(
                Environment.GetEnvironmentVariable(kFreeTestModelEnvironmentVariable)
            );
            if (useFreeTestModel)
                launch.apiKey = null;
            var pictures = GroupByPicture(launch.bookImages, book.FolderPath);
            if (request.Action != "tools")
                pictures = ChoosePictures(pictures, request.Pictures);

            var init = JObject.FromObject(launch);
            if (request.Action != "tools")
                init["bookImages"] = GetBookImagesWithSuggestedTargets(book, init);
            var newHistory = new NewHistory(
                Path.Combine(book.FolderPath, AiImageEditorApi.kWorkingFolderName, "history"),
                Path.Combine(request.BookFolder, AiImageEditorApi.kWorkingFolderName, "history")
            );
            JObject answer;
            try
            {
                answer = AskEditorPage(
                    AiImageEditorApi.GetAiImageEditorUrl(),
                    MakeEditorRequest(request, init, pictures, useFreeTestModel),
                    (done, total) =>
                    {
                        newHistory.CopyToRealBook();
                        reportProgress(done, total);
                    }
                );
            }
            finally
            {
                // Whatever went wrong, the person has paid for the pictures that are there.
                newHistory.CopyToRealBook();
            }
            TrackEditorEvents(answer, book.ID);

            var reply = new AiImagesReply { Pictures = pictures, Editor = answer };
            if (request.Action == "estimate")
            {
                var total = (double?)answer["totalUsd"];
                reply.NeedsApproval = total == null || total > kMostWithoutApprovalUsd;
            }
            if (request.Action == "run")
            {
                reply.ResultFiles = answer["results"]
                    .Select(result => (string)result["resultId"])
                    .ToDictionary(id => id, id => FindResultFile(request.BookFolder, id));
                var failures = answer["failures"].Count();
                if (failures > 0)
                    reply.Error =
                        $"{failures} of {pictures.Count} pictures could not be made. See editor.failures.";
            }
            return reply;
        }

        /// <summary>
        /// The request in the form that the editor takes (HeadlessRequest in lib/headlessRuns.ts).
        /// </summary>
        internal static JObject MakeEditorRequest(
            AiImagesRequest request,
            JObject init,
            List<AiImagesPicture> pictures,
            bool useFreeTestModel = false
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
            if (useFreeTestModel)
                result["useFreeTestModel"] = true;
            return result;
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
            // Compare the content of the files, because after a run each slot has a file of its own.
            // An image element can name a file that is not there.
            return images
                .Where(image => !image.isPlaceholder)
                .Select(image =>
                    (
                        image,
                        path: Path.Combine(
                            bookFolder,
                            Uri.UnescapeDataString(image.ServedRelativePath)
                        )
                    )
                )
                .Where(entry => RobustFile.Exists(entry.path))
                .GroupBy(entry =>
                    Convert.ToHexString(SHA256.HashData(RobustFile.ReadAllBytes(entry.path)))
                )
                .Select(group => group.Select(entry => entry.image).ToList())
                .Select(slots =>
                {
                    // The largest place wants the most pixels.
                    var largest = slots.MaxBy(slot =>
                        slot.fractionOfPage == null
                            ? 0
                            : slot.fractionOfPage.width * slot.fractionOfPage.height
                    );
                    return new AiImagesPicture
                    {
                        Id = largest.id,
                        File = largest.FileName,
                        Where = slots.Select(slot => slot.pageLabel).ToList(),
                        SlotIds = slots.Select(slot => slot.id).ToList(),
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
                            picture.SlotIds.Contains(name)
                            || string.Equals(picture.File, name, StringComparison.OrdinalIgnoreCase)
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
        private static JArray GetBookImagesWithSuggestedTargets(Book.Book book, JObject init)
        {
            using var browser = new OffScreenBrowser();
            // All the pages of a book are the same size.
            BookProcessor.LoadPageForEditing(book, browser, book.GetPages().First());
            return JArray.Parse(
                browser.RunJavascript(
                    $"window.editablePageBundle.getBookImagesWithSuggestedTargets({init["bookImages"].ToString(Formatting.None)}, {init["digitalScreen"].ToString(Formatting.None)})"
                )
            );
        }

        /// <summary>
        /// Load the editor off-screen, give it a request, and wait for its answer.
        /// </summary>
        private static JObject AskEditorPage(
            string editorUrl,
            JObject editorRequest,
            Action<int, int> onProgress
        )
        {
            using var browser = new OffScreenBrowser(contactsOnlyBloomServer: false);
            browser.NavigateWithoutWaitingForLoad(editorUrl + "?mode=bloom-headless");
            WaitForHeadlessEditor(browser);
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
        /// Wait until the editor says that it can work without a window. One from before it could do so
        /// shows its ordinary interface instead, and never says it.
        /// </summary>
        private static void WaitForHeadlessEditor(OffScreenBrowser browser)
        {
            var timer = Stopwatch.StartNew();
            while (timer.ElapsedMilliseconds < 30000)
            {
                if (browser.RunJavascript("window.bloomAiImageToolsHeadless ? 'yes' : ''") == "yes")
                    return;
                Thread.Sleep(50);
            }
            throw new RefusedException(
                "The AI Image Editor in this Bloom works only in its window. Ask the person to use it there.",
                personMustAct: true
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
                        personMustAct: true
                    );
                case "over-limit":
                    return new RefusedException(
                        error
                            + " Tell the person what the whole job will cost, and when they agree, run it with that amount as the limit.",
                        personMustAct: true
                    );
                default:
                    return new RefusedException(error);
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

        /// <summary>Copies what the editor adds to the history of our copy into the real book.</summary>
        internal class NewHistory
        {
            private readonly string _copy;
            private readonly string _real;
            private readonly HashSet<string> _known;

            /// <summary>Notes what is there already, so make one of these before the editor starts.</summary>
            public NewHistory(string historyOfCopy, string historyOfRealBook)
            {
                _copy = historyOfCopy;
                _real = historyOfRealBook;
                _known = Directory.EnumerateFiles(_copy).Select(Path.GetFileName).ToHashSet();
            }

            /// <summary>
            /// Copy each complete new entry, an image and its .json, that is not yet in the real book.
            /// </summary>
            public void CopyToRealBook()
            {
                // The editor writes the .json last. One that ends in .tmp is not complete.
                foreach (var sidecar in Directory.EnumerateFiles(_copy, "*.json"))
                {
                    if (!_known.Add(Path.GetFileName(sidecar)))
                        continue;
                    var id = Path.GetFileNameWithoutExtension(sidecar);
                    Directory.CreateDirectory(_real);
                    foreach (var file in Directory.EnumerateFiles(_copy, id + ".*"))
                        RobustFile.Copy(file, Path.Combine(_real, Path.GetFileName(file)), true);
                }
            }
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
        }

        /// <summary>
        /// Put results of a run into the book, as the commit of the editor's window does: in the place
        /// that each was made for, and in every other place that shows the same picture.
        /// </summary>
        /// <param name="book">The real book, read from the disk just now. It must not be open for editing.</param>
        internal static AiImagesReply Apply(Book.Book book, List<string> resultIds)
        {
            if (resultIds == null || resultIds.Count == 0)
                throw new RefusedException("Say which results to put into the book.");
            book.EnsureUpToDate();
            var workingFolder = Path.Combine(book.FolderPath, AiImageEditorApi.kWorkingFolderName);
            Directory.CreateDirectory(workingFolder);
            // Listing the images renders the cropped ones again.
            AiImageEditorApi.EmptyTheCroppedViewFolder(workingFolder);
            var images = AiImageEditorApi.EnumerateBookImages(book.OurHtmlDom, book.FolderPath);
            var replacements = GetReplacements(
                resultIds,
                GroupByPicture(images, book.FolderPath),
                book.FolderPath
            );

            var commit = AiImageEditorApi.ApplyReplacements(
                book,
                replacements,
                currentPageId: null
            );
            foreach (var _ in commit.results.Where(result => result.ok))
                AnalyticsApi.TrackChangePicture("ai-editor", book.ID);

            var labels = images.ToDictionary(image => image.id, image => image.pageLabel);
            var problems = commit
                .results.Where(result => !result.ok)
                .Select(result => $"{labels[result.incomingId]}: {result.error}")
                .ToList();
            return new AiImagesReply
            {
                NewBookFolder = book.FolderPath,
                Error = problems.Count == 0 ? null : string.Join("; ", problems),
                Applied = commit
                    .results.Zip(replacements)
                    .Where(pair => pair.First.ok)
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
        internal static List<AiImageEditorApi.CommitReplacement> GetReplacements(
            List<string> resultIds,
            List<AiImagesPicture> pictures,
            string bookFolder
        )
        {
            var replacements = new List<AiImageEditorApi.CommitReplacement>();
            foreach (var resultId in resultIds)
            {
                var sidecarPath = Path.ChangeExtension(
                    FindResultFile(bookFolder, resultId),
                    "json"
                );
                var sidecar = JsonConvert.DeserializeObject<ResultSidecar>(
                    RobustFile.ReadAllText(sidecarPath)
                );
                var picture = pictures.FirstOrDefault(p =>
                    p.SlotIds.Contains(sidecar.incomingSlotId)
                );
                if (picture == null)
                    throw new RefusedException(
                        $"The place that result \"{resultId}\" was made for is no longer in the book, or it is empty."
                    );
                replacements.AddRange(
                    picture.SlotIds.Select(slotId => new AiImageEditorApi.CommitReplacement
                    {
                        incomingId = slotId,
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
