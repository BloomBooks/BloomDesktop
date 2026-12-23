using System;
using System.Net;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using Bloom.Collection;
using Bloom.SubscriptionAndFeatures;
using Bloom.WebLibraryIntegration;
using NUnit.Framework;
using SIL.Progress;

namespace BloomTests.WebLibraryIntegration
{
    /// <summary>
    /// Tests of the check that a collection's bookshelf belongs to its subscription, with made-up
    /// replies from Contentful.
    /// </summary>
    [TestFixture]
    public class SubscriptionBookshelvesTests
    {
        // A subscription with one published bookshelf, "ours", and one that is not published.
        private const string kSubscriptionWithBookshelf =
            @"{""items"":[{""fields"":{""collections"":[{""sys"":{""id"":""1""}},{""sys"":{""id"":""2""}}]}}],
               ""includes"":{""Entry"":[
                 {""sys"":{""id"":""1""},""fields"":{""urlKey"":""ours""}}]}}";

        // Contentful leaves out "fields" and "includes" when they would be empty.
        private const string kSubscriptionWithoutBookshelves =
            @"{""items"":[{""sys"":{""id"":""9""}}]}";
        private const string kNoSuchSubscription = @"{""items"":[]}";

        /// <summary>
        /// Replies to every request with the given text, or fails if there is none.
        /// </summary>
        private class FakeContentful : HttpMessageHandler
        {
            public string Reply;
            public Uri RequestedUri;

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken
            )
            {
                RequestedUri = request.RequestUri;
                if (Reply == null)
                    throw new HttpRequestException("simulated network failure");
                return Task.FromResult(
                    new HttpResponseMessage(HttpStatusCode.OK)
                    {
                        Content = new StringContent(Reply),
                    }
                );
            }
        }

        private static string GetProblem(
            string bookshelf,
            FakeContentful contentful,
            IProgress progress = null
        )
        {
            var settings = new CollectionSettings
            {
                Subscription = new Subscription("Test-727011-1339"),
                DefaultBookshelf = bookshelf,
            };
            return SubscriptionBookshelves
                .GetProblemWithDefaultBookshelf(
                    settings,
                    progress ?? new NullProgress(),
                    new HttpClient(contentful)
                )
                .Result;
        }

        /// <summary>
        /// Only a published bookshelf of the subscription itself is accepted. As on the screen, a
        /// subscription that Contentful does not know is not held against the user.
        /// </summary>
        [TestCase(kSubscriptionWithBookshelf, "ours", true)]
        [TestCase(kSubscriptionWithBookshelf, "someone-elses", false)]
        [TestCase(kSubscriptionWithoutBookshelves, "ours", false)]
        [TestCase(kNoSuchSubscription, "ours", true)]
        public void GetProblemWithDefaultBookshelf_AcceptsOnlyTheSubscriptionsOwn(
            string reply,
            string bookshelf,
            bool accepted
        )
        {
            var contentful = new FakeContentful { Reply = reply };

            var problem = GetProblem(bookshelf, contentful);

            Assert.That(contentful.RequestedUri.Query, Does.Contain("fields.id=Test"));
            if (accepted)
                Assert.That(problem, Is.Null);
            else
                Assert.That(problem, Does.Contain($"\"{bookshelf}\", is not one of"));
        }

        /// <summary>
        /// A collection with no bookshelf has nothing to ask Contentful about.
        /// </summary>
        [Test]
        public void GetProblemWithDefaultBookshelf_NoBookshelf_DoesNotAsk()
        {
            var contentful = new FakeContentful { Reply = kNoSuchSubscription };

            Assert.That(GetProblem("", contentful), Is.Null);
            Assert.That(contentful.RequestedUri, Is.Null);
        }

        /// <summary>
        /// Contentful cannot be reached from some countries, where uploading must work all the same,
        /// whether the request fails or something other than Contentful answers it.
        /// </summary>
        [TestCase(null)]
        [TestCase("<html>This site is blocked</html>")]
        [TestCase(@"{""message"":""blocked""}")]
        public void GetProblemWithDefaultBookshelf_ContentfulUnreachable_OnlyWarns(string reply)
        {
            var progress = new StringBuilderProgress();

            Assert.That(
                GetProblem("ours", new FakeContentful { Reply = reply }, progress),
                Is.Null
            );
            Assert.That(progress.Text, Does.Contain("could not check that the bookshelf"));
        }
    }
}
