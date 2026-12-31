using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Dynamic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Security;
using System.Text;
using System.Text.RegularExpressions;
using Bloom.Api;
using Bloom.Collection;
using Bloom.ErrorReporter;
using Bloom.ImageProcessing;
using Bloom.Publish;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using Bloom.ToPalaso;
using Bloom.Utils;
using Bloom.web;
using Bloom.web.controllers;
using L10NSharp;
using Newtonsoft.Json;
using QRCoder;
using SIL.Code;
using SIL.Extensions;
using SIL.IO;
using SIL.PlatformUtilities;
using SIL.Progress;
using SIL.Reporting;
using Image = System.Drawing.Image;
using Path = System.IO.Path;

namespace Bloom.Book
{
    /* The role of this class is simply to isolate the actual storage mechanism (e.g. file system)
     * to a single place.  All the other classes can then just pass around DOMs.
     */
    public interface IBookStorage
    {
        //TODO Convert most of this section to something like IBookDescriptor, which has enough to display in a catalog, do some basic filtering, etc.
        string Key { get; }
        string FolderName { get; }
        string FolderPath { get; }
        string PathToExistingHtml { get; }

        // Caller owns the returned image and must dispose it promptly.
        bool TryGetPremadeThumbnail(string fileName, out Image image);

        //bool DeleteBook();
        bool RemoveBookThumbnail(string fileName);
        string ErrorMessagesHtml { get; }
        string GetBrokenBookRecommendationHtml();

        // REQUIRE INITIALIZATION (AVOID UNLESS USER IS WORKING WITH THIS BOOK SPECIFICALLY)
        bool GetLooksOk();
        HtmlDom Dom { get; }
        void Save();

        bool SaveForPageChanged(string pageId, SafeXmlElement modifiedPage);
        string GetHtmlAsSaveWouldWriteIt();
        HtmlDom GetRelocatableCopyOfDom(bool withUpdatedStylesheets = true);
        HtmlDom MakeDomRelocatable(HtmlDom dom);
        string SaveHtml(HtmlDom bookDom);
        void SetBookName(string name);
        void RestoreBookName(string restoredName);
        string GetHtmlMessageIfFeatureIncompatibility();
        string GetValidateErrors();
        void CheckBook(IProgress progress, string pathToFolderOfReplacementImages = null);
        void UpdateBookFileAndFolderName(CollectionSettings settings);
        string HandleRetiredXMatterPacks(HtmlDom dom, string nameOfXMatterPack);
        IFileLocator GetFileLocator();
        event EventHandler FolderPathChanged;

        void CleanupUnusedSupportFiles(
            bool isForPublish,
            HashSet<string> langsToExcludeAudioFor = null
        );
        void CleanupUnusedImageFiles(bool keepFilesForEditing = true);
        void CleanupUnusedAudioFiles(bool isForPublish, HashSet<string> langsToExcludeAudioFor);
        void CleanupUnusedVideoFiles();
        void CleanupUnusedActivities();
        void RepairEmptyPages();

        ExpandoObject XmatterAppearanceSettings { get; }
        ExpandoObject BrandingAppearanceSettings { get; }

        bool LegacyThemeCanBeUsed { get; }

        bool HarvesterMayConvertToDefaultTheme { get; }

        BookInfo BookInfo { get; set; }
        string NormalBaseForRelativepaths { get; }
        string InitialLoadErrors { get; }
        bool ErrorAllowsReporting { get; }
        void UpdateSupportFiles();
        void Update(string fileName, string factoryPath = "");
        string Duplicate();
        IEnumerable<string> GetNarrationAudioFileNamesReferencedInBook(bool includeWav);
        IEnumerable<string> GetBackgroundMusicFileNamesReferencedInBook();
        string GetSupportingFile(string relativePath, bool useInstalledBranding = false);
        void EnsureOriginalTitle();
        bool LinkToLocalCollectionStyles { get; set; }

        IEnumerable<string> GetActivityFolderNamesReferencedInBook();
        void CaptureInitialStateForMigration();
        void RestoreStuffBeforeMigration();
        void MigrateMaintenanceLevels();
        void MigrateToMediaLevel1ShrinkLargeImages(IProgress progress = null);
        void MigrateToLevel2RemoveTransparentComicalSvgs();
        void MigrateToLevel3PutImgFirst();

        void MigrateToLevel4UseAppearanceSystem();
        void MigrateToLevel5CanvasElement();
        void MigrateToLevel6LegacyActivities();
        void MigrateToLevel7BloomCanvas();
        void MigrateToLevel8RemoveEnterpriseOnly();
        void MigrateToLevel9TruncateWidgetPaths();
        void MigrateToLevel10GameHeader();
        void MigrateToLevel12PageNumberPosition(); // Level 11 was skipped.
        void MigrateToLevel13SplitPaneMarginBoxes();
        void MigrateToLevel14CoverIsImageToCustomLayout(BookData bookData);

        void MoveToGames4Stylesheet();

        void DoBackMigrations();

        CollectionSettings CollectionSettings { get; }

        void ReloadFromDisk(string renamedTo, Action betweenReloadAndEvents);

        string[] GetCssFilesToLinkForPreview();

        Tuple<string, string>[] GetCssFilesToCheckForAppearanceCompatibility(
            bool justOldCustomFiles = false
        );

        string PathToXMatterStylesheet { get; }
    }

    public class BookStorage : IBookStorage
    {
        public delegate BookStorage Factory(BookInfo bookInfo); //autofac uses this

        /// <summary>
        /// History of these numbers:
        ///   Initially, the two numbers were only one number (kBloomFormatVersion):
        ///		0.4 had version 0.4
        ///		0.8, 0.9, 1.0 had version 0.8
        ///		1.1 had version 1.1
        ///     Bloom 1.0 went out with format version 0.8, but meanwhile compatible books were made (by hand) with "1.1."
        ///     We didn't notice because Bloom didn't actually check this number, it just produced it.
        ///     At that point, books with a newer format version (2.0) started becoming available, so we patched Bloom 1.0
        ///     to reject those. At that point, we also changed Bloom 1.0's kBloomFormatVersion to 1.1 so that it would
        ///     not reject those format version 1.1 books.
        ///     For the next version of Bloom (expected to be called version 2, but unknown at the moment) we went with
        ///     (coincidentally) kBloomFormatVersion = "2.0"
        ///   Starting with a hotfix to 4.4 (4.4.5), the one number became two numbers:
        ///    kBloomFormatVersionToWrite is what this version of Bloom writes when it creates a book.
        ///    kMaxBloomFormatVersionToRead is the highest format version this version of Bloom can read/open.
        ///   The reason for this is that 4.6 started creating books which 4.4 couldn't publish, but an easy change to 4.4.5 (BL-7431)
        ///    meant that it could. 4.5 already could. And we wanted 4.4 and 4.5 to continue to create backward-compatible books.
        ///    So 4.4 and 4.5 continued to create 2.0 format while (after 4.4.5) being able to read/open 2.1.
        ///    And 4.6 started creating 2.1.
        /// </summary>
        internal const string kBloomFormatVersionToWrite = "2.1";
        internal const string kMaxBloomFormatVersionToRead = "2.1";

        /// <summary>
        /// These constants indicate the largest
        /// number currently used for some DOM metadata elements that keep track of how much
        /// a book has been migrated.
        /// History of kMaintenanceLevel:
        ///   Bloom 4.9: 1 = Ensure that all images are opaque and no larger than our desired maximum size.
        ///              2 = Remove any 'comical-generated' svgs that are transparent.
        ///				 3 = Ensure main img comes first in image container (now bloom-canvas)
        ///   (Bloom 6.0 added kMediaMaintenanceLevel so we could distinguish migrations that affect
        ///   other files (typically images or media) in the book folder from ones that only affect
        ///   the DOM and can safely be done in memory. (Later in 6.0 we stopped doing incomplete
        ///   book updates in memory, so this distinction may no longer be helpful.))
        ///   Bloom 6.0  4 = Switched to using a theme (or explicitly using legacy)
        ///   Bloom 6.2  5 = bloom-textOverPicture became bloom-canvas-element
        ///   Bloom 6.2  6 = Legacy activities were updated to have data-tool-id="game", class
        ///     game-theme-legacy, and to give simple-comprehension-quiz a data-activity.
        ///   Bloom 6.2  7 = Changed name of element that contains canvas elements to bloom-canvas
        ///     (Previously was bloom-imageContainer, which conflicted with the use inside canvas
        ///     elements, and was inaccurate because it could contain many other things.)
        ///   Bloom 6.2  8 = Removed enterprise-only class on all pages that have it
        ///   Bloom 6.2  9 = Truncate long widget paths to 50 characters
        ///   Bloom 6.3 10 = change old QuizHeader-style and Prompt-Style to uniform GameHeader-style
        ///   Bloom 6.3 11 = unused migration (decided operation wasn't needed after 12 introduced)
        ///   Bloom 6.3 12 = change appearance settings page number control to use page number position system
        ///   Bloom 6.3 13 = fix split-pane-component margin boxes with positioning style
        ///   Bloom 6.4 14 = migrate legacy coverIsImage setting to custom-layout cover
        /// History of kMediaMaintenanceLevel (introduced in 6.0)
        ///   missing: set it to 0 if maintenanceLevel is 0 or missing, otherwise 1
        ///              0 = No media maintenance has been done
        ///   Bloom 6.0: 1 = maintenanceLevel at least 1 (so images are opaque and not too big)
        /// History of kPageLayoutUpdateLevel (introduced in 6.5)
        ///   The migrations above are all done by C# on the DOM. This one tracks the quite
        ///   different set of page changes that only the editing JavaScript can make, because they need a
        ///   real browser that has laid the page out: converting an old-style image to the
        ///   background canvas element, recording each image slot's share of its page, canvas
        ///   element geometry, and so on. They used to happen only when the user opened a page in
        ///   the Edit tab, so a book carried them on the pages someone had visited and nowhere
        ///   else. BookProcessor now applies them to every page off-screen when this level says
        ///   the book is behind. See NeedsPageLayoutUpdate. The book's value is also set to -1
        ///   whenever its pages' layout changes (BookProcessor.RecordPageLayoutChanged), because
        ///   the recorded measurements are relative to the page.
        ///             -1 = the layout has changed since the pages were updated: they need it again
        ///              0 = missing: the pages need the update
        ///   Bloom 6.5: 1 = every page has been through it (BL-16852)
        ///   BUMP THIS whenever a change to the editing JavaScript means existing books need to be
        ///   put through it again. Deliberately NOT tied to the Bloom version: version numbers are
        ///   not comparable across channels (release 6.5.1, alpha and BetaInternal all use
        ///   different sequences), and we do not want to reprocess every book for every build.
        /// </summary>
        public const int kMaintenanceLevel = 14;
        public const int kMediaMaintenanceLevel = 1;
        public const int kPageLayoutUpdateLevel = 1;

        public const string PrefixForCorruptHtmFiles = "_broken_";
        private IChangeableFileLocator _fileLocator;
        private BookRenamedEvent _bookRenamedEvent;
        private readonly CollectionSettings _collectionSettings;
        private static bool _alreadyNotifiedAboutOneFailedCopy;
        private BookInfo _metaData;
        private bool _errorAlreadyContainsInstructions;
        public event EventHandler FolderPathChanged;
        public event EventHandler BookTitleChanged;

        // Returns any errors reported while loading the book (during 'expensive initialization').
        public string InitialLoadErrors { get; private set; }
        public bool ErrorAllowsReporting { get; private set; } // True if we want to display a Report to Bloom Support button

        public virtual BookInfo BookInfo
        {
            get
            {
                Debug.Assert(_metaData != null);
                return _metaData;
            }
            set { _metaData = value; }
        }

        public BookStorage()
        {
            if (!Program.RunningUnitTests)
                throw new ApplicationException(
                    "Parameterless BookStorage constructor is allowed only in unit tests!"
                );
        }

        /// <summary>
        /// Historically, we used this constructor, but every call resulted in initializing a new BookInfo
        /// during ExpensiveInitialization. Then, right after we finish constructing it, we set the BookInfo
        /// we really want. That became more of a problem in 6.0, when we started doing more expensive
        /// initialization of AppearanceSettings and could get in trouble working with one that was not
        /// fully initialized. So now we use the other constructor, which takes the BookInfo
        /// we really want to use. This one is retained only for convenience of old unit tests.
        /// </summary>
        internal BookStorage(
            string folderPath,
            IChangeableFileLocator baseFileLocator,
            BookRenamedEvent bookRenamedEvent,
            CollectionSettings collectionSettings,
            bool isInEditableCollection = false
        )
            : this(
                new BookInfo(folderPath, isInEditableCollection),
                baseFileLocator,
                bookRenamedEvent,
                collectionSettings
            )
        {
            if (!Program.RunningUnitTests)
                throw new ApplicationException(
                    "BookStorage constructor passing folder name instead of bookInfo is allowed only in unit tests!"
                );
        }

        public BookStorage(
            BookInfo bookInfo,
            IChangeableFileLocator baseFileLocator,
            BookRenamedEvent bookRenamedEvent,
            CollectionSettings collectionSettings
        )
        {
            FolderPath = bookInfo.FolderPath;
            _metaData = bookInfo;

            // We clone this because we'll be customizing it for use by just this book
            _fileLocator = (IChangeableFileLocator)
                baseFileLocator.CloneAndCustomize(new string[] { });
            _bookRenamedEvent = bookRenamedEvent;
            _collectionSettings = collectionSettings;

            ErrorAllowsReporting = true;

            ExpensiveInitialization();
        }

        private string _cachedFolderPath;
        private string _cachedPathToHtml;

        public string GetSupportingFile(string relativePath, bool useInstalledBranding = false)
        {
            if (useInstalledBranding && relativePath == "branding.css")
            {
                BrandingSettings.ParseSubscriptionDescriptor(
                    _collectionSettings.Subscription.Descriptor,
                    out var brandingFolder,
                    out var flavor,
                    out var subUnitName
                );
                return BloomFileLocator.GetOptionalBrandingFile(brandingFolder, "branding.css");
            }
            if (BookStorage.CssFilesThatAreDynamicallyUpdated.Contains(relativePath))
            {
                var localPath = Path.Combine(FolderPath, relativePath);
                if (RobustFile.Exists(localPath))
                {
                    return localPath;
                }
                else
                {
                    return null;
                }
            }

            if (relativePath == Path.GetFileName(PathToXMatterStylesheet))
            {
                return PathToXMatterStylesheet;
            }

            return _fileLocator.LocateFile(relativePath);
        }

        public static void RemoveLocalOnlyFiles(string folderPath)
        {
            LocalOnlyFiles(folderPath).ForEach(f => RobustFile.Delete(f));
        }

        /// <summary>
        /// This is something of a work in progress. The idea is to identify stuff that we
        /// don't want when making a copy of a book folder. It's tricky because it tends
        /// to involve an intersection of responsibilities. On the one hand, whether we are
        /// publishing a book to S3 or making a local duplicate or creating an epub, we
        /// don't need the status file that helps implement Team Collection; and
        /// code for those tasks has no business knowing about that status file. OTOH,
        /// some of those functions don't need some of the audio files; but a generic
        /// cleanup function like this doesn't know which ones. For now, it just deals
        /// with TC cleanup and any copies of the placeHolder.png image file left from older versions of Bloom.
        /// </summary>
        public static List<string> LocalOnlyFiles(string folderPath)
        {
            var accumulator = new List<string>();
            TeamCollection.TeamCollection.AddTCSpecificFiles(folderPath, accumulator);
            AddUnusedPlaceholderImages(folderPath, accumulator);
            return accumulator;
        }

        /// <summary>
        /// Add any copies of the placeHolder.png image file left from older versions of Bloom to accumulator. We don't use them anymore.
        /// </summary>
        private static void AddUnusedPlaceholderImages(
            string bookFolderPath,
            List<string> accumulator
        )
        {
            // We now no longer use placeHolder.png file in books (BL-15441)
            // They may be there from older version of Bloom, remove them.
            var placeholders = Directory.GetFiles(bookFolderPath, "placeHolder*.png");
            accumulator.AddRange(placeholders);
        }

        public string PathToExistingHtml
        {
            get
            {
                // We reference PathToExistingHtml about 3 times per book when doing ExpensiveInitialization.
                // Let's make it not quite so expensive.
                // But let's at least make sure that "existing html" actually does (the user could have manually renamed it)
                if (
                    !String.IsNullOrEmpty(_cachedFolderPath)
                    && FolderPath == _cachedFolderPath
                    && RobustFile.Exists(_cachedPathToHtml)
                )
                {
                    return _cachedPathToHtml;
                }

                _cachedFolderPath = FolderPath;
                _cachedPathToHtml = FindBookHtmlInFolder(_cachedFolderPath);
                return _cachedPathToHtml;
            }
        }

        /// <summary>
        /// Returns the Folder Name, meaning just the name of the folder without the full path.
        /// </summary>
        public string FolderName
        {
            get
            {
                // Path.GetFileName will return empty string if the FolderPath ends with "/"
                Debug.Assert(
                    !FolderPath.EndsWith(
                        Path.DirectorySeparatorChar.ToString(),
                        StringComparison.Ordinal
                    ),
                    "FolderPath is expected not to include a trailing slash, otherwise the folder's name will be determined incorrectly."
                );

                // You want GetFileName, not GetFileNameWithoutExtension, because folders don't have extensions
                // so GetFileNameWithoutExtension will return the wrong result if the folder name contains a period
                //
                // If the FolderPath does NOT end with "/", GetDirectoryName will get the full path to the book's PARENT directory, not the BOOK directory,
                // but GetFileName(GetDirectoryName()) would return the desired result if the FolderPath DOES end with "/"
                return Path.GetFileName(FolderPath);
            }
        }

        public string FolderPath { get; private set; }

        public string Key => FolderPath;

        /// <summary>
        ///
        /// </summary>
        /// <param name="fileName"></param>
        /// <returns>false if we shouldn't mess with the thumbnail</returns>
        public bool RemoveBookThumbnail(string fileName)
        {
            string path = Path.Combine(FolderPath, fileName);
            if (RobustFile.Exists(path) && (new FileInfo(path).IsReadOnly)) //readonly is good when you've put in a custom thumbnail
            {
                return false;
            }
            if (RobustFile.Exists(path))
            {
                RobustFile.Delete(path);
            }
            return true;
        }

        public string ErrorMessagesHtml { get; private set; }

        /// <summary>
        /// this is a method because it wasn't clear if we will eventually generate it on the fly (book paths do change as they are renamed)
        /// </summary>
        /// <returns></returns>
        public IFileLocator GetFileLocator()
        {
            return _fileLocator;
        }

        public bool TryGetPremadeThumbnail(string fileName, out Image image)
        {
            string path = Path.Combine(FolderPath, fileName);
            if (RobustFile.Exists(path))
            {
                // Caller owns this image and must dispose it promptly to release any file lock.
                image = RobustImageIO.GetImageFromFile(path);
                return true;
            }
            image = null;
            return false;
        }

        public HtmlDom Dom { get; private set; }

        public static string GetHtmlMessageIfVersionIsIncompatibleWithThisBloom(
            HtmlDom dom,
            string path
        )
        {
            var versionString = dom.GetMetaValue("BloomFormatVersion", "").Trim();
            if (String.IsNullOrEmpty(versionString))
                return ""; // "This file lacks the following required element: <meta name='BloomFormatVersion' content='x.y'>";

            float versionFloat = 0;
            if (
                !Single.TryParse(
                    versionString,
                    NumberStyles.Float,
                    CultureInfo.InvariantCulture,
                    out versionFloat
                )
            )
                return "This file claims a version number that isn't really a number: "
                    + versionString;

            if (
                versionFloat
                > Single.Parse(kMaxBloomFormatVersionToRead, CultureInfo.InvariantCulture)
            )
            {
                var msg = LocalizationManager.GetString(
                    "Errors.NeedNewerVersion",
                    "{0} requires a newer version of Bloom. Download the latest version of Bloom from {1}",
                    "{0} will get the name of the book, {1} will give a link to open the Bloom Library Web page."
                );
                msg = String.Format(
                    msg,
                    path,
                    $"<a href='{UrlLookup.LookupUrl(UrlType.LibrarySite, null)}'>BloomLibrary.org</a>"
                );
                msg += $". (Format {versionString} vs. {kMaxBloomFormatVersionToRead})";
                return msg;
            }

            return null;
        }

        private VersionRequirement[] GetBreakingFeatureRequirements()
        {
            var featureVersionRequirementJson = Dom.GetMetaValue("FeatureRequirement", "");
            if (string.IsNullOrEmpty(featureVersionRequirementJson))
            {
                return Array.Empty<VersionRequirement>();
            }

            VersionRequirement[] featureVersionRequirementList = (VersionRequirement[])
                JsonConvert.DeserializeObject(
                    featureVersionRequirementJson,
                    typeof(VersionRequirement[])
                );

            if (featureVersionRequirementList != null && featureVersionRequirementList.Length >= 1)
            {
                return featureVersionRequirementList
                    .Where(x =>
                        CurrentBloomDesktopVersion() < new Version(x.BloomDesktopMinVersion)
                    )
                    .ToArray();
            }

            return Array.Empty<VersionRequirement>();
        }

        private static Version CurrentBloomDesktopVersion()
        {
            var assemblyVersion = typeof(BookStorage).Assembly?.GetName()?.Version;
            Version currentBloomDesktopVersion;
            if (assemblyVersion == null)
            {
                currentBloomDesktopVersion = new Version(1, 0);
            }
            else
            {
                // Make it so that it only compares Major/Minor and doesn't care about different or missing Build or Revision numbers.
                currentBloomDesktopVersion = new Version(
                    assemblyVersion.Major,
                    assemblyVersion.Minor
                );
            }

            return currentBloomDesktopVersion;
        }

        /// <summary>
        /// Returns HTML with error message for any features that this book contains which cannot be opened
        /// by this version of Bloom.
        /// </summary>
        /// <remarks>
        /// Note that although we don't allow the user to open the book (because if this version opens and
        /// saves the book, it will cause major problems for a later version of Bloom), there isn't actually
        /// any corruption or malformed data or anything particularly wrong with the book storage.
        ///
        /// So, we need to handle these kind of errors differently than validation errors.
        ///</remarks>
        /// <returns>HTML error message or empty string, if no error.</returns>
        public string GetHtmlMessageIfFeatureIncompatibility()
        {
            // Check if there are any features in this file format (which is readable), but which won't be supported (and have effects bad enough to warrant blocking opening) in this version.
            var breakingFeatureRequirements = GetBreakingFeatureRequirements();

            // Note: even though versionRequirements is guaranteed non-empty by now, the ones that actually break our current version of Bloom DESKTOP could be empty.
            if (breakingFeatureRequirements.Any())
            {
                string messageNewVersionNeededHeader = LocalizationManager.GetString(
                    "Errors.NewVersionNeededHeader",
                    "This book needs a new version of Bloom."
                );
                string messageCurrentRunningVersion = String.Format(
                    LocalizationManager.GetString(
                        "Errors.CurrentRunningVersion",
                        "You are running Bloom {0}"
                    ),
                    CurrentBloomDesktopVersion()
                );
                string messageDownloadLatestVersion = LocalizationManager.GetString(
                    "Errors.DownloadLatestVersion",
                    "Upgrade to the latest Bloom (requires Internet connection)"
                );

                string messageFeatureRequiresNewerVersion;
                if (breakingFeatureRequirements.Count() == 1)
                {
                    var requirement = breakingFeatureRequirements.First();
                    messageFeatureRequiresNewerVersion =
                        String.Format(
                            LocalizationManager.GetString(
                                "Errors.FeatureRequiresNewerVersionSingular",
                                "This book requires Bloom {0} or greater because it uses the feature \"{1}\"."
                            ),
                            requirement.BloomDesktopMinVersion,
                            requirement.FeaturePhrase
                        ) + "<br/>";
                }
                else
                {
                    var sortedRequirements = breakingFeatureRequirements.OrderByDescending(
                        x => new Version(x.BloomDesktopMinVersion)
                    );
                    var highestVersionRequired = sortedRequirements.First().BloomDesktopMinVersion;

                    messageFeatureRequiresNewerVersion = String.Format(
                        LocalizationManager.GetString(
                            "Errors.FeatureRequiresNewerVersionPlural",
                            "This book requires Bloom {0} or greater because it uses the following features:"
                        ),
                        highestVersionRequired
                    );

                    string listItemsHtml = String.Join(
                        "",
                        sortedRequirements.Select(x => $"<li>{x.FeaturePhrase}</li>")
                    );
                    messageFeatureRequiresNewerVersion += $"<ul>{listItemsHtml}</ul>";
                }

                string message =
                    $"<strong>{messageNewVersionNeededHeader}</strong><br/><br/><br/>"
                    + $"{messageCurrentRunningVersion}. {messageFeatureRequiresNewerVersion}<br/><br/>"
                    +
                    // If we just embed the URL, since we show this document in a plain browser without any
                    // of our code loaded (in particular, our linkHandler code in typescript), the browser
                    // control inside bloom will navigate there, which isn't what we want. The easiest
                    // way around this is to have an api which does what we want.
                    $"<a href='/bloom/api/app/showDownloadsPage'>{messageDownloadLatestVersion}</a>";

                return message;
            }

            return "";
        }

        public bool GetLooksOk()
        {
            return RobustFile.Exists(PathToExistingHtml) && String.IsNullOrEmpty(ErrorMessagesHtml);
        }

        private const string kGeneratorMeta = "Generator";
        private const string kBloomFormatVersionMeta = "BloomFormatVersion";
        private const string kFeatureRequirementMeta = "FeatureRequirement";

        /// <summary>
        /// The meta elements that Save() sets on the book as it writes it, so that the book in
        /// memory need not have them, or have them up to date, until then.
        /// </summary>
        public static readonly string[] MetasStampedBySave =
        {
            kGeneratorMeta,
            kBloomFormatVersionMeta,
            kFeatureRequirementMeta,
            BookProcessor.kPageLayoutUpdateLevelMeta,
        };

        public void Save()
        {
            if (!String.IsNullOrEmpty(ErrorMessagesHtml))
            {
                return; //too dangerous to try and save
            }
            Logger.WriteEvent(
                "BookStorage.Saving... (eventual destination: {0})",
                PathToExistingHtml
            );

            Dom.UpdateMetaElement(
                kGeneratorMeta,
                "Bloom " + ErrorReport.GetVersionForErrorReporting()
            );
            // We are about to write this book with our editing code, so it cannot honestly claim a
            // page layout update level beyond what we know how to produce. See the method.
            // Remember what it said: the clamp has to happen before we serialize Dom, but if the
            // write never reaches disk we have to put it back, because the in-memory value is what
            // Book.SavePageToDisk consults to decide this book still needs the full save. Left
            // lowered after a failed write, it would let later single-page saves go out over a file
            // whose head still records the higher level, and that level would then stand for good.
            var levelBeforeClamp = Dom.GetMetaValue(BookProcessor.kPageLayoutUpdateLevelMeta, null);
            BookProcessor.ClampPageLayoutUpdateLevelToOurs(Dom);
            var formatVersion = GetBloomFormatVersionToWrite(BookInfo.FormatVersion);
            if (!Program.RunningUnitTests)
            {
                Dom.UpdateMetaElement(kBloomFormatVersionMeta, formatVersion);
            }
            BookInfo.FormatVersion = formatVersion;

            var requiredVersions = GetRequiredVersionsString(Dom);
            if (!string.IsNullOrEmpty(requiredVersions))
            {
                Dom.UpdateMetaElement(kFeatureRequirementMeta, requiredVersions);
            }
            else
            {
                // Might be necessary if you duplicated a book, or modified a book such that it no longer needs this
                Dom.RemoveMetaElement(kFeatureRequirementMeta);
            }

            try
            {
                string tempPath = SaveHtml(Dom);
                ValidateSave(tempPath);
            }
            catch
            {
                // The book on disk still says whatever it said; make the DOM agree again.
                if (levelBeforeClamp != null)
                    Dom.UpdateMetaElement(
                        BookProcessor.kPageLayoutUpdateLevelMeta,
                        levelBeforeClamp
                    );
                throw;
            }

            BookInfo.Save();
        }

