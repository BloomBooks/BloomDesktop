using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using Bloom.Collection;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.Progress;

namespace Bloom.WebLibraryIntegration
{
    /// <summary>
    /// Checks that a collection's default bookshelf is one that its subscription has on Bloom Library,
    /// for uploading from the command line. The front end has its own version of this check, for the
    /// Publish > Web screen and the Settings dialog (useGetEnterpriseBookshelves.tsx).
    /// </summary>
    internal static class SubscriptionBookshelves
    {
        // These two are the same as in ContentfulContext.tsx. The key gives read access to published
        // content only, and is not a secret.
        private const string kContentfulSpace = "72i7e2mqidxz";
        private const string kContentfulKey = "XPudkny5JX74w0dxrwqS_WY3GUBA5xO_AzFR7fwO2aE";

        private static readonly HttpClient s_httpClient = new HttpClient
        {
            Timeout = TimeSpan.FromSeconds(15),
        };

        /// <summary>
        /// Returns null if books of this collection may go to its default bookshelf (or it has none),
        /// and otherwise the reason that they may not.
        /// If Contentful cannot be reached, this only warns: it is unreachable from some countries
        /// where our own server works, and uploading has to be possible there (BL-17001).
        /// </summary>
        /// <param name="httpClient">for tests; leave it out to ask Contentful</param>
        internal static async Task<string> GetProblemWithDefaultBookshelf(
            CollectionSettings settings,
            IProgress progress,
            HttpClient httpClient = null
        )
        {
            var bookshelf = settings.DefaultBookshelf;
            if (string.IsNullOrEmpty(bookshelf))
                return null;

            HashSet<string> bookshelves;
            try
            {
                bookshelves = GetBookshelves(
                    await (httpClient ?? s_httpClient).GetStringAsync(
                        $"https://cdn.contentful.com/spaces/{kContentfulSpace}/entries?access_token={kContentfulKey}"
                            + "&content_type=enterpriseSubscription&select=fields.collections&include=1"
                            + $"&fields.id={Uri.EscapeDataString(settings.Subscription.Descriptor)}"
                    )
                );
            }
            // A JsonException means that something else answered, such as a page saying that the site is blocked.
            catch (Exception e)
                when (e is HttpRequestException || e is TaskCanceledException || e is JsonException)
            {
                progress.WriteWarning(
                    "{0}",
                    $"Bloom could not check that the bookshelf \"{bookshelf}\" belongs to this collection's subscription. ({e.Message})"
                );
                return null;
            }

            // Like the screen, do not object if Contentful does not know the subscription.
            if (bookshelves == null || bookshelves.Contains(bookshelf))
                return null;
            return $"The collection's bookshelf, \"{bookshelf}\", is not one of the bookshelves of its Bloom subscription. Choose another one in Bloom's Collection Settings.";
        }

        /// <summary>
        /// The url keys of the subscription's bookshelves, from what Contentful says about it, or null
        /// if Contentful has no such subscription.
        /// </summary>
        private static HashSet<string> GetBookshelves(string json)
        {
            var response = JObject.Parse(json);
            if (!response.SelectToken("items", errorWhenNoMatch: true).Any())
                return null;
            // The subscription only links to its bookshelves; the linked entries are in "includes", except
            // any that are not published. Contentful leaves "includes" out when it would be empty.
            return response
                .SelectTokens("includes.Entry[*].fields.urlKey")
                .Select(urlKey => (string)urlKey)
                .ToHashSet();
        }
    }
}
