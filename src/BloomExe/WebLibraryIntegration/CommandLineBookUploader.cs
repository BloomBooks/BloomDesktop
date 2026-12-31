using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Publish.BloomLibrary;
using Bloom.SubscriptionAndFeatures;
using Bloom.web;
using BloomTemp;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Progress;

namespace Bloom.WebLibraryIntegration
{
    /// <summary>
    /// Uploads one book for the "upload" command, under the same rules as the Publish > Web screen.
    /// (BulkUploader is what the command uses for collections, which have rules of their own.)
    /// </summary>
    public class CommandLineBookUploader
    {
        /// <summary>
        /// What --accept-agreements agrees to. These are the three agreements on the Publish > Web
        /// screen (Agreements in LibraryPublishSteps.tsx).
        /// </summary>
        internal static readonly string[] Agreements =
        {
            "I have permission to publish all the text and images in this book. (https://docs.bloomlibrary.org/permission-to-publish)",
            "The book gives credit to the author, translator, and illustrator(s).",
            "I agree to the Bloom Library Terms of Use. (https://bloomlibrary.org/terms)",
        };

        private readonly BookUpload _uploader;
        private readonly IProgress _progress;

        public CommandLineBookUploader(BookUpload uploader, IProgress progress)
        {
            _uploader = uploader;
            _progress = progress;
        }

        /// <summary>
        /// Whether the folder is a book, as opposed to a collection or a folder that holds
        /// collections. An HTML file is not enough to make it a book, because the folder that holds
        /// someone's collections could have one too: a book also has metadata or is in a collection.
        /// </summary>
        internal static bool IsBookFolder(string path)
        {
            if (!Directory.Exists(path) || CollectionSettings.TryGetSettingsFilePath(path, out _))
                return false;
            if (string.IsNullOrEmpty(BookStorage.FindBookHtmlInFolder(path)))
                return false;
            return RobustFile.Exists(Path.Combine(path, BookInfo.MetaDataFileName))
                || CollectionSettings.TryGetSettingsFilePath(
                    Path.GetDirectoryName(Path.GetFullPath(path)),
                    out _
                );
        }

        /// <summary>
        /// Returns null if the subscription allows uploading a single book from the command line (see
        /// FeatureName.CommandLineBookUpload), and otherwise says what is wrong with it.
        /// </summary>
        /// <param name="isKnownToBeNew">true once we have found out that the site does not have the book</param>
        internal static string GetReasonSubscriptionIsNotEnough(
            Subscription subscription,
            bool isKnownToBeNew = false
        )
        {
            // The collection was made to correct a book that is already on the site, which itself
            // checks who may replace a book.
            var isForCorrecting = subscription.EditingBlorgBook;
            if (isForCorrecting && !isKnownToBeNew)
                return null;
            // Bloom lets such a collection keep a subscription that has expired or whose code was removed.
            // For a new book, only a real one counts.
            if (isForCorrecting)
                subscription = new Subscription(subscription.Code);
            var featureStatus = FeatureStatus.GetFeatureStatus(
                subscription,
                FeatureName.CommandLineBookUpload
            );
            if (featureStatus.Enabled)
                return null;
            if (isForCorrecting)
                return "This collection was made to correct a book that is on Bloom Library, but the book is not there now. To upload it as a new book, put it in a collection that has a subscription.";
            var requirement =
                $"Uploading a book from the command line requires a Bloom subscription tier of at least \"{featureStatus.SubscriptionTier}\"";
            if (string.IsNullOrWhiteSpace(subscription.Code))
                return $"{requirement}, and this book's collection does not have a subscription.";
            if (subscription.GetIntegrityLabel() != "ok")
                return $"{requirement}, and the subscription code of this book's collection is not valid.";
            if (subscription.IsExpired())
                return $"{requirement}, and the subscription of this book's collection expired on {subscription.ExpirationDate:yyyy-MM-dd}.";
            return $"{requirement}, and this book's collection has \"{subscription.Tier}\".";
        }

        /// <summary>
        /// In a collection that was made to correct a book on the site, say so if the book that we would replace
        /// is a different one. Several books there can have the same instance ID. Otherwise returns null.
        /// </summary>
        /// <param name="downloadForEditData">what the collection knows about its book, or null if it was not
        /// made for correcting one</param>
        /// <param name="existingBook">the book that we would replace, or null if there is none</param>
        internal static string GetReasonNotTheBookToCorrect(
            JObject downloadForEditData,
            JObject existingBook
        )
        {
            if (downloadForEditData == null || existingBook == null)
                return null;
            var idToCorrect = downloadForEditData["databaseId"].ToString();
            var idFound = existingBook["id"].ToString();
            if (idToCorrect == idFound)
                return null;
            return $"This collection was made to correct {BloomLibraryUrls.BloomLibraryDetailPageUrlFromBookId(idToCorrect)}, but this would replace another book: {BloomLibraryUrls.BloomLibraryDetailPageUrlFromBookId(idFound)}. Use Bloom's Publish > Web screen to choose which one to replace.";
        }