        // Common final stage of Save() and SaveForPageChanged(). Validates the temp file, reports any problems,
        // and if all is well moves the current file to a backup and the new one to replace the original.
        private void ValidateSave(string tempPath)
        {
            string errors = ValidateBook(Dom, tempPath);

            if (!String.IsNullOrEmpty(errors))
            {
                Logger.WriteEvent("Errors saving book {0}: {1}", PathToExistingHtml, errors);
                var badFilePath = PathToExistingHtml + ".bad";
                RobustFile.Copy(tempPath, badFilePath, true);
                // delete the temporary file since we've made a copy of it.
                RobustFile.Delete(tempPath);
                //hack so we can package this for palaso reporting
                errors += String.Format(
                    "{0}{0}{0}Contents:{0}{0}{1}",
                    Environment.NewLine,
                    RobustFile.ReadAllText(badFilePath)
                );
                var ex = new XmlSyntaxException(errors);

                // ENHANCE: If it's going to kill the process right afterward, seems like we could call the FatalMessage version instead...
                ErrorReport.NotifyUserOfProblem(
                    ex,
                    "Before saving, Bloom did an integrity check of your book, and found something wrong. This doesn't mean your work is lost, but it does mean that there is a bug in the system or templates somewhere, and the developers need to find and fix the problem (and your book).  Please report the problem to us.  Bloom has saved the bad version of this book as "
                        + badFilePath
                        + ".  Bloom will now exit, and your book will probably not have this recent damage.  If you are willing, please try to do the same steps again, so that you can report exactly how to make it happen."
                );

                Process.GetCurrentProcess().Kill();
            }
            else
            {
                Logger.WriteMinorEvent(
                    "ReplaceFileWithUserInteractionIfNeeded({0},{1})",
                    tempPath,
                    PathToExistingHtml
                );
                if (!String.IsNullOrEmpty(tempPath))
                    FileUtils.ReplaceFileWithUserInteractionIfNeeded(
                        tempPath,
                        PathToExistingHtml,
                        GetBackupFilePath()
                    );
            }
        }

        /// <summary>
        /// A highly optimized Save for use when the only thing that needs to be written is the content
        /// of the one page the user has been editing. This is quite a bit of complexity to add for
        /// that case, but it's a common and important case: nearly all edits just affect a single page.
        /// And currently Bloom Saves even when just switching pages without changing anything.
        /// On a long book (e.g., BL-7253) using this makes page switching two seconds faster,
        /// as well as preventing heap fragmentation that eventually leads to running out of memory.
        ///
        /// Returns FALSE if it did not write, which today means the page looked empty and was
        /// refused. The caller must then not treat the book as written: the next per-page save will
        /// name a different page, so the change would be lost for good.
        /// </summary>
        public bool SaveForPageChanged(string pageId, SafeXmlElement modifiedPage)
        {
            // We've seen pages get emptied out, and we don't know why. This is a safety check.
            // See BL-13078, BL-13120, BL-13123, and BL-13143 for examples.
            if (CheckForEmptyMarginBoxOnPage(modifiedPage))
            {
                // This has been logged and reported to the user. We don't want to save the empty page.
                return false;
            }

            // Convert the one page to HTML
            string pageHtml = XmlHtmlConverter.ConvertElementToHtml5(modifiedPage);

            // Read the old file and copy it to the new one, except for replacing the one page.
            string tempPath = GetNameForATempFileInStorageFolder();
            RetryUtility.Retry(() =>
            {
                using (
                    var reader = new StreamReader(
                        RobustIO.GetFileStream(PathToExistingHtml, FileMode.Open),
                        Encoding.UTF8
                    )
                )
                {
                    using (
                        var writer = new StreamWriter(
                            RobustIO.GetFileStream(tempPath, FileMode.Create),
                            Encoding.UTF8
                        )
                    )
                    {
                        ReplacePage(pageId, reader, writer, pageHtml);
                    }
                }
            });
            ValidateSave(tempPath);
            BookInfo.Save();
            return true;
        }

        private static string GetBloomFormatVersionToWrite(string existingVersion)
        {
            if (
                !float.TryParse(
                    existingVersion,
                    NumberStyles.Float | NumberStyles.AllowThousands,
                    CultureInfo.InvariantCulture,
                    out var existingVersionFloat
                )
            )
                return kBloomFormatVersionToWrite;
            if (
                existingVersionFloat
                > float.Parse(kBloomFormatVersionToWrite, CultureInfo.InvariantCulture)
            )
                return existingVersion;
            return kBloomFormatVersionToWrite;
        }

        // The states for the ReplacePage state machine.
        enum SearchState
        {
            LookForOpenDiv, // First part of finding the page to replace is to find "<div"
            LookForId, // Once we found an open div, we look for an ID attribute with the right value
            LookForNextPageDiv, // Then looking for the next page...first its "<div"
            LookForNextPageClass, // Then for its class attribute
            LookForBloomPageClass, // and within that for "bloom-page"
            CopyingTailEnd, // and once we replaced the page and found the next one we just copy the rest
        }

        // This method implements a state machine (using the SearchState states above) which reads a bloom HTML
        // file from reader and writes it to writer, replacing the page with the specified ID with the content of
        // pageHtml.
        // It implements some pretty complex RegEx-like logic to do this. There may be a simpler way, but note that
        // the goal is to avoid pulling the whole file into memory like XmlHtmlConverter does.
        // It assumes the file is written the way Bloom writes it. For example, it does not attempt to handle
        // attributes delimited with single quotes, attributes without spaces between them, attributes with white space
        // between name and quotes. It uses a naive strategy to identify pages, looking for a div whose class contains
        // bloom-page, with no attempt to NOT match longer class names like hidden-bloom-page. (VERY many other places
        // in our code, for better or worse, assume that a page can be identified by contains(@class,'bloom-page'),
        // and the code simplification from assuming it here is considerable.)
        internal static void ReplacePage(
            string pageId,
            StreamReader reader,
            StreamWriter writer,
            string pageHtml
        )
        {
            // the main state our state machine is in. Initially, we're looking for the page to replace.
            var state = SearchState.LookForOpenDiv;

            // In most of the main states, we have a nested state machine which is looking for a certain string
            // (and possibly a terminator). The string we want to match is in matchNext, and matchIndex indicates
            // which character in the string we need to match currently.
            string matchNext = "<div";
            int matchIndex = 0;
            // In several states, we need to save up input text which we may or may not output, depending on
            // whether we complete the match we are attempting.
            var pending = new StringBuilder();
            // These variables efficiently keep track of the last 100 characters read
            // to support copying whatever follows the last page if that's the one we replaced.
            // 100 characters is probably excessive; typically all that is after the last
            // page in a bloom file is </body></html> (possibly with some white space).
            // However, it's not much more expensive to have a 100 character buffer, and
            // it might be helpful one day to be able to handle a trailing <script> tag or
            // something similar.
            const int bufLen = 100;
            var buffer = new char[bufLen];
            int bufIndex = 0;
            var bufWrapped = false; // did we fill the buffer and wrap? Will nearly always end up true except in unit tests.

            while (!reader.EndOfStream)
            {
                var input = Convert.ToChar(reader.Read());
                buffer[bufIndex++] = input;
                if (bufIndex >= bufLen)
                {
                    bufIndex = 0;
                    bufWrapped = true;
                }

                var c = Char.ToLowerInvariant(input);

                // Note that after this switch, we copy the input character to the output.
                // That is therefore the result of any branch that ends with 'break'.
                // Other branches typically append input to 'pending' (for possible output later, depending
                // on whether match succeeds) and use 'continue'.
                switch (state)
                {
                    case SearchState.LookForOpenDiv:
                        if (c == matchNext[matchIndex])
                        {
                            pending.Append(input);
                            matchIndex++;
                            if (matchIndex >= matchNext.Length)
                            {
                                // found an opening div. Now we need the ID attribute to match,
                                // for it to be the page we want.
                                matchNext = " id=\"" + pageId + "\"";
                                matchIndex = 0;
                                state = SearchState.LookForId;
                            }
                            continue;
                        }
                        // current attempt to match <div has failed;
                        // output any incomplete match and start over.
                        writer.Write(pending);
                        pending.Clear();
                        matchIndex = 0;
                        break;
                    case SearchState.LookForId:
                        pending.Append(input);
                        if (c == matchNext[matchIndex])
                        {
                            matchIndex++;
                            if (matchIndex >= matchNext.Length)
                            {
                                // We found the page to replace. We do NOT output pending,
                                // because that's part of the page we're replacing. Instead,
                                // output the replacement page, and then start looking for the
                                // start of the next page.
                                writer.Write(pageHtml);
                                matchNext = "<div";
                                matchIndex = 0;
                                state = SearchState.LookForNextPageDiv;
                            }
                            continue;
                        }

                        if (c == '>')
                        {
                            // Got to the end of the <div tag without finding the ID.
                            // back to looking for an opening <div
                            // first, write out the saved content of the div tag.
                            state = SearchState.LookForOpenDiv;
                            writer.Write(pending);
                            pending.Clear();
                            matchNext = "<div";
                            matchIndex = 0;
                            continue; // the final > was already added to pending and then output
                        }
                        // otherwise, we're still in the div header, looking for ID, continuing to
                        // accumulate pending stuff we will output if we don't match,
                        // but have to start over looking for the id.
                        matchIndex = 0;
                        continue;
                    case SearchState.LookForNextPageDiv:
                        // Looking for "<div" as the first part of finding a following bloom-page.
                        if (c == matchNext[matchIndex])
                        {
                            pending.Append(input);
                            matchIndex++;
                            if (matchIndex >= matchNext.Length)
                            {
                                // Found the <div, now we have to look for the start of the class attribute.
                                state = SearchState.LookForNextPageClass;
                                matchNext = " class=\"";
                                matchIndex = 0;
                            }
                            continue;
                        }
                        // Back to skipping, looking for start of next bloom-page
                        matchIndex = 0;
                        // do NOT output it, it turned out to be part of the page we're replacing,
                        // not part of the following one we need to keep.
                        pending.Clear();
                        continue;
                    case SearchState.LookForNextPageClass:
                        // Looking for / class="/ (before closing >) as second step in finding following bloom-page
                        pending.Append(input);
                        if (c == matchNext[matchIndex])
                        {
                            matchIndex++;
                            if (matchIndex >= matchNext.Length)
                            {
                                // Found start of class attr, but to be the next page it must contain 'bloom-page'
                                state = SearchState.LookForBloomPageClass;
                                matchNext = "bloom-page";
                                matchIndex = 0;
                            }
                            continue;
                        }
                        if (c == '>')
                        {
                            // div has no class, go back to start of looking for following page
                            state = SearchState.LookForNextPageDiv;
                            pending.Clear(); // don't output, part of replaced page
                            matchNext = "<div";
                            matchIndex = 0;
                            continue;
                        }
                        // start again looking for class within <div tag
                        matchIndex = 0;
                        continue;
                    case SearchState.LookForBloomPageClass:
                        // we're inside the class attribute of a div, looking for "bloom-page"
                        // (before the following quote).
                        pending.Append(input);
                        if (c == matchNext[matchIndex])
                        {
                            matchIndex++;
                            if (matchIndex >= matchNext.Length)
                            {
                                // Yes! we've found the next page.
                                // All the stuff we accumulated since the <div is part of the next page
                                // and needs to be output.
                                // And from here on we can just copy the rest of the file.
                                writer.Write(pending);
                                state = SearchState.CopyingTailEnd;
                            }
                            continue;
                        }
                        if (c == '"')
                        {
                            // end of class attr, didn't find 'bloom-page', back to looking for <div
                            state = SearchState.LookForNextPageDiv;
                            pending.Clear(); // don't output, part of replaced page
                            matchNext = "<div";
                            matchIndex = 0;
                            continue;
                        }
                        // start again looking for bloom-page in class attr
                        matchIndex = 0;
                        continue;
                    case SearchState.CopyingTailEnd:
                        // Once we reach this state, just copy everything else.
                        break;
                }
                // default behavior if we're not in the middle of a match (or we are just copying tail end)
                // copies input to output.
                writer.Write(input);
            }

            if (state != SearchState.CopyingTailEnd && state != SearchState.LookForOpenDiv)
            {
                // We found the page to replace, but never found a following page div.
                // Presumably, then, we replaced the last page.
                // Look back a short distance and copy over anything after the last closing div
                // (typically </body></html>)
                // (There are pathological cases where we might be in some other state, but not with
                // valid files. Even LookForOpenDiv implies that the page we wanted to replace was
                // missing.)
                Debug.Assert(
                    state == SearchState.LookForNextPageDiv,
                    "Something went wrong in the Save Page process"
                );
                var bufString = new string(buffer);
                var tailOfFile = bufString.Substring(0, bufIndex);
                if (bufWrapped)
                    tailOfFile = bufString.Substring(bufIndex, bufLen - bufIndex) + tailOfFile;
                int lastDiv = tailOfFile.LastIndexOf("</div>", StringComparison.InvariantCulture);
                writer.Write(tailOfFile.Substring(lastDiv + "</div>".Length));
            }
        }

        // It would be nice if this could simply extend VersionRequirement, but structs don't have
        // inheritance, and I'm not sure why it was made a struct: it may make some difference
        // to how it is serialized to JSON. And I don't want to risk that because the JSON has
        // to be read by older versions of Bloom.
        class Feature
        {
            public string BloomDesktopMinVersion { get; set; }
            public string BloomPlayerMinVersion { get; set; }
            public string FeatureId { get; set; }
            public string FeaturePhrase { get; set; }

            public string XPath { get; set; }

            // True for what only the bloom-player with the 2027 game code plays as intended.
            public bool IsGames2027 { get; set; }
        }

        /// <summary>
        /// Xpath for things generated by comical.js. We have renamed the tool Canvas Tool, but at this point
        /// I'm not renaming Features and the comical package itself.
        /// </summary>
        public static string ComicalXpath = "//*[@class='comical-generated']";

        // All current BloomPlayerMinVersions are arbitrary. Bloom Player 2.13 was the first that could
        // recognize a need for a higher version, so any value below that means any version of BP
        // will at least attempt to read the book. We earlier had BloomReaderMinVersion with some features
        // set to 1.0 and others to 3.3, but that wasn't actually used by BR, either. For testing and
        // historic reasons I've kept the distinction by changing the 3.3 ones to 2.0.
        // The marks that bloom-player's drag code reads on the targets and pieces of a game page
        // (kTargetHoldsAttribute and the like in its dragActivityRuntime.ts), and the mark of a drawer
        // (kDrawerIdAttribute in its gameDrawer.ts), each with the phrase of
        // its Feature entry. Declared before _features, which is built from it.
        private static readonly (string Attribute, string Phrase)[] kGameMarks =
        {
            ("data-target-holds", "Drag targets that hold several pieces"),
            ("data-target-count", "Drag targets whose answer is a count"),
            ("data-target-accepts", "Drag targets that take only some pieces"),
            ("data-drop-anywhere", "Pieces that stay where they are dropped"),
            ("data-drawer-id", "Drawers that hold more things than fit on the page"),
        };

        static Feature[] _features = new Feature[]
        {
            new Feature()
            {
                FeatureId = "wholeTextBoxAudio",
                FeaturePhrase = "Whole Text Box Audio",
                BloomDesktopMinVersion = "4.4",
                BloomPlayerMinVersion = "1.0",
                XPath = "//*[@data-audiorecordingmode='TextBox']",
            },
            new Feature()
            {
                FeatureId = "wholeTextBoxAudioInXmatter",
                // technically could be in back matter, but typically back matter has no recordable text,
                // and xmatter seems too technical a term for end users to see.
                FeaturePhrase = "Whole Text Box Audio in Front/Back Matter",
                BloomDesktopMinVersion = "4.7",
                BloomPlayerMinVersion = "1.0",
                XPath = "//div[@data-xmatter-page]//*[@data-audiorecordingmode='TextBox']",
            },
            new Feature()
            {
                FeatureId = "comical-1",
                FeaturePhrase = "Support for Comics",
                BloomDesktopMinVersion = "4.7",
                BloomPlayerMinVersion = "1.0",
                // We've updated Bloom to only store SVGs in the file if they are non-transparent. So now a
                // Bloom book is considered 'comical' for Publishing, etc. if it has a comical-generated SVG.
                XPath = ComicalXpath,
            },
            new Feature()
            {
                FeatureId = "comical-2",
                FeaturePhrase = "Support for Comic Captions with Straight Line Tails",
                BloomDesktopMinVersion = "5.0",
                BloomPlayerMinVersion = "1.0",
                // Bloom now allows comical Captions to have straight line tails, but if we open such a book
                // in an older version of Bloom which nevertheless has comical, it will give it a normal bubble tail.
                // This xpath finds a canvas element with a "caption" style and a non-empty tail spec.
                XPath =
                    "//div[contains(@class,'"
                    + HtmlDom.kCanvasElementClass
                    + "') and contains(@data-bubble, '`caption`') and contains(@data-bubble, '`tails`:[{`')]",
            },
            new Feature()
            {
                FeatureId = "hiddenAudioSplitMarkers",
                FeaturePhrase = "Hide audio split markers (|) outside the talking book tool",
                BloomDesktopMinVersion = "5.5",
                BloomPlayerMinVersion = "1.0",
                XPath = "//span[contains(@class,'bloom-audio-split-marker')]",
            },
            new Feature()
            {
                FeatureId = "croppedImages",
                FeaturePhrase = "Cropped images",
                BloomDesktopMinVersion = "6.1",
                BloomPlayerMinVersion = "1.0",
                XPath =
                    "//div[contains(@class,'"
                    + HtmlDom.kCanvasElementClass
                    + "')]/div[contains(@class, 'bloom-imageContainer')]/img[contains(@style, 'width') and contains(@style, 'left') ]",
            },
            new Feature()
            {
                FeatureId = "bloomGames6.2",
                FeaturePhrase = "Bloom Games added in 6.2",
                BloomDesktopMinVersion = "6.2",
                BloomPlayerMinVersion = "2.0",
                XPath =
                    "//div[@data-activity='drag-letter-to-target' or @data-activity='drag-image-to-target' or @data-activity='drag-sort-sentence' ]",
            },
            new Feature()
            {
                FeatureId = "canvasElement",
                FeaturePhrase = "6.2 representation of canvas elements",
                // Plan is to make a special exception to this for late releases of 6.1 and 6.0,
                // which will know how to reverse the migration.
                BloomDesktopMinVersion = "6.2",
                BloomPlayerMinVersion = "2.0",
                XPath = $"//div[contains(@class,'{HtmlDom.kCanvasElementClass}') ]",
            },
            new Feature()
            {
                FeatureId = "bloomCanvas",
                FeaturePhrase = "6.2 use of bloom-canvas",
                // Plan is to make a special exception to this for late releases of 6.1 and 6.0,
                // which will know how to reverse the migration.
                BloomDesktopMinVersion = "6.2",
                BloomPlayerMinVersion = "2.0",
                // This is used for all images so will nearly always succeed fast.
                XPath =
                    $"//div[contains(concat(' ', normalize-space(@class), ' '), ' {HtmlDom.kBloomCanvasClass} ') ]",
            },
            new Feature()
            {
                FeatureId = "collectionLanguageRoles",
                FeaturePhrase = "Text boxes set to show a collection language (CL1, CL2 or CL3)",
                // An older Bloom does not know these roles in data-default-languages, so it would show
                // such a box in no language at all. An older Bloom Player shows a published book as
                // Bloom marked it, and only reads the roles when the reader chooses another language,
                // so it can still try the book.
                BloomDesktopMinVersion = "6.6",
                BloomPlayerMinVersion = "1.0",
                // No setting that an older Bloom understands contains "CL", so any that does needs
                // this version.
                XPath = "//div[contains(@data-default-languages, 'CL')]",
            },
            new Feature()
            {
                FeatureId = "multipleChoiceGame",
                FeaturePhrase = "Multiple choice games",
                // An older Bloom does not know this game: it would show the page without the game
                // tabs and give no way to play it.
                BloomDesktopMinVersion = "6.6",
                // This must be the first Bloom Player that plays a multiple-choice page. The
                // installed one, 2.23.0-alpha.7, does not, so the earliest that can is 2.23. If
                // 2.23 is released without it, raise this to the release that has it.
                BloomPlayerMinVersion = "2.23",
                XPath = "//div[@data-activity='multiple-choice']",
                IsGames2027 = true,
            },
            new Feature()
            {
                FeatureId = "gamePageSettings",
                FeaturePhrase =
                    "Game page settings (tries, Try Again, Show Answer, Next, Play again)",
                // An older Bloom would drop the settings when it saves the page.
                BloomDesktopMinVersion = "6.6",
                // An older Bloom Player plays such a page as a game page without the settings, which
                // still works, so the book stays readable everywhere (design section 9.2).
                BloomPlayerMinVersion = "1.0",
                XPath = "//div[@data-game-settings]",
                IsGames2027 = true,
            },
            new Feature()
            {
                FeatureId = "gameScript",
                FeaturePhrase = "Games played by a script",
                // An older Bloom would drop the script's name when it saves the page, and would play
                // the page as an ordinary drag game.
                BloomDesktopMinVersion = "6.6",
                // Bloom Player runs scripts from 2.23. An older one also plays the page as an ordinary
                // drag game and may judge it wrongly, but the book stays readable there (design
                // section 9.2), so it is asked for no version.
                BloomPlayerMinVersion = "1.0",
                XPath =
                    "//div[@data-game-script or (@data-game and not(@data-activity)) or (@data-book='games' and contains(text(), '\"script\"'))]",
                IsGames2027 = true,
            },
        }
            // The marks on drag targets and pieces (kGameMarks). An older Bloom would play such a
            // page as if it had none of them, which may make it unanswerable (a target that must
            // hold six pieces holds one). An older Bloom Player plays it the same way, but the book
            // stays readable there (design section 9.2), so it is asked for no version.
            .Concat(kGameMarks.Select(mark => GameMarkFeature(mark.Attribute, mark.Phrase)))
            .ToArray();

        /// <summary>
        /// The marks that bloom-player reads on the targets, pieces and drawers of a game page.
        /// Each has a Feature entry, so that an older Bloom does not play a page with one as if it
        /// had none.
        /// </summary>
        public static readonly string[] GameMarkAttributes = kGameMarks
            .Select(mark => mark.Attribute)
            .ToArray();

        private static Feature GameMarkFeature(string attribute, string phrase)
        {
            return new Feature()
            {
                FeatureId = attribute.Substring("data-".Length),
                FeaturePhrase = phrase,
                BloomDesktopMinVersion = "6.6",
                BloomPlayerMinVersion = "1.0",
                XPath = $"//*[@{attribute}]",
                IsGames2027 = true,
            };
        }

        /// <summary>
        /// True if the book has a game that only the bloom-player with the 2027 game code plays as
        /// intended: a multiple-choice page, a page with game settings or a game script, or a page
        /// with one of the GameMarkAttributes.
        /// </summary>
        public static bool HasGames2027Feature(HtmlDom dom)
        {
            return _features.Any(f => f.IsGames2027 && dom.SelectSingleNode(f.XPath) != null);
        }

        // We should keep somewhat aware of how long this takes to run.
        // It's part of every page save, even the 'current page only' ones.
        // Currently (Dec 2019, with two features), it's usually too fast to measure (reported as 0ms) in a 20-page book,
        // but around 50ms in a 200-page one (the picture dictionary from BL-7253).
        // That's on a fast machine, where a full save of the picture dictionary takes
        // about 2.5s, and a page-only save about half a second, so it's running 10% of
        // our page-change time.
        // An easy optimization would be to calculate this string on the current page DOM
        // when we start and stop editing it. Both should take less than a millisecond.
        // If it doesn't change, I _think_ it's safe to conclude that edits to this page
        // would not affect the result for the whole book. However, calculating for the whole
        // book and comparing with what's currently stored is simpler and safer if we
        // can live with a modest performance cost for very large books.
        public static string GetRequiredVersionsString(HtmlDom dom)
        {
            var watch = new Stopwatch();
            watch.Start();
            var result = "";
            var requiredVersions = GetRequiredVersions(dom).ToArray();
            if (requiredVersions != null && requiredVersions.Length >= 1)
            {
                result = JsonConvert.SerializeObject(requiredVersions);
            }
            watch.Stop();
            Debug.WriteLine("GetRequiredVersionsString took " + watch.ElapsedMilliseconds + "ms");
            return result;
        }

        /// <summary>
        /// Determines which features will have serious breaking effects if not opened in the proper version of any
        /// relevant Bloom products.
        /// </summary>
        /// <remarks>
        /// This should include not only BloomDesktop considerations, but needs to insert enough information
        /// for things like BloomReader to be able to figure it out too.
        /// </remarks>
        public static IOrderedEnumerable<VersionRequirement> GetRequiredVersions(HtmlDom dom)
        {
            var reqList = new List<VersionRequirement>();

            foreach (var feature in _features)
            {
                if (dom.SelectSingleNode(feature.XPath) != null)
                {
                    reqList.Add(
                        new VersionRequirement()
                        {
                            FeatureId = feature.FeatureId,
                            FeaturePhrase = feature.FeaturePhrase,
                            BloomDesktopMinVersion = feature.BloomDesktopMinVersion,
                            BloomPlayerMinVersion = feature.BloomPlayerMinVersion,
                        }
                    );
                }
            }

            return reqList.OrderByDescending(x => x.BloomDesktopMinVersion);
        }

        // need to know this in BookCollection too.
        public const string BackupFilename = "bookhtml.bak";

        // We try to keep all filenames in the book folder less than this.
        // The basic idea is to avoid running into the 260 character max path length.
        // We don't know exactly what directory we might want to unzip a book into
        // (and even if this computer has been configured to allow longer paths, some other
        // computer using the book might not be) so it makes sense to keep them fairly short.
        public const int kMaxFilenameLength = 50;

        private string GetBackupFilePath()
        {
            try
            {
                return Path.Combine(FolderPath, BackupFilename);
            }
            catch (Exception ex)
            {
                // Following up BL-5636, which involves a "Path is not of a legal form" here, we'd like to see
                // the exact path that has the problem.
                throw new ArgumentException("Failed to get backup file path for " + FolderPath, ex);
            }
        }

        /// <summary>
        /// Determine whether the folder contains static content that might be read-only.
        /// For example, template books are read-only on Linux and Windows --allUsers.
        /// </summary>
        /// <remarks>
        /// See https://issues.bloomlibrary.org/youtrack/issue/BL-5061.
        /// </remarks>
        public static bool IsStaticContent(string folderPath)
        {
            // Checking just /browser/ or just /templates/ might accidently trigger on
            // a book named "browser" or "templates".
            // Convert \ to / for Window's sake.  It shouldn't exist in a Linux folder path.
            return folderPath.Replace('\\', '/').Contains("/browser/templates/");
        }

        #region Image Files

        private readonly List<string> _brandingImageNames = new List<string>();

