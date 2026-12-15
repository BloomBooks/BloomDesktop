using System;
using System.IO;
using Bloom;
using Bloom.ToPalaso;
using Bloom.Utils;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.ToPalaso
{
    /// <summary>
    /// Covers what an e2e test can have Bloom do instead of opening another program's window:
    /// ProcessExtra records what it was asked to open (e2e/recordProgramStarts), and the Save As
    /// dialog of MiscUtils.GetOutputFilePathOutsideCollectionFolder takes an armed path
    /// (e2e/nextFileToChoose). Only the recording side is testable here: with recording off,
    /// ProcessExtra opens a real window, and the unarmed Save As shows a real dialog.
    /// </summary>
    [TestFixture]
    public class ProcessExtraE2eRecordingTests
    {
        /// <summary>
        /// The recording, the armed path and --e2e all live in statics that outlast a test; clear
        /// them so no later test finds Bloom still recording, a chooser already answered, or Bloom
        /// still in e2e mode.
        /// </summary>
        [TearDown]
        public void TearDown()
        {
            ProcessExtra.SetRecordingStartsInE2eTests(false);
            Bloom.MiscUI.BloomOpenFileDialog.SetNextPathToChooseInE2eTests(null);
            Program.ParseStartupPortArguments(Array.Empty<string>(), out _);
        }

        /// <summary>
        /// While recording is on under --e2e, both calls are recorded in the order they came, instead of
        /// opening anything; a take hands them over and clears them, and recording goes on.
        /// </summary>
        [Test]
        public void SafeStartAndShowInExplorer_RecordingUnderE2e_RecordInOrderUntilTaken()
        {
            Program.ParseStartupPortArguments(new[] { "--e2e" }, out var errorMessage);
            Assert.That(errorMessage, Is.Null, "Sanity check.");
            ProcessExtra.SetRecordingStartsInE2eTests(true);
            // Neither exists: a call that opened them, rather than recording them, would fail or
            // show Windows' own error, not add a record.
            var log = Path.Combine(Path.GetTempPath(), "ProcessExtraE2eRecordingTests-log.txt");
            var pack = Path.Combine(Path.GetTempPath(), "ProcessExtraE2eRecordingTests.BloomPack");

            ProcessExtra.SafeStartInFront(log);
            ProcessExtra.ShowFileInExplorerInFront(pack);

            var starts = ProcessExtra.TakeRecordedStartsInE2eTests();
            Assert.That(starts, Has.Length.EqualTo(2));
            Assert.That(starts[0].Kind, Is.EqualTo("start"));
            Assert.That(starts[0].Target, Is.EqualTo(log));
            Assert.That(starts[1].Kind, Is.EqualTo("showInExplorer"));
            Assert.That(starts[1].Target, Is.EqualTo(pack));

            Assert.That(
                ProcessExtra.TakeRecordedStartsInE2eTests(),
                Is.Empty,
                "A take clears what it returned."
            );
            ProcessExtra.SafeStartInFront(log);
            Assert.That(
                ProcessExtra.TakeRecordedStartsInE2eTests(),
                Has.Length.EqualTo(1),
                "Recording stays on after a take."
            );
        }

        /// <summary>
        /// Turning recording on again, or off, forgets what was recorded until then.
        /// </summary>
        [Test]
        public void SetRecording_DropsWhatWasRecorded()
        {
            Program.ParseStartupPortArguments(new[] { "--e2e" }, out _);
            ProcessExtra.SetRecordingStartsInE2eTests(true);
            ProcessExtra.SafeStartInFront(
                Path.Combine(Path.GetTempPath(), "ProcessExtraE2eRecordingTests-first.txt")
            );

            ProcessExtra.SetRecordingStartsInE2eTests(true);
            Assert.That(
                ProcessExtra.TakeRecordedStartsInE2eTests(),
                Is.Empty,
                "Turning recording on again starts a fresh list."
            );

            ProcessExtra.SafeStartInFront(
                Path.Combine(Path.GetTempPath(), "ProcessExtraE2eRecordingTests-second.txt")
            );
            ProcessExtra.SetRecordingStartsInE2eTests(false);
            Assert.That(
                ProcessExtra.TakeRecordedStartsInE2eTests(),
                Is.Empty,
                "Turning recording off drops the list."
            );
        }

        /// <summary>
        /// Under --e2e, the Save As of GetOutputFilePathOutsideCollectionFolder answers with the armed
        /// path instead of showing the dialog, and only once.
        /// </summary>
        [Test]
        public void GetOutputFilePath_ArmedUnderE2e_ReturnsThatPathAndDisarms()
        {
            Program.ParseStartupPortArguments(new[] { "--e2e" }, out _);
            using (var folder = new TemporaryFolder("ProcessExtraE2eRecordingTests"))
            {
                var armed = Path.Combine(folder.Path, "Armed.BloomPack");
                Bloom.MiscUI.BloomOpenFileDialog.SetNextPathToChooseInE2eTests(armed);

                var chosen = MiscUtils.GetOutputFilePathOutsideCollectionFolder(
                    Path.Combine(folder.Path, "Suggested.BloomPack"),
                    "BloomPack files|*.BloomPack"
                );

                Assert.That(chosen, Is.EqualTo(armed));
                Assert.That(
                    Bloom.MiscUI.BloomOpenFileDialog.TryTakeNextPathToChooseInE2eTests(out _),
                    Is.False,
                    "The answer is for one dialog only; the next one must show a dialog."
                );
            }
        }

        /// <summary>
        /// An armed path that the Save As dialog's filter would have refused fails loudly rather than
        /// passing as a chosen file.
        /// </summary>
        [Test]
        public void GetOutputFilePath_ArmedWithFileTheFilterRefuses_Throws()
        {
            Program.ParseStartupPortArguments(new[] { "--e2e" }, out _);
            using (var folder = new TemporaryFolder("ProcessExtraE2eRecordingTests"))
            {
                Bloom.MiscUI.BloomOpenFileDialog.SetNextPathToChooseInE2eTests(
                    Path.Combine(folder.Path, "Wrong.txt")
                );
                Assert.Throws<ArgumentException>(() =>
                    MiscUtils.GetOutputFilePathOutsideCollectionFolder(
                        Path.Combine(folder.Path, "Suggested.BloomPack"),
                        "BloomPack files|*.BloomPack"
                    )
                );
            }
        }
    }
}
