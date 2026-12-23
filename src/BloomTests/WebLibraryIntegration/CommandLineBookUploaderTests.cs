using System.IO;
using Bloom.Book;
using Bloom.Edit;
using Bloom.Publish;
using Bloom.Publish.BloomLibrary;
using Bloom.Publish.PDF;
using Bloom.SubscriptionAndFeatures;
using Bloom.WebLibraryIntegration;
using BloomTemp;
using BloomTests.Book;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.WebLibraryIntegration
{
    /// <summary>
    /// Tests of the decisions that the "upload" command makes about a single book: which folders are
    /// a book, and whether that book may be uploaded.
    /// </summary>
    [TestFixture]
    public class CommandLineBookUploaderTests : BookTestsBase
    {
        private const string kOwner = "owner@example.com";
        private const string kProCode = "Fake-Pro-009926-2146";

        [TestCase("Test-727011-1339")] // Enterprise
        [TestCase("Fake-LC-009926-1483")]
        [TestCase(kProCode)]
        public void GetReasonSubscriptionIsNotEnough_AnyTier_ReturnsNull(string code)
        {
            Assert.That(
                CommandLineBookUploader.GetReasonSubscriptionIsNotEnough(new Subscription(code)),
                Is.Null
            );
        }

        [TestCase(null, "does not have a subscription")]
        [TestCase("", "does not have a subscription")]
        [TestCase("Legacy-LC-005839-2533", "expired on 2025-07-01")]
        [TestCase("Test-727011-1338", "is not valid")] // wrong checksum
        public void GetReasonSubscriptionIsNotEnough_NoUsableSubscription_SaysWhy(
            string code,
            string expected
        )
        {
            Assert.That(
                CommandLineBookUploader.GetReasonSubscriptionIsNotEnough(new Subscription(code)),
                Does.Contain(expected)
            );
        }

        [Test]
        public void IsBookFolder_TellsBooksFromCollectionsAndTheirParents()
        {
            using (var parent = new TemporaryFolder("IsBookFolderTests"))
            {
                // The folder that holds the collections has a stray web page in it.
                File.WriteAllText(Path.Combine(parent.FolderPath, "notes.htm"), "<html/>");
                var collection = Path.Combine(parent.FolderPath, "My Books");
                // Another folder of collections has some stray metadata.
                var otherParent = Path.Combine(parent.FolderPath, "Other");
                Directory.CreateDirectory(otherParent);
                File.WriteAllText(Path.Combine(otherParent, "meta.json"), "{}");
                var book = Path.Combine(collection, "Book");
                var bookWithoutMetadata = Path.Combine(collection, "Old Book");
                var bookOutsideCollection = Path.Combine(parent.FolderPath, "Lost Book");
                foreach (var folder in new[] { book, bookWithoutMetadata, bookOutsideCollection })
                {
                    Directory.CreateDirectory(folder);
                    File.WriteAllText(Path.Combine(folder, "Book.htm"), "<html/>");
                }
                File.WriteAllText(Path.Combine(book, "meta.json"), "{}");
                File.WriteAllText(Path.Combine(bookOutsideCollection, "meta.json"), "{}");
                File.WriteAllText(Path.Combine(collection, "My Books.bloomCollection"), "<x/>");

                Assert.That(CommandLineBookUploader.IsBookFolder(book), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(bookWithoutMetadata), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(bookOutsideCollection), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(collection), Is.False);
                Assert.That(CommandLineBookUploader.IsBookFolder(parent.FolderPath), Is.False);
                Assert.That(CommandLineBookUploader.IsBookFolder(otherParent), Is.False);
                Assert.That(CommandLineBookUploader.IsBookFolder(book + " missing"), Is.False);
            }
        }

        /// <summary>
        /// Make the model for a book that the Publish > Web screen would allow to be uploaded, except
        /// for what the parameters leave out.
        /// </summary>
        private BloomLibraryPublishModel MakeModel(
            bool hasTitle = true,
            string copyright = "Copyright © 2026, Somebody",
            string originalCopyright = null,
            bool isTemplate = false,
            string lineage = "",
            string subscriptionCode = "",
            string licensedContentId = null
        )
        {
            var dataDiv = "";
            if (hasTitle)
                dataDiv += "<div data-book='bookTitle' lang='xyz'>A Title</div>";
            if (copyright != null)
                dataDiv += $"<div data-book='copyright' lang='*'>{copyright}</div>";
            if (originalCopyright != null)
                dataDiv += $"<div data-book='originalCopyright' lang='*'>{originalCopyright}</div>";
            var head =
                licensedContentId == null
                    ? ""
                    : $"<meta name='bloom-licensed-content-id' content='{licensedContentId}'></meta>";
            SetDom(
                $"<div id='bloomDataDiv'>{dataDiv}</div>"
                    + @"<div class='bloom-page numberedPage'><div class='bloom-translationGroup'>
                    <div class='bloom-editable' lang='xyz'>Some text</div></div></div>",
                head
            );

            var settings = CreateDefaultCollectionsSettings();
            settings.Subscription = new Subscription(subscriptionCode);
            var book = CreateBook(settings);
            book.BookInfo.Copyright = copyright;
            book.BookInfo.IsSuitableForMakingShells = isTemplate;
            book.BookInfo.BookLineage = lineage;
            // As Bloom does when it brings a book up to date
            book.BookInfo.SubscriptionDescriptor = settings.Subscription.Descriptor;

            var selection = new BookSelection();
            selection.SelectBook(book);
            var publishModel = new PublishModel(
                selection,
                new PdfMaker(),
                new CurrentEditableCollectionSelection(),
                _collectionSettings,
                null,
                null
            );
            return new BloomLibraryPublishModel(null, book, publishModel);
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_BookIsReady_ReturnsNull()
        {
            Assert.That(MakeModel().GetReasonCannotUploadSingleBook(), Is.Null);
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_NoTitle_SaysSo()
        {
            Assert.That(
                MakeModel(hasTitle: false).GetReasonCannotUploadSingleBook(),
                Does.Contain("no title")
            );
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_OnlyOriginalHasCopyright_IsRefusedThoughBulkUploadAllowsIt()
        {
            var model = MakeModel(copyright: null, originalCopyright: "Copyright © 2001, Author");
            Assert.That(
                model.MetadataIsReadyToPublish,
                Is.True,
                "sanity check: bulk upload should accept the original's copyright"
            );

            Assert.That(model.GetReasonCannotUploadSingleBook(), Does.Contain("no copyright"));
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_TemplateWithoutCopyright_ReturnsNull()
        {
            Assert.That(
                MakeModel(copyright: null, isTemplate: true).GetReasonCannotUploadSingleBook(),
                Is.Null
            );
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_PlaygroundBook_SaysSo()
        {
            Assert.That(
                MakeModel(lineage: "aeb176bc-76fa-44e2-bb9d-6350698fce47")
                    .GetReasonCannotUploadSingleBook(),
                Does.Contain("Playground")
            );
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_ProSubscriptionOfSomeoneElse_NamesTheSubscriber()
        {
            // A real Pro code starts with the subscriber's email address, where this one has "Fake".
            var model = MakeModel(subscriptionCode: kProCode);
            Assert.That(
                model.WebUserId,
                Is.Not.EqualTo("Fake"),
                "sanity check: the subscriber should not be the one signed in"
            );

            Assert.That(
                model.GetReasonCannotUploadSingleBook(),
                Does.Contain("Pro subscription for Fake")
            );
        }

        [Test]
        public void GetReasonCannotUploadSingleBook_LanguageNotLicensed_IsRefused()
        {
            using (var folder = new TemporaryFolder("CommandLineBookUploaderLicense"))
            {
                LicenseChecker.SetAllowInternetAccess(false);
                LicenseChecker.SetOfflineFolder(folder.FolderPath);
                try
                {
                    LicenseChecker.WriteObfuscatedFile(
                        new LicenseChecker().getCacheFile(),
                        "{\"values\":[[\"some.content\",\"fr\"]]}"
                    );
                    var model = MakeModel(licensedContentId: "some.content");
                    Assert.That(
                        model.TextLanguagesToUpload,
                        Does.Contain("xyz"),
                        "sanity check: the book should have a language to check"
                    );

                    Assert.That(
                        model.GetReasonCannotUploadSingleBook(),
                        Does.Contain("has not licensed it")
                    );
                }
                finally
                {
                    LicenseChecker.SetAllowInternetAccess(true);
                    LicenseChecker.SetOfflineFolder(null);
                }
            }
        }

        private static JObject MakeExistingBook(string uploader, bool canReupload, int count = 1)
        {
            return JObject.FromObject(
                new
                {
                    id = "abc123",
                    titleFromUpload = "A Title",
                    uploader = new { email = uploader },
                    permissions = new { reupload = canReupload },
                    count,
                }
            );
        }

        [TestCase(true)]
        [TestCase(false)]
        public void GetReasonCannotReplaceExistingBook_NothingThere_ReturnsNull(bool update)
        {
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(null, update, kOwner),
                Is.Null
            );
        }

        // The user's own book, and one that they have permission to replace
        [TestCase(kOwner)]
        [TestCase("other@example.com")]
        public void GetReasonCannotReplaceExistingBook_CanReplace_OnlyIfAsked(string uploader)
        {
            var existing = MakeExistingBook(uploader, canReupload: true);

            var reason = BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(
                existing,
                false,
                kOwner
            );
            Assert.That(reason, Does.Contain("add --update"));
            Assert.That(reason, Does.Contain("/book/abc123"));
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(existing, true, kOwner),
                Is.Null
            );
        }

        [Test]
        public void GetReasonCannotReplaceExistingBook_NoPermission_RefusesEvenIfAsked()
        {
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(
                    MakeExistingBook("other@example.com", canReupload: false),
                    true,
                    kOwner
                ),
                Does.Contain("does not have permission")
            );
        }

        [Test]
        public void GetReasonCannotReplaceExistingBook_Several_ReplacesOnlyTheUsersOwn()
        {
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(
                    MakeExistingBook(kOwner, canReupload: true, count: 2),
                    true,
                    kOwner
                ),
                Is.Null
            );
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(
                    MakeExistingBook("other@example.com", canReupload: true, count: 2),
                    true,
                    kOwner
                ),
                Does.Contain("2 books with the same ID")
            );
        }
    }
}