        /// <summary>
        /// Compare the images we find in the top level of the book folder to those referenced
        /// in the dom, and remove any unreferenced ones.
        /// </summary>
        public void CleanupUnusedImageFiles(bool keepFilesForEditing = true)
        {
            if (IsStaticContent(FolderPath))
                return;
            //Collect up all the image files in our book's directory
            var imageFiles = new List<string>();
            var imageExtentions = new HashSet<string>(new[] { ".jpg", ".png", ".svg", ".gif" });
            var ignoredFilenameStarts = new HashSet<string>(
                new[]
                {
                    "thumbnail",
                    "license",
                    "video-placeholder",
                    "coverImage200",
                    "widget-placeholder",
                }
            );
            foreach (
                var path in RobustIO
                    .EnumerateFilesInDirectory(FolderPath)
                    .Where(s => imageExtentions.Contains(Path.GetExtension(s).ToLowerInvariant()))
            )
            {
                var filename = Path.GetFileName(path);
                if (
                    ignoredFilenameStarts.Any(s =>
                        filename.StartsWith(s, StringComparison.InvariantCultureIgnoreCase)
                    )
                )
                    continue;
                imageFiles.Add(Path.GetFileName(GetNormalizedPathForOS(path)));
            }
            //Remove from that list each image actually in use
            var element = Dom.RawDom.DocumentElement;
            var pathsToNotDelete = GetImagePathsRelativeToBook(element);
            pathsToNotDelete.Add("epub-thumbnail.png"); // this may have been carefully crafted...
            pathsToNotDelete.Add("custom-thumbnail-256.png"); // this may have been carefully crafted as well...

            if (keepFilesForEditing)
            {
                //also, remove from the doomed list anything referenced in the datadiv that looks like an image
                //This saves us from deleting, for example, cover page images if this is called before the front-matter
                //has been applied to the document.
                // A bloomDataDiv image entry holds a plain file name, NOT a URL-encoded one --
                // see the encoding conventions note on UrlPathString. We protect the decoded form
                // as well, because a few old books really do have an encoded value here (BL-3901).
                // Protecting both is safe precisely because this is a list of files NOT to delete:
                // a surplus entry at worst leaves an unused file in the folder, whereas a missing
                // one deletes a file the book is using.
                foreach (
                    SafeXmlElement dataDivImage in Dom.RawDom.SafeSelectNodes(
                        "//div[@id='bloomDataDiv']//div[contains(text(),'.png') or contains(text(),'.jpg') or contains(text(),'.svg')]"
                    )
                )
                {
                    var plainName = dataDivImage.InnerText.Trim().Split('?')[0];
                    pathsToNotDelete.Add(plainName);
                    var decodedName = UrlPathString
                        .CreateFromUrlEncodedString(plainName)
                        .PathOnly.NotEncoded;
                    if (decodedName != plainName)
                        pathsToNotDelete.Add(decodedName);
                }
                pathsToNotDelete.AddRange(_brandingImageNames);
            }

            foreach (var path in pathsToNotDelete)
            {
                imageFiles.Remove(GetNormalizedPathForOS(path)); //Remove just returns false if it's not in there, which is fine
            }

            //Delete any files still in the list
            foreach (var fileName in imageFiles)
            {
                var path = Path.Combine(FolderPath, fileName);
                try
                {
                    Debug.WriteLine("Removed unused image: " + path);
                    Logger.WriteEvent("Removed unused image: " + path);
                    RobustFile.Delete(path);
                }
                catch (Exception)
                {
                    Debug.WriteLine("Could not remove unused image: " + path);
                    Logger.WriteEvent("Could not remove unused image: " + path);
                    //It's not worth bothering the user about, we'll get it someday.
                    //We're not even doing a Debug.Fail because that makes it harder to unit test this condition.
                }
            }
        }

        /// <summary>
        /// Return the paths, relative to the book folder, of all the images referred to in the element.
        /// </summary>
        /// <param name="element"></param>
        /// <returns></returns>
        internal static List<string> GetImagePathsRelativeToBook(SafeXmlElement element)
        {
            return (
                from SafeXmlElement img in HtmlDom.SelectChildImgAndBackgroundImageElements(element)
                select HtmlDom.GetImageElementUrl(img).PathOnly.NotEncoded
            )
                .Distinct()
                .ToList();
        }

        #endregion Image Files

        #region Audio Files
        /// <summary>
        /// Compare the audio we find in the audio folder in the book folder to those referenced
        /// in the dom, and remove any unreferenced ones.
        /// </summary>
        /// <param name="langsToExcludeAudioFor">If non-null and isForPublish=true, specifies the languages for which narration audio will not be included.</param>
        public void CleanupUnusedAudioFiles(
            bool isForPublish,
            HashSet<string> langsToExcludeAudioFor = null
        )
        {
            if (IsStaticContent(FolderPath))
                return;

            //Collect up all the audio files in our book's audio directory
            var audioFolderPath = AudioProcessor.GetAudioFolderPath(FolderPath);
            HashSet<string> audioFilesToDeleteIfNotUsed; // Should be a HashSet or something we can delete a specific item from repeatedly

            if (Directory.Exists(audioFolderPath))
            {
                if (isForPublish)
                {
                    // Find files that end with _timings.tsv and delete them from the publish folder (which is supposed to be different than the source folder)
                    var timingFilePaths = Directory.EnumerateFiles(
                        audioFolderPath,
                        "*_timings.tsv"
                    );
                    foreach (var timingFilePath in timingFilePaths)
                    {
                        RobustFile.Delete(timingFilePath);
                    }
                }

                // Review: do we only want to delete files in this directory if they have certain file extensions?
                audioFilesToDeleteIfNotUsed = new HashSet<string>(
                    Directory
                        .EnumerateFiles(audioFolderPath)
                        .Where(AudioProcessor.HasAudioFileExtension)
                        .Select(path => Path.GetFileName(GetNormalizedPathForOS(path)))
                );
            }
            else
            {
                audioFilesToDeleteIfNotUsed = new HashSet<string>();
            }

            //Look up which files could actually be used by the book
            var usedAudioFileNames = new HashSet<string>();

            var backgroundMusicFileNames = GetBackgroundMusicFileNamesReferencedInBook();
            usedAudioFileNames.AddRange(backgroundMusicFileNames);

            var activityPages = Dom.SafeSelectNodes("//div[@data-activity]");
            foreach (SafeXmlElement dap in activityPages)
            {
                // Used verbatim as a file name: these attributes hold a plain, NOT URL-encoded,
                // name -- see the encoding conventions note on UrlPathString. Decoding here would
                // mean a sound whose name contains a space no longer matched the file on disk,
                // and this set is what stops the file below from being deleted.
                var correctSound = dap.GetAttribute("data-correct-sound");
                var wrongSound = dap.GetAttribute("data-wrong-sound");
                if (correctSound != null)
                    usedAudioFileNames.Add(correctSound);
                if (wrongSound != null)
                    usedAudioFileNames.Add(wrongSound);
            }
            // These can now occur anywhere, not just in activity pages.
            var dataSoundElts = Dom.SafeSelectNodes(".//div[@data-sound]");
            foreach (var ds in dataSoundElts)
            {
                // Plain file name, not URL-encoded; see the note above.
                usedAudioFileNames.Add(ds.GetAttribute("data-sound"));
            }

            // Don't get too trigger-happy with the delete button if you're not in publish mode
            if (!isForPublish)
            {
                langsToExcludeAudioFor = null;
            }
            // re BL-7617: If we decide we want to clean up .wav files from earlier versions of Bloom, we just need to flip
            // the first boolean parameter here and fix up one test in BookStorageTests.cs:
            //   CleanupUnusedAudioFiles_BookHadUnusedAudio_AudiosRemoved()
            // var narrationAudioFileNames = GetNarrationAudioFileNamesReferencedInBook(false, includeSplitTextBoxAudio: !isForPublish, langsToExclude: langsToExcludeAudioFor);
            var narrationAudioFileNames = GetNarrationAudioFileNamesReferencedInBook(
                true,
                includeSplitTextBoxAudio: !isForPublish,
                langsToExclude: langsToExcludeAudioFor
            );
            usedAudioFileNames.AddRange(narrationAudioFileNames);

            audioFilesToDeleteIfNotUsed.ExceptWith(
                usedAudioFileNames.Select(path => GetNormalizedPathForOS(path))
            );

            //Delete any files still in the list
            foreach (var fileName in audioFilesToDeleteIfNotUsed)
            {
                TryDeleteUnusedFile(Path.Combine(audioFolderPath, fileName), "audio");
            }
        }

        public void CleanupUnusedActivities()
        {
            var activityFolderPath = GetActivityFolderPath(FolderPath);
            if (!Directory.Exists(activityFolderPath))
                return;
            var activityFolders = Directory.GetDirectories(activityFolderPath);
            var wantedFolders = new HashSet<string>(GetActivityFolderNamesReferencedInBook());

            foreach (var folder in activityFolders)
            {
                if (wantedFolders.Contains(Path.GetFileName(folder)))
                    continue;
                SIL.IO.RobustIO.DeleteDirectoryAndContents(folder);
            }
        }

        /// <summary>
        /// Returns all possible file names for audio narration which are referenced in the DOM.
        /// This should include items from the data div.
        /// </summary>
        /// <param name="includeWav">Optionally include/exclude .wav files</param>
        public IEnumerable<string> GetNarrationAudioFileNamesReferencedInBook(bool includeWav)
        {
            return GetNarrationAudioFileNamesReferencedInBook(
                includeWav,
                includeSplitTextBoxAudio: false,
                langsToExclude: null
            );
        }

        /// <summary>
        /// Returns all possible file names for audio narration which are referenced in the DOM.
        /// This should include items from the data div.
        /// </summary>
        /// <param name="includeWav">Optionally include/exclude .wav files</param>
        /// <param name="includeSplitTextBoxAudio">True if the function should also return the filenames for text boxes which are not audio sentences but contain sub-elements which are (e.g. after a hard split of whole-text-box audio)</param>
        /// <param name="langsToExclude">If non-null, specifies the languages for which narration audio will not be included.</param>
        public IEnumerable<string> GetNarrationAudioFileNamesReferencedInBook(
            bool includeWav,
            bool includeSplitTextBoxAudio,
            HashSet<string> langsToExclude
        )
        {
            var narrationElements = HtmlDom.SelectChildNarrationAudioElements(
                Dom.RawDom.DocumentElement,
                includeSplitTextBoxAudio,
                langsToExclude
            );
            var narrationIds = narrationElements
                .Select(node => node.GetOptionalStringAttribute("id", null))
                .Where(id => id != null);

            // The dom only includes the ID, so we return all possible file names
            foreach (var narrationId in narrationIds)
            foreach (var filename in GetNarrationAudioFileNames(narrationId, includeWav))
                yield return filename;
        }

        /// <summary>
        /// Given a narration ID, yields the associated audio filenames (just the filename, not the full path) for that narration ID
        /// </summary>
        internal static IEnumerable<string> GetNarrationAudioFileNames(
            string narrationId,
            bool includeWav
        )
        {
            var extensionsToInclude = AudioProcessor.NarrationAudioExtensions.ToList();
            if (!includeWav)
                extensionsToInclude.Remove(".wav");

            foreach (var extension in extensionsToInclude)
                // Should be a simple append, but previous code had ChangeExtension, so being defensive
                yield return GetNormalizedPathForOS(Path.ChangeExtension(narrationId, extension));
        }

        public IEnumerable<string> GetActivityFolderNamesReferencedInBook()
        {
            var widgetElements = Dom.SafeSelectNodes(
                "//*[contains(@class, 'bloom-widgetContainer')]/iframe"
            );
            foreach (SafeXmlElement elt in widgetElements)
            {
                // Saved as a relative URL, which means it's supposed to be encoded.
                var encodedSrc = elt.GetAttribute("src");

                // Decode the percent-encodings.
                var src = UrlPathString.CreateFromUrlEncodedString(encodedSrc).NotEncoded;

                yield return Path.GetFileName(Path.GetDirectoryName(src));
            }
        }

        /// <summary>
        /// Returns all file names for background music which are referenced in the DOM.
        /// This should include items from the data div.
        /// </summary>
        public IEnumerable<string> GetBackgroundMusicFileNamesReferencedInBook()
        {
            return Dom.GetBackgroundMusicFileNamesReferencedInBook();
        }

        #endregion Audio Files

        #region Video Files

        /// <summary>
        /// Compare the video we find in the video folder in the book folder to those referenced
        /// in the dom, and remove any unreferenced ones.
        /// </summary>
        public void CleanupUnusedVideoFiles()
        {
            if (IsStaticContent(FolderPath))
                return;

            //Collect up all the video files in our book's video directory
            var videoFolderPath = GetVideoFolderPath(FolderPath);
            var videoFilesToDeleteIfNotUsed = new List<string>();
            var videoExtensions = new HashSet<string> { ".mp4", ".webm" }; // .mov, .avi...?

            if (Directory.Exists(videoFolderPath))
            {
                foreach (var videoExtension in videoExtensions)
                {
                    foreach (
                        var path in Directory.EnumerateFiles(videoFolderPath, "*" + videoExtension)
                    )
                    {
                        videoFilesToDeleteIfNotUsed.Add(
                            Path.GetFileName(GetNormalizedPathForOS(path))
                        );
                    }
                }
            }

            //Remove from that list each video file actually in use
            var element = Dom.RawDom.DocumentElement;
            var usedVideoPaths = GetVideoPathsRelativeToBook(element);

            foreach (var relativeFilePath in usedVideoPaths) // relativeFilePath includes "video/"
            {
                if (Path.GetExtension(relativeFilePath).Length > 0)
                {
                    if (
                        videoExtensions.Contains(
                            Path.GetExtension(relativeFilePath).ToLowerInvariant()
                        )
                    )
                    {
                        videoFilesToDeleteIfNotUsed.Remove(
                            Path.GetFileName(GetNormalizedPathForOS(relativeFilePath))
                        ); //This call just returns false if not found, which is fine.
                    }
                }

                // if there is a .orig version of the used file, keep it too (by removing it from this list).
                const string origExt = ".orig";
                var tempfileName = Path.ChangeExtension(relativeFilePath, origExt);
                videoFilesToDeleteIfNotUsed.Remove(
                    Path.GetFileName(GetNormalizedPathForOS(tempfileName))
                );
            }
            //Delete any files still in the list
            foreach (var fileName in videoFilesToDeleteIfNotUsed)
            {
                TryDeleteUnusedFile(Path.Combine(videoFolderPath, fileName), "video");
            }
        }

        /// <summary>
        /// Delete a file the book no longer uses. If Windows refuses (antivirus folder protection
        /// often does), log it and go on: it's not worth bothering the user about, and a later
        /// cleanup will try again. kind names the sort of file for the log.
        /// </summary>
        private static void TryDeleteUnusedFile(string path, string kind)
        {
            try
            {
                RobustFile.Delete(path);
                Debug.WriteLine($"Removed unused {kind} file: {path}");
                Logger.WriteEvent($"Removed unused {kind} file: {path}");
            }
            catch (Exception ex) when (FileAccessDiagnostics.IsRefusal(ex))
            {
                // We're not even doing a Debug.Fail because that makes it harder to unit test this condition.
                Debug.WriteLine($"Could not remove unused {kind} file: {path}");
                Logger.WriteEvent($"Could not remove unused {kind} file: {path}: {ex.Message}");
            }
        }

        internal static string GetVideoFolderName => "video/";

        internal static string GetVideoFolderPath(string bookFolderPath)
        {
            return Path.Combine(bookFolderPath, GetVideoFolderName);
        }

        internal static string GetVideoDirectoryAndEnsureExistence(string bookFolder)
        {
            var videoFolder = GetVideoFolderPath(bookFolder);
            if (!Directory.Exists(videoFolder))
            {
                try
                {
                    Directory.CreateDirectory(videoFolder);
                }
                catch (IOException error)
                {
                    ErrorReport.NotifyUserOfProblem(error, error.Message);
                }
            }

            return videoFolder;
        }

        internal static List<string> GetVideoPathsRelativeToBook(SafeXmlElement element)
        {
            return (
                from SafeXmlElement videoContainerElements in HtmlDom.SelectChildVideoElements(
                    element
                )
                select HtmlDom.GetVideoElementUrl(videoContainerElements).PathOnly.NotEncoded
            )
                .Where(path => !String.IsNullOrEmpty(path))
                .Distinct()
                .ToList();
        }

        #endregion Video Files

        public static string GetNormalizedPathForOS(string path)
        {
            return Environment.OSVersion.Platform == PlatformID.Win32NT
                ? path.ToLowerInvariant()
                : path;
        }

        private void AssertIsAlreadyInitialized()
        {
            if (Dom == null)
                throw new ApplicationException(
                    "BookStorage was at a place that should have been initialized earlier, but wasn't."
                );
        }

        public string SaveHtml(HtmlDom dom)
        {
            AssertIsAlreadyInitialized();
            string tempPath = GetNameForATempFileInStorageFolder();
            PrepareDomForStoredFile(dom);
            //CopyXMatterStylesheetsIntoFolder
            return XmlHtmlConverter.SaveDOMAsHtml5(dom.RawDom, tempPath);
        }

        /// <summary>
        /// The HTML that SaveHtml would write for the book as it is in memory now, made from a
        /// copy so that Dom is left as it is. It differs from what Save() would write only in the
        /// meta elements that Save() itself stamps on the book as it writes (MetasStampedBySave).
        /// </summary>
        public string GetHtmlAsSaveWouldWriteIt()
        {
            AssertIsAlreadyInitialized();
            var copy = Dom.Clone();
            PrepareDomForStoredFile(copy);
            return XmlHtmlConverter.ConvertDomToHtml5(copy.RawDom);
        }

        // What SaveHtml does to a DOM before writing it: the stylesheet links a stored book has, and
        // no dependency on this computer or where the book's files are on it.
        private void PrepareDomForStoredFile(HtmlDom dom)
        {
            MakeCssLinksAppropriateForStoredFile(dom);
            SetBaseForRelativePaths(dom, String.Empty);
        }

        /// <summary>
        /// Get a temporary file pathname in the current book's folder.  This is needed to ensure proper permissions are granted
        /// to the resulting file later after FileUtils.ReplaceFileWithUserInteractionIfNeeded is called.  That method may call
        /// RobustFile.Replace which replaces both the file content and the file metadata (permissions).  The result of that if we use
        /// the user's temp directory is described in http://issues.bloomlibrary.org/youtrack/issue/BL-3954.
        /// </summary>
        private string GetNameForATempFileInStorageFolder()
        {
            using (var temp = TempFile.InFolderOf(PathToExistingHtml))
            {
                return temp.Path;
            }
        }

        /// <summary>
        /// creates a relocatable copy of our main HtmlDom
        /// </summary>
        /// <returns></returns>
        public HtmlDom GetRelocatableCopyOfDom(bool withUpdatedStylesheets = true)
        {
            HtmlDom relocatableDom = Dom.Clone();

            SetBaseForRelativePaths(relocatableDom, FolderPath);
            if (withUpdatedStylesheets)
                EnsureHasLinksToStylesheets(relocatableDom);
            else
                relocatableDom.PreserveExistingStylesheets = true;

            return relocatableDom;
        }

        /// <summary>
        /// this one works on the dom passed to it
        /// </summary>
        /// <param name="dom"></param>
        /// <returns></returns>
        public HtmlDom MakeDomRelocatable(HtmlDom dom)
        {
            var relocatableDom = dom.Clone();

            SetBaseForRelativePaths(relocatableDom, FolderPath);
            EnsureHasLinksToStylesheets(relocatableDom);

            return relocatableDom;
        }

        private static string GetActualPathToSave(
            string idealFolderName,
            string currentFolderName,
            string idealFolderPath,
            string instanceId = null
        )
        {
            // As of 16 Dec 2019 we changed our definition of "sanitized" to include some more characters that can
            // cause problems in an HTML/XML-based app that passes information around in JSON and URLs.
            // We would like to make sure that if the further sanitization of the name changes what already exists,
            // we go ahead and do the rename.
            // The various cases of sanitized names and folders and existing book names (e.g. Foo1) are tricky
            // to tease apart. We can't just let it go, though, since the new higher level of sanitization is
            // necessary to keep bloom-player from throwing an error. However, idealFolderName is
            // sanitized by the new system, so it can't be equal to currentFolderName if the latter has a problem.

            // 1. If the name we are already using is the name we want, keep using it
            if (currentFolderName.ToLowerInvariant() == idealFolderName.ToLowerInvariant())
                return idealFolderPath; // might be a change of case, we will just change it.
            // 2. If our most preferred sanitized filename works (doesn't exist), go ahead and change to it.
            if (!Directory.Exists(idealFolderPath))
                return idealFolderPath;
            // 3. If our current folder name is one of the possible work-arounds (because idealFolderName
            // is in use by some other book), then stick with the name we have.
            // (A very unlikely exception to this is if there is something invalid in the current name.)
            // There is a pathological case we're not handling here, I think. Suppose we have two books,
            // "A nice story" and "A nice story about Bob". If the second one is renamed to "A nice story",
            // we can't use that as a file name because the first book exists, but it will pass this check,
            // so "A nice story about Bob" will be kept when we might prefer "A nice story 2". But this
            // won't cause dreadful problems and is pretty unlikely.
            //
            // We also keep the current name when it is exactly the "<base> - <hash>" work-around that
            // GetUniqueBookFolderName produced for this same title. For a long title the folder base is
            // truncated shorter than idealFolderName, so the plain StartsWith check below is false; without
            // the IsUniqueVariantOfIdealFolderName check such a book would be given a brand new unique
            // folder on every save. Because that new name normally collides with the book's own current
            // folder, GetUniqueBookFolderName falls back to a fresh random GUID, so the folder churned to a
            // different name each save. That orphaned folders and, worse, invalidated the page-iframe URLs
            // the editor was using, producing spurious "Page expired" errors when changing page
            // size/orientation (which saves the book). See BL-16596. (The check demands the exact canonical
            // base for the current title, so a genuine title change still renames the folder.)
            if (
                (
                    currentFolderName.StartsWith(idealFolderName, StringComparison.Ordinal)
                    || IsUniqueVariantOfIdealFolderName(currentFolderName, idealFolderName)
                )
                && currentFolderName == SanitizeNameForFileSystem(currentFolderName)
            )
                return Path.Combine(Path.GetDirectoryName(idealFolderPath), currentFolderName);
            // 4. ideal name is in use, and currentFolderName is not a variant of it,
            // so find a new variant that is not in use. Override the default separator since
            // this not typically a copy.
            return GetAvailableDirectoryPath(idealFolderPath, instanceId, " - ");
        }

        /// <summary>
        /// True if <paramref name="currentFolderName"/> is exactly the unique folder name that
        /// GetUniqueBookFolderName (or Duplicate) would produce for a book whose ideal (sanitized)
        /// title is <paramref name="idealFolderName"/>: the ideal name — truncated (with trailing
        /// whitespace/periods trimmed) only if it is too long to fit alongside the suffix — followed
        /// by a " - ", " - Copy-", or "-" separator and up to 8 hex digits of an id (e.g.
        /// "My Long Title - a1b2c3d4"). We keep such a folder as-is on save rather than generating yet
        /// another unique name each time (which orphaned folders and broke the editor's page URLs; see
        /// the caller and BL-16596). We require the *exact* canonical base for the current title, not
        /// merely a shared prefix, so that a routine same-title save keeps the folder (no churn) while
        /// a real title change still renames the folder to match the new title.
        /// </summary>
        internal static bool IsUniqueVariantOfIdealFolderName(
            string currentFolderName,
            string idealFolderName
        )
        {
            // Longest separator first so " - Copy-" wins over " - " and "-".
            var match = Regex.Match(
                currentFolderName,
                @"^(?<base>.+?)(?<sep> - Copy-| - |-)[0-9a-f]{1,8}$",
                RegexOptions.Compiled
            );
            if (!match.Success)
                return false;
            // Exactly the base that GetUniqueBookFolderName would use for this ideal title and
            // this separator, since both use GetBaseForUniqueFolderName.
            var expectedBase = GetBaseForUniqueFolderName(
                idealFolderName,
                match.Groups["sep"].Value
            );
            return string.Equals(
                match.Groups["base"].Value,
                expectedBase,
                StringComparison.Ordinal
            );
        }

        /// <summary>
        /// The base-name part of a unique folder name "&lt;base&gt;&lt;separator&gt;&lt;8 hex id digits&gt;":
        /// the given name, truncated (with trailing whitespace/periods trimmed) only when it is too
        /// long to fit alongside the suffix within kMaxFilenameLength. Shared by
        /// GetUniqueBookFolderName (generating such a name) and IsUniqueVariantOfIdealFolderName
        /// (recognizing one) so the two can never drift apart.
        /// </summary>
        internal static string GetBaseForUniqueFolderName(string baseName, string separator)
        {
            // We need room for: separator (variable length) + 8 characters from instanceId
            var suffixLength = separator.Length + 8; // 8 hex chars from GUID
            var maxBaseNameLength = kMaxFilenameLength - suffixLength;
            if (baseName.Length > maxBaseNameLength)
            {
                baseName = MiscUtils.TruncateSafely(baseName, maxBaseNameLength);
                baseName = Regex.Replace(baseName, "[\\s.]+$", "", RegexOptions.Compiled);
            }
            return baseName;
        }

        public void SetBookName(string name)
        {
            if (!Directory.Exists(FolderPath)) //bl-290 (user had 4 month-old version, so the bug may well be long gone)
            {
                var msg = LocalizationManager.GetString(
                    "BookStorage.FolderMoved",
                    "It appears that some part of the folder path to this book has been moved or renamed. As a result, Bloom cannot save your changes to this page, and will need to exit now. If you haven't been renaming or moving things, please report the problem to us."
                );
                ErrorReport.NotifyUserOfProblem(
                    new ApplicationException(
                        $"In SetBookName('{name}'), BookStorage thinks the existing folder is '{FolderPath}', but that does not exist. (ref bl-290)"
                    ),
                    msg
                );
                // Application. Exit() is not drastic enough to terminate all the call paths here and all the code
                // that tries to make sure we save on exit. Get lots of flashing windows during shutdown.
                Environment.Exit(-1);
            }

            name = SanitizeNameForFileSystem(name);

            var currentFilePath = PathToExistingHtml;
            var currentFolderName = Path.GetFileNameWithoutExtension(currentFilePath);
            var idealFolderPath = Path.Combine(Directory.GetParent(FolderPath).FullName, name);
            var actualSavePath = GetActualPathToSave(
                name,
                currentFolderName,
                idealFolderPath,
                _metaData?.Id
            );
            if (actualSavePath == Path.GetDirectoryName(currentFilePath))
                return; // for this path they must be exactly the same, even by case.

            // Next, rename the file
            Guard.Against(
                FolderPath.StartsWith(
                    BloomFileLocator.FactoryTemplateBookDirectory,
                    StringComparison.Ordinal
                ),
                "Cannot rename template books!"
            );

            var newFilePath = Path.Combine(FolderPath, Path.GetFileName(actualSavePath) + ".htm");
            Logger.WriteEvent("Renaming html from '{0}' to '{1}'", currentFilePath, newFilePath);

            MoveFilePossiblyOnlyChangingCaseAllowReplace(currentFilePath, newFilePath);

            var fromToPair = new KeyValuePair<string, string>(FolderPath, actualSavePath);
            try
            {
                Logger.WriteEvent(
                    "Renaming folder from '{0}' to '{1}'",
                    FolderPath,
                    actualSavePath
                );

                MoveDirectoryPossiblyOnlyChangingCase(FolderPath, actualSavePath);

                _fileLocator.RemovePath(FolderPath);
                _fileLocator.AddPath(actualSavePath);

                FolderPath = actualSavePath;
            }
            catch (Exception e)
            {
                // The rename to the ideal (title-based) folder failed, most often because a
                // different folder with that name already exists — e.g. another book with the same
                // instanceId, which GetActualPathToSave deliberately reuses. This is recoverable: we
                // simply keep the current folder (FolderPath is left unchanged below) and the book is
                // already saved. We deliberately do NOT Debug.Fail here: that turned this handled,
                // non-fatal condition into a hard crash in debug builds (e.g. external/process-book,
                // which renames to the title on save and can hit an existing same-id/same-title
                // folder). Just log it; release builds already behaved this way.
                Logger.WriteEvent(
                    $"Failed to rename book folder from '{FolderPath}' to '{actualSavePath}'; "
                        + $"keeping the current folder. ({e.Message})"
                );
            }

            OnFolderPathChanged();

            RaiseBookRenamedEvent(fromToPair);
        }

        // Move a file, possibly only changing the case of the name.
        // Only handles case changes in the actual file name; changes elsewhere
        // in the path are ignored. May not handle changing volume.
        public static void MoveFilePossiblyOnlyChangingCaseAllowReplace(
            string oldPath,
            string newPath
        )
        {
            if (oldPath == newPath)
                return;
            if (oldPath.ToLowerInvariant() == newPath.ToLowerInvariant())
            {
                var tempName = Guid.NewGuid().ToString();
                var tempPath = Path.Combine(Path.GetDirectoryName(oldPath), tempName);
                // This is a case-only change. We can't just rename the file, because that throws.
                // So we move the file to a temporary name, and then rename again to what we want.
                RobustFile.Move(oldPath, tempPath);
                RobustFile.Move(tempPath, newPath);
            }
            else
            {
                // Allow overwrite in case the folder already contains two HTML files,
                // one with the name we were going to change to.
                // Just allow the extra to get overwritten.
                // (This is a weird state of affairs that should never occur but did once (BL-10200).
                // Extra HTML files in the book folder are an anomaly. We could recycle it, report it,
                // etc...but this has only happened once. I don't think it's worth it. Just prevent a crash.)
                RobustFile.Move(oldPath, newPath, true);
            }
        }

