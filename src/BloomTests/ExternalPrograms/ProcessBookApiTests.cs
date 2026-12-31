using System;
using Bloom;
using Bloom.ExternalPrograms;
using Bloom.FreezeDoctor;
using Bloom.Utils;
using Bloom.Workspace;
using NUnit.Framework;

namespace BloomTests.ExternalPrograms
{
    [TestFixture]
    public class ProcessBookApiTests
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
            var whyNot = ProcessBookApi.WhyNotProcessBookNow(tab, isSelectedBook, otherWork, busy);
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
            locks.Lock(new[] { ("cat", @"C:\books\cat") }, chatId: "chat1");
            var whyNot = ProcessBookApi.WhyNotProcessLockedBook(locks, folder, id, chat);
            Assert.That(whyNot != null, Is.EqualTo(isRefused));
        }

        /// <summary>
        /// Once Bloom's message loop has ended there is no main window, and UiThread.Current runs
        /// work on the thread that asks. Work for the UI must then not run at all.
        /// </summary>
        [Test]
        public void InvokeOnUiThread_NoMainWindow_ThrowsWithoutRunningTheAction()
        {
            Assert.That(Shell.GetShellOrNull(), Is.Null, "SANITY: tests have no main window");
            Assert.That(UiThread.Current, Is.InstanceOf<NoUiThread>(), "SANITY");
            var ran = false;

            Assert.Throws<InvalidOperationException>(() =>
                ProcessBookApi.InvokeOnUiThread(() => ran = true)
            );

            Assert.That(ran, Is.False);
        }

        [Test]
        public void OtherWork_IncludesARecording_WhichIsNoLongOperation()
        {
            // Bloom goes on saying this after it has started.
            FreezeDoctorSupport.SetActivity("starting up");
            try
            {
                Assert.That(FreezeDoctorSupport.LongOperationDepth, Is.EqualTo(0), "sanity check");
                Assert.That(ProcessBookApi.OtherWork, Is.Null);
                FreezeDoctorSupport.SetActivity("recording a video");
                Assert.That(ProcessBookApi.OtherWork, Is.EqualTo("recording a video"));
            }
            finally
            {
                FreezeDoctorSupport.SetActivity("");
            }
        }
    }
}
