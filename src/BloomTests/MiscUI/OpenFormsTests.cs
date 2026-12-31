using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using Bloom.MiscUI;
using NUnit.Framework;

namespace BloomTests.MiscUI
{
    [TestFixture]
    public class OpenFormsTests
    {
        /// <summary>
        /// A form that opens off every screen, without taking the keyboard from whoever is at
        /// this machine.
        /// </summary>
        internal class HiddenForm : Form
        {
            public HiddenForm()
            {
                FormBorderStyle = FormBorderStyle.None;
                ShowInTaskbar = false;
                StartPosition = FormStartPosition.Manual;
                Location = new Point(-32000, -32000);
                Size = new Size(1, 1);
            }

            protected override bool ShowWithoutActivation => true;
        }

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
            using var stop = new CancellationTokenSource();
            using var firstFormsOpen = new ManualResetEventSlim();
            using var formThatStaysIsOpen = new ManualResetEventSlim();
            Exception uiThreadProblem = null;
            var uiThread = new Thread(() =>
            {
                // Keep about 20 forms open, opening a new one and closing the oldest, so that
                // each copy of the collection takes long enough for a change to land during it.
                var open = new Queue<Form>();
                try
                {
                    while (!stop.IsCancellationRequested)
                    {
                        var form = new HiddenForm();
                        form.Show();
                        open.Enqueue(form);
                        if (open.Count == 20 && !firstFormsOpen.IsSet)
                        {
                            firstFormsOpen.Set();
                            formThatStaysIsOpen.Wait(stop.Token);
                        }
                        if (open.Count > 20)
                        {
                            var oldest = open.Dequeue();
                            oldest.Close();
                            oldest.Dispose();
                        }
                    }
                }
                catch (OperationCanceledException) { }
                catch (Exception e)
                {
                    uiThreadProblem = e;
                }
                finally
                {
                    foreach (var form in open)
                    {
                        form.Close();
                        form.Dispose();
                    }
                }
            });
            uiThread.SetApartmentState(ApartmentState.STA);
            uiThread.IsBackground = true;
            uiThread.Start();
            bool uiThreadFinished;
            try
            {
                Assert.That(
                    firstFormsOpen.Wait(TimeSpan.FromSeconds(10)),
                    "the forms never started opening"
                );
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
                stop.Cancel();
                uiThreadFinished = uiThread.Join(TimeSpan.FromSeconds(10));
            }
            Assert.That(uiThreadFinished, "the forms thread did not finish closing its forms");
            Assert.That(uiThreadProblem, Is.Null);
        }
    }
}