        // Move a directory, which may involve only changing the case of the name.
        // Case differences other than the leaf directory are ignored.
        // Won't handle moving between volumes.
        public static void MoveDirectoryPossiblyOnlyChangingCase(string oldPath, string newPath)
        {
            if (oldPath == newPath)
                return;
            if (oldPath.ToLowerInvariant() == newPath.ToLowerInvariant())
            {
                var tempName = Guid.NewGuid().ToString();
                var tempPath = Path.Combine(Path.GetDirectoryName(oldPath), tempName);
                // This is a case-only change. We can't just rename the directory, because that throws.
                // So we move the directory to the new name, and then move again to the one we want.
                RobustIO.MoveDirectory(oldPath, tempPath);
                RobustIO.MoveDirectory(tempPath, newPath);
            }
            else
            {
                RobustIO.MoveDirectory(oldPath, newPath);
            }
        }

        /// <summary>
        /// This does the minimum notifications when a book's name is being restored to an earlier one.
        /// The caller is responsible to ensure that the name is Sanitized and the folder and HTML file
        /// are restored; this just updates the BookStorage's notion of where it is, and sends the
        /// notifications for which bookstorage is responsible about the change.
        /// </summary>
        /// <param name="restoredName"></param>
        public void RestoreBookName(string restoredName)
        {
            string restoredPath = Path.Combine(Path.GetDirectoryName(FolderPath), restoredName);
            var fromToPair = new KeyValuePair<string, string>(FolderPath, restoredPath);
            FolderPath = restoredPath;
            OnFolderPathChanged();
            RaiseBookRenamedEvent(fromToPair);
        }

        private void RaiseBookRenamedEvent(KeyValuePair<string, string> fromToPair)
        {
            // It's possible for books to get renamed in temp folders, for example,
            // a book which in the collection has a duplicate suffix in its folder path
            // may get that removed when a temp copy for publishing is brought up to date.
            // We only want to raise the event when a book actually in the collection
            // is updated. (In particular we don't want to rename the real book for
            // remote users of a TeamCollection when we were just renaming the copy
            // we were publishing.)
            if (FolderPath.StartsWith(_collectionSettings.FolderPath, StringComparison.Ordinal))
            {
                _bookRenamedEvent.Raise(fromToPair);
                BookTitleChanged?.Invoke(this, EventArgs.Empty);
            }
        }

        protected virtual void OnFolderPathChanged()
        {
            FolderPathChanged?.Invoke(this, EventArgs.Empty);
        }

        public string GetValidateErrors()
        {
            if (!String.IsNullOrEmpty(ErrorMessagesHtml))
                return "";
            if (!Directory.Exists(FolderPath))
            {
                return "The directory (" + FolderPath + ") could not be found.";
            }
            if (!RobustFile.Exists(PathToExistingHtml))
            {
                return "Could not find an html file to use.";
            }

            return ValidateBook(Dom, PathToExistingHtml);
        }

        /// <summary>
        ///
        /// </summary>
        /// <remarks>The image-replacement feature is perhaps a one-off for a project where an advisor replaced the folders
        /// with a version that lacked most of the images (perhaps because dropbox copies small files first and didn't complete the sync)</remarks>
        /// <param name="progress"></param>
        /// <param name="pathToFolderOfReplacementImages">We'll find any matches in the entire folder, regardless of sub-folder name</param>
        public void CheckBook(IProgress progress, string pathToFolderOfReplacementImages = null)
        {
            var error = GetValidateErrors();
            if (!String.IsNullOrEmpty(error))
                progress.WriteError(error);

            //check for missing images

            foreach (
                SafeXmlElement imgNode in HtmlDom.SelectChildImgAndBackgroundImageElements(Dom.Body)
            )
            {
                var imageFileName = HtmlDom.GetImageElementUrl(imgNode).PathOnly.NotEncoded;
                if (String.IsNullOrEmpty(imageFileName))
                {
                    var classNames = imgNode.GetAttribute("class");
                    if (classNames == null || !classNames.Contains("licenseImage")) //bit of hack... it's ok for licenseImages to be blank
                    {
                        progress.WriteWarning("image src is missing");
                        //review: this, we could fix with a new placeholder... maybe in the javascript edit stuff?
                    }
                    continue;
                }
                // Placeholder images are now CSS-based rather than actual files
                if (ImageUtils.IsPlaceholderImageFilename(imageFileName))
                    continue;
                // Certain .svg files (cogGrey.svg, FontSizeLetter.svg) aren't really part of the book and are stored elsewhere.
                // Also, at present the user can't insert them into a book. Don't report them.
                // TODO: if we ever allow the user to add .svg files, we'll need to change this
                if (
                    Path.HasExtension(imageFileName)
                    && Path.GetExtension(imageFileName).ToLowerInvariant() == ".svg"
                )
                    continue;

                // Branding images are handled in a special way in BrandingApi.cs.
                // Without this, we get "Warning: Image /bloom/api/branding/image is missing from the folder xxx" (see BL-3975)
                if (
                    imageFileName.EndsWith(
                        Bloom.Api.BrandingSettings.kBrandingImageUrlPart,
                        StringComparison.Ordinal
                    )
                )
                    continue;

                //trim off the end of "license.png?123243"
                var startOfDontCacheHack = imageFileName.IndexOf('?');
                if (startOfDontCacheHack > -1)
                    imageFileName = imageFileName.Substring(0, startOfDontCacheHack);

                // Some old books have srcs that were encoded more than once, so the name may still
                // hold escapes even after GetImageElementUrl decoded it. Keep undoing them, but
                // only for as long as that is actually helping us find the file: a real file name
                // may legitimately contain a '%' ("photo%41.jpg"), and decoding that would turn a
                // file that is present into one we falsely report as missing. (BL-16669)
                while (!RobustFile.Exists(Path.Combine(FolderPath, imageFileName)))
                {
                    var moreDecoded = Uri.UnescapeDataString(imageFileName);
                    if (moreDecoded == imageFileName)
                        break;
                    imageFileName = moreDecoded;
                }

                if (!RobustFile.Exists(Path.Combine(FolderPath, imageFileName)))
                {
                    if (!String.IsNullOrEmpty(pathToFolderOfReplacementImages))
                    {
                        if (
                            !AttemptToReplaceMissingImage(
                                imageFileName,
                                pathToFolderOfReplacementImages,
                                progress
                            )
                        )
                        {
                            progress.WriteWarning(
                                $"Could not find replacement for image {imageFileName} in {FolderPath}"
                            );
                        }
                    }
                    else
                    {
                        progress.WriteWarning(
                            $"Image {imageFileName} is missing from the folder {FolderPath}"
                        );
                    }
                }
            }
        }

        private bool AttemptToReplaceMissingImage(
            string missingFile,
            string pathToFolderOfReplacementImages,
            IProgress progress
        )
        {
            try
            {
                foreach (
                    var imageFilePath in Directory.GetFiles(
                        pathToFolderOfReplacementImages,
                        missingFile
                    )
                )
                {
                    RobustFile.Copy(imageFilePath, Path.Combine(FolderPath, missingFile));
                    progress.WriteMessage(
                        $"Replaced image {missingFile} from a copy in {pathToFolderOfReplacementImages}"
                    );
                    return true;
                }
                foreach (var dir in Directory.GetDirectories(pathToFolderOfReplacementImages))
                {
                    //				    doesn't really matter
                    //					if (dir == _folderPath)
                    //				    {
                    //						progress.WriteMessage("Skipping the directory of this book");
                    //				    }
                    if (AttemptToReplaceMissingImage(missingFile, dir, progress))
                        return true;
                }
                return false;
            }
            catch (Exception error)
            {
                progress.WriteException(error);
                return false;
            }
        }

        public void UpdateBookFileAndFolderName(CollectionSettings collectionSettings)
        {
            var title = Dom.Title;
            if (title != null)
            {
                SetBookName(title);
            }
        }

        #region Static Helper Methods

        public static string GetHtmCandidate(string folderPath)
        {
            return Path.Combine(folderPath, Path.GetFileName(folderPath) + ".htm");
        }

        /// <summary>
        /// The book's HTML file in <paramref name="folderPath"/>, or an empty string if there is
        /// none. A missing folder tells the user Bloom can't save the book, and throws.
        /// </summary>
        public static string FindBookHtmlInFolder(string folderPath)
        {
            return FindBookHtmlInFolder(folderPath, true);
        }

        /// <summary>
        /// <see cref="FindBookHtmlInFolder(string)"/>, but code that only reads a book, which the
        /// user may rename or delete while it reads (e.g. the Apps screen's size estimates,
        /// BL-17097), passes false for <paramref name="notifyIfFolderMissing"/>: then a missing
        /// folder throws DirectoryNotFoundException, like other failed reads, rather than telling
        /// the user that Bloom can't save the book.
        /// </summary>
        public static string FindBookHtmlInFolder(string folderPath, bool notifyIfFolderMissing)
        {
            string p = GetHtmCandidate(folderPath);
            if (RobustFile.Exists(p))
                return p;
            p = Path.Combine(folderPath, Path.GetFileName(folderPath) + ".html");
            if (RobustFile.Exists(p))
                return p;

            if (!Directory.Exists(folderPath)) //bl-291 (user had 4 month-old version, so the bug may well be long gone)
            {
                if (!notifyIfFolderMissing)
                    throw new DirectoryNotFoundException($"The book folder {folderPath} is gone.");
                //in version 1.012 I got this because I had tried to delete the folder on disk that had a book
                //open in Bloom.
                ErrorReport.NotifyUserOfProblem(
                    "There's a problem; Bloom can't save this book. Did you perhaps delete or rename the folder that this book is (was) in?"
                );
                throw new ApplicationException(
                    $"In FindBookHtmlInFolder('{folderPath}'), the folder does not exist. (ref bl-291)"
                );
            }

            //ok, so maybe they changed the name of the folder and not the htm. Can we find a *single* html doc?
            // BL-3572 when the only file in the directory is "Big Book.html", it matches both filters in Windows (tho' not in Linux?)
            // so Union works better here. (And we'll change the name of the book too.)
            // BL-8893 Sometimes users can get into a state where a template directory Bloom thinks it should
            // look in is closed to Bloom by system permissions. In that case, skip that directory.
            // This is the location that threw an exception in the case of the original user's problem.
            var candidates = GetAllHtmCandidates(folderPath).ToList();
            if (candidates.Count == 0)
                return string.Empty;

            // Remove HTML files that start with a period.  These can be created by MacOS for some users
            // (although Bloom doesn't run natively on MacOS).  See BL-11415.
            // Note that periods are stripped from the beginning and end of titles when creating file/folder
            // names in SanitizeNameForFileSystem()/RemoveDangerousCharacters().
            candidates.RemoveAll(
                (path) => Path.GetFileName(path).StartsWith(".", StringComparison.Ordinal)
            );
            if (candidates.Count == 0)
                return string.Empty;

            var decoyMarkers = new[]
            {
                "configuration",
                PrefixForCorruptHtmFiles, // Used to rename corrupt htm files before restoring backup
                "_conflict", // owncloud
                "[conflict]", // Google Drive
                "conflicted copy", // Dropbox
            };
            candidates.RemoveAll(
                (name) => decoyMarkers.Any(d => name.ToLowerInvariant().Contains(d))
            );
            if (candidates.Count == 1)
                return candidates[0];

            //template
            p = Path.Combine(folderPath, "templatePages.htm");
            if (RobustFile.Exists(p))
                return p;
            p = Path.Combine(folderPath, "templatePages.html");
            if (RobustFile.Exists(p))
                return p;

            return String.Empty;
        }

        private static IEnumerable<string> GetAllHtmCandidates(string folderPath)
        {
            try
            {
                return Directory
                    .GetFiles(folderPath)
                    // Although GetFiles supports simple pattern matching, it doesn't support enforcing end-of-string matches...
                    // So let's do the filtering this way instead, to make sure we don't get any extensions that start with "htm" but aren't exact matches.
                    .Where(name =>
                        name.EndsWith(".htm", StringComparison.Ordinal)
                        || name.EndsWith(".html", StringComparison.Ordinal)
                    );
            }
            catch (UnauthorizedAccessException uaex)
            {
                Logger.WriteError("Bloom folder access problem: ", uaex);
                return new List<string>();
            }
        }

        /// <summary>
        /// This method finds any .htm or .html files in the book folder that should not be published.
        /// </summary>
        /// <param name="folderPath"></param>
        /// <remarks>Internal for testing.</remarks>
        internal static IEnumerable<string> FindDeletableHtmFiles(string folderPath)
        {
            var theRealOne = FindBookHtmlInFolder(folderPath);
            var okayFiles = new List<string>
            {
                theRealOne,
                Path.Combine(folderPath, "configuration.htm"),
            };
            var allCandidates = GetAllHtmCandidates(folderPath).ToList();
            allCandidates.RemoveAll(f => okayFiles.Contains(f));
            return allCandidates.Where(f =>
                !Path.GetFileName(f)
                    .ToLowerInvariant()
                    .StartsWith("readme-", StringComparison.Ordinal)
            );
        }

        /// <summary>
        /// PublishHelper (ePUB and BloomPUB) and BloomS3Client (Upload) call this after copying a book
        /// to a staging folder.
        /// </summary>
        internal static void EnsureSingleHtmFile(string folderPath)
        {
            var badHtmFilesToDelete = FindDeletableHtmFiles(folderPath);
            foreach (string badFilePath in badHtmFilesToDelete)
            {
                RobustFile.Delete(badFilePath);
            }
        }

        public static void SetBaseForRelativePaths(HtmlDom dom, string folderPath)
        {
            dom.BaseForRelativePaths = GetBaseForRelativePaths(folderPath);
        }

        /// <summary>
        /// Base for relative paths when editing the book (not generating PDF or anything special).
        /// </summary>
        public string NormalBaseForRelativepaths => GetBaseForRelativePaths(FolderPath);

        private static string GetBaseForRelativePaths(string folderPath)
        {
            string path = "";
            if (!String.IsNullOrEmpty(folderPath))
            {
                //this is only used by relative paths, and only img src's are left relative.
                //we are redirecting through our build-in httplistener in order to make white backgrounds transparent
                // and possibly shrink
                //big images before giving them to gecko which has trouble with really hi-res ones
                //Some clients don't want low-res images and can suppress this by setting HtmlDom.UseOriginalImages.
                var uri = folderPath + Path.DirectorySeparatorChar;
                path = uri.ToLocalhost();
            }
            return path;
        }

        public string ValidateBook(string path)
        {
            var dom = new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtmlFile(path, false)); //with throw if there are errors
            return ValidateBook(dom, path);
        }

        private string ValidateBook(HtmlDom dom, string path)
        {
            Debug.WriteLine($"ValidateBook({path})");
            var msg = GetHtmlMessageIfVersionIsIncompatibleWithThisBloom(dom, path);
            return !String.IsNullOrEmpty(msg)
                ? msg
                : dom.ValidateBook(path, !BookInfo.IsSuitableForMakingTemplates);
        }

        #endregion


        // It is remotely possible (see comment on ExpensiveInitialization) that this might be
        // called repeatedly on the same book. This could result in many open error message dialogs
        // at the same time reporting the same error.  So we keep track of what we've complained about
        // already to prevent this from happening.
        private static HashSet<string> _booksWithMultipleHtmlFiles = new HashSet<string>();

        /// <summary>
        /// An old comment says that ExpensiveInitialization is called repeatedly during idle time, but
        /// a quick test (Dec 2023) indicates this is not the case; it is called whenever we create a book
        /// object, but we generally only do that for the selected book. One exception is when the book folder
        /// does not contain a thumbnail; we create a book object in order to find the cover image.
        /// However, it should be very rare for this to be missing.
        /// Another is when we create a template book in order to display its pages in the Add Page dialog.
        /// Thus, the main reason to call this is when we are selecting a book and about to show its
        /// preview. This means it has basically the same purpose as Book.BringBookUpToDateMemory().
        /// We would like to fold its functionality into that method, so don't add new functionality
        /// here, at least without checking with JohnT, JohnH, or Andrew.
        /// Note that this routine is theoretically bound by the same constraint as Book.BringBookUpToDatePreview(),
        /// that it ought not to modify anything in the book folder, at least not if we're not allowed
        /// to save the book.  Ideally this routine should not modify anything in the book folder.
        /// For now, we're making an exception if things are so bad that we need to restore a backup.
        /// </summary>
        private void ExpensiveInitialization()
        {
            Dom = new HtmlDom();
            //the fileLocator we get doesn't know anything about this particular book.
            _fileLocator.AddPath(FolderPath);
            RobustIO.RequireThatDirectoryExists(FolderPath);
            string pathToExistingHtml;
            try
            {
                pathToExistingHtml = PathToExistingHtml;
            }
            catch (UnauthorizedAccessException error)
            {
                ShowAccessDeniedErrorHtml(error);
                return;
            }
            catch (Exception ex)
            {
                Logger.WriteError("Exception finding HTML file in " + FolderPath, ex);
                // So far, this has proved rare enough that I don't think it's worth localizing.
                var message = EncodeAndJoinStringsForHtml(
                    new[]
                    {
                        "Bloom had a problem finding the HTML file in "
                            + FolderPath
                            + ". You may need technical help in sorting this out.",
                        ex.Message,
                    }
                );

                ErrorMessagesHtml = message;
                _errorAlreadyContainsInstructions = true;
                ErrorAllowsReporting = true;
                return;
            }
            var backupPath = GetBackupFilePath();

            if (Utils.LongPathAware.GetExceedsMaxPath(pathToExistingHtml))
            {
                Utils.LongPathAware.ReportLongPath(pathToExistingHtml);
                return;
            }

            // If we have a single html file, or an html file whose name matches the folder, then we can proceed.
            // ALternatively, if we want to fully update the book and we have a backup file, then we'll use that to proceed.
            // If neither of these cases apply, then we'll need to complain to the user and hope that he or she can
            // figure out how to recover since it's beyond what a program can handle.  (probably multiple html files
            // that don't match the folder name and no backup file in the folder)
            if (!RobustFile.Exists(pathToExistingHtml) && !RobustFile.Exists(backupPath))
            {
                ErrorAllowsReporting = false;
                // Error out
                var files = new List<string>(Directory.GetFiles(FolderPath));
                var htmlCount = 0;
                foreach (var f in files)
                {
                    var ext = Path.GetExtension(f).ToLowerInvariant();
                    if (ext == ".htm" || ext == ".html")
                        ++htmlCount;
                }
                if (htmlCount > 1)
                {
                    // Note: Corresponding error messages have not be localized, so this one isn't either.
                    ErrorMessagesHtml = "More than one html file in the book's folder";
                    if (_booksWithMultipleHtmlFiles.Contains(FolderPath))
                        return; // we already complained about this book.
                    _booksWithMultipleHtmlFiles.Add(FolderPath);
                    var b = new StringBuilder();
                    var msg1 = LocalizationManager.GetString(
                        "Errors.MultipleHtmlFiles",
                        "Bloom book folders must have only one file ending in .htm.  In the book \"{0}\", these are the files ending in .htm:",
                        "{0} will get the name of the book"
                    );
                    var msg2 = LocalizationManager.GetString(
                        "Errors.RemoveExcessHtml",
                        "Please remove all but one of the files ending in .htm.  Bloom will now open this folder for you.",
                        "This follows the Errors.MultipleHtmlFiles message and a list of HTML files."
                    );
                    b.AppendLineFormat(msg1, Path.GetFileName(FolderPath));
                    foreach (var f in files)
                    {
                        var ext = Path.GetExtension(f).ToLowerInvariant();
                        if (ext == ".htm" || ext == ".html")
                            b.AppendLine("  * " + Path.GetFileName(f));
                    }
                    b.AppendLine(msg2);
                    ErrorReport.NotifyUserOfProblem(b.ToString());
                    // Open the file explorer on the book's folder to allow the user to delete (or move?) the unwanted file.
                    // The new process should use the current culture, so we don't need to worry about that.
                    // We don't wait for this to finish, so we don't use the CommandLineRunner methods.
                    ProcessExtra.SafeStartInFront(FolderPath);
                }
                else
                {
                    // This was  observed to happen at the end of downloading a very large book (BL-12034).
                    // It's also of course possible that the user has been messing with the book folder,
                    // or that we have a bug. It's rare enough that we don't feel a need to make it a super-nice
                    // message, but it should give some useful information and not crash.
                    // Generally this will not be seen, because Bloom does not create a book icon in a collection
                    // at all for a folder that does not contain at least one HTM{L} file.
                    // If it IS seen, currently it will appear as ErrorMessagesHtml, so it needs to be valid HTML,
                    // and to use <br> for newlines. If we manage to get NotifyUserOfProblem working in this
                    // situation, we probably need to switch back to newlines.
                    var b = new StringBuilder();
                    b.AppendLine("Could not find an html file in the folder to use.<br/>");
                    if (files.Count == 0)
                    {
                        b.AppendLine("***There are no files.<br>");
                    }
                    else
                    {
                        b.AppendLine("Files in this book are:");
                        foreach (var f in files)
                            b.AppendLine("<br/>" + f);
                    }
                    ErrorMessagesHtml = b.ToString();
                    // This freezes the app and does not show. I can't figure out why. We plan to come back to this in 5.6 (BL-12034)
                    //ErrorReport.NotifyUserOfProblem(ErrorMessagesHtml);

                    // It's tempting to throw here, but then the constructor fails,
                    // and we get a very confusing stack dump because usually creating
                    // a BookStorage happens deep in the depths of AutoFac (BL-12034).
                    // So I'm going for returning a BookStorage in an error state, though
                    // that has some problems too.
                    return;
                }
            }
            else
            {
                SafeXmlDocument xmlDomFromHtmlFile;
                try
                {
                    xmlDomFromHtmlFile = XmlHtmlConverter.GetXmlDomFromHtmlFile(
                        PathToExistingHtml,
                        false
                    );
                }
                catch (UnauthorizedAccessException error)
                {
                    ShowAccessDeniedErrorHtml(error);
                    return;
                }
                catch (Exception error)
                {
                    InitialLoadErrors = error.Message;
                    // If the user is actually trying to use this book and it's broken, we will try to restore a backup.
                    // The main reason not to do this otherwise is that we think we should notify the user that we
                    // are restoring a backup, and we don't want to bother him with such notifications about books
                    // he isn't looking at (or uploading) currently.
                    if (TryGetValidXmlDomFromHtmlFile(backupPath, out xmlDomFromHtmlFile))
                    {
                        RestoreBackup(pathToExistingHtml, error);
                    }
                    else
                    {
                        ErrorMessagesHtml = WebUtility.HtmlEncode(error.Message);
                        ErrorAllowsReporting = true;
                        Logger.WriteEvent("*** ERROR in " + PathToExistingHtml);
                        Logger.WriteEvent(
                            "*** ERROR: " + error.Message.Replace("{", "{{").Replace("}", "}}")
                        );
                        return;
                    }
                }

                Dom = new HtmlDom(xmlDomFromHtmlFile); //with throw if there are errors
                // Don't let spaces between <strong>, <em>, or <u> elements be removed. (BL-2484)
                Dom.RawDom.PreserveWhitespace = true;

                // An earlier comment warned that this was taking 1/3 of startup time. However, it was being done anyway
                // at some point where the Book constructor wanted to know whether the book was editable (which
                // triggers a check since books that don't validate aren't editable).
                // Hopefully this is OK since another old comment said,
                // "We did in fact change things so that storage isn't used until we've shown all the thumbnails we can
                // (then we go back and update in background)."
                InitialLoadErrors = ValidateBook(Dom, pathToExistingHtml);
                if (!string.IsNullOrEmpty(InitialLoadErrors))
                {
                    SafeXmlDocument possibleBackupDom;
                    if (TryGetValidXmlDomFromHtmlFile(backupPath, out possibleBackupDom))
                    {
                        RestoreBackup(
                            pathToExistingHtml,
                            new ApplicationException(
                                "main html file was not valid: " + InitialLoadErrors
                            )
                        );
                        xmlDomFromHtmlFile = possibleBackupDom;
                        Dom = new HtmlDom(xmlDomFromHtmlFile);
                    }
                }

                // For now, we really need to do this check, at least. This will get picked up by the Book later (feeling kludgy!)
                // I assume the following will never trigger (I also note that the dom isn't even loaded):

                if (!string.IsNullOrEmpty(ErrorMessagesHtml))
                {
                    Dom.RawDom.LoadXml(
                        "<html><body>There is a problem with the html structure of this book which will require expert help.</body></html>"
                    );
                    Logger.WriteEvent(
                        "{0}: There is a problem with the html structure of this book which will require expert help: {1}",
                        PathToExistingHtml,
                        ErrorMessagesHtml
                    );
                }
                // The following is a patch pushed out on the 25th build after 1.0 was released in order to give us
                // a bit of backwards version protection (I should have done this originally and in a less kludgy fashion
                // than I'm forced to do now).
                else
                {
                    var incompatibleVersionMessage =
                        GetHtmlMessageIfVersionIsIncompatibleWithThisBloom(Dom, PathToExistingHtml);
                    if (!string.IsNullOrWhiteSpace(incompatibleVersionMessage))
                    {
                        ErrorMessagesHtml = incompatibleVersionMessage;
                        Logger.WriteEvent("*** ERROR: " + incompatibleVersionMessage);
                        _errorAlreadyContainsInstructions = true;
                        ErrorAllowsReporting = true;
                        return;
                    }

                    var incompatibleFeatureMessage = GetHtmlMessageIfFeatureIncompatibility();
                    if (!string.IsNullOrWhiteSpace(incompatibleFeatureMessage))
                    {
                        ErrorMessagesHtml = incompatibleFeatureMessage;
                        Logger.WriteEvent("*** ERROR: " + incompatibleFeatureMessage);
                        _errorAlreadyContainsInstructions = true;
                        // This doesn't reflect any corruption or bugs in the code, so no reporting button needed.
                        ErrorAllowsReporting = false;
                        return;
                    }

                    Logger.WriteEvent("BookStorage Loading Dom from {0}", PathToExistingHtml);
                }

                // probably not needed at runtime if !fullyUpdateBookFiles, but one unit test relies on it having been done, and is very fast, so ok.
                Dom.UpdatePageDivs();
            }
        }

        public void ReloadFromDisk(string renamedTo, Action betweenReloadAndEvents)
        {
            var fromToPair = new KeyValuePair<string, string>(FolderPath, renamedTo);
            if (renamedTo != null)
                FolderPath = renamedTo;
            ExpensiveInitialization();

            betweenReloadAndEvents();

            if (renamedTo != null)
            {
                // The reload has renamed the book. We need to do the usual side effects.
                RaiseBookRenamedEvent(fromToPair);
                OnFolderPathChanged();
            }
        }

        public void CleanupUnusedSupportFiles(
            bool isForPublish,
            HashSet<string> langsToExcludeAudioFor = null
        )
        {
            CleanupUnusedImageFiles(!isForPublish);
            CleanupUnusedAudioFiles(isForPublish, langsToExcludeAudioFor);
            CleanupUnusedVideoFiles();
            CleanupUnusedActivities();
        }

        private void RestoreBackup(string pathToExistingHtml, Exception error)
        {
            var backupPath = GetBackupFilePath();
            string corruptFilePath = GetUniqueFileName(FolderPath, PrefixForCorruptHtmFiles, "htm");
            // BL-6099 it could be missing altogether if we had a bad crash or someone's anti-virus is acting up.
            if (String.IsNullOrEmpty(pathToExistingHtml))
            {
                RobustFile.Copy(backupPath, GetHtmCandidate(Path.GetDirectoryName(backupPath)));
            }
            else
            {
                RobustFile.Move(PathToExistingHtml, corruptFilePath);
                RobustFile.Move(backupPath, pathToExistingHtml);
            }
            var msg = LocalizationManager.GetString(
                "BookStorage.CorruptBook",
                "Bloom had a problem reading this book and recovered by restoring a recent backup. Please check recent changes to this book. If this happens for no obvious reason, please report it to us."
            );
            ErrorReport.NotifyUserOfProblem(error, msg);
            // We've restored a validated backup, so as far as the caller is concerned we have a good book.
            InitialLoadErrors = "";
        }

