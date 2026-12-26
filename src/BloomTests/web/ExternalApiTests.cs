using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
using Bloom.ExternalPrograms;
using Bloom.FreezeDoctor;
using Bloom.web.controllers;
using Bloom.Workspace;
using NUnit.Framework;

namespace BloomTests.web
{
    [TestFixture]
    public class ExternalApiTests
    {
        [TestCase(WorkspaceTab.edit, true, null, false, "Edit tab")]
        [TestCase(WorkspaceTab.publish, true, null, false, "Publish tab")]
        [TestCase(WorkspaceTab.publish, false, "making an ePUB", false, "making an ePUB")]
        [TestCase(WorkspaceTab.publish, false, null, true, "Try again")]
        [TestCase(WorkspaceTab.collection, true, null, false, null)]
        [TestCase(WorkspaceTab.edit, false, null, false, null)]
        [TestCase(WorkspaceTab.publish, false, null, false, null)]
        public void WhyNotProcessBookNow_RefusesOnlyWhatIsUnsafe(
            WorkspaceTab tab,
            bool isSelectedBook,
            string otherWork,
            bool busy,
            string expected
        )
        {
            var whyNot = ExternalApi.WhyNotProcessBookNow(tab, isSelectedBook, otherWork, busy);
            Assert.That(whyNot, expected == null ? Is.Null : Does.Contain(expected));
        }

        [Test]
        public void OtherWork_IncludesARecording_WhichIsNoLongOperation()
        {
            // Bloom goes on saying this after it has started.
            FreezeDoctorSupport.SetActivity("starting up");
            try
            {
                Assert.That(FreezeDoctorSupport.LongOperationDepth, Is.EqualTo(0), "sanity check");
                Assert.That(ExternalApi.OtherWork, Is.Null);
                FreezeDoctorSupport.SetActivity("recording a video");
                Assert.That(ExternalApi.OtherWork, Is.EqualTo("recording a video"));
            }
            finally
            {
                FreezeDoctorSupport.SetActivity("");
            }
        }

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
            new ExternalApi(null, null, null, null, null, null, null, null).RegisterWithApiHandler(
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
