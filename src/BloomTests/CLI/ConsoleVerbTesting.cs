using System;
using System.Linq;
using System.Threading.Tasks;
using Bloom;
using Bloom.Utils;
using BloomTests.Utils;
using NUnit.Framework;

namespace BloomTests.CLI
{
    /// <summary>
    /// Runs a console verb in a test the way Program.Main runs it, and checks what it leaves behind.
    /// </summary>
    internal static class ConsoleVerbTesting
    {
        /// <summary>
        /// Run a console verb with <see cref="Program.RunningInConsoleMode"/> set, as Program.Main
        /// sets it before it runs a verb (a test that calls the verb's handler directly bypasses
        /// Main), and with a <see cref="FakeUiThread"/> as the UI thread; then check that the verb left
        /// nothing waiting for the UI thread. A console verb has no UI thread: nothing raises Idle or
        /// ticks a timer there, so an idle handler or a running timer left behind would wait
        /// forever, and whatever it was meant to do would never happen. Returns what
        /// <paramref name="runVerb"/> returned.
        /// </summary>
        /// <param name="verb">The verb's name, for the failure messages.</param>
        /// <param name="runVerb">Runs the verb.</param>
        public static async Task<T> RunAndCheckNothingIsLeftWaiting<T>(
            string verb,
            Func<Task<T>> runVerb
        )
        {
            var originalConsoleMode = Program.RunningInConsoleMode;
            var ui = new FakeUiThread();
            T result;
            try
            {
                Program.RunningInConsoleMode = true;
                using (UiThread.ReplaceForTests(ui))
                {
                    result = await runVerb();
                }
            }
            finally
            {
                Program.RunningInConsoleMode = originalConsoleMode;
            }

            Assert.That(
                ui.HasIdleHandlers,
                Is.False,
                $"{verb} left a handler waiting for an Idle event that a console verb never raises"
            );
            Assert.That(
                ui.Timers.Where(t => t.Enabled),
                Is.Empty,
                $"{verb} left a timer running that a console verb never ticks"
            );
            return result;
        }
    }
}