        private bool TryGetValidXmlDomFromHtmlFile(
            string path,
            out SafeXmlDocument xmlDomFromHtmlFile
        )
        {
            xmlDomFromHtmlFile = null;
            if (!RobustFile.Exists(path))
                return false;
            try
            {
                xmlDomFromHtmlFile = XmlHtmlConverter.GetXmlDomFromHtmlFile(path, false);
                return String.IsNullOrEmpty(ValidateBook(new HtmlDom(xmlDomFromHtmlFile), path));
            }
            catch (Exception error)
            {
                Bloom.Utils.MiscUtils.SuppressUnusedExceptionVarWarning(error);
                return false;
            }
        }

        /// <summary>
        /// Reports an UnauthorizedAccessException to the user using the book storage instance's html
        /// </summary>
        internal void ShowAccessDeniedErrorHtml(UnauthorizedAccessException error)
        {
            if (!(error is BloomUnauthorizedAccessException))
                error = BloomUnauthorizedAccessException.CreateFromException(error);
            var message = GetAccessDeniedHtml(error, writeLog: true);

            ErrorMessagesHtml = message;
            _errorAlreadyContainsInstructions = true;
            ErrorAllowsReporting = true;
        }

        /// <summary>
        /// Reports an UnauthorizedAccessException to the user using the Problem Report Dialog
        /// You can use this when you don't have easy access to the book storage's html displayed at load time.
        /// </summary>
        internal static void ShowAccessDeniedErrorReport(UnauthorizedAccessException noAccessError)
        {
            if (!(noAccessError is BloomUnauthorizedAccessException))
                noAccessError = BloomUnauthorizedAccessException.CreateFromException(noAccessError);

            // WriteLog is false because Problem Report Dialog will log it anyway
            string summaryHtml = GetAccessDeniedHtml(noAccessError, writeLog: false);

            // Even though there's not really anything we can fix if we get a bug report,
            // we still set showSendReport=true because false uses a MessageBox for which the user
            // can't use the mouse to select text to copy/paste
            NonFatalProblem.Report(
                ModalIf.All,
                PassiveIf.None,
                summaryHtml,
                "",
                noAccessError,
                showSendReport: true,
                isShortMessagePreEncoded: true
            );
        }

        private static string GetAccessDeniedHtml(
            UnauthorizedAccessException noAccessError,
            bool writeLog
        )
        {
            // In the details shown to the user, don't need the extra diagnostic info in BloomUnauthorizedAccessException
            // (However, in the error report submitted to YouTrack, we do want that extra diagnostic info)
            Exception errorToUser = noAccessError;
            if (noAccessError is BloomUnauthorizedAccessException)
                errorToUser = noAccessError.InnerException;

            var deniedAccessMsg = LocalizationManager.GetString(
                "Errors.DeniedAccess",
                "Your computer denied Bloom access to the book. You may need technical help in setting the operating system permissions for this file."
            );
            if (noAccessError is BloomUnauthorizedAccessException bex && bex.HiddenFolder != null)
            {
                // If this is useful enough we may want to localize it.
                deniedAccessMsg +=
                    $"\nThis may be because the directory '{bex.HiddenFolder}' is hidden.";
            }

            var messagesForLog = new List<string>() { deniedAccessMsg, errorToUser.Message };

            if (writeLog)
            {
                string messageForLog = String.Join(Environment.NewLine, messagesForLog);
                Logger.WriteEvent("*** ERROR: " + messageForLog);
            }

            string encodedMessageForLog = EncodeAndJoinStringsForHtml(messagesForLog);

            string encodedSeeAlsoMsg = GetHelpLinkForFilePermissions();

            return $"{encodedSeeAlsoMsg}<br />{encodedMessageForLog}";
        }

        internal static string kFileAccessPermissionHelpUrl =
            @"https://docs.bloomlibrary.org/windows-file-permissions";

        internal static string GetHelpLinkForFilePermissions()
        {
            return GetEncodedSeeWebPageString(kFileAccessPermissionHelpUrl);
        }

        /// <summary>
        /// "See {0}." (localized), with {0} a link to the file permissions help page, for
        /// StringWithOptionalLink: only the link is markup, and the text around it is not
        /// HTML-encoded, because StringWithOptionalLink shows that text as it is.
        /// </summary>
        internal static string GetHelpLinkForFilePermissionsAsTextWithLink()
        {
            var url = kFileAccessPermissionHelpUrl;
            return String.Format(
                LocalizationManager.GetString("Common.SeeWebPage", "See {0}."),
                $"<a href='{url}'>{url}</a>"
            );
        }

        private static string EncodeAndJoinStringsForHtml(IEnumerable<string> unencodedStrings)
        {
            return String.Join("<br />", unencodedStrings.Select(WebUtility.HtmlEncode));
        }

        /// <summary>
        /// "See {0}." (localized) as HTML, with {0} a link to webPageUrl showing the URL itself.
        /// </summary>
        internal static string GetEncodedSeeWebPageString(string webPageUrl)
        {
            var seeAlsoFormatStr = LocalizationManager.GetString("Common.SeeWebPage", "See {0}.");
            // FYI: The braces in the format string are not encoded by HtmlEncode.
            var encodedSeeAlsoFormatStr = WebUtility.HtmlEncode(seeAlsoFormatStr);

            // Theoretically, '&' characters in the URL could cause problems.
            string encodedWebPageUrl = WebUtility.HtmlEncode(webPageUrl);
            var helpUrlLink = $"<a href='{webPageUrl}'>{encodedWebPageUrl}</a>";

            var encodedSeeWebPageMsg = String.Format(encodedSeeAlsoFormatStr, helpUrlLink);
            return encodedSeeWebPageMsg;
        }

        /// <summary>
        /// Update our book folder to contain all the support files that should be copied there.
        /// </summary>
        public void UpdateSupportFiles()
        {
            if (IsStaticContent(FolderPath))
                return; // don't try to update our own templates, it's a waste and they might be locked.

            // Windows doesn't actually care if the folder is readonly. It only cares about the file-level permissions.
            // And if the files are readonly, we handle that elsewhere. See BloomUnauthorizedAccessException.
            // Previously, we had an early return, including for Windows, and we ran into issues with
            // book support files silently not being updated. See BL-14174.
            // Instead, we now let the update continue on Windows, and we throw an exception
            // for other environments (not yet used as of Jan 2025).
            if (!Platform.IsWindows && IsPathReadonly(FolderPath))
            {
                Logger.WriteEvent(
                    "Can't update files in folder {0} because the directory is read-only.",
                    FolderPath
                );
                throw new UnauthorizedAccessException();
            }

            // We want current shipping versions of these copied into the destination folder always.
            var supportFilesToUpdate = new List<string>(
                new[]
                {
                    BookInfo.AppearanceSettings.BasePageCssName,
                    "previewMode.css",
                    "origami.css",
                }
            );
            // MoveToGames4Stylesheet() may have linked this one to a book that has no copy of it.
            var usesGames4Css =
                HasStylesheetLink(kGamesCssName) && !HasStylesheetLink(kOldGamesCssName);
            if (usesGames4Css)
                supportFilesToUpdate.Add(kGamesCssName);

            // Now we want to look for any other .css files already in the book folder and update them.
            // There are a few we want to skip, however.
            // In BL-5824, we got bit by design decisions we made that allow stylesheets installed via
            // bloompack and by new Bloom versions to replace local ones. This was done so that we could
            // send out new Bloom implementation stylesheets via bloompack and in new Bloom versions
            // and have those used in all the books. This works well for most stylesheets.
            //
            // But customBookStyles.css, customBookStyles2.css,  and customCollectionStyles.css are exceptions;
            // their whole purpose is to let the local book or collection override Bloom's normal
            // behavior or anything in a bloompack.
            //
            // And defaultLangStyles.css is another file that should not be updated because it is always
            // generated from the local collection settings.
            //
            // Also, we don't want to update branding.css here because the default update process may pull it from
            // who knows where; it doesn't come from one of the directories we search early.
            // Instead, normally one is fetched from the right branding in LoadCurrentBrandingFilesIntoBookFolder,
            // or if the branding is under development we generate a placeholder, or if there is no branding
            // we generate an empty placeholder.
            var cssFilesToSkipInThisPhase = new HashSet<string>();
            cssFilesToSkipInThisPhase.AddRange(BookStorage.CssFilesThatAreDynamicallyUpdated);
            // We don't need to consider these now because they are already listed to be copied in.
            cssFilesToSkipInThisPhase.AddRange(supportFilesToUpdate);
            // In this phase of scanning the book directory, we will delete most xmatter stylesheets.
            // But not the current one! That we DO want to copy in.
            var xmatterCss = Path.GetFileName(XMatterHelper.PathToXMatterStylesheet);
            cssFilesToSkipInThisPhase.Add(xmatterCss); // prevent deleting it
            supportFilesToUpdate.Add(xmatterCss); // make sure it gets copied in

            foreach (var path in Directory.GetFiles(FolderPath, "*.css"))
            {
                var file = Path.GetFileName(path);
                if (cssFilesToSkipInThisPhase.Contains(file))
                    continue;
                // clean up any unwanted Xmatter CSS files. The one we want is already skipped.
                // Get rid of any versions of basePage.css that aren't in cssFilesToSkipInThisPhase
                if (
                    file.EndsWith("XMatter.css", StringComparison.Ordinal)
                    || file.StartsWith("basePage", StringComparison.Ordinal)
                    || (usesGames4Css && file == kOldGamesCssName)
                )
                    RobustFile.Delete(path);
                else
                    supportFilesToUpdate.Add(file);
            }

            // This will pull them into the book folder.
            foreach (var file in supportFilesToUpdate)
            {
                var sourcePath = GetSupportingFile(file);
                var destPath = Path.Combine(FolderPath, file);
                if (sourcePath == destPath)
                    continue; // don't copy from ourselves
                if (!string.IsNullOrEmpty(sourcePath) && RobustFile.Exists(sourcePath))
                    RobustFile.Copy(sourcePath, destPath, true);
            }

            LoadCurrentBrandingFilesIntoBookFolder();
            BookInfo.AppearanceSettings.WriteCssToFolder(
                FolderPath,
                BrandingAppearanceSettings,
                XmatterAppearanceSettings
            );
        }

        // The markup for the default "Made with Bloom" QR badge. Branding.json files reference
        // this via the {bloom-badge-default} token (expanded in BookData.MergeBrandingSettings)
        // instead of repeating this verbose HTML in every branding. It is kept here, next to
        // UpdateQrCode, because that method rewrites this exact structure at runtime: it replaces
        // the placeholder href below with the language-specific BloomLibrary URL (or removes it
        // when the QR code is turned off), swaps in the QR image, and builds the caption.
        private const string kBloomBadgeDefaultHtml =
            "<div class='bloom-branding-wrapper'>"
            + "<a href='https://bloomlibrary.org/'>"
            + "<img class='branding' src='made-with-bloom-badge-text.svg'/>"
            + "</a></div>";

        /// <summary>
        /// Named family of branding badge markups, keyed by the token used in branding.json
        /// (e.g. "bloom-badge-default" is written as "{bloom-badge-default}"). Adding a future
        /// badge variant is just a new entry here plus its own token name; branding.json structure
        /// does not have to change.
        /// </summary>
        public static readonly IReadOnlyDictionary<string, string> BrandingBadgeHtmlByToken =
            new Dictionary<string, string>(StringComparer.Ordinal)
            {
                ["bloom-badge-default"] = kBloomBadgeDefaultHtml,
            };

        /// <summary>
        /// The class on the QR code image of the "Made with Bloom" badge (see UpdateQrCode).
        /// Like the badge's "branding" image, it is not part of the book's content, so code that
        /// asks "does this book have images?" or manipulates content images must skip it.
        /// </summary>
        public const string kQrCodeClass = "bloom-qrcode";

        public static void UpdateQrCode(
            HtmlDom dom,
            bool shouldHaveQrCode,
            string langCode,
            string badgeCaptionPattern,
            string languageName,
            string bookFolderPath,
            bool updateQrCodeFileEvenIfItExists = true
        )
        {
            var qrWrappers = dom.SafeSelectNodes(
                    "//div[contains(@class, 'bloom-branding-wrapper')]"
                )
                .Cast<SafeXmlElement>()
                .ToList();

            if (
                shouldHaveQrCode
                && qrWrappers.Count > 0
                && (
                    updateQrCodeFileEvenIfItExists
                    || !RobustFile.Exists(Path.Combine(bookFolderPath, kQrFileName))
                )
            )
                GenerateQrCodeImage(bookFolderPath, langCode);

            // change both data-div and back page
            foreach (var qrWrapper in qrWrappers)
                UpdateBadge(
                    qrWrapper,
                    shouldHaveQrCode,
                    langCode,
                    badgeCaptionPattern,
                    languageName,
                    kQrFileName
                );
        }

        /// <summary>
        /// Makes one "Made with Bloom" badge (a .bloom-branding-wrapper) show the QR code, the
        /// caption and the language's link, or be the plain badge when it should have no QR code.
        /// </summary>
        private static void UpdateBadge(
            SafeXmlElement qrWrapper,
            bool shouldHaveQrCode,
            string langCode,
            string badgeCaptionPattern,
            string languageName,
            string qrCodeSrc
        )
        {
            var anchor =
                qrWrapper.ChildNodes.FirstOrDefault(n =>
                    n is SafeXmlElement element && element.Name.ToLowerInvariant() == "a"
                ) as SafeXmlElement;
            if (anchor == null)
                return; // html structure is corrupt/empty: nothing we can do

            var imgBranding = FindChildElement(anchor, "img", "branding");
            var imgQr = FindChildElement(anchor, "img", kQrCodeClass);
            var label = FindChildElement(anchor, "div", "bloom-lang-on-blorg");

            if (!shouldHaveQrCode)
            {
                AdjustHtmlForNoQrCode(qrWrapper, anchor, imgBranding, imgQr, label);
                return;
            }

            anchor.SetAttribute("href", GetLanguagePageUrl(langCode) + "?utm_source=badgeclick");

            AdjustHtmlForHavingQrCode(
                qrWrapper,
                anchor,
                imgBranding,
                imgQr,
                label,
                qrCodeSrc,
                badgeCaptionPattern,
                languageName,
                // The address we actually show to the reader on the badge. We deliberately drop
                // the "https://" and use the friendlier capitalization, but keep the same path as
                // the real link and QR code target.
                "BloomLibrary.org/language:" + langCode
            );
        }

        /// <summary>
        /// The HTML of the default "Made with Bloom" badge as UpdateQrCode makes it in a book, for
        /// the Collection Settings dialog's preview. Since there is no book folder, the badge
        /// picture comes from imageFolderUrl and the QR code from qrCodeSrc. The preview has no
        /// link, because following one would take the dialog away from Bloom.
        /// </summary>
        public static string MakeBadgePreviewHtml(
            bool showQrCode,
            string langCode,
            string captionPattern,
            string languageName,
            string imageFolderUrl,
            string qrCodeSrc
        )
        {
            var dom = new HtmlDom("<html><body>" + kBloomBadgeDefaultHtml + "</body></html>");
            var wrapper = dom.SelectSingleNode("//div[contains(@class, 'bloom-branding-wrapper')]");
            UpdateBadge(wrapper, showQrCode, langCode, captionPattern, languageName, qrCodeSrc);
            var anchor = (SafeXmlElement)wrapper.SelectSingleNode("a");
            anchor.RemoveAttribute("href");
            var imgBranding = FindChildElement(anchor, "img", "branding");
            imgBranding.SetAttribute("src", imageFolderUrl + imgBranding.GetAttribute("src"));
            return wrapper.OuterXml;
        }

        private static SafeXmlElement FindChildElement(
            SafeXmlElement parent,
            string name,
            string className
        )
        {
            return parent.ChildNodes.FirstOrDefault(n =>
                    n is SafeXmlElement element
                    && element.Name.ToLowerInvariant() == name
                    && element.HasClass(className)
                ) as SafeXmlElement;
        }

        private static void AdjustHtmlForNoQrCode(
            SafeXmlElement qrWrapper,
            SafeXmlElement anchor,
            SafeXmlNode imgBranding,
            SafeXmlNode imgQr,
            SafeXmlNode label
        )
        {
            if (imgQr != null)
            {
                anchor.RemoveChild(imgQr);
                // We could delete the qrcode image file, but I'm inclined to leave it for
                // our usual cleanup code.
            }
            if (label != null)
                anchor.RemoveChild(label);
            if (imgBranding != null)
            {
                var src = imgBranding.GetAttribute("src");
                var name = Path.GetFileNameWithoutExtension(src);
                var extension = Path.GetExtension(src);
                var src1 = Regex.Replace(name, "^(.*)-text$", "$1") + extension;
                imgBranding.SetAttribute("src", src1);
            }
            anchor.RemoveAttribute("href");
        }

        private static void AdjustHtmlForHavingQrCode(
            SafeXmlElement qrWrapper,
            SafeXmlElement anchor,
            SafeXmlNode imgBranding,
            SafeXmlNode imgQr,
            SafeXmlNode label,
            string qrFileName,
            string badgeCaptionPattern,
            string languageName,
            string displayUrl
        )
        {
            if (imgBranding != null)
            {
                var src = imgBranding.GetAttribute("src");
                var name = Path.GetFileNameWithoutExtension(src);
                if (!name.EndsWith("-text", StringComparison.Ordinal))
                {
                    var extension = Path.GetExtension(src);
                    src = name + "-text" + extension;
                    imgBranding.SetAttribute("src", src);
                }
            }

            if (imgQr == null)
            {
                imgQr = anchor.OwnerDocument.CreateElement("img");
                imgQr.SetAttribute("class", kQrCodeClass);
                anchor.AppendChild(imgQr);
            }
            imgQr.SetAttribute("src", qrFileName);
            imgQr.SetAttribute("alt", "QR code linking to book online");

            if (label == null)
            {
                label = anchor.OwnerDocument.CreateElement("div");
                ((SafeXmlElement)label).SetAttribute("class", "bloom-lang-on-blorg");
                anchor.AppendChild(label);
            }

            // The caption block has two lines: the caption text (with the language name in bold)
            // on the first line, and the BloomLibrary.org address on its own line below it. We
            // clear any previous content so re-running (e.g. after the language or caption changes)
            // rebuilds it cleanly.
            label.InnerXml = "";
            var doc = anchor.OwnerDocument;

            var captionDiv = doc.CreateElement("div");
            captionDiv.SetAttribute("class", "bloom-blorg-caption");
            AppendCaptionWithBoldLanguage(captionDiv, badgeCaptionPattern, languageName);
            label.AppendChild(captionDiv);

            var urlDiv = doc.CreateElement("div");
            urlDiv.SetAttribute("class", "bloom-blorg-url");
            urlDiv.AppendChild(doc.CreateTextNode(displayUrl));
            label.AppendChild(urlDiv);
        }

        /// <summary>
        /// Fills the caption element with the caption text, wrapping the language name (the "{0}"
        /// placeholder in the pattern) in a bold element. If the pattern has no "{0}" placeholder
        /// (e.g. a user cleared it out of their custom caption), the pattern is used verbatim.
        /// </summary>
        internal static void AppendCaptionWithBoldLanguage(
            SafeXmlElement captionDiv,
            string captionPattern,
            string languageName
        )
        {
            var doc = captionDiv.OwnerDocument;
            const string placeholder = "{0}";
            var idx = captionPattern.IndexOf(placeholder, StringComparison.Ordinal);
            if (idx < 0)
            {
                captionDiv.AppendChild(doc.CreateTextNode(captionPattern));
                return;
            }
            var before = captionPattern.Substring(0, idx);
            var after = captionPattern.Substring(idx + placeholder.Length);
            if (before.Length > 0)
                captionDiv.AppendChild(doc.CreateTextNode(before));
            var bold = doc.CreateElement("b");
            bold.AppendChild(doc.CreateTextNode(languageName));
            captionDiv.AppendChild(bold);
            if (after.Length > 0)
                captionDiv.AppendChild(doc.CreateTextNode(after));
        }

        // The file in the book folder that holds the badge's QR code.
        private const string kQrFileName = "lang-qr-code.png";

        private static void GenerateQrCodeImage(string bookFolderPath, string langCode)
        {
            using (var qrBitmap = MakeLanguageQrCodeBitmap(langCode))
            {
                // Reports a failure to write the file as a NonFatalProblem rather than
                // throwing, so the book can still be selected (BL-16915).
                ImageUtils.SaveOrDeletePngImageToPath(
                    qrBitmap,
                    Path.Combine(bookFolderPath, kQrFileName)
                );
            }
        }

        private static string GetLanguagePageUrl(string langCode)
        {
            return "https://bloomlibrary.org/language:" + langCode;
        }

        /// <summary>
        /// The QR code of a badge whose link goes to the given language's page on
        /// BloomLibrary.org, as UpdateQrCode puts it in a book. The Collection Settings dialog
        /// shows it in its preview of the badge. The caller disposes of the bitmap.
        /// </summary>
        public static Bitmap MakeLanguageQrCodeBitmap(string langCode)
        {
            var url = GetLanguagePageUrl(langCode) + "?utm_source=qr";
            using (var qrGenerator = new QRCodeGenerator())
            {
                using (var qrData = qrGenerator.CreateQrCode(url, QRCodeGenerator.ECCLevel.Q))
                {
                    using (var qrCode = new ArtQRCode(qrData))
                    {
                        var qrBitmap = qrCode.GetGraphic(
                            20,
                            Color.FromArgb(255, 91, 91, 91), // medium dark gray
                            Color.White,
                            Color.White,
                            null,
                            1,
                            false
                        );
                        // Modify image to make corner detection pattern centers red
                        // (TODO) Round off corners of detection squares
                        // (These first two might be possible to do with the QR code library.  GetGraphic has
                        // a "finderPatternImage" parameter that might work for these.)
                        // Also make center square white to overlay Bloom logo and overlay the Bloom logo
                        TweakQrCodeBitmap(qrBitmap);
                        return qrBitmap;
                    }
                }
            }
        }

        public static void TweakQrCodeBitmap(Bitmap qrBitmap)
        {
            var height = qrBitmap.Height;
            var width = qrBitmap.Width;
            if (height != width || height < 660)
                throw new Exception(
                    $"Unexpected QrCode bitmap size: height={height}, width={width}"
                );
            using (Graphics g = Graphics.FromImage(qrBitmap))
            {
                var bloomRed = Color.FromArgb(255, 206, 85, 70);
                using (var brush = new SolidBrush(bloomRed))
                {
                    // Fill the specified rectangle area with the brush color
                    g.FillRectangle(brush, new Rectangle(40, 40, 60, 60));
                    g.FillRectangle(brush, new Rectangle(40, height - 100, 60, 60));
                    g.FillRectangle(brush, new Rectangle(width - 100, 40, 60, 60));
                }
                var logoWidth = (width / 4) + (width / 32);
                var logoHeight = (height / 4) + (height / 32);
                var x = (width - logoWidth) / 2;
                var y = (height - logoHeight) / 2;
                // Make background of the logo in the center white.
                using (var brush = new SolidBrush(Color.White))
                {
                    g.FillRectangle(brush, new Rectangle(x, y, logoWidth, logoHeight));
                }
                // Fill in the logo at the proper size inside one pixel of white border.
                var logoPath = Path.Combine(
                    BloomFileLocator.GetBrandingFolder("shared"),
                    "bloom-icon.png"
                );
                using (var logoBitmap = (Bitmap)Image.FromFile(logoPath))
                {
                    var newSize = new Size(logoWidth - 2, logoHeight - 2);
                    using (var resizedLogo = new Bitmap(logoBitmap, newSize))
                    {
                        g.DrawImage(resizedLogo, x + 1, y + 1);
                    }
                }
            }
        }

        public ExpandoObject XmatterAppearanceSettings =>
            XMatterSettings.GetSettingsOrNull(XMatterHelper.PathToXMatterSettings)?.Appearance;

        /// <summary>
        /// Is it OK to use legacy themes with this xmatter? Note that this defaults TRUE if
        /// there is no xmatter.json or it does not contain this field.
        /// </summary>
        public bool LegacyThemeCanBeUsed =>
            XMatterSettings
                .GetSettingsOrNull(XMatterHelper.PathToXMatterSettings)
                ?.LegacyThemeCanBeUsed ?? true;

        // Typically, harvester will not change the theme of a book so as not to potentially break things.
        // But for certain cases, such as books which cannot use legacy but are uploaded before the appearance
        // system, we have determined it is better to harvest them as default than refuse to harvest them at all.
        public bool HarvesterMayConvertToDefaultTheme =>
            XMatterSettings
                .GetSettingsOrNull(XMatterHelper.PathToXMatterSettings)
                ?.HarvesterMayConvertToDefaultTheme ?? false;

        public ExpandoObject BrandingAppearanceSettings =>
            Api
                .BrandingSettings.GetSettingsOrNull(CollectionSettings.Subscription.BrandingKey)
                ?.Appearance;

        // Brandings come with logos and such... we want them in the book folder itself so that they work
        // apart from Bloom and in web browsing, ePUB, and BloomPUB contexts.
        private void LoadCurrentBrandingFilesIntoBookFolder()
        {
            _brandingImageNames.Clear();
            try
            {
                // See https://silbloom.myjetbrains.com/youtrack/issue/BL-6516 and https://issues.bloomlibrary.org/youtrack/issue/BL-6852.
                // On Linux installations, files can never be copied to the "FactoryCollectionsDirectory" or any of its subfolders
                // (like "FactoryTemplateBookDirectory" or "SampleShellsDirectory").  If Bloom is installed "for all users" on Windows,
                // it is also impossible to copy files there.  Copying files to those locations would allow Bloom to show branding for
                // a template preview or a sample shell preview, which seems rather unimportant.
                // Review: the above is no longer a problem, because we're keeping the branding files in memory.
                // Do we WANT our factory templates to show what they will look like in the current branding? If so we can just remove this.
                if (
                    FolderPath.StartsWith(
                        BloomFileLocator.FactoryCollectionsDirectory,
                        StringComparison.Ordinal
                    )
                )
                    return;
                var brandingFolder = BloomFileLocator.GetBrandingFolder(
                    _collectionSettings.Subscription.BrandingKey
                );
                if (String.IsNullOrEmpty(brandingFolder))
                {
                    // We may hand out a branding code before the branding ships.
                    // Earlier we had a special "Missing" branding with messages asking people to be
                    // patient until their branding ships. But (a) some users wanted a more acceptable
                    // book appearance until the branding ships, and (b) some users don't want a
                    // custom branding, so it saves us work if it just looks normal.
                    // We may revise this decision, e.g., creating a branding similar to Default
                    // but saying "Made with Bloom Enterprise"
                    brandingFolder = BloomFileLocator.GetBrandingFolder("Default");
                }

                var filesToCopy = Directory
                    .EnumerateFiles(brandingFolder) //<--- .NET 4.5
                    // note this is how the branding.css gets into a book folder
                    .Where(path =>
                        ".png,.svg,.jpg,.css"
                            .Split(',')
                            .Contains(Path.GetExtension(path).ToLowerInvariant())
                    );
                var gotBrandingCss = false;
                foreach (var sourcePath in filesToCopy)
                {
                    var fileName = Path.GetFileName(sourcePath);
                    var destPath = Path.Combine(FolderPath, fileName);
                    Utils.LongPathAware.ThrowIfExceedsMaxPath(destPath); //example: BL-8284
                    RobustFile.Copy(sourcePath, destPath, true);
                    if (fileName.EndsWith(".css", StringComparison.Ordinal))
                    {
                        gotBrandingCss |= fileName == "branding.css";
                    }
                    else
                    {
                        _brandingImageNames.Add(fileName);
                    }
                }

                // Typically the above will copy a branding.css into the book folder.
                // Check that, and attempt to recover if it didn't happen.
                if (!gotBrandingCss)
                {
                    Debug.Fail("Brandings MUST provide a branding.css");
                    // An empty branding.css is better than having the file server search who-knows-where
                    // and coming up with some arbitrary branding.css. At least all Bloom installations,
                    // including the evil dev one that introduced a branding without the required file,
                    // will behave the same.
                    RobustFile.WriteAllText(Path.Combine(FolderPath, "branding.css"), "");
                }
            }
            catch (Exception err)
            {
                ProblemReportApi.ShowProblemDialog(
                    null,
                    err,
                    "There was a problem applying the branding: "
                        + _collectionSettings.Subscription.Descriptor,
                    "nonfatal"
                );
            }
        }

