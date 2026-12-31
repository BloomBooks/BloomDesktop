using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.Collection;
using Bloom.ImageProcessing;
using Bloom.Publish.BloomLibrary;
using Bloom.SubscriptionAndFeatures;
using Bloom.WebLibraryIntegration;
using BloomTemp;
using BloomTests.Book;
using BloomTests.ToPalaso;
using NUnit.Framework;
using SIL.Extensions;
using SIL.IO;
using SIL.Progress;
using SIL.Reporting;

// It would be nice to have some tests for the new FirebaseLogin code, too, but so far
// we have not been able to get that code to run except after starting Bloom fully.

namespace BloomTests.WebLibraryIntegration
{
    public class BloomLibraryBookApiClientTestDouble : BloomLibraryBookApiClient
    {
        // Fake log in so that the unit tests can upload, since we haven't been able to get the new firebase login to work
        // except when Bloom is actually running.
        public void TestOnly_SetUserAccountInfo()
        {
            Account = "unittest@example.com";
            _authenticationToken = "fakeTokenForUnitTests"; //azure function will ignore auth token for unit tests
        }

        public void TestOnly_DeleteBook(string bookObjectId)
        {
            var request = MakeDeleteRequest(bookObjectId);
            AzureRestClient.Execute(request);
        }

        // Will throw an exception if there is any reason we can't make a successful query, including if there is no internet.
        public dynamic TestOnly_GetSingleBookRecord(string id, bool includeLanguageInfo = false)
        {
            var json = GetBookRecords(id, includeLanguageInfo);
            Assert.That(json.Count, Is.EqualTo(1));
            return json[0];
        }
    }

    // The tests marked [Category("Integration")] upload/download real books against the live
    // unit-test S3 buckets and the live bloomlibrary API (and one downloads from the production
    // site), so they need internet access and take many seconds each. Exclude them from a quick
    // local run with --filter TestCategory!=Integration. The rest of the fixture is local-only
    // and fast.
    [TestFixture]
    public class BookUploadAndDownloadTests
    {
        private TemporaryFolder _workFolder;
        private string _workFolderPath;
        private BookUpload _uploader;
        private BookDownload _downloader;
        private BloomLibraryBookApiClientTestDouble _bloomLibraryBookApiClient;
        List<BookInfo> _downloadedBooks = new List<BookInfo>();
        private HtmlThumbNailer _htmlThumbNailer;
        private string _thisTestId;

        public BloomServer s_bloomServer { get; set; }

        [SetUp]
        public void Setup()
        {
            // It should be fine (and even a slight optimization) to set up the settings, locator,
            // and bloom-server once for the whole fixture, but when I do so, various sequences of
            // tests fail, though each individual test passes. The problem is somewhere in the
            // initialization of the WebView2Browser, where it calls EnsureCoreWebView2Async.
            // When certain tests (e.g., DownloadUrl_GetsDocument_AndSettings) are run after another
            // test (e.g., BookWithPeriodInTitle_DoesNotGetTruncatesPdName), even though the previous tests
            // doesn't create a browser, EnsureCoreWebView2Async locks up. It never completes, and
            // never raises CoreWebView2InitializationCompleted, and never throws; it seems some
            // deadlock is happening, but I can't find any sign of that in the thread window.
            // It seems that nothing is happening at all.
            // I have no idea why this should be, nor why creating the above objects once
            // per test suite causes it, but creating them for each test seems to avoid the problem.

            // We need a server running to support opening the book in a browser to
            // get accurate font info.
            var settings = new CollectionSettings();
            var locator = new BloomFileLocator(
                settings,
                new XMatterPackFinder(new[] { BloomFileLocator.GetFactoryXMatterDirectory() }),
                ProjectContext.GetFactoryFileLocations(),
                ProjectContext.GetFoundFileLocations(),
                ProjectContext.GetAfterXMatterFileLocations()
            );
            s_bloomServer = new BloomServer(
                new RuntimeImageProcessor(new BookRenamedEvent()),
                new BookSelection(),
                locator
            );
            s_bloomServer.EnsureListening();
            // end of stuff I think should work as a text fixture setup.

            _thisTestId = Guid.NewGuid().ToString().Replace('-', '_');

            _workFolder = new TemporaryFolder("unittest-" + _thisTestId);
            _workFolderPath = _workFolder.FolderPath;
            Assert.AreEqual(
                0,
                Directory.GetDirectories(_workFolderPath).Count(),
                "Some stuff was left over from a previous test"
            );
            Assert.AreEqual(
                0,
                Directory.GetFiles(_workFolderPath).Count(),
                "Some stuff was left over from a previous test"
            );
            // Todo: Make sure the S3 unit test bucket is empty.
            // Todo: Make sure the parse.com unit test book table is empty
            _bloomLibraryBookApiClient = new BloomLibraryBookApiClientTestDouble();
            _htmlThumbNailer = new HtmlThumbNailer();
            _uploader = new BookUpload(
                _bloomLibraryBookApiClient,
                new BloomS3Client(BloomS3Client.UnitTestBucketName),
                new BookThumbNailer(_htmlThumbNailer)
            );
            BookUpload.IsDryRun = false;
            _downloader = new BookDownload(new BloomS3Client(BloomS3Client.UnitTestBucketName));
            _downloader.BookDownLoaded += (sender, args) => _downloadedBooks.Add(args.BookDetails);

            // BloomLibraryBookApiClient logs the details of a failed API call (status, timeout,
            // error) only to Bloom's log, which writes nothing until it is initialized.
            // UploadOrFailWithReasonAsync quotes those details when an upload fails.
            Logger.Init();
        }

