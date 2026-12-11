using BloomFreezeDoctor;
using BloomFreezeDoctor.Gathering;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// Evidence that tells a reader what a freeze was stuck on: the heartbeats read correctly when Windows
/// ended a hung Bloom, the graphics driver, and the wait chains read when Bloom first stopped responding.
/// </summary>
[TestFixture]
public class FreezeEvidenceExtrasTests
{
    private string _root = null!;

    /// <summary>The Bloom these keepers dump.</summary>
    private static readonly ProcessIdentity TestBloom = new(
        4242,
        new DateTime(2026, 12, 11, 8, 0, 0, DateTimeKind.Utc)
    );

    /// <summary>Gives each test a temp folder of its own.</summary>
    [SetUp]
    public void SetUp() =>
        _root = Path.Combine(
            Path.GetTempPath(),
            "FreezeEvidenceExtrasTests-" + Guid.NewGuid().ToString("N")
        );

    /// <summary>Deletes the test's temp folder.</summary>
    [TearDown]
    public void TearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    /// <summary>A current UI heartbeat says nothing about the kind of freeze.</summary>
    [Test]
    public void DescribeHeartbeats_UiCurrent_SaysNothing()
    {
        Assert.That(
            EvidenceGatherer.DescribeHeartbeats(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(40)),
            Is.Null
        );
    }

    /// <summary>A stopped UI heartbeat with a live background one is a blocked UI thread.</summary>
    [Test]
    public void DescribeHeartbeats_OnlyUiStopped_BlockedUiThread()
    {
        Assert.That(
            EvidenceGatherer.DescribeHeartbeats(TimeSpan.FromSeconds(64), TimeSpan.FromSeconds(1)),
            Does.StartWith(
                "> **The UI thread stopped while the rest of the process kept running.**"
            )
        );
    }

    /// <summary>A UI heartbeat that stopped well before the background one is a UI freeze that Windows then suspended.</summary>
    [Test]
    public void DescribeHeartbeats_UiStoppedLongBeforeTheRest_TheFreezeWasOnTheUiThread()
    {
        // BL-17432: the UI 72s stale, the background 22s, when Windows closed a hung Bloom. That is not a
        // wedged process; the background thread stopped when Windows suspended it to write a hang report.
        var text = EvidenceGatherer.DescribeHeartbeats(
            TimeSpan.FromSeconds(72),
            TimeSpan.FromSeconds(22)
        );

        Assert.That(text, Does.StartWith("> **The UI thread stopped first**, 50s before"));
        Assert.That(text, Does.Not.Contain("garbage collection"));
    }

    /// <summary>Heartbeats that stopped together are a wedged process.</summary>
    [Test]
    public void DescribeHeartbeats_BothStoppedTogether_WholeProcessWedged()
    {
        Assert.That(
            EvidenceGatherer.DescribeHeartbeats(TimeSpan.FromSeconds(40), TimeSpan.FromSeconds(39)),
            Does.StartWith("> **Both heartbeats stopped at about the same time**")
        );
    }

    /// <summary>An adapter is listed with its name, driver version and the driver's date as a plain date.</summary>
    [Test]
    public void DescribeGraphics_AdapterWithCimDate_GivesNameVersionAndPlainDate()
    {
        var text = SystemEvidenceCollector.DescribeGraphics(
            new[]
            {
                new SystemEvidenceCollector.GraphicsAdapter(
                    "Intel(R) UHD Graphics 620",
                    "31.0.101.2115",
                    "20230315000000.000000-000"
                ),
            }
        );

        Assert.That(
            text,
            Does.Contain("- Intel(R) UHD Graphics 620, driver 31.0.101.2115 of 2023-03-15")
        );
    }