        private XMatterHelper _xMatterHelper;
        private string _cachedXmatterPackName;
        private HtmlDom _cachedXmatterDom;
        private BookInfo _cachedXmatterBookInfo;
        private SafeXmlElement _preMigrationOutsideFrontCover;

        private XMatterHelper XMatterHelper
        {
            get
            {
                var nameOfCollectionXMatterPack = _collectionSettings.XMatterPackName;
                // _fileLocator, BookInfo, and BookInfo.UseDeviceXMatter are never changed after being set in
                // constructors, so we don't need to consider that they might be different.
                // The other two things the helper depends on are also unlikely to change, but it may be
                // possible, so we'll play safe.
                if (
                    _cachedXmatterPackName != nameOfCollectionXMatterPack
                    || _cachedXmatterDom != Dom
                    || _cachedXmatterBookInfo != BookInfo
                )
                {
                    _cachedXmatterPackName = nameOfCollectionXMatterPack; // before mod, to match check above
                    nameOfCollectionXMatterPack = HandleRetiredXMatterPacks(
                        Dom,
                        nameOfCollectionXMatterPack
                    );
                    //Here the xmatter Helper may come back loaded with the xmatter from the collection settings, but if the book
                    //specifies a different one, it will come back with that (if it can be found).
                    _xMatterHelper = new XMatterHelper(
                        Dom,
                        nameOfCollectionXMatterPack,
                        _fileLocator,
                        BookInfo.UseDeviceXMatter
                    );
                    _cachedXmatterDom = Dom;
                    _cachedXmatterBookInfo = BookInfo;
                }
                return _xMatterHelper;
            }
        }

        public string PathToXMatterStylesheet => XMatterHelper.PathToXMatterStylesheet;

        private bool IsPathReadonly(string path)
        {
            return (RobustFile.GetAttributes(path) & FileAttributes.ReadOnly) != 0;
        }

        public void Update(string sourceFileName, string sourcePathIncludingFileName = "")
        {
            var destinationName = sourceFileName; // preserve the destination name in case we redirect to another sourceFile to support legacy books
            if (!IsUserOrTempFolder)
            {
                if (
                    sourceFileName.ToLowerInvariant().Contains("xmatter")
                    && !sourceFileName
                        .ToLower()
                        .StartsWith("factory-xmatter", StringComparison.Ordinal)
                )
                {
                    return; //we don't want to copy custom xmatters around to the program files directory, template directories, the Bloom src code folders, etc.
                }
            }

            // do not attempt to copy files to the installation directory
            var targetDirInfo = new DirectoryInfo(FolderPath);
            if (Platform.IsMono)
            {
                // do not attempt to copy files to the "/usr" directory
                if (targetDirInfo.FullName.StartsWith("/usr", StringComparison.Ordinal))
                    return;
            }
            else
            {
                // do not attempt to copy files to the "Program Files" directory
                var programFolderPath = Environment.GetFolderPath(
                    Environment.SpecialFolder.ProgramFiles
                );
                if (!String.IsNullOrEmpty(programFolderPath))
                {
                    var programsDirInfo = new DirectoryInfo(programFolderPath);
                    if (
                        String.Compare(
                            targetDirInfo.FullName,
                            programsDirInfo.FullName,
                            StringComparison.InvariantCultureIgnoreCase
                        ) == 0
                    )
                        return;
                }

                // do not attempt to copy files to the "Program Files (x86)" directory either
                if (Environment.Is64BitOperatingSystem)
                {
                    programFolderPath = Environment.GetFolderPath(
                        Environment.SpecialFolder.ProgramFilesX86
                    );
                    if (!String.IsNullOrEmpty(programFolderPath))
                    {
                        var programsDirInfo = new DirectoryInfo(
                            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)
                        );
                        if (
                            String.Compare(
                                targetDirInfo.FullName,
                                programsDirInfo.FullName,
                                StringComparison.InvariantCultureIgnoreCase
                            ) == 0
                        )
                            return;
                    }
                }
            }

            string documentPath = "notSet";
            try
            {
                if (String.IsNullOrEmpty(sourcePathIncludingFileName))
                {
                    sourcePathIncludingFileName = _fileLocator.LocateFile(sourceFileName);
                }
                if (String.IsNullOrEmpty(sourcePathIncludingFileName)) //happens during unit testing
                    return;

                documentPath = Path.Combine(FolderPath, destinationName);
                if (!RobustFile.Exists(documentPath))
                {
                    Logger.WriteMinorEvent(
                        "BookStorage.Update() Copying missing file {0} to {1}",
                        sourcePathIncludingFileName,
                        documentPath
                    );

                    // get rid of previous xmatter stylesheets
                    if (destinationName.ToLowerInvariant().Contains("xmatter"))
                        RemoveExistingFilesBySuffix("XMatter.css");

                    RobustFile.Copy(sourcePathIncludingFileName, documentPath);
                    //if the source was locked, don't copy the lock over
                    RobustFile.SetAttributes(documentPath, FileAttributes.Normal);
                    return;
                }
                // due to BL-2166, we no longer compare times since downloaded books often have
                // more recent times than the DistFiles versions we want to use
                // var documentTime = RobustFile.GetLastWriteTimeUtc(documentPath);
                if (Platform.IsWindows) // See BL-13577.
                {
                    if (
                        sourcePathIncludingFileName.ToLowerInvariant()
                        == documentPath.ToLowerInvariant()
                    )
                        return; // no point in trying to update self!
                }
                else
                {
                    if (sourcePathIncludingFileName == documentPath)
                        return; // no point in trying to update self!
                }
                if (IsPathReadonly(documentPath))
                {
                    var msg =
                        $"Could not update one of the support files in this document ({documentPath}) because the destination was marked ReadOnly.";
                    Logger.WriteEvent(msg);
                    ErrorReport.NotifyUserOfProblem(msg);
                    return;
                }
                Logger.WriteMinorEvent(
                    "BookStorage.Update() Copying file {0} to {1}",
                    sourcePathIncludingFileName,
                    documentPath
                );

                RobustFile.Copy(sourcePathIncludingFileName, documentPath, true);
                //if the source was locked, don't copy the lock over
                RobustFile.SetAttributes(documentPath, FileAttributes.Normal);
            }
            catch (Exception)
            {
                if (
                    documentPath.Contains(
                        Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)
                    ) || documentPath.ToLowerInvariant().Contains("program")
                ) //english only
                {
                    Logger.WriteEvent(
                        "Could not update file {0} because it was in the program directory.",
                        documentPath
                    );
                    return;
                }

