using System;
using System.Threading;
using Bloom.MiscUI;
using NUnit.Framework;

namespace BloomTests.MiscUI
{
    [TestFixture]
    public class OpenFormsTests
    {
        [Test]
        public void HasFormsLock_ThisWinForms_True()
        {
            Assert.That(
                OpenForms.HasFormsLock,
                "WinForms no longer has FormCollection.CollectionSyncRoot, so Snapshot can miss a form"
            );
        }

        [Test]
        public void Snapshot_FormsOpen_ContainsEachOnceInOrderOpened()
        {
            using var first = new HiddenForm();
            using var second = new HiddenForm();
            first.Show();
            second.Show();
            var forms = OpenForms.Snapshot();
            Assert.That(forms, Has.Exactly(1).SameAs(first));
            Assert.That(forms, Has.Exactly(1).SameAs(second));
            Assert.That(forms.IndexOf(first), Is.LessThan(forms.IndexOf(second)));
        }

        /// <summary>
        /// The server thread copies the open forms for every API request while the UI thread
        /// opens and closes forms (BL-17494). A form that stays open, such as Bloom's main
        /// window, is in every copy.
        /// </summary>
        [Test]
        public void Snapshot_FormsOpenAndCloseOnAnotherThread_KeepsTheFormThatStaysOpen()
        {
            using var formThatStaysIsOpen = new ManualResetEventSlim();
            var churn = new FormChurn(whenFormsOpen: stop => formThatStaysIsOpen.Wait(stop));
            try
            {
                churn.WaitUntilFormsOpen();
                // This form opens after the first 20, so each one that closes moves it down.
                using var formThatStays = new HiddenForm();
                formThatStays.Show();
                formThatStaysIsOpen.Set();
                var readsUntil = DateTime.UtcNow.AddSeconds(1);
                while (DateTime.UtcNow < readsUntil)
                {
                    if (!OpenForms.Snapshot().Contains(formThatStays))
                        Assert.Fail("a copy left out the form that stays open");
                }
            }
            finally
            {
                churn.Stop();
            }
            churn.AssertStoppedCleanly();
        }
    }
}