    /// <summary>An adapter with missing fields says which are unknown.</summary>
    [Test]
    public void DescribeGraphics_MissingFields_SaysWhatIsUnknown()
    {
        var text = SystemEvidenceCollector.DescribeGraphics(
            new[] { new SystemEvidenceCollector.GraphicsAdapter(null, null, "not a date") }
        );

        Assert.That(text, Does.Contain("- an unnamed adapter, an unknown driver version"));
        Assert.That(text, Does.Not.Contain(" of "), "an unreadable date is left out");
    }

    /// <summary>No adapters at all says that they could not be determined.</summary>
    [Test]
    public void DescribeGraphics_NoAdapters_SaysItCouldNotTell()
    {
        Assert.That(
            SystemEvidenceCollector.DescribeGraphics(
                Array.Empty<SystemEvidenceCollector.GraphicsAdapter>()
            ),
            Does.Contain("the graphics adapters could not be determined")
        );
    }

    /// <summary>The wait chains are read before the dump, which suspends Bloom.</summary>
    [Test]
    public async Task EarlyFreezeDump_ReadsTheWaitChainsBeforeWritingTheDump()
    {
        var events = new List<string>();
        using var keeper = new EarlyFreezeDump(
            TestBloom,
            _root,
            (processId, path) =>
            {
                events.Add("dump");
                File.WriteAllText(path, "a dump");
            },
            inBackground: work => Task.FromResult(work()),
            readWaitChains: processId =>
            {
                events.Add("wait chains");
                return Chains($"chains of {processId}");
            }
        );

        keeper.Observe(TargetState.Suspect);
        await keeper.Claim()!;

        Assert.That(
            events,
            Is.EqualTo(new[] { "wait chains", "dump" }),
            "the dump suspends Bloom, so the chains must be read before it"
        );
        Assert.That((await keeper.WaitChains!)!.Section.Body, Is.EqualTo("chains of 4242"));
    }

    /// <summary>A dump that fails does not lose the wait chains read before it.</summary>
    [Test]
    public async Task EarlyFreezeDump_DumpFails_KeepsTheWaitChains()
    {
        using var keeper = new EarlyFreezeDump(
            TestBloom,
            _root,
            (processId, path) => throw new IOException("the diagnostics pipe did not answer"),
            inBackground: work => Task.FromResult(work()),
            readWaitChains: processId => Chains("the chains")
        );

        keeper.Observe(TargetState.Suspect);

        Assert.That(await keeper.Claim()!, Is.Null, "sanity check: the dump failed");
        Assert.That((await keeper.WaitChains!)!.Section.Body, Is.EqualTo("the chains"));
    }

    /// <summary>The wait chains are available while the dump is still being written.</summary>
    [Test]
    public async Task EarlyFreezeDump_DumpStillBeingWritten_TheWaitChainsAreReadyAlready()
    {
        using var finishTheDump = new ManualResetEventSlim();
        using var keeper = new EarlyFreezeDump(
            TestBloom,
            _root,
            (processId, path) => finishTheDump.Wait(),
            readWaitChains: processId => Chains("the chains")
        );

        keeper.Observe(TargetState.Suspect);
        var dump = keeper.Claim()!;
        try
        {
            var chains = await keeper.WaitChains!.WaitAsync(TimeSpan.FromSeconds(30));

            Assert.That(chains!.Section.Body, Is.EqualTo("the chains"));
            Assert.That(
                dump.IsCompleted,
                Is.False,
                "the chains should not have waited for the dump"
            );
        }
        finally
        {
            finishTheDump.Set();
            await dump;
        }
    }