                ReportCantUpdateSupportFile(sourcePathIncludingFileName, documentPath);
            }
        }

        private static void ReportCantUpdateSupportFile(string factoryPath, string documentPath)
        {
            if (_alreadyNotifiedAboutOneFailedCopy)
                return; //don't keep bugging them
            _alreadyNotifiedAboutOneFailedCopy = true;
            // We probably can't help the user if they create an issue, but we can log a bit more information to help local tech support.
            // (Only the shortMessage, which is what typical users actually see, is currently localized.)
            var msg = MiscUtils.GetExtendedFileCopyErrorInformation(
                documentPath,
                $"Could not update one of the support files in this document ({documentPath} from {factoryPath})."
            );
            Logger.WriteEvent(msg);
            var shortMsg = LocalizationManager.GetString(
                "Errors.CannotUpdateFile",
                "There was a problem updating a support file"
            );

            var longerMsgTemplate = LocalizationManager.GetString(
                "Errors.CannotUpdateFileLonger",
                "Bloom was not able to update a support file named \"{0}\". This is usually not a problem. If you continue to see these messages, see \"{1}\"."
            );
            var longerMsg = string.Format(
                longerMsgTemplate,
                Path.GetFileName(documentPath),
                FileAccessDiagnostics.TroubleshootingLinkHtml()
            );

            // Something like this was called for in the comment on BL-11863 that led to this,
            // but we finally decided not to.
            // var avProgs = string.Join(", ", FileAccessDiagnostics.GetActiveAntivirusNames());
            //if (!string.IsNullOrEmpty(avProgs))
            //{
            //	var avTemplate = LocalizationManager.GetString("Errors.TryPausingAV",
            //		"Try pausing \"{0}\" or telling \"{0}\" that you trust Bloom.");
            //	shortMsg += Environment.NewLine + string.Format(avTemplate, avProgs);
            //}

            BloomErrorReport.NotifyUserUnobtrusively(shortMsg, longerMsg);
        }

        private void RemoveExistingFilesBySuffix(string suffix)
        {
            foreach (var file in Directory.GetFiles(FolderPath, "*" + suffix))
            {
                try
                {
                    RobustFile.Delete(file);
                }
                catch (Exception e)
                {
                    // not worth bothering the user about, but we can log it in case it needs investigation
                    Debug.Fail(e.Message);
                    Logger.WriteError("Could not remove " + file, e);
                }
            }
        }

        /// <summary>
        /// user folder (or a temp folder, typically one where we've copied a user book to update for publishing)
        /// as opposed to our program installation folder or some template
        /// </summary>
        private bool IsUserOrTempFolder
        {
            get
            {
                if (FolderPath.Contains(Path.GetTempPath()))
                    return true;
                if (String.IsNullOrEmpty(_collectionSettings.FolderPath))
                {
                    //this happens when we are just hydrating the book via a command-line command
                    return true;
                }
                else
                    return FolderPath.Contains(_collectionSettings.FolderPath);
            }
        }

        // NB: this knows nothing of book-specific css's... even "basic book.css"
        internal void EnsureHasLinksToStylesheets(HtmlDom dom)
        {
            //clear out any old ones
            dom.RemoveNormalStyleSheetsLinks();
            //Stylesheets will all get sorted at the end by EnsureStylesheetLinks
            dom.EnsureStylesheetLinksWithoutSorting(Path.GetFileName(PathToXMatterStylesheet));
            dom.EnsureStylesheetLinksWithoutSorting(CssFilesThatAreAlwaysWanted);
            var appearanceRelatedCssFiles = BookInfo.AppearanceSettings.AppearanceRelatedCssFiles(
                LinkToLocalCollectionStyles
            );

            dom.EnsureStylesheetLinks(appearanceRelatedCssFiles.ToArray());
        }

        public string HandleRetiredXMatterPacks(HtmlDom dom, string nameOfXMatterPack)
        {
            var currentXmatterName = XMatterHelper.MigrateXMatterName(nameOfXMatterPack);

            if (currentXmatterName != nameOfXMatterPack)
            {
                const string xmatterSuffix = "-XMatter.css";
                EnsureDoesNotHaveLinkToStyleSheet(dom, nameOfXMatterPack + xmatterSuffix);
                dom.EnsureStylesheetLinks(nameOfXMatterPack + xmatterSuffix);
                // Since HtmlDom.GetMetaValue() is always called with the collection's xmatter pack as default,
                // we can just remove this wrong meta element.
                dom.RemoveMetaElement("xmatter");
            }
            return currentXmatterName;
        }

        private void EnsureDoesNotHaveLinkToStyleSheet(HtmlDom dom, string path)
        {
            foreach (SafeXmlElement link in dom.SafeSelectNodes("//link[@rel='stylesheet']"))
            {
                var fileName = link.GetAttribute("href");
                if (fileName == path)
                    dom.RawDom.RemoveStyleSheetIfFound(path);
            }
        }

        public string[] CssFilesThatAreAlwaysWanted
        {
            get { return new[] { "origami.css", "branding.css", "defaultLangStyles.css" }; }
        }

        // note: order is not significant here. We apply our standard stylesheet sorter later.
        // Enhance: it would be cleaner if most of these were in a common list, and this method just knew
        // what extra ones we need for a preview. Note also that (at least) MakeCssLinksAppropriateForStoredFile(),
        // below, independently knows about previewMode.css; if the idea is that the stored book should look
        // like the Preview when opened in a browser, it would be better to use the same code to
        // put the DOM in that state.
        // (Possibly cleaner still to have way fewer stylesheets, and turn rules on with classes.)
        public string[] GetCssFilesToLinkForPreview()
        {
            return new[] { "previewMode.css" }
                .Concat(CssFilesThatAreAlwaysWanted)
                .Concat(
                    this.BookInfo.AppearanceSettings.AppearanceRelatedCssFiles(
                        LinkToLocalCollectionStyles
                    )
                )
                .ToArray();
        }

        // While in Bloom, we could have an edit style sheet or (someday) other modes. But when stored,
        // we want to make sure it's ready to be opened in a browser.
        private void MakeCssLinksAppropriateForStoredFile(HtmlDom dom)
        {
            EnsureHasLinksToStylesheets(dom);
            dom.RemoveModeStyleSheets(); // nb must be before we add previewMode, which it removes
            dom.EnsureStylesheetLinks("previewMode.css");
            dom.RemoveFileProtocolFromStyleSheetLinks();
        }

        /// <summary>
        /// Sanitize a book's title for use as a file (or folder) name.
        /// The title is normalized to Unicode Normalization Form C.
        /// If the title contains invalid characters, they are replaced with spaces.
        /// If a title is too long, it is truncated.
        /// If the title is empty, "Book" (or the localized equivalent) is returned.
        /// </summary>
        public static string SanitizeNameForFileSystem(string name)
        {
            try
            {
                // Trim a single high surrogate character from the end of the string.
                // Probably this could only happen if someone pasted in a title that
                // was already corrupt with a dangling high surrogate at the end.
                if (name.Length > 0 && char.IsHighSurrogate(name[name.Length - 1]))
                    name = name.Substring(0, name.Length - 1);

                // We want NFC to prevent Dropbox complaining about encoding conflicts.
                // May as well do that first as it may result in less truncation.
                name = name.Normalize(NormalizationForm.FormC);
            }
            catch (ArgumentException e)
            {
                // See https://issues.bloomlibrary.org/youtrack/issue/BL-12587/Problems-with-unicode-surrogate-pair-in-title

                Logger.WriteError(
                    $"SanitizeNameForFileSystem() while trying to normalize {name}, got",
                    e
                );
                name = "Book";
            }
            // Then replace invalid characters with spaces and trim off characters
            // that shouldn't start or finish a directory name.
            name = RemoveDangerousCharacters(name);

            // Then make sure it's not too long.
            name = MiscUtils.TruncateSafely(name, kMaxFilenameLength);

            // Remove trailing whitespace, periods
            name = Regex.Replace(name, "[\\s.]+$", "", RegexOptions.Compiled);

            if (String.IsNullOrWhiteSpace(name))
            {
                // The localized default book name could itself have dangerous characters.
                name = RemoveDangerousCharacters(BookStarter.UntitledBookName);
                if (name.Length == 0)
                    name = "Book"; // This should absolutely never be needed, but let's be paranoid.
            }
            return name;
        }

        private static string RemoveDangerousCharacters(string name)
        {
            var dangerousCharacters = new List<char>();
            dangerousCharacters.AddRange(PathUtilities.GetInvalidOSIndependentFileNameChars());
            // NBSP also causes problems.  See https://issues.bloomlibrary.org/youtrack/issue/BL-5212.
            dangerousCharacters.Add('\u00a0');
            //dangerousCharacters.Add('.'); Moved this to a trim because SHRP uses names like "SHRP 2.3" (term 2, week 3)
            // Add characters to the list that will bother bloom-player (and JSON and URLs in general)
            dangerousCharacters.AddRange("&'{},;()$@");
            foreach (char c in dangerousCharacters)
            {
                name = name.Replace(c, ' ');
            }
            // Remove leading whitespace and periods.
            name = Regex.Replace(name, "^[\\s.]*", "", RegexOptions.Compiled);
            // Remove trailing whitespace and periods.
            // Windows does not allow directory names ending in period.
            // If we give it a chance, it will make a directory without the dots,
            // but all our code that thinks the folder name has the dots will break (e.g., BL-3402, BL-9040)
            name = Regex.Replace(name, "[\\s.]*$", "", RegexOptions.Compiled);
            return name;
        }

        /// <summary>
        /// as necessary, shorten and/or append a guid to make a path to a new folder
        /// with a name that does not exceed our limit.
        /// </summary>
        private static string GetAvailableDirectoryPath(
            string folderPath,
            string instanceId = null,
            string separator = " - Copy"
        )
        {
            var parent = Directory.GetParent(folderPath).FullName;
            var name = GetAvailableDirectory(
                parent,
                Path.GetFileName(folderPath),
                instanceId,
                separator
            );
            return Path.Combine(parent, name);
        }

        /// <summary>
        /// if necessary, insert a number according to template to make the folder path unique
        /// </summary>
        /// <param name="parentFolderPath">The parent directory which the new unique folder path will go in</param>
        /// <param name="unnumberedName">An unnumbered name to use first if possible, e.g. "Foldername (Copy)"</param>
        /// <param name="numberedNameTemplate">Template for inserting unique numbers into subsequent names, e.g."Foldername (Copy-{0})" </param>
        internal static string GetUniqueFolderPath(
            string parentFolderPath,
            string unnumberedName,
            string numberedNameTemplate
        )
        {
            int i = 1;
            var newName = unnumberedName;
            while (Directory.Exists(Path.Combine(parentFolderPath, newName)))
            {
                ++i;
                string previousName = newName;
                newName = String.Format(numberedNameTemplate, i);
                if (String.Equals(previousName, newName))
                {
                    throw new ArgumentException(
                        "numberedNameTemplate does not specify a place to insert a number",
                        numberedNameTemplate
                    );
                }
            }
            return Path.Combine(parentFolderPath, newName);
        }

        /// <summary>
        /// if necessary, append a number to make the file name unique within the given folder.
        /// name must NOT include an extension. The supplied extension will be added rather than
        /// replacing any existing extension. (This is to allow names that may contain periods,
        /// without stripping off whatever follows the period.)
        /// </summary>
        internal static string GetUniqueFileName(string parentPath, string name, string ext)
        {
            int i = 0;
            string suffix = "";
            string result;
            if (!ext.StartsWith(".", StringComparison.Ordinal))
                ext = "." + ext;
            do
            {
                // Don't use Path.ChangeExtension here. If name happens to have a period, it will remove
                // everything after it, including suffix, potentially resulting in an infinite loop.
                result = Path.Combine(parentPath, name + suffix + ext);
                ++i;
                suffix = i.ToString(CultureInfo.InvariantCulture);
            } while (RobustFile.Exists(result));
            return result;
        }

        public string GetBrokenBookRecommendationHtml()
        {
            string s = "";
            if (!_errorAlreadyContainsInstructions)
            {
                s = GenericBookProblemNotice;
            }
            return s + "<p>" + ErrorMessagesHtml + "</p>";
        }

        public static string GenericBookProblemNotice =>
            "<p>"
            + LocalizationManager.GetString(
                "Errors.BookProblem",
                "Bloom had a problem showing this book. This doesn't mean your work is lost, but it does mean that something is out of date, is missing, or has gone wrong."
            )
            + "</p>";

        //enhance: move to SIL.IO.RobustIO
        public static void CopyDirectory(
            string sourceDir,
            string targetDir,
            string[] skipFileExtensionsLowerCase = null
        )
        {
            Directory.CreateDirectory(targetDir);

            foreach (var file in Directory.GetFiles(sourceDir))
            {
                if (
                    skipFileExtensionsLowerCase != null
                    && skipFileExtensionsLowerCase.Contains(
                        Path.GetExtension(file.ToLowerInvariant())
                    )
                )
                    continue;
                // We need to preserve the attributes of copied files.  Normally this doesn't matter
                // since most files have only the default Archive attribute, but users can stick in a
                // PDF file with a ReadOnly attribute to force uploads to use the specially prepared PDF.
                // For some reason, copying the attributes is needed in 6.2 where it wasn't needed before.
                // See BL-15150.
                var attr = RobustFile.GetAttributes(file);
                var targetFile = Path.Combine(targetDir, Path.GetFileName(file));
                RobustFile.Copy(file, targetFile);
                RobustFile.SetAttributes(targetFile, attr);
            }

            foreach (var directory in Directory.GetDirectories(sourceDir))
                CopyDirectory(directory, Path.Combine(targetDir, Path.GetFileName(directory)));
        }

        /// <summary>
        /// Makes a copy of the book on disk and gives the new copy a unique guid
        /// </summary>
        /// <returns>a path to the directory containing the duplicate</returns>
        public string Duplicate()
        {
            // get the book name of the current directory
            var baseName = Path.GetFileName(FolderPath);

            // see if this already has a name like "foo - Copy-abc12345" or "foo - Copy 3"
            // (The second is obsolete, but might still be encountered.)
            // If it does, remove that suffix so we get back to the base name
            var regexToRemoveCopySuffix = new Regex(@"^(.+)(\s-\sCopy)(-[0-9a-f]+|\s[0-9]+)?$");
            var match = regexToRemoveCopySuffix.Match(baseName);

            if (match.Success)
            {
                baseName = match.Groups[1].Value;
            }

            // Generate a new instance ID for the duplicate
            var newInstanceId = Guid.NewGuid().ToString();

            // directory for the new book
            var collectionDir = Path.GetDirectoryName(FolderPath);
            var newBookName = GetAvailableDirectory(collectionDir, baseName, newInstanceId);
            var newBookDir = Path.Combine(collectionDir, newBookName);
            Directory.CreateDirectory(newBookDir);

            // copy files
            // Note, .bloombookorder files are no longer created; they are obsolete.
            CopyDirectory(
                FolderPath,
                newBookDir,
                new[] { ".bak", ".bloombookorder", ".pdf", ".map" }
            );
            var metaPath = Path.Combine(newBookDir, "meta.json");

            UpdateInstanceId(metaPath, newInstanceId);

            // rename the book htm file
            var oldName = Path.Combine(newBookDir, Path.GetFileName(PathToExistingHtml));
            var newName = Path.Combine(newBookDir, newBookName + ".htm");
            RobustFile.Move(oldName, newName);
            return newBookDir;
        }

        private void UpdateInstanceId(string metaDataPath, string newInstanceId)
        {
            // Update the InstanceId. This was not done prior to Bloom 4.2.104
            // If the meta.json file is missing, ok that's weird but that means we
            // don't have a duplicate bookInstanceId to worry about.
            if (RobustFile.Exists(metaDataPath))
            {
                var meta = DynamicJson.Parse(RobustFile.ReadAllText(metaDataPath));
                meta.bookInstanceId = newInstanceId;
                RobustFile.WriteAllText(metaDataPath, meta.ToString());
            }
        }

        /// <summary>
        /// Get an available directory name for a new copy of a book using part of the instance ID
        /// </summary>
        /// <param name="collectionDir"></param>
        /// <param name="baseName"></param>
        /// <param name="instanceId">The instance ID to use for generating a unique suffix. If null, a new GUID will be generated.</param>
        /// <returns></returns>
        private static string GetAvailableDirectory(
            string collectionDir,
            string baseName,
            string instanceId = null,
            string separator = " - Copy-"
        )
        {
            return GetUniqueBookFolderName(collectionDir, baseName, instanceId, separator);
        }

        /// <summary>
        /// Get a unique book folder name using part of the instance ID or a new guid.
        /// Observes our standard constraint on book folder name length.
        /// </summary>
        /// <param name="parentPath">Parent directory path</param>
        /// <param name="baseName">Base name for the book</param>
        /// <param name="instanceId">The instance ID to use for generating a unique suffix.
        /// If null, a new GUID will be generated.
        /// When making a new book (derivative, duplicate, etc) that already involves
        /// making a new guid as the book's instanceId, we try to use that ID to make
        /// a unique name. This is mainly helpful when the rest of the name is something
        /// fixed like "Book"...it means the folder name has at least some relationship
        /// to the book it contains. On the other hand, when it's an existing book,
        /// part of the purpose of adding these guids rather than just a number is
        /// that we want it to be unlikely that, in a Team Collection, someone elsewhere
        /// will do a similar operation on the book (or another one) and come up with
        /// the same name.
        /// So, if the name is for a book that has a newly created instanceId,
        /// it's good to pass it. If it's an instance Id that might already have been
        /// shared somehow, don't pass it. (If it's just difficult for any reason
        /// to get the instanceId, it's also harmless not to pass it.)
        /// (There's about one chance in 4 billion that the name-plus-instanceId
        /// produces the name of a folder that exists. In those very rare cases,
        /// we will generate a new GUID even though one was passed.)</param>
        /// <param name="separator">Separator string before the ID suffix (e.g., " - Copy-" or "-")</param>
        /// <returns>A unique folder name</returns>
        internal static string GetUniqueBookFolderName(
            string parentPath,
            string baseName,
            string instanceId = null,
            string separator = "-"
        )
        {
            // Generate an instanceId if not provided
            if (string.IsNullOrEmpty(instanceId))
            {
                instanceId = Guid.NewGuid().ToString();
            }

            // Truncate and clean the base name if necessary (shared with
            // IsUniqueVariantOfIdealFolderName, which must recognize exactly what we produce here)
            baseName = GetBaseForUniqueFolderName(baseName, separator);

            string proposedName;
            do
            {
                // Use up to the first 8 characters of the instance ID (without hyphens) as the
                // unique suffix. Normal ids are GUIDs, but an imported book could carry a
                // malformed/short id, so guard the length rather than throwing.
                var idDigits = instanceId.Replace("-", "");
                var instanceSuffix = idDigits
                    .Substring(0, Math.Min(8, idDigits.Length))
                    .ToLowerInvariant();
                proposedName = baseName + separator + instanceSuffix;

                if (!Directory.Exists(Path.Combine(parentPath, proposedName)))
                    return proposedName;
                // If there's a collision, generate a new GUID and try again
                instanceId = Guid.NewGuid().ToString();
            } while (true);
        }

        public void EnsureOriginalTitle()
        {
            var dataDiv = Dom
                .RawDom.SafeSelectNodes("//div[@id='bloomDataDiv']")
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            if (dataDiv == null)
                return;
            var originalTitle = dataDiv.SafeSelectNodes(".//div[@data-book='originalTitle']");
            if (originalTitle.Length > 0)
                return;
            var titles = Dom
                .RawDom.SafeSelectNodes("//div[@data-book='bookTitle']")
                .Cast<SafeXmlElement>()
                .ToList();
            if (titles.Count == 0)
                return;
            // If we want to use some other, non-English title, we could consider such an option here,
            // e.g., any other language...except probably not the book's L1, especially when filling it in
            // for an older book.
            var useTitle = titles.FirstOrDefault(t => t.GetAttribute("lang") == "en");
            if (useTitle == null)
                return;
            var content = useTitle.InnerText;
            if (string.IsNullOrEmpty(content))
                return;
            var newElt = dataDiv.OwnerDocument.CreateElement("div");
            newElt.InnerText = content;
            newElt.SetAttribute("data-book", "originalTitle");
            newElt.SetAttribute("lang", "*");
            dataDiv.AppendChild(newElt);
            if (BookInfo != null) // should only be null in unit tests
            {
                BookInfo.OriginalTitle = content;
            }
        }

        internal static string GetActivityFolderPath(string bookFolderPath)
        {
            return Path.Combine(bookFolderPath, "activities");
        }

        /// <summary>
        /// Prior to Bloom 6.0, we had a single metadata element called "maintenanceLevel" that was used to
        /// keep track of whether a book had been updated to the latest version of Bloom in certain somewhat
        /// time-consuming ways. (BringBookUpToDate does other migrations, too, but we just run them every time.)
        /// We did not distinguish between changes that only affect the DOM and ones we could only make in
        /// folders where we can write, nor between ones that must be done before editing, ones that must be
        /// done before we do anything with the book, or ones that are optional.
        /// In 6.0 we introduced a new metadata element called "mediaMaintenanceLevel" that is used to keep
        /// track of migrations that affect files other than the main HTML one. This function,
        /// which must be called before any of the ones that might change the old maintenanceLevel metadata,
        /// initializes the new mediaMaintenanceLevel to the appropriate value based on the old maintenanceLevel
        /// if it does not already exist.
        /// </summary>
        public void MigrateMaintenanceLevels()
        {
            var mediaLevelString = Dom.GetMetaValue("mediaMaintenanceLevel", "bad");
            if (int.TryParse(mediaLevelString, out int mediaLevel))
                return; // already have mediaMaintenanceLevel

            // If mediaMaintenanceLevel is missing, it should be set to zero if the old maintenanceLevel
            // indicates we have not done MigrateToMediaLevel1ShrinkLargeImages, and to 1 if we have.
            Dom.UpdateMetaElement("mediaMaintenanceLevel", GetMaintenanceLevel() >= 1 ? "1" : "0");
        }

        /// <summary>
        /// Set when an attempt to shrink this book's images failed, so that we do not repeat the whole
        /// slow attempt a moment later in the same pass: Book.EnsureUpToDate calls the migration twice,
        /// once by way of EnsureUpToDateMemory and once directly afterwards, and the second call used to
        /// be a no-op only because the first had already bumped mediaMaintenanceLevel. The level itself
        /// deliberately stays at 0, so the shrink is still retried the next time this book is loaded and
        /// brought up to date -- we just do not do it twice over, and fail twice, in one pass.
        /// </summary>
        private bool _mediaLevel1ShrinkFailed;

        /// <summary>
        /// In very old books (before 4.9) we did not shrink even very large images before adding them to
        /// books. When we encounter such a book, we go ahead and shrink them. This is probably less
        /// necessary than in Gecko days, when super-large images were prone to make Bloom run out of
        /// memory. However, it is still helpful for performance and reducing published file sizes.
        /// Does nothing if mediaMaintenanceLevel indicates it has already been done.
        /// </summary>
        /// <param name="progress">Where to report the (potentially very slow) shrinking, so the user
        /// can see why we are busy. It is used whenever it is somewhere real to report, and also
        /// whenever we could not put up a dialog even if we wanted to: off the UI thread, headless,
        /// or under test. Only when we are on the UI thread AND all the caller gave us is a
        /// NullProgress (or nothing) do we put up our own dialog instead and leave this unused --
        /// see the branch below. Passing nothing is equivalent to passing a NullProgress; in
        /// practice only tests do, since Book.EnsureUpToDate substitutes one for a null.</param>
        public void MigrateToMediaLevel1ShrinkLargeImages(IProgress progress = null)
        {
            var levelString = Dom.GetMetaValue("mediaMaintenanceLevel", "0");
            if (!int.TryParse(levelString, out int level))
                level = 0;
            if (level >= 1 || _mediaLevel1ShrinkFailed)
                return;
            var success = true;
            if (ImageUtils.NeedToShrinkImages(FolderPath))
            {
                // If the book contains overlarge images, we want to fix those before editing because this can lead
                // to thumbnails not being created properly and other bad behavior.  This is a one-time fix that can
                // permanently change the images in the original book folder.  Shrinking can be very slow, so we
                // always report it somewhere -- but which way round depends on the thread we are on, because
                // WinForms only allows a Form to be created on the UI thread.  Creating it anywhere else was the
                // bug behind BL-16646.
                //   - Already off the UI thread: the caller got here from something that is itself reporting
                //     progress (a progress dialog's background worker, or a websocket progress), so we hand our
                //     messages to the progress it passed us and add no window of our own.
                //   - On the UI thread: there is no such progress to borrow, and doing the work inline would
                //     freeze Bloom for the duration, so we put up our own dialog, which runs the work on a
                //     background worker and keeps the UI alive.
                // If nothing needs shrinking, nothing is reported at all, and it usually takes a small fraction
                // of a second to determine that.

                // Bloom 4.9 and later limit images used by Bloom books to be no larger than 3500x2550 in
                // order to avoid out of memory errors that can happen with really large images.
                // Bloom 5.6 changed this to 3840x2800 to accomodate Ultra HD (aka "4K"). Some older
                // books have images larger than this that can cause these out of memory problems.  This
                // method is used to fix these overlarge images before the user starts to edit or publish
                // the book.  The method also ensures that the images are all opaque since some old versions
                // of Bloom made all images transparent, which turned out to be a bad idea.
                // This update can be very slow, so encourage the user that something is happening.
                // NO images should have transparency removed.  See https://issues.bloomlibrary.org/youtrack/issue/BL-8846.

                // A NullProgress reports nowhere, so having one is the same as having none: it is
                // what a caller passes when it has no way to show the user anything. Anything else
                // is somewhere real to report, and we should use it rather than opening a window
                // over the top of whatever the caller is already showing.
                //
                // Note the invariant this puts on such a caller: taking the caller's progress also
                // means doing the shrinking synchronously on the caller's thread, so a caller that
                // is on the UI thread needs a progress that pumps messages, or Bloom will be frozen
                // for the whole (potentially minutes-long) shrink. Today no UI-thread caller passes
                // a real progress: "Update Book" (CollectionModel.BringBookUpToDateAsync) and the
                // automatic page layout update both run BookProcessor.ProcessBook on a worker thread
                // behind the React progress dialog, and DoUpdatesOfAllBooks runs on
                // ProgressDialogBackground's worker, so all of them arrive here with InvokeRequired
                // true and simply use the progress they were given. A future UI-thread caller
                // passing a progress that does not pump would need the dialog branch below instead.
                var haveSomewhereToReport = progress != null && !(progress is NullProgress);
                var shell = Shell.GetShellOrOtherOpenForm();
                // shell is null when no window is open at all -- the bulk-upload and hydrate CLI
                // commands. There is nothing to show a dialog on and no thread affinity to respect,
                // so use the caller's progress like any other off-the-UI-thread case.  NullProgress
                // is used if the caller did not pass one.
                if (
                    Program.RunningUnitTests
                    || haveSomewhereToReport
                    || shell == null
                    || shell.InvokeRequired
                )
                {
                    if (progress == null)
                        progress = new NullProgress();
                    try
                    {
                        ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                            FolderPath,
                            new List<string>(),
                            progress
                        );
                    }
                    catch (Exception e)
                    {
                        ReportShrinkFailure(e, progress);
                        success = false;
                    }
                }
                else
                {
                    // InvokeRequired was false, so we are on the shell's own thread and may create
                    // the dialog right here; no marshalling needed.
                    success = ShrinkImagesBehindProgressDialog();
                }
            }
            if (success)
                Dom.UpdateMetaElement("mediaMaintenanceLevel", "1");
            else
                _mediaLevel1ShrinkFailed = true;
        }

        /// <summary>
        /// Shrink this book's overlarge images behind our own "Updating Image Files" dialog, which runs
        /// the work on a background worker so Bloom stays responsive while it happens. Must be called
        /// on the UI thread: WinForms does not allow creating a Form anywhere else.
        /// </summary>
        /// <remarks>
        /// ProgressDialogBackground never reads RunWorkerCompletedEventArgs.Error, so an exception
        /// thrown by the work would otherwise disappear and we would carry on and record the book as
        /// migrated when its images were not in fact shrunk -- permanently, since the level is never
        /// revisited. So capture it, log it, and return false here, which both records the failure in
        /// the log and leaves mediaMaintenanceLevel alone, so the shrink is attempted again next time.
        /// </remarks>
        /// <returns>True if the images were successfully shrunk; otherwise, false.</returns>
        private bool ShrinkImagesBehindProgressDialog()
        {
            Exception errorInWorker = null;
            using (var dlg = new ProgressDialogBackground())
            {
                dlg.Text = "Updating Image Files";
                dlg.ShowAndDoWork(
                    (dialogProgress, args) =>
                    {
                        try
                        {
                            ImageUtils.FixSizeAndTransparencyOfImagesInFolder(
                                FolderPath,
                                new List<string>(),
                                dialogProgress
                            );
                        }
                        catch (Exception e)
                        {
                            errorInWorker = e;
                        }
                    }
                );
            }
            if (errorInWorker != null)
            {
                // No progress to report to: we only take this branch when the caller had none.
                ReportShrinkFailure(errorInWorker);
                return false;
            }
            return true;
        }

        /// <summary>
        /// Report a failed image shrink, in every place that has somewhere to report it.
        /// </summary>
        /// <remarks>
        /// The toast is passive on purpose: the book still works, its pictures are merely left large,
        /// and we will try again next time, so this is not worth interrupting the user for. Note that
        /// writing to the caller's progress must not use WriteError: ProgressDialogForeground shows a
        /// modal "There was a problem performing that operation" when its progress records an error,
        /// which would defeat the point of reporting this passively.
        /// </remarks>
        /// <param name="error">The failure to report. Logged whole, so the stack trace and any inner
        /// exception survive; the message alone often does not even name the offending file.</param>
        /// <param name="progress">The caller's progress, if it had one. Without this, an operation
        /// that is already showing the user a progress box would appear to have finished cleanly.</param>
        private void ReportShrinkFailure(Exception error, IProgress progress = null)
        {
            var message = LocalizationManager.GetString(
                "ImageUtils.ShrinkingImagesFailed",
                "Bloom could not make this book's pictures smaller. It will try again the next time the book is updated."
            );
            progress?.WriteWarning(message);
            NonFatalProblem.Report(
                ModalIf.None,
                PassiveIf.All,
                message,
                "Shrinking images failed in " + FolderPath,
                exception: error
            );
        }

        private int GetMaintenanceLevel()
        {
            var levelString = Dom.GetMetaValue("maintenanceLevel", "0");
            if (!int.TryParse(levelString, out int level))
                level = 0;
            return level;
        }

        public void CaptureInitialStateForMigration()
        {
            _preMigrationOutsideFrontCover = null;
            if (GetMaintenanceLevel() >= 14)
                return;

            var outsideFrontCover = Dom.SafeSelectNodes(
                    "//body//div[contains(@class,'bloom-page') and contains(@class,'outsideFrontCover')]"
                )
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            if (outsideFrontCover == null || !outsideFrontCover.HasClass("cover-is-image"))
                return;

            _preMigrationOutsideFrontCover = outsideFrontCover.CloneNode(true) as SafeXmlElement;
        }

        public void RestoreStuffBeforeMigration()
        {
            if (_preMigrationOutsideFrontCover == null)
                return;

            var currentOutsideFrontCover = Dom.SafeSelectNodes(
                    "//body//div[contains(@class,'bloom-page') and contains(@class,'outsideFrontCover')]"
                )
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            if (currentOutsideFrontCover == null)
                return;

            var preservedMarginBox = GetMarginBox(_preMigrationOutsideFrontCover);
            var currentMarginBox = GetMarginBox(currentOutsideFrontCover);
            if (preservedMarginBox == null || currentMarginBox == null)
                return;

            while (currentMarginBox.HasChildNodes)
                currentMarginBox.RemoveChild(currentMarginBox.ChildNodes[0]);

            var preservedChildren = preservedMarginBox.ChildNodes.Cast<SafeXmlNode>().ToList();
            foreach (var child in preservedChildren)
            {
                currentMarginBox.AppendChild(
                    currentMarginBox.OwnerDocument.ImportNode(child, true)
                );
            }
        }

        /// <summary>
        /// Bloom 4.9 and later (a bit later than the above 4.9 and therefore a separate maintenance
        /// level) will only put comical-generated svgs in Bloom imageContainers if they are
        /// non-transparent. Since our test for whether a book is Comical for Publishing restrictions
        /// will now be a simple scan for these svgs, we here remove legacy svgs whose bubble style
        /// was "none", implying transparency.
        /// In Bloom 5.0, we renamed the Comic Tool -> Overlay Tool (and to Canvas Tool in Bloom 6.3),
        /// but "comical" refers to the comical.js npm project which creates the svgs.
        /// This does nothing if maintenanceLevel indicates it has already been done.
        /// </summary>
        public void MigrateToLevel2RemoveTransparentComicalSvgs()
        {
            if (GetMaintenanceLevel() >= 2)
                return;

            var comicalSvgs = Dom.SafeSelectNodes(ComicalXpath).Cast<SafeXmlElement>();
            var elementsToSave = new HashSet<SafeXmlElement>();
            foreach (var svgElement in comicalSvgs)
            {
                var bloomCanvas = svgElement.ParentNode; // bloom-canvas div (not gonna be null)
                // Since this migration comes before the canvas-element migration, we have to look for the
                // old class here. Not using any constant, because this should never change, however we later rename things.
                var canvasElementDivs = bloomCanvas.SafeSelectNodes(
                    "div[contains(@class, 'bloom-textOverPicture')]"
                );
                if (canvasElementDivs == null) // unlikely, but maybe possible
                    continue;

                foreach (var canvasElement in canvasElementDivs)
                {
                    var bubbleData = canvasElement.GetAttribute("data-bubble");
                    if (string.IsNullOrEmpty(bubbleData))
                        continue;
                    var jsonObject = HtmlDom.GetJsonObjectFromDataBubble(bubbleData);
                    if (jsonObject == null)
                        continue; // only happens if it fails to parse the "json"
                    var style = HtmlDom.GetStyleFromDataBubbleJsonObj(jsonObject);
                    if (style == "none")
                        continue;
                    elementsToSave.Add(svgElement);
                    break;
                }
            }

            // Now delete the SVGs that only have canvas elements of style 'none'.
            var dirty = false;
            foreach (var svgElement in comicalSvgs.ToArray())
            {
                if (!elementsToSave.Contains(svgElement))
                {
                    svgElement.ParentNode.RemoveChild(svgElement);
                    dirty = true;
                }
            }

            if (dirty)
            {
                try
                {
                    Save();
                }
                catch (UnauthorizedAccessException e)
                {
                    ShowAccessDeniedErrorReport(e);
                }
            }
            Dom.UpdateMetaElement("maintenanceLevel", "2");
        }

        public void MigrateToLevel3PutImgFirst()
        {
            if (GetMaintenanceLevel() >= 3)
                return;

            // Make sure that in every image container (at level 3 this includes what we now call bloom canvases;
            // that migration is level 7), the first element is the img.
            // This is important because, since 5.4, we don't use a z-index to put canvas elements above the base image
            // (so the outer image container (since level 7 bloom-canvas) does not become a stacking context, so we can use
            // z-index on its children to put them above the comicaljs canvas),
            // which means we depend on the img being first to make sure the canvas elements are on top of it.
            // (I'm not sure we ever created situations where the img was not first, but now it's vital,
            // so I added this maintenance to make sure of it.)
            var imageContainers = Dom.SafeSelectNodes(
                    "//*[contains(@class, 'bloom-imageContainer')]"
                )
                .Cast<SafeXmlElement>();
            foreach (var ic in imageContainers)
            {
                var firstImage = ic.ChildNodes.FirstOrDefault(x =>
                    x is SafeXmlElement && ((SafeXmlElement)x).Name == "img"
                );
                if (firstImage == null)
                    continue;
                var firstElement = ic.ChildNodes.FirstOrDefault(x => x is SafeXmlElement);
                if (firstElement != firstImage)
                {
                    ic.InsertBefore(firstImage, firstElement);
                }
            }

            // We only want to update the maintenance level if we finished the job.
            Dom.UpdateMetaElement("maintenanceLevel", "3");
        }

        public CollectionSettings CollectionSettings => _collectionSettings;

        /// <summary>
        /// Move the book in the specified folder to a name that is safe (especially for DropBox)
        /// </summary>
        /// <returns>path to book folder</returns>
        public static string MoveBookToSafeName(string oldBookFolder)
        {
            var fileName = Path.GetFileName(oldBookFolder);
            var goodName = SanitizeNameForFileSystem(fileName);
            if (goodName == fileName)
                return oldBookFolder; // no need to change.
            var goodPath = Path.Combine(Path.GetDirectoryName(oldBookFolder), goodName);
            return MoveBookToAvailableName(oldBookFolder, goodPath);
        }

        /// <summary>
        /// Move the book at the specified location to a similar location that is not in use.
        /// </summary>
        /// <returns>The path to the new book folder</returns>
        public static string MoveBookToAvailableName(
            string oldBookFolder,
            string desiredPath = null
        )
        {
            if (desiredPath == null)
                desiredPath = oldBookFolder;
            // not passing an instanceId here. Although we usually like to use the book's
            // own instanceId when necessary to make a unique folder name if possible, the
            // uses of this method mostly involve moving an existing book. That makes it
            // at least somewhat likely that someone somewhere might already be using that
            // instanceId in a name. So a brand new one makes for more uniqueness.
            // Since we're not making a copy we will use a shorter separator
            var newPathForExtraBook = BookStorage.GetAvailableDirectoryPath(
                desiredPath,
                null,
                " - "
            );
            SIL.IO.RobustIO.MoveDirectory(oldBookFolder, newPathForExtraBook);
            var extraBookPath = Path.Combine(
                newPathForExtraBook,
                Path.ChangeExtension(Path.GetFileName(oldBookFolder), "htm")
            );
            // This will usually succeed, since it is standard to name the book the same as the folder.
            // But if it doesn't, we can't move it, so it seems worth a check.
            // (And if we change our minds about keeping them in sync, this will be one less place to fix.)
            if (RobustFile.Exists(extraBookPath))
                RobustFile.Move(
                    extraBookPath,
                    Path.Combine(
                        newPathForExtraBook,
                        Path.ChangeExtension(Path.GetFileName(newPathForExtraBook), "htm")
                    )
                );
            return newPathForExtraBook;
        }

        /// <summary>
        /// Save a copy of the specified book in the a folder %temp%/bloom pre-import backups.
        /// Generate a unique name for the backup as necessary, and return its full path.
        /// </summary>
        public static string SaveCopyBeforeImportOverwrite(string bookFolder)
        {
            string origFileName = Path.GetFileName(bookFolder);
            var parentFolder = Path.Combine(Path.GetTempPath(), "bloom pre-import backups");
            var destPath = GetUniqueFileName(parentFolder, origFileName, ".bloomSource");
            Directory.CreateDirectory(parentFolder);
            var zipFile = new BloomZipFile(destPath);
            zipFile.AddDirectory(bookFolder, bookFolder.Length + 1, null, null);
            zipFile.Save();

            return destPath;
        }

        /// <summary>
        /// Put the book folder back as SaveCopyBeforeImportOverwrite saved it. Each file in the backup
        /// that is missing or different is written back; one that is still the same is left alone,
        /// so a file nothing changed keeps its attributes (a read-only thumbnail.png is how a user
        /// marks a custom thumbnail that Bloom must not regenerate). Then the files such a backup
        /// would hold that this one doesn't (ones added since it was made) are deleted. Writing first
        /// means that a failure partway leaves no file missing. What a backup leaves out (hidden and
        /// system files, the AI Image Editor's folder) is not touched.
        /// </summary>
        public static void RestoreFromPreImportBackup(string bookFolder, string backupPath)
        {
            var filesNotInBackup = BloomZipFile.GetEntryNamesForDirectory(bookFolder);
            // Retrying is safe: a second pass skips the files the first one already wrote back.
            RetryUtility.Retry(() =>
            {
                using (var zipFile = new ICSharpCode.SharpZipLib.Zip.ZipFile(backupPath))
                {
                    foreach (ICSharpCode.SharpZipLib.Zip.ZipEntry entry in zipFile)
                    {
                        if (!entry.IsFile)
                            continue;
                        filesNotInBackup.Remove(entry.Name);
                        var path = Path.Combine(bookFolder, entry.Name);
                        if (RobustFile.Exists(path))
                        {
                            if (IsSameAsZipEntry(path, entry))
                                continue;
                            MakeWritable(path);
                        }
                        Directory.CreateDirectory(Path.GetDirectoryName(path));
                        using (var input = zipFile.GetInputStream(entry))
                        using (var output = RobustFile.Create(path))
                            input.CopyTo(output);
                    }
                }
            });
            foreach (var name in filesNotInBackup)
            {
                var path = Path.Combine(bookFolder, name);
                MakeWritable(path);
                RobustFile.Delete(path);
            }
        }

        /// <summary>
        /// Whether the file holds exactly what the zip entry does (same length and checksum).
        /// </summary>
        private static bool IsSameAsZipEntry(
            string path,
            ICSharpCode.SharpZipLib.Zip.ZipEntry entry
        )
        {
            if (new FileInfo(path).Length != entry.Size)
                return false;
            var crc = new ICSharpCode.SharpZipLib.Checksum.Crc32();
            var buffer = new byte[81920];
            using (var stream = RobustFile.OpenRead(path))
            {
                int count;
                while ((count = stream.Read(buffer, 0, buffer.Length)) > 0)
                    crc.Update(new ArraySegment<byte>(buffer, 0, count));
            }
            return crc.Value == entry.Crc;
        }

        /// <summary>
        /// Clear the file's read-only flag so it can be replaced or deleted.
        /// </summary>
        private static void MakeWritable(string path)
        {
            RobustFile.SetAttributes(
                path,
                RobustFile.GetAttributes(path) & ~FileAttributes.ReadOnly
            );
        }

        // These are files that should never be searched for outside of the book folder, should not be cached, etc.
        // One might think these could be the default, and we could instead specify other types, but
        // that isn't how this code base has evolved. So I'm just trying to gather in one place this list
        // that had become scattered around (and inconsistent).
        // JohnT: I don't like JohnH's name for this, but we couldn't agree on a better one. My read on the thing they
        // have in common is that they store something that is specific to the particular book (though customCollectionStyles.css
        // is shared across the collection, and branding with other books in that branding). So we do NOT want
        // to update them from the latest version of Bloom (except branding.css is updated to match the currently
        // selected branding from data that is part of Bloom).
        public readonly static string[] CssFilesThatAreDynamicallyUpdated =
        {
            "branding.css",
            "defaultLangStyles.css",
            "customCollectionStyles.css",
            "appearance.css",
            "customBookStyles.css",
            "customBookStyles2.css",
        };

        /// <summary>
        /// These are CSS files that are part of the Bloom installation, and are not expected to change at runtime.
        /// They should be part of every Bloom book file/DOM.
        /// Things like editMode.css, previewMode.css that are only in DOMs used for a particular purpose should NOT be here.
        /// Things in CssFilesThatAreDynamicallyUpdated, where information could be lost if we
        /// copy the installed version over the current version, should NOT be here.
        /// </summary>
        /// <returns></returns>
        public string[] getMinimalCssFilesFromInstallThatDoNotChangeAtRuntime()
        {
            return new string[] { this.BookInfo.AppearanceSettings.BasePageCssName, "origami.css" };
        }

        /// <summary>
        /// Should we look for customCollectionStyles.css in the book folder itself, or in the parent folder?
        /// Normally we look in the parent folder, but if we are making a bloomPub or similar copy,
        /// we copy it into the book folder itself, and that's where we should look.
        /// </summary>
        public bool LinkToLocalCollectionStyles { get; set; }

        public class CannotHarvestException : ApplicationException
        {
            public CannotHarvestException(string message)
                : base(message) { }
        }

        /// <summary>
        /// Migrate to the new appearance system if we haven't already tried to do so.
        /// </summary>
        public void MigrateToLevel4UseAppearanceSystem()
        {
            // The only case where this should be called and the book is not saveable is
            // preparing a temporary book to be used as source for the add page dialog.
            // We can live without the appearance system migration for that case, and since
            // this migration involves writing files, we don't want to do it.
            if (!BookInfo.IsSaveable)
                return;
            if (GetMaintenanceLevel() >= 4)
                return;

            if (
                Program.RunningHarvesterMode
                && !LegacyThemeCanBeUsed
                && !HarvesterMayConvertToDefaultTheme
            )
            {
                throw new CannotHarvestException(
                    "This book cannot currently be harvested, since it is not migrated to the appearance system and cannot use legacy theme."
                );
            }

            var cssFiles = GetCssFilesToCheckForAppearanceCompatibility(true);
            var substituteCssPath = BookInfo.AppearanceSettings.GetThemeAndSubstituteCss(
                cssFiles,
                Dom
            );
            if (substituteCssPath != null)
            {
                var destPath = Path.Combine(FolderPath, "customBookStyles2.css");
                // if we're doing an automatic substitution, we don't expect there to be a customBookStyles2.css already,
                // since substitution is used when the source book is NOT in the new appearance format, while
                // customBookStyles2.css is only supported in that format.
                RobustFile.Copy(substituteCssPath, destPath, false);
            }
            else
            {
                // if there wasn't a substitute, we may have chosen legacy theme.
                // That might be disabled by xmatter, but we'll handle that later in
                // EnsureUpToDate.
            }

            // This would happen as a side effect of saving the book at the end of updating it, but
            // we need it to happen before we re-initialize the settings and UpdateSupportFiles so
            // that the settings knows it is consistent with the state of things on disk, which allows
            // the right links to be made and the right files copied to the book folder.
            BookInfo.AppearanceSettings.WriteToFolder(FolderPath);

            Dom.UpdateMetaElement("maintenanceLevel", "4");
        }

        // The stylesheet of our Games template, which every book with a game page links to.
        // The 4 is for the fourth generation of Bloom games.
        internal const string kGamesCssName = "Games4.css";

        // What that stylesheet is called in Blooms that do not have the 2027 games.
        private const string kOldGamesCssName = "Games.css";

        /// <summary>
        /// Makes a book that links to Games.css link to Games4.css instead. UpdateSupportFiles()
        /// then puts the new file in the book folder and removes the old one. The two names keep a
        /// Bloom without the 2027 games, such as the harvester's, from replacing the book's copy with
        /// its own Games.css, which lacks the rules that those games need.
        /// This has no maintenance level, because such a Bloom links the book to Games.css again when
        /// the user adds a game page there.
        /// </summary>
        public void MoveToGames4Stylesheet()
        {
            if (!HasStylesheetLink(kOldGamesCssName))
                return;
            EnsureDoesNotHaveLinkToStyleSheet(Dom, kOldGamesCssName);
            Dom.EnsureStylesheetLinks(kGamesCssName);
        }

        private bool HasStylesheetLink(string fileName)
        {
            return Dom.SelectSingleNode(
                    $"/html/head/link[@rel='stylesheet' and @href='{fileName}']"
                ) != null;
        }

        /// <summary>
        /// This method is a place to do any back migrations that are needed to make a newer
        /// version of a Bloom book work with this one. Keeping the code that we used in 6.0
        /// and 6.1, though we won't need it in 6.2 until there is some later version that
        /// creates such a need.
        /// If you implement a back-migration, you must also modify GetHtmlMessageIfFeatureIncompatibility
        /// to not complain if the only breaking changes are ones we can back-migrate.
        /// </summary>
        public void DoBackMigrations()
        {
            //if (GetMaintenanceLevel() <= kMaintenanceLevel)
            //    return;
            //var breakingFeatureRequirements = GetBreakingFeatureRequirements();
            // Handle the back migrations this version of Bloom knows about, in the proper reverse order.
            // Back migrations should not be merged to later versions.
            // If you add a new back migration, you must also modify GetHtmlMessageIfFeatureIncompatibility
            // to not complain if the only breaking changes are ones we can back-migrate.
            // Also, each back migration has the potential to cause problems since the corresponding forward
            // migration is likely to be run again. Make sure that each migration that might be re-run will
            // not cause problems if it is run repeatedly, and comment it to reinforce this.
            // if (breakingFeatureRequirements.Any(fr => fr.FeatureId == "bloomCanvas"))
            // {
            //     MigrateBackFromLevel7BloomCanvas();
            // }
            // if (breakingFeatureRequirements.Any(fr => fr.FeatureId == "canvasElement"))
            // {
            //     MigrateBackFromLevel5CanvasElement();
            // }
        }

        private void MigrateClassName(string oldClassName, string newClassName)
        {
            var elements = Dom.SafeSelectNodes($"//*[contains(@class, '{oldClassName}')]")
                .Cast<SafeXmlElement>()
                .ToList();
            foreach (var element in elements)
            {
                element.SetAttribute(
                    "class",
                    element.GetAttribute("class").Replace(oldClassName, newClassName)
                );
            }
        }

        private void MigrateAttributeName(string oldAttrName, string newAttrName)
        {
            var elements = Dom.SafeSelectNodes($"//*[@{oldAttrName}]")
                .Cast<SafeXmlElement>()
                .ToList();
            foreach (var element in elements)
            {
                element.SetAttribute(newAttrName, element.GetAttribute(oldAttrName));
                element.RemoveAttribute(oldAttrName);
            }
        }

        /// <summary>
        /// Change the class bloom-textOverPicture to bloom-canvas-element, and hasOverlay to bloom-has-canvas-element,
        /// and replace the attribute data-bubble-id with data-draggable-id
        /// </summary>
        ///<remarks>Because version 6.0 and 6.1 have been given back-migration code, maintenance level can
        /// revert (currently to 4 from at least 7) resulting in this migration running multiple times.
        /// The code must handle this. The class-name changes will need re-doing, since the back-migration
        /// reverts them. data-draggable-id should not be affected; 6.0 and 6.1 do not use or mess with these.</remarks>
        public void MigrateToLevel5CanvasElement()
        {
            if (GetMaintenanceLevel() >= 5)
                return;
            MigrateClassName("bloom-textOverPicture", HtmlDom.kCanvasElementClass);
            MigrateClassName("hasOverlay", "bloom-has-canvas-element");
            // Note: this is deliberately not inverted in the 6.1 back-migration, since it is
            // only used in earlier 6.2's.
            MigrateAttributeName("data-bubble-id", "data-draggable-id");
            Dom.UpdateMetaElement("maintenanceLevel", "5");
        }

        /// <summary>
        /// Older activities are brought more in line with the newer games by making sure each has a data-activity
        /// and a data-tool-id and one of the game-theme classes
        /// </summary>
        /// <remarks>Because version 6.0 and 6.1 have been given back-migration code, maintenance level can
        /// revert (currently to 4 from at least 7) resulting in this migration running multiple times.
        /// The code must handle this. It's not a problem for the data-activity and data-tool-id values,
        /// as repeated migrations will just set it to the same thing. But on the game-theme, we could
        /// easily overwrite the theme the user has chosen. For this reason, a game theme is only added
        /// if the page does not already have one.</remarks>
        public void MigrateToLevel6LegacyActivities()
        {
            if (GetMaintenanceLevel() >= 6)
                return;
            var quizzes = Dom.SafeSelectNodes(
                "//div[contains(@class, 'simple-comprehension-quiz')]"
            );
            foreach (SafeXmlElement quiz in quizzes)
            {
                // Yes, the data-activity is different from the class name.  See BL-14450.
                // bloom-player uses "simple-checkbox-quiz" as its id for this game/activity.
                quiz.SetAttribute("data-activity", "simple-checkbox-quiz");
            }
            var choices = Dom.SafeSelectNodes("//div[@data-activity = 'simple-dom-choice']");

            void MigrateList(SafeXmlNode[] choices, string newClass)
            {
                foreach (SafeXmlElement elt in choices)
                {
                    elt.SetAttribute("data-tool-id", "game");
                    // In case this runs on something that's already migrated, don't change an existing theme.
                    if (
                        !elt.GetClasses()
                            .Any(x => x.StartsWith("game-theme", StringComparison.Ordinal))
                    )
                    {
                        // This is the theme (once called 'legacy') that looks most like the old version
                        // of these games...in fact we tried hard to make it identical.
                        elt.AddClass(newClass);
                    }
                }
            }

            MigrateList(quizzes, "game-theme-red-on-white");
            MigrateList(choices, "game-theme-white-and-orange-on-blue");
            Dom.UpdateMetaElement("maintenanceLevel", "6");
        }

        /// <summary>
        /// Remove the "enterprise-only" class on all pages that have it.
        /// </summary>
        public void MigrateToLevel8RemoveEnterpriseOnly()
        {
            if (GetMaintenanceLevel() >= 8)
                return;
            var enterpriseOnlyPages = Dom.SafeSelectNodes(
                "//div[contains(@class, 'enterprise-only')]"
            );
            foreach (SafeXmlElement page in enterpriseOnlyPages)
            {
                page.RemoveClass("enterprise-only");
            }
            Dom.UpdateMetaElement("maintenanceLevel", "8");
        }

        /// <summary>
        /// At least one user was using extremely long names for widget folders, resulting in
        /// path lengths that were too long for Windows to handle. This migration truncates
        /// any such folder names to 50 characters, and updates the src attribute of the iframe.
        /// </summary>
        public void MigrateToLevel9TruncateWidgetPaths()
        {
            if (GetMaintenanceLevel() >= 9)
                return;
            var widgetIframes = Dom.SafeSelectNodes(
                "//div[contains(@class, 'bloom-widgetContainer')]/iframe[starts-with(@src,'activities/')]"
            );
            foreach (SafeXmlElement iframe in widgetIframes)
            {
                var rawSrc = iframe.GetAttribute("src");
                var fullEncodedSrc = UrlPathString.CreateFromUrlEncodedString(rawSrc);
                var fullDecodedSrc = fullEncodedSrc.NotEncoded;
                var originalFolderName = Path.GetFileName(Path.GetDirectoryName(fullDecodedSrc));
                var originalFileName = Path.GetFileName(fullDecodedSrc);
                if (originalFolderName.Length <= 50)
                    continue;
                var truncatedFolderName = originalFolderName.Substring(0, 50).Trim();
                var originalFolderPath = Path.Combine(FolderPath, "activities", originalFolderName);
                var truncatedFolderPath = Path.Combine(
                    FolderPath,
                    "activities",
                    truncatedFolderName
                );
                var suffix = 1;
                while (Directory.Exists(truncatedFolderPath))
                {
                    // This is very unlikely, but if it happens, we want to avoid overwriting
                    // the existing folder. So we just add a character and try again.
                    truncatedFolderPath = Path.Combine(
                        FolderPath,
                        "activities",
                        truncatedFolderName + suffix.ToString()
                    );
                    suffix++;
                }
                RobustIO.MoveDirectory(originalFolderPath, truncatedFolderPath);
                var newEncodedSrc = UrlPathString.CreateFromUnencodedString(
                    $"activities/{Path.GetFileName(truncatedFolderPath)}/{originalFileName}"
                );
                var newRawSrc = newEncodedSrc.UrlEncodedForHttpPath;
                iframe.SetAttribute("src", newRawSrc);
            }
            Dom.UpdateMetaElement("maintenanceLevel", "9");
        }

        // See BL-15478 and linked issues.
        // We have discovered books out in the wild which have a structure like
        //   <div style="bottom: 77.5%;" class="split-pane-component marginBox">
        //      <div style="min-height: 40px;" class="split-pane horizontal-percent">
        // Somehow 5.6 handled displaying these OK, but 6.0+ do not.
        // I don't know that we ever fixed a specific bug which prevents this structure from occurring,
        // but we can't reproduce it now, so we're doing a one-time migration on the hope that it
        // isn't possible anymore.
        // Note that it *is* possible with current Bloom (6.3) to get a marginBox with split-pane-component class.
        // That only requires something like: create picture-only page, split the page by adding a pane on the bottom,
        // remove the top pane. But that isn't enough to cause a problem because 1) there is no bottom/left style added
        // and 2) the next level down from marginBox/split-pane-component is split-pane-component-inner, not split-pane.
        public void FixProblematicSplitPaneMarginBoxes()
        {
            // We want any marginBox which has both marginBox and split-pane-component classes,
            // but only if they also have a direct child div with split-pane class.
            // Note, this single xpath is more efficient than using some combination of methods like HasClass().
            var marginBoxNodes = Dom.SafeSelectNodes(
                    "//div[contains(concat(' ', normalize-space(@class), ' '), ' marginBox ') and contains(concat(' ', normalize-space(@class), ' '), ' split-pane-component ') and child::div[contains(concat(' ', normalize-space(@class), ' '), ' split-pane ')]]"
                )
                .Cast<SafeXmlElement>();
            foreach (var marginBox in marginBoxNodes)
            {
                marginBox.RemoveClass("split-pane-component");
                var style = marginBox.GetOptionalStringAttribute("style", null);
                if (string.IsNullOrWhiteSpace(style))
                    continue;
                var styleSegments = style
                    .Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries)
                    .Select(s => s.Trim())
                    .Where(s => !string.IsNullOrEmpty(s))
                    .ToArray();
                var styleSegmentsToKeep = styleSegments
                    .Where(s => !s.StartsWith("bottom", StringComparison.OrdinalIgnoreCase))
                    // I don't think we've seen the situation with left (vertical split) in the wild,
                    // but if it happens, it would cause the same kind of problem.
                    .Where(s => !s.StartsWith("left", StringComparison.OrdinalIgnoreCase))
                    .ToArray();
                if (styleSegmentsToKeep.Length == styleSegments.Length)
                    continue;
                if (styleSegmentsToKeep.Length > 0)
                    marginBox.SetAttribute("style", string.Join("; ", styleSegmentsToKeep));
                else
                    marginBox.RemoveAttribute("style");
            }
        }

        /// <summary>
        /// pages with class QuizHeader-style or Prompt-style change to GameHeader-style.
        /// Review: if there is a non-standard definition for one of those styles, should we
        /// migrate that, or at least whatever is non-standard in it, to GameHeader-style?
        /// Thinking that is too much work.
        /// Should we remove the definitions of QuizHeader-style and Prompt-style?
        /// We might be glad of them if by any chance the book gets opened in 6.1?
        /// Also just seems more trouble than it's worth.
        /// </summary>
        public void MigrateToLevel10GameHeader()
        {
            if (GetMaintenanceLevel() >= 10)
                return;
            var oldQuizPages = Dom.SafeSelectNodes("//div[contains(@class, 'QuizHeader-style')]");
            foreach (SafeXmlElement page in oldQuizPages)
            {
                page.RemoveClass("QuizHeader-style");
                page.AddClass("GameHeader-style");
            }
            var oldPromptPages = Dom.SafeSelectNodes("//div[contains(@class, 'Prompt-style')]");
            foreach (SafeXmlElement page in oldPromptPages)
            {
                page.RemoveClass("Prompt-style");
                page.AddClass("GameHeader-style");
            }
            Dom.UpdateMetaElement("maintenanceLevel", "10");
        }

        // Migration level 11 is not used because we decided the operation in question wasn't
        // needed. Migration 12 was introduced before miration 11 could be removed, and then
        // migration 13 was also introduced before it could be removed.  So we decided just to
        // skip 11 rather than renumber and risk losing needed migrations for some books.

        /// <summary>
        /// In 6.2, set pageNumber-show to false if the user wanted to hide the page numbers via
        /// Appearance Settings. In 6.3, we introduce page number position appearance settings
        /// which then automatically set pageNumber-show as appropriate. So for any books that
        /// had pageNumber-show false in 6.2, we want to set pageNumber-position to Hidden
        /// (otherwise it will default to Automatic which is visible)
        /// </summary>
        public void MigrateToLevel12PageNumberPosition()
        {
            if (GetMaintenanceLevel() >= 12)
                return;

            var path = Path.Combine(FolderPath, "appearance.json");
            if (!RobustFile.Exists(path))
                return; // or throw??
            var json =
                JsonConvert.DeserializeObject<ExpandoObject>(RobustFile.ReadAllText(path))
                as IDictionary<string, object>;
            if (
                json.ContainsKey(AppearanceSettings.kPageNumberShowVar)
                && json[AppearanceSettings.kPageNumberShowVar].Equals(false)
            )
            {
                json[AppearanceSettings.kPageNumberPositionVar] = AppearanceSettings
                    .PageNumberPosition
                    .Hidden;
                BookInfo.AppearanceSettings.UpdateFromJson(JsonConvert.SerializeObject(json));
                BookInfo.AppearanceSettings.WriteToFolder(FolderPath);
                BookInfo.AppearanceSettings.WriteCssToFolder(FolderPath);
            }
            Dom.UpdateMetaElement("maintenanceLevel", "12");
        }

        public void MigrateToLevel13SplitPaneMarginBoxes()
        {
            if (GetMaintenanceLevel() >= 13)
                return;

            FixProblematicSplitPaneMarginBoxes();

            Dom.UpdateMetaElement("maintenanceLevel", "13");
        }

        public void MigrateToLevel14CoverIsImageToCustomLayout(BookData bookData)
        {
            if (GetMaintenanceLevel() >= 14)
                return;

            var hadLegacyCoverSetting =
                BookInfo.AppearanceSettings.TryGetBooleanPropertyValue(
                    AppearanceSettings.kLegacyCoverIsImageKey,
                    out var legacyCoverSettingValue
                ) && legacyCoverSettingValue;
            BookInfo.AppearanceSettings.Properties.Remove(
                AppearanceSettings.kLegacyCoverIsImageKey
            );

            if (hadLegacyCoverSetting)
            {
                var outsideFrontCover = Dom.SafeSelectNodes(
                        "//body//div[contains(@class,'bloom-page') and contains(@class,'outsideFrontCover')]"
                    )
                    .Cast<SafeXmlElement>()
                    .FirstOrDefault();
                if (outsideFrontCover != null)
                {
                    outsideFrontCover.RemoveClass("cover-is-image");
                    outsideFrontCover.AddClass("bloom-customLayout");

                    if (
                        outsideFrontCover.HasClass("bloom-customLayout")
                        && !string.IsNullOrEmpty(
                            outsideFrontCover.GetAttribute("data-custom-layout-id")
                        )
                    )
                    {
                        var onePageDom = new HtmlDom("<html><head></head><body></body></html>");
                        onePageDom.Body.AppendChild(
                            onePageDom.RawDom.ImportNode(outsideFrontCover, true)
                        );
                        bookData.SuckInDataFromEditedDom(onePageDom, BookInfo);
                    }
                }
            }

            Dom.UpdateMetaElement("maintenanceLevel", "14");
        }

        /// <summary>
        /// This method reduces the list of features to the most specific one, based largely on the
        /// subscription tier.  If there are multiple features that are at the same subscription
        /// tier, then either the first one at that level is kept, or at the Pro tier, Game is
        /// preferred over Canvas, and Canvas is preferred over everything else.
        /// </summary>
        private void ReduceListToMainFeature(List<FeatureName> featureList)
        {
            if (featureList.Count <= 1)
                return; // life is simple
            // We want to keep the most specific feature, so we look for the highest subscription tier.
            // If we get down to the Pro tier, then we know that Game is more specific than Canvas,
            // and Canvas is more specific than the other features.
            var enterpriseFeatures = featureList.FindAll(x =>
                FeatureRegistry
                    .Features.FindAll(y =>
                        y.Feature == x && y.SubscriptionTier == SubscriptionTier.Enterprise
                    )
                    .Count > 0
            );
            if (enterpriseFeatures.Count > 0)
            {
                featureList.RemoveAll(x => x != enterpriseFeatures[0]);
                return;
            }
            var communityFeatures = featureList.FindAll(x =>
                FeatureRegistry
                    .Features.FindAll(y =>
                        y.Feature == x && y.SubscriptionTier == SubscriptionTier.LocalCommunity
                    )
                    .Count > 0
            );
            if (communityFeatures.Count > 0)
            {
                featureList.RemoveAll(x => x != communityFeatures[0]);
                return;
            }
            var proFeatures = featureList.FindAll(x =>
                FeatureRegistry
                    .Features.FindAll(y =>
                        y.Feature == x && y.SubscriptionTier == SubscriptionTier.Pro
                    )
                    .Count > 0
            );
            if (proFeatures.Count > 0)
            {
                // Game overlaps with Canvas, but Game is more specific.
                if (featureList.Contains(FeatureName.Game))
                    featureList.RemoveAll(x => x != FeatureName.Game);
                // If Canvas overlaps with anything else, choose Canvas.
                else if (featureList.Contains(FeatureName.Canvas))
                    featureList.RemoveAll(x => x != FeatureName.Canvas);
                else
                    featureList.RemoveAll(x => x != proFeatures[0]);
                return;
            }
            // featureList is all at the basic tier, which I don't think can happen, but if it does,
            // we just take the first one.
            featureList.RemoveRange(1, featureList.Count - 1);
        }

        /// <summary>
        /// Change the class bloom-imageContainer to bloom-canvas, but only for top-level image containers,
        /// that is, those that do not have an ancestor with that class. (This migration came about because
        /// we realized that what started out as "image containers" had come to contain many other kinds of
        /// canvas elements, and no longer directly contain an image in edit mode, and sometimes contain
        /// other image containers, and bugs were happening as code and CSS rules intended to apply to one
        /// level of image container were accidentally affecting the others.)
        /// </summary>
        ///<remarks>Because version 6.0 and 6.1 have been given back-migration code, maintenance level can
        /// revert (currently to 4 from at least 7) resulting in this migration running multiple times.
        /// The code must handle this. The revert code will convert all bloom-canvas elements to
        /// bloom-imageContainer; converting the outer ones to bloom-canvas again should be fine.</remarks>
        public void MigrateToLevel7BloomCanvas()
        {
            if (GetMaintenanceLevel() >= 7)
                return;
            var bloomCanvases = Dom.SafeSelectNodes("//*[contains(@class, 'bloom-imageContainer')]")
                .Cast<SafeXmlElement>()
                // Don't make assumptions about whether the parent has already been converted.
                .Where(
                    (ic) =>
                        ic.ParentWithClass("bloom-imageContainer") == null
                        && ic.ParentWithClass(HtmlDom.kBloomCanvasClass) == null
                );
            foreach (SafeXmlElement bloomCanvas in bloomCanvases)
            {
                bloomCanvas.RemoveClass("bloom-imageContainer");
                bloomCanvas.AddClass(HtmlDom.kBloomCanvasClass);
                // Note: more changes happen around this time...but they are done in Javascript as pages open.
                // Child img becomes background canvas element, and where level 6 leaves a dummy placeholder img
                // behind, the JS migration now removes it. It would be nice to do this in migration, but very
                // difficult, since we need to set the position and size of the new canvas element based on the
                // computed size of the container. But we want at least the bloom-canvas to be consistent.
            }

            Dom.UpdateMetaElement("maintenanceLevel", "7");
        }

        /// <summary>
        /// Files that might contain rules that conflict with the new appearance model (currently, that is if they affect
        /// the size and position of the marginBox).
        /// In the resulting list, the first item is the file name, and the second is content.
        /// Note that this routine must find and use the files that UpdateSupportingFiles will copy into the book.
        /// It has to be called before UpdateSupportingFiles, because it is used to initialize the
        /// appearanceSettings that determines which files UpdateSupportingFiles will copy.
        /// </summary>
        /// <returns></returns>
        public Tuple<string, string>[] GetCssFilesToCheckForAppearanceCompatibility(
            bool justOldCustomFiles = false
        )
        {
            var result = new List<Tuple<string, string>>();

            // Must come before customCollectionStyles.css (see AppearanceSettings.Initialize).
            result.Add(
                Tuple.Create(
                    GetSupportingFile("customBookStyles.css"),
                    GetSupportingFileString("customBookStyles.css")
                )
            );
            // this is sometimes copied into the book folder, but that's not reliable except in BloomPubs.
            // A flag in AppearanceSettings allows it to tell us which of them we should use for this book.
            var customCollectionStylesPath = FolderPath.CombineForPath(
                RelativePathToCollectionStyles(LinkToLocalCollectionStyles)
            );
            var customCollectionCss = RobustFile.Exists(customCollectionStylesPath)
                ? RobustFile.ReadAllText(customCollectionStylesPath)
                : null;
            result.Add(Tuple.Create(customCollectionStylesPath, customCollectionCss));

            if (!justOldCustomFiles)
            {
                // We want to check the branding.css file from the Bloom installation, not the one in the book folder.
                // The one in the book folder may still be from a previous version of Bloom.
                // After the compatibility check, we will copy the one from the Bloom installation into the book folder.
                // (xmatter below follows a similar pattern since GetSupportFile always returns the installed xmatter.)
                result.Add(
                    Tuple.Create(
                        GetSupportingFile("branding.css", useInstalledBranding: true),
                        GetSupportingFileString("branding.css", useInstalledBranding: true)
                    )
                );
                result.Add(
                    Tuple.Create(
                        GetSupportingFile("customBookStyles2.css"),
                        GetSupportingFileString("customBookStyles2.css")
                    )
                );
                result.Add(
                    Tuple.Create(
                        GetSupportingFile("appearance.css"),
                        GetSupportingFileString("appearance.css")
                    )
                );

                var xmatterFileName = Path.GetFileName(PathToXMatterStylesheet);
                result.Add(
                    Tuple.Create(
                        GetSupportingFile(xmatterFileName),
                        GetSupportingFileString(xmatterFileName)
                    )
                );
            }
            return result.ToArray();
        }

        private string GetSupportingFileString(string file, bool useInstalledBranding = false)
        {
            // Do the search for the file that UpdateSupportingFiles will copy into the book
            // folder, since this is called BEFORE we do that.
            var path = GetSupportingFile(file, useInstalledBranding);
            if (RobustFile.Exists(path))
                return RobustFile.ReadAllText(path);
            return null;
        }

        public static readonly string[] CssFilesThatAreObsolete =
        {
            "languageDisplay.css",
            "langVisibility.css",
            "editOriginalMode.css",
            "editTranslationMode.css",
        };

        // These go before "unknown" stylesheets in the sort order
        public static readonly string[] OrderedPrefixesOfCssFilesToSortBeforeUnknownStylesheets =
        {
            "basePage", // we leave off ".css" so that this can match version ones, like "basePage-legacy-5-6.css"
            "baseEPUB.css",
            "editMode.css",
            "previewMode.css",
            "origami.css",
        };

        // These go after "unknown" stylesheets in the sort order
        public static readonly string[] OrderedPrefixesOfCssFilesToSortAfterUnknownStylesheets =
        {
            "branding.css",
            "defaultLangStyles.css",
            "appearance.css",
            // Allow custom settings to override the defaults in appearance.css.  See BL-14467.
            "customCollectionStyles.css",
            "../customCollectionStyles.css",
            // We don't usually have both of these, and I don't have a clear idea why one should come before
            // the other. But the order should be consistent, and if both are there, typically customBookStyles2.css
            // came from our system, while the other was added by the user. So allow the user one to win.
            "customBookStyles2.css",
            "customBookStyles.css",
        };

        // RemoveNormalStyleSheetsLinks uses this list to get rid of old css files before we add new ones.
        // This list must include all the CSS files that AppearanceRelatedCssFiles might ever return so we can
        // delete the ones we don't want
        public static readonly string[] AutomaticallyAddedCssFilePrefixes =
            // These are split up for the sake of the StyleSheetLinkSorter
            OrderedPrefixesOfCssFilesToSortBeforeUnknownStylesheets
                .Concat(OrderedPrefixesOfCssFilesToSortAfterUnknownStylesheets)
                .ToArray();

        /// <summary>
        /// Relative to the book folder, where should we find the customCollectionStyles.css file?
        /// Normally we look in the parent folder, but if we are making a bloomPub or similar copy,
        /// we copy it into the book folder itself, and that's where we should look.
        /// </summary>
        public static string RelativePathToCollectionStyles(bool useLocalCollectionStyles)
        {
            return (useLocalCollectionStyles ? "" : "../") + "customCollectionStyles.css";
        }

        /// <summary>
        /// Check for lack of content in the marginBox div on the page that would prevent saving the state.
        /// </summary>
        /// <returns>true if the marginBox content has disappeared, false otherwise</returns>
        /// <remarks>
        /// See BL-13078, BL-13120, BL-13123, and BL-13143 for reported instances of this occurring.
        /// </remarks>
        public static bool CheckForEmptyMarginBoxOnPage(SafeXmlElement pageElement)
        {
            if (Program.RunningUnitTests)
                return false; // unit tests might have incomplete data, so we don't want to report this as an error.

            // If the content of the marginBox has disappeared, we don't want to save that state.

            if (HasMessedUpMarginBox(pageElement))
            {
                ReportEmptyMarginBox(pageElement);
                return true;
            }

            return false;
        }

        private static void ReportEmptyMarginBox(SafeXmlElement pageDocument)
        {
            Debug.Fail("Margin box is messed up");

            Exception exception = null;
            try
            {
                // Need to throw to get a stack trace added to the exception.  (But the added stack points only to this method.)
                throw new ApplicationException(
                    $"Empty marginBox found on page (BL-13120, BL-13123):{Environment.NewLine}{pageDocument.OuterXml}"
                );
            }
            catch (Exception e)
            {
                exception = e;
            }
            Logger.WriteError(exception);
            Logger.WriteEvent(
                "Stack trace for missing marginBox content:{0}{1}",
                Environment.NewLine,
                new StackTrace(true)
            );
            // Write minor events to a second log to help diagnose the problem.  Nothing seems to enable logging
            // the minor events to the main log, so we have to do it manually to a separate file.
            var logpath = Path.Combine(Path.GetDirectoryName(Logger.LogPath), "MinorEventsLog.txt");
            RobustFile.WriteAllText(
                logpath,
                $"**** Detailed events leading up to missing marginBox content: ****{Environment.NewLine}"
            );
            RobustFile.AppendAllText(logpath, Logger.MinorEventsLog);
            RobustFile.AppendAllText(logpath, Environment.NewLine);
            exception.Data["ExtraFilePath"] = logpath;
            var msg = LocalizationManager.GetDynamicString(
                "BloomLowPriority",
                "ProblemReport.PageStructureProblem",
                "Bloom made a mistake on this page. Please report this to us, then check that nothing was lost."
            );
            ErrorReport.NotifyUserOfProblem(exception, msg);

            // Enhance: try to get stack dump from all threads?
            // See https://stackoverflow.com/questions/2057781/is-there-a-way-to-get-the-stacktraces-for-all-threads-in-c-like-java-lang-thre.
        }

        public const string kRepairedPageMessage =
            "We apologize, but it appears that a bug in an older version of Bloom removed the contents of this page. Please delete it. If you have a backup of this book, you may be able to copy the page from the good copy back into this book.";

        public void RepairEmptyPages()
        {
            var pages = Dom.SafeSelectNodes("//div[contains(@class, 'bloom-page')]")
                .Cast<SafeXmlElement>()
                .ToList();
            var problems = pages.Where(page => HasMessedUpMarginBox(page)).ToList();
            if (problems.Count == 0)
                return;
            // Replace the messed up pages with modified clones of our "Just Text" page that contain the message above.
            var pathToBasicBookFolder = BloomFileLocator.GetFactoryBookTemplateDirectory(
                "Basic Book"
            );
            var pathToBasicBook = Path.Combine(pathToBasicBookFolder, "Basic Book.html");
            var dom = XmlHtmlConverter.GetXmlDomFromHtmlFile(pathToBasicBook);
            var justTextPage = dom.SelectSingleNode("//div[@id='" + Book.JustTextGuid + "']");
            // The standard Just Text page has a bloom-editable with language 'z' that is meant to be a template
            // for creating other language blocks. We'll just use it and modify the language.
            var editable = justTextPage.SelectSingleNode(".//div[@lang='z']") as SafeXmlElement;
            // I'm deliberately not localizing this because it's a very rare message that we don't want our
            // translators to waste time on. Moreover, it's purpose is just to let the user know something has
            // gone wrong, which will be fairly evident even with an incomprehensible message in it.
            editable.InnerText = kRepairedPageMessage;
            // It does however want to be visible, so it needs to be marked as the right language
            // (even though it probably isn't).
            // This is not perfect...the user MIGHT have turned off the collection L1.
            // In that case the message will show up in the source bubble. Not ideal, but
            // it's a corner case of hack to alleviate the results of a rare bug that we
            // think we've prevented from ever again doing this much damage. I think it's good enough.
            editable.SetAttribute("lang", _collectionSettings.Language1Tag);
            foreach (var page in problems)
            {
                page.ParentNode.ReplaceChild(
                    page.OwnerDocument.ImportNode(justTextPage, true),
                    page
                );
            }
        }

        // Tries to detect a state that some bug occasionally puts a page into, where it is more-or-less empty.
        // Another characteristic state produced by the bug is where the page labels that should be outside
        // the marginBox are inside it. BL-13120.
        static bool HasMessedUpMarginBox(SafeXmlElement page)
        {
            var marginBox = GetMarginBox(page);
            if (marginBox == null)
                return true; // marginBox should not be missing
            // If we're on a custom cover page, well, I suppose the author can delete
            // everything if they want.
            if (page.HasClass("bloom-customLayout"))
                return false;
            var internalNodes = marginBox.ChildNodes.Where(x => x is SafeXmlElement).ToList();
            if (internalNodes.Count == 0)
            {
                return true; // marginBox should not be empty
            }
            foreach (var elt in internalNodes)
            {
                var classes = elt.GetAttribute("class");
                if (string.IsNullOrEmpty(classes))
                    continue;
                // If the marginBox has a div.pageLabel, the real content has disappeared and we don't want to save that state.
                if (classes.Contains("pageLabel"))
                {
                    return true;
                }
            }

            return false;
        }

        // I think this is more efficient than an xpath, especially since marginBox is usually the last top-level child.
        public static SafeXmlElement GetMarginBox(SafeXmlElement parent)
        {
            foreach (
                SafeXmlElement child in parent.ChildNodes.Where(x => x is SafeXmlElement).Reverse()
            )
            {
                if (child.HasClass("marginBox"))
                {
                    return child;
                }
                var mb = GetMarginBox(child);
                if (mb != null)
                    return mb;
            }

            return null;
        }
    }
}
