using System.IO;
using Bloom.AiChat;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    [TestFixture]
    public class BookToUploadTests
    {
        private TemporaryFolder _folder;
        private string _collection;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("BookToUploadTests");
            _collection = _folder.Combine("Animals");
            MakeBook("Animals", "The cat");
            MakeBook("Animals 2", "The dog");
            Directory.CreateDirectory(Path.Combine(_collection, "Not a book"));
        }

        [TearDown]
        public void TearDown() => _folder.Dispose();

        private void MakeBook(string collection, string name)
        {
            var book = _folder.Combine(collection, name);
            Directory.CreateDirectory(book);
            File.WriteAllText(Path.Combine(book, name + ".htm"), "<html/>");
            File.WriteAllText(Path.Combine(book, "meta.json"), "{}");
        }

        // Each is from the folder of the collection.
        [TestCase("The cat", true)]
        [TestCase(@"The cat\", true)]
        [TestCase("the CAT", true)]
        [TestCase("../Animals/The cat", true)]
        [TestCase("", false)]
        [TestCase("Not a book", false)]
        [TestCase("Nowhere", false)]
        [TestCase("../Animals 2/The dog", false)]
        [TestCase(@"The cat\..\..\Animals 2\The dog", false)]
        [TestCase(@"The cat\..", false)]
        [TestCase("The cat/The cat.htm", false)]
        public void FindFolder_OnlyABookOfThisCollection(string asked, bool isAccepted)
        {
            var folder = BookToUpload.FindFolder(Path.Combine(_collection, asked), _collection);
            Assert.That(
                folder,
                isAccepted ? Is.EqualTo(Path.Combine(_collection, "The cat")).IgnoreCase : Is.Null
            );
        }

        [TestCase(null)]
        [TestCase("")]
        [TestCase("The cat")]
        [TestCase(@"..\The cat")]
        public void FindFolder_NotAFullPath_IsNull(string asked) =>
            Assert.That(BookToUpload.FindFolder(asked, _collection), Is.Null);

        [Test]
        public void ReadResult_Uploaded_HasTheAddress()
        {
            var result = BookToUpload.ReadResult(
                "\r\nUploading \"A {0} cat\" as a new book...\r\nThe book has been uploaded: https://bloomlibrary.org/my-books/book/a1\r\n"
            );
            Assert.That(result.Address, Is.EqualTo("https://bloomlibrary.org/my-books/book/a1"));
            Assert.That(result.Problem, Is.Null);
        }

        [TestCase(
            "Uploading...\r\nError: No internet.\r\n  Error: The book was not uploaded. See the messages above.\r\n",
            "No internet.\nThe book was not uploaded."
        )]
        [TestCase(
            "Error: The book was not uploaded. It has no title.",
            "The book was not uploaded. It has no title."
        )]
        [TestCase("Uploading...", "The book was not uploaded. Bloom stopped before it was done.")]
        public void ReadResult_NotUploaded_SaysWhy(string output, string expected)
        {
            var result = BookToUpload.ReadResult(output);
            Assert.That(result.Address, Is.Null);
            Assert.That(result.Problem, Is.EqualTo(expected));
            Assert.That(result.Details, Is.EqualTo(output.Trim()));
        }
    }
}
