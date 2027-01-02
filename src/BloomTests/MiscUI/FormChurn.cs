using System;
using System.Collections.Generic;
using System.Threading;
using System.Windows.Forms;
using NUnit.Framework;

namespace BloomTests.MiscUI
{
    /// <summary>
    /// Opens and closes hidden forms on a UI thread of its own, so that a test can read
    /// Application.OpenForms from another thread while it changes. It keeps about
    /// kFormsKeptOpen forms open, opening a new one and closing the oldest, so that each read of the collection
    /// takes long enough for a change to land during it.
    /// </summary>
    internal sealed class FormChurn
    {
        private const int kFormsKeptOpen = 20;
        private readonly CancellationTokenSource _stop = new CancellationTokenSource();
        private readonly ManualResetEventSlim _formsOpen = new ManualResetEventSlim();
        private readonly Thread _thread;
        private int _formsOpened;
        private Exception _problem;
        private bool _finished;

        /// <param name="whenFormsOpen">Runs on the churn's thread once the first
        /// kFormsKeptOpen forms are open, before any of them closes. It may wait on the token it gets, which is cancelled
        /// when the churn stops.</param>
        public FormChurn(Action<CancellationToken> whenFormsOpen = null)
        {
            _thread = new Thread(() => Churn(whenFormsOpen)) { IsBackground = true };
            _thread.SetApartmentState(ApartmentState.STA);
            _thread.Start();
        }

        /// <summary>How many forms the churn has opened so far.</summary>
        public int FormsOpened => Volatile.Read(ref _formsOpened);

        /// <summary>
        /// Waits until the first kFormsKeptOpen forms are open; fails the test after ten seconds.
        /// </summary>
        public void WaitUntilFormsOpen()
        {
            Assert.That(
                _formsOpen.Wait(TimeSpan.FromSeconds(10)),
                "the forms never started opening"
            );
        }

        /// <summary>Stops opening forms and closes the ones still open.</summary>
        public void Stop()
        {
            _stop.Cancel();
            _finished = _thread.Join(TimeSpan.FromSeconds(10));
            if (_finished)
            {
                _stop.Dispose();
                _formsOpen.Dispose();
            }
        }

        /// <summary>
        /// Fails the test if the churn's thread did not finish or met an exception. Call after Stop.
        /// </summary>
        public void AssertStoppedCleanly()
        {
            Assert.That(_finished, "the forms thread did not finish closing its forms");
            Assert.That(_problem, Is.Null);
        }

        private void Churn(Action<CancellationToken> whenFormsOpen)
        {
            var open = new Queue<Form>();
            try
            {
                while (!_stop.IsCancellationRequested)
                {
                    var form = new HiddenForm();
                    form.Show();
                    open.Enqueue(form);
                    Interlocked.Increment(ref _formsOpened);
                    if (open.Count == kFormsKeptOpen && !_formsOpen.IsSet)
                    {
                        _formsOpen.Set();
                        whenFormsOpen?.Invoke(_stop.Token);
                    }
                    if (open.Count > kFormsKeptOpen)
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
                _problem = e;
            }
            finally
            {
                foreach (var form in open)
                {
                    form.Close();
                    form.Dispose();
                }
            }
        }
    }
}