    /// <summary>A wait-chain read that does not return does not stop the dump, and its chains arrive when it does.</summary>
    [Test]
    public async Task EarlyFreezeDump_WaitChainReadStalls_DumpsAnywayAndKeepsTheLateChains()
    {
        using var finishTheRead = new ManualResetEventSlim();
        using var keeper = new EarlyFreezeDump(
            TestBloom,
            _root,
            (processId, path) => File.WriteAllText(path, "a dump"),
            inBackground: work => Task.FromResult(work()),
            readWaitChains: processId =>
            {
                finishTheRead.Wait();
                return Chains("late chains");
            },
            waitChainsDeadline: TimeSpan.FromMilliseconds(50)
        );

        keeper.Observe(TargetState.Suspect);
        try
        {
            var taken = await keeper.Claim()!;

            Assert.That(
                taken,
                Is.Not.Null,
                "the dump must not wait on a read that does not return"
            );
            Assert.That(
                keeper.WaitChains!.IsCompleted,
                Is.False,
                "sanity check: the read is stuck"
            );
            await EarlyFreezeDump.DeleteWhenWritten(Task.FromResult(taken));
        }
        finally
        {
            finishTheRead.Set();
        }
        var chains = await keeper.WaitChains!.WaitAsync(TimeSpan.FromSeconds(30));
        Assert.That(chains!.Section.Body, Is.EqualTo("late chains"));
    }

    /// <summary>With no wait-chain reader there are no wait chains to wait for.</summary>
    [Test]
    public void EarlyFreezeDump_NoWaitChainReader_HasNoWaitChains()
    {
        using var keeper = new EarlyFreezeDump(
            TestBloom,
            _root,
            (processId, path) => File.WriteAllText(path, "a dump"),
            inBackground: work => Task.FromResult(work())
        );

        keeper.Observe(TargetState.Suspect);

        Assert.That(keeper.WaitChains, Is.Null);
    }

    private static ReportSection Chains(string body) =>
        new() { Title = "Wait chains", Body = body };

    private GatherContext GoneBloom(Task<EarlyFreezeDump.EarlyWaitChains?>? earlyWaitChains) =>
        new()
        {
            Target = new BloomTargetFacts
            {
                ProcessId = 4242,
                ExePath = @"C:\Users\someone\AppData\Local\Bloom\current\Bloom.exe",
                Channel = "Release",
                CommandLine = "",
                StartTime = new DateTime(2026, 12, 10, 11, 25, 3, DateTimeKind.Local),
            },
            Verdict = new DetectorVerdict
            {
                State = TargetState.Exited,
                Report = ReportReason.DiedWhileFrozen,
                Explanation = "exited while suspect",
            },
            ProcessWasAlive = false,
            ArtifactDirectory = _root,
            EarlyWaitChains = earlyWaitChains,
        };

    /// <summary>A report about a Bloom that has gone shows the wait chains read when it first stopped responding.</summary>
    [Test]
    public async Task WaitChainCollector_BloomGone_UsesTheChainsReadWhenItFirstStopped()
    {
        var early = new EarlyFreezeDump.EarlyWaitChains(
            Chains("- **thread 7** waiting on a SendMessage") with
            {
                Headline = "a headline",
            },
            DateTimeOffset.UtcNow.AddSeconds(-40)
        );
        var collector = new WaitChainCollector();
        var context = GoneBloom(Task.FromResult<EarlyFreezeDump.EarlyWaitChains?>(early));
        Assert.That(collector.AppliesTo(context), Is.True, "a gone Bloom with an early reading");

        var section = await collector.CollectAsync(context, CancellationToken.None);

        Assert.That(section.Failure, Is.Null);
        Assert.That(section.Body, Does.Contain("when Bloom had first stopped responding"));
        Assert.That(section.Body, Does.Contain("- **thread 7** waiting on a SendMessage"));
        Assert.That(section.Headline, Is.EqualTo("a headline"));
    }

