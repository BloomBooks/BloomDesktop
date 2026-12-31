using System;
using System.Text.RegularExpressions;
using Bloom.CollectionCreating;
using Bloom.WebLibraryIntegration;

namespace Bloom.AiChat
{
    /// <summary>
    /// A book on Bloom Library that a person wants to correct with the Assistant. The AI writes the address of its page (see
    /// AiChatCorrect.tsx), and Bloom itself gets the book when the person has clicked the button.
    /// </summary>
    /// <param name="Id">the id in the address of the book's page</param>
    /// <param name="IsOnDevSite">whether the page is on dev.bloomlibrary.org, whichever site this Bloom uses</param>
    internal record BookToCorrect(string Id, bool IsOnDevSite)
    {
        /// <summary>The book with this page, or null if this is not the address of the page of a book on Bloom Library.</summary>
        public static BookToCorrect FromAddress(string address)
        {
            if (
                !Uri.TryCreate(address, UriKind.Absolute, out var uri)
                || uri.Scheme != Uri.UriSchemeHttps
                || (uri.Host != "bloomlibrary.org" && uri.Host != "dev.bloomlibrary.org")
            )
                return null;
            // Something can come before, as in /language:es/book/<id>.
            var match = Regex.Match(uri.AbsolutePath, "/book/([A-Za-z0-9]+)/?$");
            return match.Success
                ? new BookToCorrect(match.Groups[1].Value, uri.Host == "dev.bloomlibrary.org")
                : null;
        }

        /// <summary>
        /// The address from which BookDownload gets a book.
        /// </summary>
        /// <param name="baseUrl">what Bloom Library says about where the files of the book are, such as
        /// https://s3.amazonaws.com/BloomLibraryBooks/ann%40example.com%2f1234%2fThe+cat%2f</param>
        internal static string GetDownloadUrl(string baseUrl)
        {
            var url = Uri.UnescapeDataString(baseUrl).TrimEnd('/');
            // The last part is the title.
            return url.Substring(0, url.LastIndexOf('/'));
        }

        /// <summary>
        /// Get the book into a new collection of its own, as "Download for editing" on the website does. This takes a while.
        /// It throws if it does not work.
        /// </summary>
        /// <returns>the settings file of the new collection, and the folder of the book in it</returns>
        public (string collection, string bookFolder) Download()
        {
            var record = new BloomLibraryBookApiClient().GetBookRecord(Id, IsOnDevSite);
            var downloader = new BookDownload(ProjectContext.CreateBloomS3Client());
            var bookFolder = downloader.HandleDownloadWithoutProgress(
                GetDownloadUrl((string)record["baseUrl"]),
                NewCollectionWizard.DefaultParentDirectoryForCollections,
                Id
            );
            return (downloader.PathToCollectionCreatedForLastDownload, bookFolder);
        }
    }

    /// <summary>The collection that a chat was in before Bloom switched to one for correcting a book.</summary>
    internal class EarlierCollection
    {
        /// <summary>Its .bloomCollection file.</summary>
        public string settingsFile;

        /// <summary>The folder of the book that was selected there. It can be empty.</summary>
        public string bookFolder;
    }

    /// <summary>
    /// The chat to show when Bloom has switched to another collection because of it.
    /// </summary>
    /// <param name="CollectionFolder">the collection that Bloom switches to</param>
    /// <param name="ChatFolder">see SavedAiChat.Folder</param>
    /// <param name="BookToCorrect">the folder of the book with which the AI is to go on by itself, or null if it is to wait
    /// for the person</param>
    internal record ChatAfterSwitch(
        string CollectionFolder,
        string ChatFolder,
        string BookToCorrect
    );
}
