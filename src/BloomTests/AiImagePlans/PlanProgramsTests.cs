using System;
using System.Diagnostics;
using System.Threading;
using Bloom.AiImagePlans;
using Bloom.Utils;
using NUnit.Framework;

namespace BloomTests.AiImagePlans
{
    [TestFixture]
    public class PlanProgramsTests
    {
        private StandInComputer _computer;
        private PlanPrograms _programs;

        [SetUp]
        public void Setup()
        {
            _computer = new StandInComputer("PlanProgramsTests");
            _programs = new PlanPrograms();
        }

        [TearDown]
        public void TearDown()
        {
            _programs.Dispose();
            _computer.Dispose();
        }

        /// <summary>A program that goes on until somebody stops it.</summary>
        private ProcessStartInfo StartInfoOfWaitingProgram
        {
            get
            {
                _computer.Put("installer-waits");
                return PlanPrograms.GetStartInfo(_computer.GetProgram("installer.mjs"));
            }
        }

        [Test]
        public void Start_PutsTheProgramInTheJobThatEndsWithBloom_UnlessItMayOutliveBloom()
        {
            var program = _programs.Start(StartInfoOfWaitingProgram);
            var window = _programs.Start(StartInfoOfWaitingProgram, outlivesBloom: true);

            Assert.That(PlanPrograms.JobOfBloom.Contains(program), Is.True);
            Assert.That(PlanPrograms.JobOfBloom.Contains(window), Is.False);
        }

        // Windows closes the job of a Bloom that has crashed. This does the same for a job of its own.
        [Test]
        public void AJobThatIsClosed_EndsItsPrograms()
        {
            var job = new WindowsJob(WindowsJob.kLimitKillOnJobClose);
            var program = _programs.Start(StartInfoOfWaitingProgram, outlivesBloom: true);
            job.Add(program);
            Assert.That(program.HasExited, Is.False, "setup");

            job.Dispose();

            Assert.That(program.WaitForExit(30000), Is.True);
        }

        [Test]
        public void Start_OfAFileThatIsNoProgram_SaysWhichOne()
        {
            _computer.Put("codex.exe", "no program");
            Assert.That(
                () =>
                    _programs.Start(
                        PlanPrograms.GetStartInfo(new PlanProgram(_computer.PathTo("codex.exe")))
                    ),
                Throws
                    .TypeOf<PlanException>()
                    .With.Matches<PlanException>(e =>
                        e.Failure.code == PlanErrorCode.Failed
                        && e.Failure.message.Contains("codex.exe could not be started")
                        && !string.IsNullOrEmpty(e.Failure.details)
                    )
            );
        }

        [Test]
        public void Run_WhoseReaderFails_StopsTheProgram_AndThrowsTheSame()
        {
            Assert.That(
                async () =>
                    await _programs.Run(
                        StartInfoOfWaitingProgram,
                        null,
                        CancellationToken.None,
                        _ => throw new FormatException("a strange line")
                    ),
                Throws.TypeOf<FormatException>()
            );
            var start = _computer.Starts[0];
            Assert.That(StandInComputer.IsRunning(start), Is.False);
        }
    }
}
