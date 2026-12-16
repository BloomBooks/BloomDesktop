using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Bloom;
using Bloom.ToPalaso;
using NUnit.Framework;

namespace BloomTests.ToPalaso
{
    /// <summary>
    /// Covers what ProcessExtra does under --e2e: it records each request to open something
    /// outside Bloom, for the e2e/startedOutsideBloom endpoint, and the requests that would start
    /// another program start nothing.
    /// </summary>
    [TestFixture]
    public class ProcessExtraE2eTests
    {
        [SetUp]
        public void SetUp()
        {
            Program.ParseStartupPortArguments(new[] { "--e2e" }, out var errorMessage);
            Assert.That(errorMessage, Is.Null, "Sanity check.");
            Assert.That(Program.RunningE2eTests, Is.True, "Sanity check.");
            ProcessExtra.ClearStartsForE2eTests();
        }

        /// <summary>
        /// --e2e and the recorded requests live in statics that outlast a test; clear them so no
        /// later fixture finds Bloom in e2e mode or a request it did not make.
        /// </summary>
        [TearDown]
        public void TearDown()
        {
            ProcessExtra.ClearStartsForE2eTests();
            Program.ParseStartupPortArguments(Array.Empty<string>(), out _);
        }

        private static string NonexistentProgram() =>
            Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".exe");

        [Test]
        public void SafeStartInFront_UnderE2e_RecordsTheAddress()
        {
            ProcessExtra.SafeStartInFront("https://example.com/help");

            var start = ProcessExtra.GetStartsForE2eTests().Single();
            Assert.That(start.Method, Is.EqualTo("SafeStartInFront"));
            Assert.That(start.Target, Is.EqualTo("https://example.com/help"));
            Assert.That(start.Arguments, Is.Null);
        }

        [Test]
        public void SafeStartInFrontWithArguments_UnderE2e_RecordsCommandAndArguments()
        {
            ProcessExtra.SafeStartInFront("msedge", "https://example.com/page");

            var start = ProcessExtra.GetStartsForE2eTests().Single();
            Assert.That(start.Method, Is.EqualTo("SafeStartInFront"));
            Assert.That(start.Target, Is.EqualTo("msedge"));
            Assert.That(start.Arguments, Is.EqualTo("https://example.com/page"));
        }

        [Test]
        public void StartInFront_UnderE2e_RecordsAndStartsNothing()
        {
            // Process.Start throws for a program that does not exist, so getting past the call
            // shows that StartInFront did not try to start it.
            var program = NonexistentProgram();
            var startInfo = new ProcessStartInfo(program, "--flag") { UseShellExecute = false };

            Assert.DoesNotThrow(() => ProcessExtra.StartInFront(startInfo));

            var start = ProcessExtra.GetStartsForE2eTests().Single();
            Assert.That(start.Method, Is.EqualTo("StartInFront"));
            Assert.That(start.Target, Is.EqualTo(program));
            Assert.That(start.Arguments, Is.EqualTo("--flag"));
        }

        [Test]
        public void GetStartsForE2eTests_ListsRequestsOldestFirst_AndClearForgetsThem()
        {
            ProcessExtra.SafeStartInFront("https://example.com/first");
            ProcessExtra.RecordStartForE2eTests("HelpLauncher.Show", "Bloom.chm", "Tasks/x.htm");

            var starts = ProcessExtra.GetStartsForE2eTests();
            Assert.That(
                starts.Select(s => s.Target),
                Is.EqualTo(new[] { "https://example.com/first", "Bloom.chm" })
            );
            Assert.That(starts[1].Arguments, Is.EqualTo("Tasks/x.htm"));

            ProcessExtra.ClearStartsForE2eTests();

            Assert.That(ProcessExtra.GetStartsForE2eTests(), Is.Empty);
        }

        [Test]
        public void RecordStartForE2eTests_OutsideE2e_RecordsNothing()
        {
            Program.ParseStartupPortArguments(Array.Empty<string>(), out _);
            Assert.That(Program.RunningE2eTests, Is.False, "Sanity check.");

            ProcessExtra.RecordStartForE2eTests("SafeStartInFront", "https://example.com/");

            Assert.That(ProcessExtra.GetStartsForE2eTests(), Is.Empty);
        }
    }
}