    /// <summary>
    /// A Bloom that was alive when gathering began, and was closed before its wait chains could be read,
    /// still gets the chains read when it first stopped responding.
    /// </summary>
    [Test]
    public async Task WaitChainCollector_BloomClosedDuringGathering_FallsBackToTheEarlyChains()
    {
        var early = new EarlyFreezeDump.EarlyWaitChains(
            Chains("- **thread 7** waiting on a SendMessage"),
            DateTimeOffset.UtcNow.AddSeconds(-40)
        );
        var gone = GoneBloom(Task.FromResult<EarlyFreezeDump.EarlyWaitChains?>(early));
        // A process id no Windows process can have, so the live read finds no such process.
        var context = gone with
        {
            ProcessWasAlive = true,
            Target = gone.Target with { ProcessId = int.MaxValue - 3 },
        };
        Assert.That(
            WaitChainCollector.Read(context.Target.ProcessId, CancellationToken.None).Failure,
            Is.Not.Null,
            "setup: the live read must fail"
        );

        var section = await new WaitChainCollector().CollectAsync(context, CancellationToken.None);

        Assert.That(section.Failure, Is.Null);
        Assert.That(section.Body, Does.Contain("- **thread 7** waiting on a SendMessage"));
    }

    /// <summary>A Bloom that has gone, whose early read found nothing, gets a section that says so.</summary>
    [Test]
    public async Task WaitChainCollector_BloomGoneAndNoEarlyChains_SaysSo()
    {
        var collector = new WaitChainCollector();

        var section = await collector.CollectAsync(
            GoneBloom(Task.FromResult<EarlyFreezeDump.EarlyWaitChains?>(null)),
            CancellationToken.None
        );

        Assert.That(section.Failure, Does.Contain("no wait chains were read"));
    }

    /// <summary>A Bloom that has gone, with no early read started, gets no wait-chain section.</summary>
    [Test]
    public void WaitChainCollector_BloomGoneAndNoEarlyChains_DoesNotApply()
    {
        Assert.That(new WaitChainCollector().AppliesTo(GoneBloom(null)), Is.False);
    }

    /// <summary>
    /// A collector that blocks before its first await, as the live wait-chain read and the WMI query
    /// can, is given up at its budget, and the collectors after it still run.
    /// </summary>
    [Test]
    public async Task Gather_CollectorBlocksBeforeItsFirstAwait_GivesUpAtItsBudget()
    {
        using var release = new ManualResetEventSlim(false);
        var gatherer = new EvidenceGatherer(
            new IEvidenceCollector[]
            {
                new StubCollector(
                    "Blocks",
                    () =>
                    {
                        release.Wait();
                        return Chains("never seen");
                    }
                ),
                new StubCollector("After", () => Chains("the next collector ran")),
            }
        );
        try
        {
            // Started on its own task so that a gatherer that runs the collector inline fails this
            // test instead of hanging it.
            var gathering = Task.Run(() =>
                gatherer.GatherAsync(
                    GoneBloom(Task.FromResult<EarlyFreezeDump.EarlyWaitChains?>(null)),
                    mayFile: false
                )
            );
            GatheredReport report;
            try
            {
                report = await gathering.WaitAsync(TimeSpan.FromSeconds(30));
            }
            catch (TimeoutException)
            {
                Assert.Fail("the gather was held up by a collector that blocked past its budget");
                return;
            }

            Assert.That(report.Body, Does.Contain("gave up after"));
            Assert.That(report.Body, Does.Contain("the next collector ran"));
            Assert.That(report.Body, Does.Not.Contain("never seen"));
        }
        finally
        {
            release.Set();
        }
    }

    /// <summary>A collector that always applies, has a short budget, and runs the given work synchronously.</summary>
    private sealed class StubCollector : IEvidenceCollector
    {
        private readonly Func<ReportSection> _work;

        public StubCollector(string title, Func<ReportSection> work)
        {
            Title = title;
            _work = work;
        }

        public string Title { get; }

        public TimeSpan Budget => TimeSpan.FromMilliseconds(200);

        public bool AppliesTo(GatherContext context) => true;

        public Task<ReportSection> CollectAsync(
            GatherContext context,
            CancellationToken cancellation
        ) => Task.FromResult(_work() with { Title = Title });
    }
}
