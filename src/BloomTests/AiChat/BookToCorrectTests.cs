using Bloom.AiChat;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>Tests which addresses the Assistant may get a book from, and where its files are.</summary>
    [TestFixture]
    public class BookToCorrectTests
    {
        [TestCase("https://bloomlibrary.org/book/o6ey7DCHpP", "o6ey7DCHpP", false)]
        [TestCase("https://BloomLibrary.org/book/o6ey7DCHpP/?lang=en#top", "o6ey7DCHpP", false)]
        [TestCase("https://bloomlibrary.org/language:es/book/o6ey7DCHpP", "o6ey7DCHpP", false)]
        [TestCase("https://dev.bloomlibrary.org/book/2GN0oyirik", "2GN0oyirik", true)]
        public void FromAddress_PageOfABook_GivesItsIdAndSite(
            string address,
            string id,
            bool isOnDevSite
        ) =>
            Assert.That(
                BookToCorrect.FromAddress(address),
                Is.EqualTo(new BookToCorrect(id, isOnDevSite))
            );

        [TestCase("https://bloomlibrary.org/")]
        [TestCase("https://bloomlibrary.org/player/o6ey7DCHpP")]
        [TestCase("https://bloomlibrary.org/book/")]
        [TestCase("https://bloomlibrary.org/book/..%2f..%2fopds")]
        [TestCase("https://bloomlibrary.org.example.com/book/o6ey7DCHpP")]
        [TestCase("https://bloomlibrary.org@example.com/book/o6ey7DCHpP")]
        [TestCase("https://example.com/https://bloomlibrary.org/book/o6ey7DCHpP")]
        [TestCase("http://bloomlibrary.org/book/o6ey7DCHpP")]
        [TestCase("file:///C:/book/o6ey7DCHpP")]
        [TestCase("o6ey7DCHpP")]
        [TestCase("")]
        public void FromAddress_AnythingElse_IsRefused(string address) =>
            Assert.That(BookToCorrect.FromAddress(address), Is.Null);

        [TestCase(
            "https://s3.amazonaws.com/BloomLibraryBooks/ann%2bb%40example.com%2fa19a05d4%2fThe+red+ball%2f",
            "https://s3.amazonaws.com/BloomLibraryBooks/ann+b@example.com/a19a05d4"
        )]
        [TestCase(
            "https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/o6ey7DCHpP%2f1700000000%2fCat",
            "https://s3.amazonaws.com/BloomLibraryBooks-Sandbox/o6ey7DCHpP/1700000000"
        )]
        public void GetDownloadUrl_DecodesIt_AndLeavesOutTheTitle(
            string baseUrl,
            string expected
        ) => Assert.That(BookToCorrect.GetDownloadUrl(baseUrl), Is.EqualTo(expected));
    }
}
