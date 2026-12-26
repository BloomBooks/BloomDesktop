using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.ExternalPrograms;
using NUnit.Framework;

namespace BloomTests.web
{
    [TestFixture]
    public class ExternalApiTests
    {
        [TestCase("ai-images", "null")]
        [TestCase("ai-images", "not json")]
        [TestCase("lock-book", "{}")]
        [TestCase("lock-book", "not json")]
        public void RequestThatWeCannotRead_FailsEachTime_AndReportsNothing(
            string endpoint,
            string body
        )
        {
            using var server = new BloomServer(new BookSelection());
            new AiImagesApi(null, null, null, null, null, null).RegisterWithApiHandler(
                server.ApiHandler
            );
            using var locks = new BookLocks();
            using var lockApi = new BookLockApi(locks, null, null, null, null, null);
            lockApi.RegisterWithApiHandler(server.ApiHandler);
            NonFatalProblem.LastNonFatalProblemReported = null;
            // The second one shows that the first did not leave an ai-images job that seems to be running.
            for (var i = 0; i < 2; i++)
            {
                var request = new PretendRequestInfo(
                    BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/" + endpoint,
                    HttpMethods.Post
                )
                {
                    RequestContentType = "application/json",
                };
                request.SetPostJson(body);

                server
                    .ApiHandler.ProcessRequestAsync(request, "api/external/" + endpoint)
                    .GetAwaiter()
                    .GetResult();

                Assert.That(request.StatusDescription, Does.StartWith("external/" + endpoint));
            }
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
        }

        [Test]
        public async Task MissingExternalEndpoint_Answers404_AndReportsNothing()
        {
            var handler = new BloomApiHandler(new BookSelection());
            handler.RegisterEndpointHandler("external/real", r => r.PostSucceeded(), false);
            handler.RegisterEndpointHandler("other", r => r.PostSucceeded(), false);
            NonFatalProblem.LastNonFatalProblemReported = null;
            var request = new PretendRequestInfo(
                BloomServer.ServerUrlWithBloomPrefixEndingInSlash + "api/external/guess"
            );

            await handler.ProcessRequestAsync(request, "api/external/guess");

            Assert.That(request.StatusCode, Is.EqualTo(404));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            Assert.That(
                handler.GetRegisteredEndpoints("external/"),
                Is.EqualTo(new[] { "external/real" })
            );
        }
    }
}
