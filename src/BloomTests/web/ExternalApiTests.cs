using System.Threading.Tasks;
using Bloom;
using Bloom.AiChat;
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

        [TestCase(@"C:\books\cat\", null, null, true)]
        [TestCase(null, "cat", null, true)]
        [TestCase(null, "cat", "chat1", false, Description = "its own lock")]
        [TestCase(@"C:\books\cat", null, "chat1", false, Description = "its own lock")]
        [TestCase(@"C:\scratch\cat", null, null, false, Description = "a copy")]
        [TestCase(@"C:\books\dog", null, null, false)]
        public void WhyNotProcessLockedBook_RefusesOnlyABookThatAnotherAiHasLocked(
            string folder,
            string id,
            string chat,
            bool isRefused
        )
        {
            using var locks = new BookLocks { WorkingChatId = "chat1" };
            locks.Lock(new[] { ("cat", @"C:\books\cat") }, "chat1");
            var whyNot = ExternalApi.WhyNotProcessLockedBook(locks, folder, id, chat);
            Assert.That(whyNot != null, Is.EqualTo(isRefused));
        }

        [Test]
        public async Task MissingExternalEndpoint_Answers404WithJson_AndReportsNothing()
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
            Assert.That(request.StatusDescription, Does.Contain("\"endpoint\":\"external/guess\""));
            Assert.That(NonFatalProblem.LastNonFatalProblemReported, Is.Null);
            Assert.That(
                handler.GetRegisteredEndpoints("external/"),
                Is.EqualTo(new[] { "external/real" })
            );
        }
    }
}