        /// <summary>
        /// Upload the book in the folder options.Path, or, for a dry run, say what would happen.
        /// </summary>
        /// <returns>true if the book was uploaded (or would have been, for a dry run). If not, the
        /// reason has been reported.</returns>
        public async Task<bool> UploadBook(ApplicationContainer container, UploadParameters options)
        {
            var bookFolder = Path.GetFullPath(options.Path);
            if (
                !CollectionSettings.TryGetSettingsFilePath(
                    Path.GetDirectoryName(bookFolder),
                    out var collectionPath
                )
            )
                return Refuse("The book is not in a collection.");

            var settings = new CollectionSettings(collectionPath);
            var subscriptionProblem = GetReasonSubscriptionIsNotEnough(settings.Subscription);
            if (subscriptionProblem != null)
                return Refuse(subscriptionProblem);

            if (!options.AcceptAgreements)
                return Refuse(
                    "To upload this book, you must agree to the following. If you do, add --accept-agreements.\n"
                        + string.Join("\n", Agreements.Select(a => " * " + a))
                );

            if (
                !_uploader.BloomLibraryBookApiClient.AttemptSignInAgainForCommandLine(
                    options.UploadUser,
                    options.Dest,
                    _progress
                )
            )
                return false; // that reported the reason

            var bookshelfProblem = await SubscriptionBookshelves.GetProblemWithDefaultBookshelf(
                settings,
                _progress
            );
            if (bookshelfProblem != null)
                return Refuse(bookshelfProblem);

            using (var context = container.CreateProjectContext(collectionPath))
            {
                Program.SetProjectContext(context);
                var bookInfo = BulkUploader.GetBookInfoForUpload(context, bookFolder);
                // Uploading saves the book, which a Team Collection allows only when it is checked out here.
                if (!bookInfo.IsSaveable)
                    return Refuse(
                        "The book is not checked out to you. Check it out, then try again."
                    );
                if (!options.DryRun)
                    return await UploadBookInContext(context, bookInfo, options);

                // Opening a book for upload changes its files, so a dry run opens a copy.
                using (var scratch = new TemporaryFolder("BloomDryRun" + Environment.ProcessId))
                {
                    var copy = scratch.Combine(Path.GetFileName(bookFolder));
                    BookStorage.CopyDirectory(bookFolder, copy);
                    return await UploadBookInContext(
                        context,
                        new BookInfo(copy, true, new AlwaysEditSaveContext()),
                        options
                    );
                }
            }
        }

        /// <summary>
        /// Do the part of UploadBook that needs the book's collection to be open.
        /// </summary>
        private async Task<bool> UploadBookInContext(
            ProjectContext context,
            BookInfo bookInfo,
            UploadParameters options
        )
        {
            var book = BulkUploader.OpenBookForUpload(context, bookInfo);
            if (book.HasFatalError)
                return Refuse("Bloom could not read the book.");

            var publishModel = BulkUploader.MakePublishModel(context, book, _uploader._thumbnailer);
            var model = new BloomLibraryPublishModel(_uploader, book, publishModel);
            var problem = model.GetReasonCannotUploadSingleBook();
            if (problem != null)
                return Refuse(problem);
            // The screen asks the user to confirm this one.
            if (model.IsTemplate)
                _progress.WriteWarning(
                    "This book seems to be a template, that is, it contains blank pages for authoring a new book rather than content to translate into other languages."
                );

            JObject existingBook;
            try
            {
                existingBook = model.GetInfoAboutOneConflictingBookFromServer(0) as JObject;
            }
            catch (ApplicationException e) // no internet, or the server refused the request or the login
            {
                return Refuse(e.Message);
            }
            problem =
                GetReasonSubscriptionIsNotEnough(
                    book.CollectionSettings.Subscription,
                    isKnownToBeNew: existingBook == null
                )
                ?? (existingBook == null ? model.CheckSubscriptionMatchBeforeUpload() : null)
                ?? GetReasonNotTheBookToCorrect(
                    BloomLibraryPublishModel.GetDownloadForEditData(
                        book.CollectionSettings.FolderPath
                    ),
                    existingBook
                )
                ?? BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(
                    existingBook,
                    options.Update,
                    options.UploadUser
                );
            if (problem != null)
                return Refuse(problem);

            var asWhat = existingBook == null ? "as a new book" : "replacing the copy on the site";
            if (options.DryRun)
            {
                _progress.WriteMessage("{0}", $"Would upload \"{model.Title}\" {asWhat}.");
                return true;
            }

            _progress.WriteMessage("{0}", $"Uploading \"{model.Title}\" {asWhat}...");
            // On failure this returns an empty string, or "quiet".
            var bookObjectId = await model.UploadOneBook(
                book,
                _progress,
                publishModel,
                options.ExcludeMusicAudio,
                existingBook?["id"].ToString(),
                changeUploader: false,
                options.PreserveThumbnails
            );
            if (string.IsNullOrEmpty(bookObjectId) || bookObjectId == "quiet")
                return Refuse("See the messages above.");

            var url = BloomLibraryUrls.BloomLibraryDetailPageUrlFromBookId(bookObjectId, true);
            model.AddHistoryRecordForLibraryUpload(url);
            _progress.WriteMessage("{0}", $"The book has been uploaded: {url}");
            return true;
        }

        /// <summary>
        /// Report why the book was not uploaded. Returns false, for the caller to return.
        /// </summary>
        private bool Refuse(string reason)
        {
            // Not as the format string, because a title in it could have braces.
            _progress.WriteError("{0}", $"The book was not uploaded. {reason}");
            return false;
        }
    }
}