        [TearDown]
        public void TearDown()
        {
            Logger.ShutDown();
            _htmlThumbNailer.Dispose();
            _workFolder.Dispose();
            RetiredTestServers.Retire(s_bloomServer);
        }

        private string MakeBook(
            string bookName,
            string bookInstanceId,
            string data,
            bool makeCorruptFile = false,
            string htmName = "one.htm"
        )
        {
            var f = new TemporaryFolder(_workFolder, bookName);
            File.WriteAllText(
                Path.Combine(f.FolderPath, htmName),
                XmlHtmlConverter.CreateHtmlString(data)
            );
            File.WriteAllText(Path.Combine(f.FolderPath, "one.css"), @"test");
            File.WriteAllText(Path.Combine(f.FolderPath, "unmodified.css"), @"test");

            // Subdirectory test:
            // We're using the "activities" directory out of convenience.
            // Files in the activities folder get an automatic pass when copying to staging.
            // In other words, we don't have to make an explicit reference to it in the .htm
            // to prevent them getting cleaned up (like we would for audio or other files).
            Directory.CreateDirectory(Path.Combine(f.FolderPath, "activities"));
            File.WriteAllText(
                Path.Combine(f.FolderPath, "activities", "file-to-replace.txt"),
                "file to replace in subdirectory"
            );
            File.WriteAllText(
                Path.Combine(f.FolderPath, "activities", "file-to-modify.txt"),
                "file to modify in subdirectory"
            );
            File.WriteAllText(
                Path.Combine(f.FolderPath, "activities", "unmodified.txt"),
                @"unmodified subdirectory file"
            );

            if (makeCorruptFile)
                File.WriteAllText(
                    Path.Combine(f.FolderPath, BookStorage.PrefixForCorruptHtmFiles + ".htm"),
                    @"rubbish"
                );

            File.WriteAllText(
                Path.Combine(f.FolderPath, "meta.json"),
                "{\"bookInstanceId\":\"" + bookInstanceId + _thisTestId + "\"}"
            );

            return f.FolderPath;
        }

        /// <summary>
        /// Regression test. Using ChangeExtension to append the PDF truncates the name when there is a period.
        /// </summary>
        [Test]
        public void DescribeApiCallsInLog_KeepsStatusAndError_DropsBodiesHeadersAndQueryStrings()
        {
            // Shaped like what BloomLibraryBookApiClient.LogApiError writes for a failed status poll.
            var log = string.Join(
                "\r\n",
                "09:40:30\tBloomLibraryBookApiClient is beginning to poll for long-running https://api.bloomlibrary.org/v1/books/new:upload-start.",
                "09:42:09\tBloomLibraryBookApiClient call failed:",
                "  Request:",
                "    Resource: https://api.example.net/runtime/instances/abc?taskHub=h&code=SECRETKEY",
                "    Body: {\"name\":\"Some title\"}",
                "  Response:",
                "    StatusCode: 0",
                "    Content: {\"credentials\":\"SECRETCREDS\"}",
                "    ResponseStatus: TimedOut",
                "    StatusDescription: ",
                "    ErrorMessage: The operation has timed out.",
                "    ErrorException: System.Net.WebException: The operation has timed out.",
                "    Headers: ",
                "      Operation-Location: https://api.example.net/x?code=SECRETKEY",
                "  Original Request:",
                "    Resource: v1/books/new:upload-start",
                "09:42:10\tSomething unrelated"
            );
            Assert.That(log, Does.Contain("SECRETKEY"), "sanity check: the sample holds a key");

            var description = BookUploadAndDownloadTests.DescribeApiCallsInLog(log);

            Assert.That(description, Does.Contain("is beginning to poll"));
            Assert.That(description, Does.Contain("call failed"));
            Assert.That(
                description,
                Does.Contain("Resource: https://api.example.net/runtime/instances/abc?...")
            );
            Assert.That(description, Does.Contain("Resource: v1/books/new:upload-start"));
            Assert.That(description, Does.Contain("StatusCode: 0"));
            Assert.That(description, Does.Contain("ResponseStatus: TimedOut"));
            Assert.That(description, Does.Contain("ErrorMessage: The operation has timed out."));
            Assert.That(description, Does.Not.Contain("SECRET"));
            Assert.That(description, Does.Not.Contain("Some title"));
            Assert.That(description, Does.Not.Contain("Something unrelated"));
        }

