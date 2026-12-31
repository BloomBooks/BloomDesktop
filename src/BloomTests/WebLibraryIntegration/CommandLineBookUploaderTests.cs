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

        /// <summary>
        /// A subscription of any tier is enough.
        /// </summary>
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

        /// <summary>
        /// With no usable subscription, the reason says what is wrong with it.
        /// </summary>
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

        /// <summary>
        /// A collection that was made to correct a book on the site needs no subscription for that, but it
        /// does when the site does not have the book.
        /// </summary>
        [TestCase("", "Default", false)]
        [TestCase("", "SIL-LEAD", false)] // as in a book from the site, which hides the code
        [TestCase("SIL-LEAD-***-***", "Default", false)]
        [TestCase("Legacy-LC-005839-2533", "Local-Community", false)] // expired
        [TestCase(kProCode, "Default", true)]
        public void GetReasonSubscriptionIsNotEnough_DownloadedForEditing_OnlyNeededForNewBook(
            string code,
            string branding,
            bool mayUploadNewBook
        )
        {
            var subscription = Subscription.FromCollectionSettingsInfo(
                code,
                branding,
                editingABlorgBook: true
            );

            Assert.That(
                CommandLineBookUploader.GetReasonSubscriptionIsNotEnough(subscription),
                Is.Null
            );
            Assert.That(
                CommandLineBookUploader.GetReasonSubscriptionIsNotEnough(
                    subscription,
                    isKnownToBeNew: true
                ),
                mayUploadNewBook ? Is.Null : Does.Contain("the book is not there now")
            );
        }

        /// <summary>
        /// Only a book's own folder counts as a book, whatever stray files the folders above it have.
        /// </summary>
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
                // Bloom can also open a book whose file is .html.
                var bookWithHtml = Path.Combine(collection, "Html Book");
                Directory.CreateDirectory(bookWithHtml);
                File.WriteAllText(Path.Combine(bookWithHtml, "Html Book.html"), "<html/>");
                File.WriteAllText(Path.Combine(book, "meta.json"), "{}");
                File.WriteAllText(Path.Combine(bookOutsideCollection, "meta.json"), "{}");
                File.WriteAllText(Path.Combine(collection, "My Books.bloomCollection"), "<x/>");

                Assert.That(CommandLineBookUploader.IsBookFolder(book), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(bookWithoutMetadata), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(bookOutsideCollection), Is.True);
                Assert.That(CommandLineBookUploader.IsBookFolder(bookWithHtml), Is.True);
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
            string licensedContentId = null,
            bool editingABlorgBook = false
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
            settings.EditingABlorgBook = editingABlorgBook;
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

        /// <summary>
        /// A book that has everything the screen asks for may be uploaded.
        /// </summary>
        [Test]
        public void GetReasonCannotUploadSingleBook_BookIsReady_ReturnsNull()
        {
            Assert.That(MakeModel().GetReasonCannotUploadSingleBook(), Is.Null);
        }

        /// <summary>
        /// A title is required.
        /// </summary>
        [Test]
        public void GetReasonCannotUploadSingleBook_NoTitle_SaysSo()
        {
            Assert.That(
                MakeModel(hasTitle: false).GetReasonCannotUploadSingleBook(),
                Does.Contain("no title")
            );
        }

        /// <summary>
        /// The original's copyright does not stand in for the book's own, as it does in bulk upload.
        /// </summary>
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

        /// <summary>
        /// A template needs no copyright.
        /// </summary>
        [Test]
        public void GetReasonCannotUploadSingleBook_TemplateWithoutCopyright_ReturnsNull()
        {
            Assert.That(
                MakeModel(copyright: null, isTemplate: true).GetReasonCannotUploadSingleBook(),
                Is.Null
            );
        }

        /// <summary>
        /// A book made from the Playground template is refused.
        /// </summary>
        [Test]
        public void GetReasonCannotUploadSingleBook_PlaygroundBook_SaysSo()
        {
            Assert.That(
                MakeModel(lineage: "aeb176bc-76fa-44e2-bb9d-6350698fce47")
                    .GetReasonCannotUploadSingleBook(),
                Does.Contain("Playground")
            );
        }

        /// <summary>
        /// A Pro subscription can be used only with its subscriber's Bloom Library account.
        /// </summary>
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

        /// <summary>
        /// Somebody else, such as Bloom's staff, may correct a book that was published with a Pro subscription.
        /// </summary>
        [Test]
        public void GetReasonCannotUploadSingleBook_CorrectingProBookOfSomeoneElse_ReturnsNull()
        {
            var model = MakeModel(subscriptionCode: kProCode, editingABlorgBook: true);
            Assert.That(
                model.CheckSubscriptionMatchBeforeUpload(),
                Is.Not.Null,
                "sanity check: it is the subscription of somebody else"
            );

            Assert.That(model.GetReasonCannotUploadSingleBook(), Is.Null);
        }

        /// <summary>
        /// A book with a restricted license may be uploaded only in the licensed languages.
        /// </summary>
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

        /// <summary>
        /// The folder for the copy that is uploaded has the name of the book's folder, and goes away
        /// with its parent once the upload is over.
        /// </summary>
        [Test]
        public void MakeFolderForPreparedBook_HasBooksName_AndCleansUp()
        {
            var book = CreateBook();
            string parent;
            using (var folder = BookUpload.MakeFolderForPreparedBook(book))
            {
                Assert.That(Directory.Exists(folder.FolderPath), Is.True);
                Assert.That(
                    Path.GetFileName(folder.FolderPath),
                    Is.EqualTo(Path.GetFileName(book.FolderPath))
                );
                parent = Path.GetDirectoryName(folder.FolderPath);
            }
            Assert.That(Directory.Exists(parent), Is.False);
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

        /// <summary>
        /// From a collection that was made to correct a book, only that one is replaced, and not another with the
        /// same instance ID.
        /// </summary>
        [Test]
        public void GetReasonNotTheBookToCorrect_OnlyWhenAnotherBookWouldBeReplaced()
        {
            var existing = MakeExistingBook(kOwner, canReupload: true); // its id is abc123
            Assert.That(
                CommandLineBookUploader.GetReasonNotTheBookToCorrect(
                    JObject.FromObject(new { databaseId = "xyz789" }),
                    existing
                ),
                Does.Contain("/book/xyz789").And.Contain("/book/abc123")
            );
            Assert.That(
                CommandLineBookUploader.GetReasonNotTheBookToCorrect(
                    JObject.FromObject(new { databaseId = "abc123" }),
                    existing
                ),
                Is.Null
            );
            Assert.That(
                CommandLineBookUploader.GetReasonNotTheBookToCorrect(null, existing),
                Is.Null
            );
        }

        /// <summary>
        /// A new book needs no permission to replace anything.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void GetReasonCannotReplaceExistingBook_NothingThere_ReturnsNull(bool update)
        {
            Assert.That(
                BloomLibraryPublishModel.GetReasonCannotReplaceExistingBook(null, update, kOwner),
                Is.Null
            );
        }

        /// <summary>
        /// The user's own book, or another that they have permission to replace, is replaced only on request.
        /// </summary>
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

        /// <summary>
        /// Asking to replace a book does not get around a lack of permission.
        /// </summary>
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

        /// <summary>
        /// When several books have the ID, only the user's own is certain to be the one they mean.
        /// </summary>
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
