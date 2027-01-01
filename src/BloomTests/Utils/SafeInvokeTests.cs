using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Windows.Forms;
using Bloom.ToPalaso;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>
    /// Tests of SafeInvoke.Invoke called from a thread other than the UI thread without
    /// forceSynchronous, so that the work is queued for the UI thread. A fake UI thread holds the
    /// queued work until the test runs it, which lets a test dispose the control in between.
    /// </summary>
    [TestFixture]
    [Apartment(ApartmentState.STA)]
    public class SafeInvokeTests
    {
        private HoldingUiThread _uiThread;
        private IDisposable _restoreUiThread;
        private RecordingTraceListener _traceListener;

        /// <summary>Hold queued work, and record failed asserts in place of showing them.</summary>
        [SetUp]
        public void SetUp()
        {
            _uiThread = new HoldingUiThread();
            _restoreUiThread = UiThread.ReplaceForTests(_uiThread);
            // A failed Debug.Assert must neither stop the test host nor open a dialog; record it
            // instead, so that a test can say whether one happened.
            Utilities.DisableDebugListeners();
            _traceListener = new RecordingTraceListener();
            Trace.Listeners.Add(_traceListener);
        }

        /// <summary>Put back the UI thread and the trace listeners.</summary>
        [TearDown]
        public void TearDown()
        {
            Trace.Listeners.Remove(_traceListener);
            Utilities.EnableDebugListeners();
            _restoreUiThread.Dispose();
        }

        /// <summary>
        /// The user can close a control while work for it waits for the UI thread. The work is then
        /// dropped, and nothing is thrown or asserted, whichever way the caller asked for errors to
        /// be treated.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void Invoke_Queued_ControlDisposedBeforeWorkRuns_DropsWorkQuietly(
            bool throwIfAnythingGoesWrong
        )
        {
            var control = MakeControlWithHandle();
            var ran = false;

            SafeInvoke.Invoke("test", control, false, throwIfAnythingGoesWrong, () => ran = true);
            Assert.That(_uiThread.HeldCount, Is.EqualTo(1), "SANITY: the work should be queued");
            control.Dispose();
            Assert.That(control.IsDisposed, Is.True, "SANITY: the control should be disposed");

            Assert.DoesNotThrow(
                () => _uiThread.RunHeld(),
                "queued work for a control that has gone should be dropped, not thrown"
            );
            Assert.That(ran, Is.False, "the action must not run once its control has gone");
            Assert.That(
                _traceListener.Failures,
                Is.Empty,
                "dropping work for a control that has gone is not a failed assertion"
            );
        }

        /// <summary>
        /// Work queued for a control that is still there when the UI thread gets to it runs.
        /// </summary>
        [TestCase(true)]
        [TestCase(false)]
        public void Invoke_Queued_ControlStillAlive_RunsWork(bool throwIfAnythingGoesWrong)
        {
            using (var control = MakeControlWithHandle())
            {
                var ran = false;

                SafeInvoke.Invoke(
                    "test",
                    control,
                    false,
                    throwIfAnythingGoesWrong,
                    () => ran = true
                );
                Assert.That(ran, Is.False, "SANITY: the work should wait for the UI thread");
                _uiThread.RunHeld();

                Assert.That(ran, Is.True, "the action should run when its control is still there");
                Assert.That(_traceListener.Failures, Is.Empty);
            }
        }

        /// <summary>
        /// A control that has no window handle yet, at the time of the call, is an error of the
        /// caller's: it is thrown at the call when the caller asked for that, and otherwise
        /// swallowed, and in both cases nothing is queued.
        /// </summary>
        [Test]
        public void Invoke_Queued_ControlHasNoHandleAtCallTime_ErrorAtTheCallAndNothingQueued()
        {
            using (var control = new Control())
            {
                Assert.That(control.IsHandleCreated, Is.False, "SANITY: no handle yet");
                var ran = false;

                Assert.Throws<ApplicationException>(
                    () => SafeInvoke.Invoke("test", control, false, true, () => ran = true),
                    "the caller asked for errors to be thrown"
                );
                Assert.That(_uiThread.HeldCount, Is.EqualTo(0), "nothing should be queued");

                Assert.DoesNotThrow(
                    () => SafeInvoke.Invoke("test", control, false, false, () => ran = true),
                    "the caller asked for errors to be swallowed"
                );
                Assert.That(_uiThread.HeldCount, Is.EqualTo(0), "nothing should be queued");
                Assert.That(
                    _traceListener.Failures,
                    Has.Count.EqualTo(1),
                    "a swallowed error should still fail a debug build's assertion"
                );
                Assert.That(ran, Is.False);
            }
        }

        private static Control MakeControlWithHandle()
        {
            var control = new Control();
            control.CreateControl();
            Assert.That(
                control.IsHandleCreated,
                Is.True,
                "SANITY: the control should have a handle"
            );
            return control;
        }

        /// <summary>
        /// Records failed assertions instead of acting on them.
        /// </summary>
        private class RecordingTraceListener : TraceListener
        {
            public readonly List<string> Failures = new List<string>();

            public override void Fail(string message) => Failures.Add(message);

            public override void Fail(string message, string detailMessage) =>
                Failures.Add(message);

            public override void Write(string message) { }

            public override void WriteLine(string message) { }
        }
    }
}