        [Test]
        public void BookWithPeriodInTitle_DoesNotGetTruncatedPdfName()
        {
#if __MonoCS__
            Assert.That(
                BookUpload.UploadPdfPath("/somewhere/Look at the sky. What do you see"),
                Is.EqualTo(
                    "/somewhere/Look at the sky. What do you see/Look at the sky. What do you see.pdf"
                )
            );
#else
            Assert.That(
                BookUpload.UploadPdfPath(@"c:\somewhere\Look at the sky. What do you see"),
                Is.EqualTo(
                    @"c:\somewhere\Look at the sky. What do you see\Look at the sky. What do you see.pdf"
                )
            );
#endif
        }

        // This covers what used to be two tests, UploadBook_SameId_Replaces and
        // UploadBook_SetsInterestingParseFieldsCorrectly. Both needed an upload followed by a
        // re-upload of the same book, and uploads are by far the most expensive thing an
        // integration test does (each is two long-running server operations), so we do that
        // cycle once and make all the assertions on it.
        [Test]
        [Category("Integration")]
        public async Task UploadBook_SameId_ReplacesFilesAndSetsParseFieldsCorrectly()
        {
            var bookFolder = MakeBook("unittest", "myId", "something");
            var jsonPath = bookFolder.CombineForPath(BookInfo.MetaDataFileName);
            var json = File.ReadAllText(jsonPath);
            var jsonStart = json.Substring(0, json.Length - 1);
            var newJson = jsonStart + ",\"bookLineage\":\"original\"}";
            File.WriteAllText(jsonPath, newJson);
            _bloomLibraryBookApiClient.TestOnly_SetUserAccountInfo();

            var (bookObjectId, _) = await UploadOrFailWithReasonAsync(bookFolder);
            try
            {
                Assert.That(string.IsNullOrEmpty(bookObjectId), Is.False);

                // Verify the record fields of a brand-new upload.
                var bookInstanceId = "myId" + _thisTestId;
                var bookRecord = _bloomLibraryBookApiClient.TestOnly_GetSingleBookRecord(
                    bookInstanceId
                );
                Assert.That(bookRecord.harvestState.Value, Is.EqualTo("New"));
                Assert.That(
                    bookRecord.tags[0].Value,
                    Is.EqualTo("system:Incoming"),
                    "New books should always get the system:Incoming tag."
                );
                Assert.That(
                    bookRecord.updateSource.Value.StartsWith("BloomDesktop "),
                    Is.True,
                    "updateSource should start with BloomDesktop when uploaded"
                );
                Assert.That(
                    bookRecord.updateSource.Value,
                    Is.Not.EqualTo("BloomDesktop old"),
                    "updateSource should not equal 'BloomDesktop old' when uploaded from current Bloom"
                );
                DateTime lastUploadedDateTime = bookRecord.lastUploaded.Value;
                var differenceBetweenNowAndCreationOfJson = DateTime.UtcNow - lastUploadedDateTime;
                Assert.That(
                    differenceBetweenNowAndCreationOfJson,
                    // Since this is actually set on the server, clocks could be off by several seconds.
                    Is.GreaterThan(TimeSpan.FromSeconds(-20)),
                    "lastUploaded should be a valid date representing now-ish"
                );
                Assert.That(
                    differenceBetweenNowAndCreationOfJson,
                    Is.LessThan(TimeSpan.FromSeconds(20)),
                    "lastUploaded should be a valid date representing now-ish"
                );
                string bookObjectIdFromRecord = bookRecord.id.Value;
                Assert.That(
                    bookObjectIdFromRecord,
                    Is.EqualTo(bookObjectId),
                    "record objectId should match the one returned by the upload"
                );
                Assert.That(
                    string.IsNullOrEmpty(bookRecord.uploadPendingTimestamp.Value),
                    Is.True,
                    "uploadPendingTimestamp should not be set for a successful upload"
                );
                Assert.That(
                    bookRecord.inCirculation.Value,
                    Is.True,
                    "new books should default to being in circulation"
                );

                File.Delete(bookFolder.CombineForPath("one.css"));
                File.Delete(bookFolder.CombineForPath("activities", "file-to-replace.txt"));
                File.WriteAllText(
                    Path.Combine(bookFolder, "one.htm"),
                    XmlHtmlConverter.CreateHtmlString("something new")
                );
                File.WriteAllText(Path.Combine(bookFolder, "two.css"), @"test");
                File.WriteAllText(
                    Path.Combine(bookFolder, "activities", "replacement-file.txt"),
                    "another fake activity file"
                );
                File.WriteAllText(
                    Path.Combine(bookFolder, "activities", "file-to-modify.txt"),
                    "modified file content"
                );

                // Tweak the json, but don't change the ID.
                newJson = jsonStart + ",\"bookLineage\":\"other\"}";
                File.WriteAllText(jsonPath, newJson);

                var (_, s3PrefixUploadedTo) = await _uploader.UploadBook_ForUnitTestAsync(
                    bookFolder,
                    existingBookObjectId: bookObjectId
                );

                // Verify the record fields of a re-upload.
                bookRecord = _bloomLibraryBookApiClient.TestOnly_GetSingleBookRecord(
                    bookInstanceId
                );
                Assert.That(bookRecord.harvestState.Value, Is.EqualTo("Updated"));
                Assert.That(
                    bookRecord.tags[0].Value,
                    Is.EqualTo("system:Incoming"),
                    "Re-uploaded books should always get the system:Incoming tag."
                );
                Assert.That(
                    bookRecord.updateSource.Value.StartsWith("BloomDesktop "),
                    Is.True,
                    "updateSource should start with BloomDesktop when re-uploaded"
                );
                Assert.That(
                    bookRecord.updateSource.Value,
                    Is.Not.EqualTo("BloomDesktop old"),
                    "updateSource should not equal 'BloomDesktop old' when uploaded from current Bloom"
                );
                lastUploadedDateTime = bookRecord.lastUploaded.Value;
                differenceBetweenNowAndCreationOfJson = DateTime.UtcNow - lastUploadedDateTime;
                Assert.That(
                    differenceBetweenNowAndCreationOfJson,
                    // Since this is actually set on the server, clocks could be off by several seconds.
                    Is.GreaterThan(TimeSpan.FromSeconds(-20)),
                    "lastUploaded should be a valid date representing now-ish"
                );
                Assert.That(
                    differenceBetweenNowAndCreationOfJson,
                    Is.LessThan(TimeSpan.FromSeconds(20)),
                    "lastUploaded should be a valid date representing now-ish"
                );

                var s3PrefixParent = GetParentOfS3Prefix(s3PrefixUploadedTo);

                var dest = _workFolderPath.CombineForPath("output");
                Directory.CreateDirectory(dest);
                var newBookFolder = _downloader.DownloadBook(
                    BloomS3Client.UnitTestBucketName,
                    s3PrefixParent,
                    dest
                );

                var firstData = File.ReadAllText(newBookFolder.CombineForPath("one.htm"));
                Assert.That(
                    firstData,
                    Does.Contain("something new"),
                    "We should have overwritten the changed file"
                );
                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("unmodified.css")),
                    Is.True,
                    "We should have kept the unmodified file"
                );
                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("activities", "unmodified.txt")),
                    Is.True,
                    "We should have kept the unmodified file in a subdirectory"
                );
                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("two.css")),
                    Is.True,
                    "We should have added the new file"
                );
                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("activities", "replacement-file.txt")),
                    Is.True,
                    "We should have added the new file in a subdirectory"
                );

                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("activities", "file-to-modify.txt")),
                    Is.True,
                    "We should have kept the modified file in a subdirectory"
                );
                Assert.That(
                    File.ReadAllText(
                        newBookFolder.CombineForPath("activities", "file-to-modify.txt")
                    ),
                    Is.EqualTo("modified file content"),
                    "We should have the new contents of the file in a subdirectory"
                );

                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("one.css")),
                    Is.False,
                    "We should have deleted the obsolete file"
                );
                Assert.That(
                    File.Exists(newBookFolder.CombineForPath("activities", "file-to-replace.txt")),
                    Is.False,
                    "We should have deleted the obsolete file in a subdirectory"
                );

                // Verify that metadata was overwritten, new record not created.
                var records = _bloomLibraryBookApiClient.GetBookRecords(
                    "myId" + _thisTestId,
                    false
                );
                Assert.That(
                    records.Count,
                    Is.EqualTo(1),
                    "Should have overwritten parse server record, not added or deleted"
                );
                bookRecord = records[0];
                Assert.That(bookRecord.bookLineage.Value, Is.EqualTo("other"));
            }
            finally
            {
                _bloomLibraryBookApiClient.TestOnly_DeleteBook(bookObjectId);
            }
        }

        // This covers what used to be two tests, UploadBook_FillsInMetaData and
        // DownloadUrl_GetsDocument_AndSettings. One book with a missing instance id AND
        // collection settings lets a single upload (the expensive part: two long-running
        // server operations) serve both sets of assertions; the three downloads it feeds
        // are comparatively cheap.
        [Test]
        [Category("Integration")]
        public async Task UploadBook_FillsInMetaData_AndDownloadUrl_GetsDocumentAndSettings()
        {
            var bookFolder = MakeBook("My incomplete book", "", "My content");
            File.WriteAllText(
                Path.Combine(bookFolder, "thumbnail.png"),
                @"this should be a binary picture"
            );
            int fileCount = Directory.GetFiles(bookFolder).Length;
            _bloomLibraryBookApiClient.TestOnly_SetUserAccountInfo();

            var settings = new CollectionSettings(
                new NewCollectionSettings()
                {
                    PathToSettingsFile = CollectionSettings.GetPathForNewSettings(
                        _workFolder.FolderPath,
                        "myCollection"
                    ),
                    Language1Tag = "dmx", // Dema language of Mozambique (arbitrary choice)
                    Language2Tag = "en",
                    Language3Tag = "fr",
                    Subscription = new Subscription("Test-Expired-005691-4935"), // expired 2/3/2025
                }
            );
            var (bookObjectId, s3PrefixUploadedTo) = await UploadOrFailWithReasonAsync(
                bookFolder,
                settings
            );
            try
            {
                Assert.That(string.IsNullOrEmpty(bookObjectId), Is.False);
                Assert.That(bookObjectId == "quiet", Is.False);
                Assert.That(string.IsNullOrEmpty(s3PrefixUploadedTo), Is.False);
                WaitUntilS3DataIsOnServer(s3PrefixUploadedTo, bookFolder);

                // Part 1: a direct S3 download should show the upload filled in the missing metadata.
                var dest = _workFolderPath.CombineForPath("output");
                Directory.CreateDirectory(dest);
                var newBookFolder = _downloader.DownloadBook(
                    BloomS3Client.UnitTestBucketName,
                    GetParentOfS3Prefix(s3PrefixUploadedTo),
                    dest
                );
                var metadata = BookMetaData.FromString(
                    File.ReadAllText(Path.Combine(newBookFolder, BookInfo.MetaDataFileName))
                );
                Assert.That(
                    string.IsNullOrEmpty(metadata.Id),
                    Is.False,
                    "should have filled in missing ID"
                );

                var record = _bloomLibraryBookApiClient.TestOnly_GetSingleBookRecord(metadata.Id);
                string baseUrl = record.baseUrl;
                Assert.That(
                    baseUrl.StartsWith(
                        "https://s3.amazonaws.com/BloomLibraryBooks",
                        StringComparison.Ordinal
                    ),
                    "baseUrl should start with s3 prefix"
                );

                Assert.IsFalse(
                    File.Exists(Path.Combine(newBookFolder, "My incomplete book.BloomBookOrder")),
                    "Should not have created, uploaded or downloaded a book order file; these are obsolete"
                );

                // Part 2: downloads via order URL, plain and forEdit, get the document and settings.
                // (Separate dest so these don't collide with the direct download above.)
                var dest2 = _workFolderPath.CombineForPath("output2");
                Directory.CreateDirectory(dest2);

                var newBookFolder1 = _downloader.DownloadFromOrderUrl(
                    BloomLinkArgs.kBloomUrlPrefix
                        + BloomLinkArgs.kOrderFile
                        + "="
                        + "BloomLibraryBooks-UnitTests/"
                        + GetParentOfS3Prefix(s3PrefixUploadedTo),
                    dest2,
                    "nonsense"
                );
                Assert.That(Directory.GetFiles(newBookFolder1).Length, Is.EqualTo(fileCount));

                var newBookFolder2 = _downloader.DownloadFromOrderUrl(
                    BloomLinkArgs.kBloomUrlPrefix
                        + BloomLinkArgs.kOrderFile
                        + "="
                        + "BloomLibraryBooks-UnitTests/"
                        + GetParentOfS3Prefix(s3PrefixUploadedTo)
                        + "&forEdit=true",
                    dest2,
                    "nonsense",
                    true
                );
                var collectionPath = Path.GetDirectoryName(newBookFolder2);
                var collectionName = Path.GetFileName(collectionPath);
                Assert.That(collectionName, Is.EqualTo("From Bloom Library - one"));
                var settings2 = new CollectionSettings(
                    CollectionSettings.GetDefaultSettingsFilePath(collectionPath)
                );
                Assert.That(settings2.Language1Tag, Is.EqualTo("dmx"));
                Assert.That(settings2.Language2Tag, Is.EqualTo("en"));
                Assert.That(settings2.Language3Tag, Is.EqualTo("fr"));
                Assert.That(Directory.GetFiles(newBookFolder2).Length, Is.EqualTo(fileCount));
                Assert.That(
                    Directory.Exists(Path.Combine(newBookFolder2, "collectionFiles")),
                    Is.False
                );

                // Part 3: the "download" command with --for-edit also makes a collection, which knows its book.
                var dest3 = _workFolderPath.CombineForPath("output3");
                Directory.CreateDirectory(dest3);
                var newBookFolder3 = _downloader.HandleDownloadWithoutProgress(
                    "https://s3.amazonaws.com/BloomLibraryBooks-UnitTests/"
                        + GetParentOfS3Prefix(s3PrefixUploadedTo),
                    dest3,
                    bookObjectId
                );
                var collectionPath3 = Path.GetDirectoryName(newBookFolder3);
                Assert.That(
                    Path.GetFileName(collectionPath3),
                    Is.EqualTo("From Bloom Library - one")
                );
                var settings3 = new CollectionSettings(
                    CollectionSettings.GetDefaultSettingsFilePath(collectionPath3)
                );
                Assert.That(settings3.Language1Tag, Is.EqualTo("dmx"));
                Assert.That(settings3.EditingABlorgBook, Is.True);
                Assert.That(
                    BloomLibraryPublishModel
                        .GetDownloadForEditData(collectionPath3)["databaseId"]
                        .ToString(),
                    Is.EqualTo(bookObjectId)
                );
            }
            finally
            {
                _bloomLibraryBookApiClient.TestOnly_DeleteBook(bookObjectId);
            }
        }

        [Test]
        [Category("Integration")]
        public async Task DownloadUrl_NoCollectionSettings_GetsDocument_AndSettings()
        {
            var id = Guid.NewGuid().ToString();
            var bookFolder = MakeBook(
                "This ངའ་ཁས་འབབ needs encoding and is quite a bit too long",
                id,
                CollectionSettingsReconstructorTests.GetTriLingualHtml(),
                htmName: "This ངའ་ཁས་འབབ needs encoding and is quite a bit too long.htm"
            );
            int fileCount = Directory.GetFiles(bookFolder).Length;
            _bloomLibraryBookApiClient.TestOnly_SetUserAccountInfo();

            var (bookObjectId, s3PrefixUploadedTo) = await UploadOrFailWithReasonAsync(bookFolder);
            try
            {
                Assert.That(string.IsNullOrEmpty(bookObjectId), Is.False);
                Assert.That(bookObjectId == "quiet", Is.False);
                Assert.That(string.IsNullOrEmpty(s3PrefixUploadedTo), Is.False);
                WaitUntilS3DataIsOnServer(s3PrefixUploadedTo, bookFolder);
                var dest = _workFolderPath.CombineForPath("output");
                Directory.CreateDirectory(dest);

                var newBookFolder2 = _downloader.DownloadFromOrderUrl(
                    BloomLinkArgs.kBloomUrlPrefix
                        + BloomLinkArgs.kOrderFile
                        + "="
                        + "BloomLibraryBooks-UnitTests/"
                        + HttpUtility.UrlEncode(GetParentOfS3Prefix(s3PrefixUploadedTo))
                        + "&forEdit=true",
                    dest,
                    "nonsense",
                    true
                );
                var collectionPath = Path.GetDirectoryName(newBookFolder2);
                var collectionName = Path.GetFileName(collectionPath);
                // xk is not a real language tag, so Bloom comes up with this as the language name.
                // Another test tries the happy path where we actually know a likely name for the language.
                Assert.That(
                    collectionName,
                    Does.StartWith("From Bloom Library - This ངའ་ཁས་འབབ needs")
                );
                var settings2 = new CollectionSettings(
                    CollectionSettings.GetDefaultSettingsFilePath(collectionPath)
                );
                Assert.That(settings2.Language1Tag, Is.EqualTo("xk"));
                Assert.That(settings2.Language2Tag, Is.EqualTo("fr"));
                Assert.That(settings2.Language3Tag, Is.EqualTo("de"));
                Assert.That(Directory.GetFiles(newBookFolder2).Length, Is.EqualTo(fileCount));
                Assert.That(
                    Directory.Exists(Path.Combine(newBookFolder2, "collectionFiles")),
                    Is.False
                );
            }
            finally
            {
                _bloomLibraryBookApiClient.TestOnly_DeleteBook(bookObjectId);
            }
        }

        [Test]
        [Category("Integration")]
        public void SmokeTest_DownloadKnownBookFromProductionSite()
        {
            var dest = _workFolderPath.CombineForPath("output");
            Directory.CreateDirectory(dest);

            //if this fails, don't panic... maybe the book is gone. If so, just pick another one.
            var url =
                BloomLinkArgs.kBloomUrlPrefix
                + BloomLinkArgs.kOrderFile
                + "="
                + "BloomLibraryBooks/cara_ediger%40sil-lead.org%2ff0665264-4f1f-43d3-aa7e-fc832fe45dd0";
            var destBookFolder = _downloader.DownloadFromOrderUrl(url, dest, "nonsense");
            Assert.That(Directory.GetFiles(destBookFolder).Length, Is.GreaterThan(3));
        }

        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=1.0")]
        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=5.6")]
        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=6.0")]
        [TestCase(
            "bloom://localhost/order?orderFile=BloomLibraryBooks/test%40gmail.com%2f6dfa6c12-ae0c-433c-a384-35792e946eb8%2f&title=%D0%AD%D0%BC%D0%BD%D0%B5%20%D0%BA%D0%B0%D0%BD%D0%B0%D1%82%D1%8B%20%D0%B6%D0%BE%D0%BA%20%D1%83%D1%87%D0%B0%20%D0%B0%D0%BB%D0%B0%D1%82%3F&minVersion=6.0"
        )]
        public void IsThisVersionAllowedToDownload_IsAllowed_ReturnsTrue(string url)
        {
            Assert.True(BookDownload.IsThisVersionAllowedToDownloadInner(url, "6.0"));
        }

        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=6.1")]
        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=7.0")]
        [TestCase(
            "bloom://localhost/order?orderFile=BloomLibraryBooks/test%40gmail.com%2f6dfa6c12-ae0c-433c-a384-35792e946eb8%2f&title=%D0%AD%D0%BC%D0%BD%D0%B5%20%D0%BA%D0%B0%D0%BD%D0%B0%D1%82%D1%8B%20%D0%B6%D0%BE%D0%BA%20%D1%83%D1%87%D0%B0%20%D0%B0%D0%BB%D0%B0%D1%82%3F&minVersion=6.1"
        )]
        public void IsThisVersionAllowedToDownload_IsNotAllowed_ReturnsFalse(string url)
        {
            Assert.False(BookDownload.IsThisVersionAllowedToDownloadInner(url, "6.0"));
        }

        [TestCase("bloom://localhost/order?orderFile=blah")]
        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=")]
        [TestCase(
            "bloom://localhost/order?orderFile=BloomLibraryBooks/test%40gmail.com%2f6dfa6c12-ae0c-433c-a384-35792e946eb8%2f&title=%D0%AD%D0%BC%D0%BD%D0%B5%20%D0%BA%D0%B0%D0%BD%D0%B0%D1%82%D1%8B%20%D0%B6%D0%BE%D0%BA%20%D1%83%D1%87%D0%B0%20%D0%B0%D0%BB%D0%B0%D1%82%3F&minVersion="
        )]
        public void IsThisVersionAllowedToDownload_MissingParam_ReturnsTrue(string url)
        {
            Assert.True(BookDownload.IsThisVersionAllowedToDownloadInner(url, "6.0"));
        }

        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=5")]
        [TestCase("bloom://localhost/order?orderFile=blah&minVersion=abc")]
        public void IsThisVersionAllowedToDownload_InvalidParam_ReturnsTrue(string url)
        {
            // One could argue this either way.
            // Since we control both ends, we don't expect this to happen.
            Assert.True(BookDownload.IsThisVersionAllowedToDownloadInner(url, "6.0"));
        }

        [TestCase("")]
        [TestCase("x")]
        public void IsThisVersionAllowedToDownload_InvalidUrl_ReturnsTrue(string url)
        {
            // You might be able to argue for returning true or false if the url is invalid.
            // The method is coded to return true for this case so we don't display a message
            // indicating the user needs a new version if the problem is actually something else.
            // They should get other indicators when other things go badly.
            Assert.True(BookDownload.IsThisVersionAllowedToDownloadInner(url, "6.0"));
        }

        [Test]
        public void SanitizeCollectionSettingsForUpload_ShouldRedactSubscriptionCode()
        {
            using (var tempFile = TempFile.WithExtension(CollectionSettings.kFileExtension))
            {
                File.WriteAllText(
                    tempFile.Path,
                    @"<?xml version='1.0' encoding='utf-8'?>
<Collection version='0.2'>
  <Language1Tag>en</Language1Tag>
<BrandingProjectName>foo-bar</BrandingProjectName>
  <SubscriptionCode>foo-bar-123456-1234</SubscriptionCode>
  <Language2Tag>es</Language2Tag>
</Collection>"
                );

                var doc = BookUpload.SanitizeCollectionSettingsForUpload(tempFile.Path);
                var subscriptionNode = doc.SelectSingleNode("/Collection/SubscriptionCode");
                Assert.That(subscriptionNode.InnerText, Is.EqualTo("foo-bar-***-***"));

                // also, don't include the unused "BrandingProjectName" anymore
                var brandingNode = doc.SelectSingleNode("/Collection/BrandingProjectName");
                Assert.That(
                    brandingNode,
                    Is.Null,
                    "BrandingProjectName should not be included in upload"
                );
            }
        }

        [Test]
        public void SanitizeCollectionSettingsForUpload_ShouldRemoveAiLanguages()
        {
            using (var tempFile = TempFile.WithExtension(CollectionSettings.kFileExtension))
            {
                File.WriteAllText(
                    tempFile.Path,
                    @"<?xml version='1.0' encoding='utf-8'?>
<Collection version='0.2'>
  <Languages>
    <Language><languageiso639code>en</languageiso639code></Language>
    <Language><languageiso639code>fr-x-ai</languageiso639code></Language>
    <Language><languageiso639code>es</languageiso639code></Language>
  </Languages>
</Collection>"
                );

                var doc = BookUpload.SanitizeCollectionSettingsForUpload(tempFile.Path);
                var languages = doc.SafeSelectNodes("/Collection/Languages/Language");
                Assert.That(languages.Count, Is.EqualTo(2));
                var langCodes = languages
                    .Select(l => l.SelectSingleNode("languageiso639code").InnerText)
                    .ToList();
                Assert.That(langCodes, Is.EquivalentTo(new[] { "en", "es" }));
            }
        }

        // Wait (up to three seconds) for data uploaded to become available.
        // I have no idea whether 3s is an adequate time to wait for 'eventual consistency'. So far it seems to work.
        internal void WaitUntilS3DataIsOnServer(string s3Prefix, string bookPath)
        {
            // There's a few files we don't upload, but meta.bak is the only one that regularly messes up the count.
            // Some tests also deliberately include a _broken_ file to check they aren't uploaded,
            // so we'd better not wait for that to be there, either.
            var count = Directory
                .GetFiles(bookPath)
                .Count(p =>
                    !p.EndsWith(".bak", StringComparison.Ordinal)
                    && !p.Contains(BookStorage.PrefixForCorruptHtmFiles)
                );
            for (int i = 0; i < 30; i++)
            {
                var uploaded = new BloomS3ClientTestDouble(
                    BloomS3Client.UnitTestBucketName
                ).GetBookFileCountForUnitTest(s3Prefix);
                if (uploaded >= count)
                    return;
                Thread.Sleep(100);
            }
            throw new ApplicationException("S3 is very slow today");
        }

        /// <summary>
        /// Upload through the real uploader and fail at once if no book id came back, quoting the
        /// errors the uploader reported. The uploader catches every failure (network, S3, the
        /// bloomlibrary API) and reports it only through its progress, so without this a failed
        /// upload shows up as nothing more than "Expected: False But was: True". Only the error
        /// lines are quoted, not verbose output or stack traces, because CI logs are public.
        /// The same goes for what the API client logged: see <see cref="DescribeApiCallsInLog"/>.
        /// </summary>
        private async Task<(string bookObjectId, string s3Prefix)> UploadOrFailWithReasonAsync(
            string bookFolder,
            CollectionSettings collectionSettings = null
        )
        {
            var progress = new RecordingProgress();
            var result = await _uploader.UploadBook_ForUnitTestAsync(
                bookFolder,
                progress,
                collectionSettings: collectionSettings
            );
            Assert.That(
                string.IsNullOrEmpty(result.Item1) || result.Item1 == "quiet",
                Is.False,
                "The upload failed. The uploader reported: "
                    + (
                        progress.Errors.Count == 0
                            ? "(no errors)"
                            : string.Join(" | ", progress.Errors)
                    )
                    + Environment.NewLine
                    + "The API client logged:"
                    + Environment.NewLine
                    + DescribeApiCallsInLog(Logger.LogText)
            );
            return result;
        }

        /// <summary>
        /// The lines of Bloom's log that say which bloomlibrary API calls were made and how each
        /// failed one failed: when it happened, the endpoint, the HTTP status, RestSharp's
        /// ResponseStatus (e.g. TimedOut) and its error message. Request and response bodies and
        /// headers are left out, and so is every query string, because the status URL the service
        /// hands back can carry an Azure function key and CI logs are public.
        /// </summary>
        internal static string DescribeApiCallsInLog(string log)
        {
            var wanted = new Regex(
                @"BloomLibraryBookApiClient|^\s*(Resource|StatusCode|ResponseStatus|StatusDescription|ErrorMessage):"
            );
            var queryString = new Regex(@"\?\S*");
            var lines = log.Split('\n')
                .Where(line => wanted.IsMatch(line))
                .Select(line => queryString.Replace(line.TrimEnd('\r'), "?..."))
                .ToList();
            return lines.Count == 0 ? "(nothing)" : string.Join(Environment.NewLine, lines);
        }

        private string GetParentOfS3Prefix(string prefix)
        {
            // Get everything up to and including the penultimate /
            int lastSlashIndex = prefix.LastIndexOf('/');
            int secondLastSlashIndex = prefix.Substring(0, lastSlashIndex).LastIndexOf('/');
            return prefix.Substring(0, secondLastSlashIndex + 1);
        }
    }
}
