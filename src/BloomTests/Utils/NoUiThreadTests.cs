using System;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Bloom.ToPalaso;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.Utils
{
    /// <summary>
    /// Tests of NoUiThread, the UiThread.Current of unit tests and console commands, and of the helpers
    /// that go through UiThread.Current.
    /// </summary>
    [TestFixture]
    public class NoUiThreadTests
    {
        /// <summary>Tests get the implementation that runs work inline without asking for it.</summary>
        [Test]
        public void UiThreadCurrent_UnderTest_IsANoUiThread()
        {
            Assert.That(UiThread.Current, Is.TypeOf<NoUiThread>());
        }

        /// <summary>Each call has run its work, on the calling thread, by the time it returns.</summary>
        [Test]
        public void InvokeAndBeginInvoke_RunInlineOnCallingThread()
        {
            var ui = new NoUiThread();
            var caller = Environment.CurrentManagedThreadId;
            var invokedOn = -1;
            var begunOn = -1;

            Assert.That(ui.IsOnUiThread, Is.True);
            ui.Invoke(() => invokedOn = Environment.CurrentManagedThreadId);
            Assert.That(invokedOn, Is.EqualTo(caller));
            Assert.That(ui.Invoke(() => 42), Is.EqualTo(42));
            ui.BeginInvoke(() => begunOn = Environment.CurrentManagedThreadId);
            Assert.That(
                begunOn,
                Is.EqualTo(caller),
                "BeginInvoke should have run before returning"
            );
        }

        /// <summary>An exception is not lost or wrapped.</summary>
        [Test]
        public void Invoke_ActionThrows_ExceptionReachesCaller()
        {
            var ui = new NoUiThread();
            Assert.Throws<InvalidOperationException>(() =>
                ui.Invoke(() => throw new InvalidOperationException())
            );
            Assert.Throws<InvalidOperationException>(() =>
                ui.Invoke<int>(() => throw new InvalidOperationException())
            );
        }

        /// <summary>The caller can await what the function does after its first await.</summary>
        [Test]
        public void InvokeAsync_StartsInlineAndReturnsTheFunctionsTask()
        {
            var ui = new NoUiThread();
            var caller = Environment.CurrentManagedThreadId;
            var startedOn = -1;
            var finish = new TaskCompletionSource<int>();

            var task = ui.InvokeAsync(async () =>
            {
                startedOn = Environment.CurrentManagedThreadId;
                return await finish.Task + 1;
            });

            Assert.That(
                startedOn,
                Is.EqualTo(caller),
                "the function should start before returning"
            );
            Assert.That(task.IsCompleted, Is.False, "SANITY: the function is still waiting");
            finish.SetResult(41);
            Assert.That(task.Wait(TimeSpan.FromSeconds(10)), Is.True);
            Assert.That(task.Result, Is.EqualTo(42));

            var ran = false;
            var plain = ui.InvokeAsync(() =>
            {
                ran = true;
                return Task.CompletedTask;
            });
            Assert.That(ran, Is.True);
            Assert.That(plain.IsCompletedSuccessfully, Is.True);
        }

        /// <summary>The call itself does not throw, as with a real UI thread.</summary>
        [Test]
        public void InvokeAsync_FunctionThrows_ExceptionComesBackThroughTheTask()
        {
            var ui = new NoUiThread();
            Func<Task> throwsAtOnce = () => throw new InvalidOperationException("at once");
            Task task = null;
            Assert.DoesNotThrow(() => task = ui.InvokeAsync(throwsAtOnce));
            Assert.That(task.IsFaulted, Is.True);
            Assert.That(task.Exception.InnerException.Message, Is.EqualTo("at once"));

            var fromAsync = ui.InvokeAsync<int>(async () =>
            {
                await Task.Yield();
                throw new InvalidOperationException("after an await");
            });
            var thrown = Assert.Throws<AggregateException>(() =>
                fromAsync.Wait(TimeSpan.FromSeconds(10))
            );
            Assert.That(thrown.InnerException.Message, Is.EqualTo("after an await"));
        }

        /// <summary>The handler removes itself, so a second idle does not run it again.</summary>
        [Test]
        public void DoOnceOnIdle_RunsOnceOnTheNextIdle()
        {
            var ui = new FakeUiThread();
            var count = 0;
            ui.DoOnceOnIdle(() => count++);
            Assert.That(count, Is.EqualTo(0), "the action must wait for Idle");

            ui.RaiseIdle();
            ui.RaiseIdle();
            Assert.That(count, Is.EqualTo(1));
            Assert.That(ui.HasIdleHandlers, Is.False, "the handler should have removed itself");
        }

        /// <summary>One test's UI thread must not leak into the next test.</summary>
        [Test]
        public void ReplaceForTests_PutsBackThePreviousOne()
        {
            var before = UiThread.Current;
            var replacement = new NoUiThread();
            using (UiThread.ReplaceForTests(replacement))
                Assert.That(UiThread.Current, Is.SameAs(replacement));
            Assert.That(UiThread.Current, Is.SameAs(before));
        }

        /// <summary>A timer that never ticks still behaves like one to the code that sets it.</summary>
        [Test]
        public void Timer_KeepsItsSettings_AndStaysStoppedAfterDispose()
        {
            var timer = new NoUiThread().CreateTimer();
            Assert.That(timer.Enabled, Is.False, "a new timer starts stopped");
            Assert.That(timer.Interval, Is.EqualTo(100), "the WinForms Timer's default interval");
            timer.Interval = 250;
            Assert.That(timer.Interval, Is.EqualTo(250));
            timer.Start();
            Assert.That(timer.Enabled, Is.True);
            timer.Stop();
            Assert.That(timer.Enabled, Is.False);
            timer.Start();

            timer.Dispose();
            Assert.That(timer.Enabled, Is.False, "Dispose should stop the timer");
            timer.Start();
            Assert.That(timer.Enabled, Is.False, "Start must do nothing after Dispose");
            timer.Enabled = true;
            Assert.That(timer.Enabled, Is.False, "Enabled must stay false after Dispose");
        }

        /// <summary>The WinForms Timer refuses these values too.</summary>
        [Test]
        public void TimerInterval_ZeroOrLess_Throws()
        {
            var timer = new NoUiThread().CreateTimer();
            Assert.Throws<ArgumentOutOfRangeException>(() => timer.Interval = 0);
        }

        /// <summary>SetTimeout stops its timer, so the action does not repeat.</summary>
        [Test]
        public void MiscUtilsSetTimeout_RunsOnceWhenTheTimerTicks()
        {
            var ui = new FakeUiThread();
            var count = 0;
            using (UiThread.ReplaceForTests(ui))
            {
                MiscUtils.SetTimeout(() => count++, 500);
                Assert.That(ui.Timers, Has.Count.EqualTo(1));
                Assert.That(ui.Timers[0].Interval, Is.EqualTo(500));
                Assert.That(count, Is.EqualTo(0));

                ui.TickEnabledTimers();
                ui.TickEnabledTimers();
            }
            Assert.That(count, Is.EqualTo(1), "the timer should stop after its first tick");
        }

        /// <summary>With no UI thread, SafeInvoke still checks the control before it runs the work.</summary>
        [Test]
        [Apartment(ApartmentState.STA)]
        public void SafeInvoke_ControlAliveOrNot_RunsOrRefusesAsBefore()
        {
            using (UiThread.ReplaceForTests(new NoUiThread()))
            using (var control = new Control())
            {
                var ran = false;
                // No handle yet: refused, and the error thrown or swallowed as asked.
                Assert.Throws<ApplicationException>(() =>
                    SafeInvoke.Invoke("test", control, true, true, () => ran = true)
                );
                Assert.That(ran, Is.False);

                control.CreateControl();
                Assert.That(control.IsHandleCreated, Is.True, "Sanity check");
                SafeInvoke.Invoke("test", control, false, true, () => ran = true);
                Assert.That(ran, Is.True, "with no UI thread, the action runs inline");

                control.Dispose();
                ran = false;
                Assert.Throws<ObjectDisposedException>(() =>
                    SafeInvoke.Invoke("test", control, true, true, () => ran = true)
                );
                Assert.That(ran, Is.False);

                Assert.Throws<ArgumentNullException>(
                    () => SafeInvoke.InvokeIfPossible("test", null, true, () => ran = true),
                    "a null control throws whatever throwIfAnythingGoesWrong says"
                );
            }
        }
    }
}
