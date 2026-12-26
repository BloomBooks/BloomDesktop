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
        private class HiddenForm : Form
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

        /// <summary>
        /// The server thread copies the open forms for every API request while the UI thread
        /// opens and closes forms (BL-17494).
        /// </summary>
        [Test]
        public void Snapshot_FormsOpenAndCloseOnAnotherThread_DoesNotThrow()
        {
            using var stop = new CancellationTokenSource();
            using var formsAreChanging = new ManualResetEventSlim();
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
                        if (open.Count > 20)
                        {
                            var oldest = open.Dequeue();
                            oldest.Close();
                            oldest.Dispose();
                            formsAreChanging.Set();
                        }
                    }
                }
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
            try
            {
                Assert.That(
                    formsAreChanging.Wait(TimeSpan.FromSeconds(10)),
                    "the forms never started opening and closing"
                );
                var readsUntil = DateTime.UtcNow.AddSeconds(1);
                while (DateTime.UtcNow < readsUntil)
                    OpenForms.Snapshot();
            }
            finally
            {
                stop.Cancel();
                uiThread.Join(TimeSpan.FromSeconds(10));
            }
            Assert.That(uiThreadProblem, Is.Null);
        }
    }
}
