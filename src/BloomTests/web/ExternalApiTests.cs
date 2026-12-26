using System.Threading.Tasks;
using Bloom;
using Bloom.Api;
using Bloom.Book;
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
