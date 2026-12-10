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

    [SetUp]
    public void SetUp() =>
        _root = Path.Combine(
            Path.GetTempPath(),
            "FreezeEvidenceExtrasTests-" + Guid.NewGuid().ToString("N")
        );

    [TearDown]
    public void TearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    [Test]
    public void DescribeHeartbeats_UiCurrent_SaysNothing()
    {
        Assert.That(
            EvidenceGatherer.DescribeHeartbeats(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(40)),
            Is.Null
        );
    }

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

    [Test]
    public void DescribeHeartbeats_BothStoppedTogether_WholeProcessWedged()
    {
        Assert.That(
            EvidenceGatherer.DescribeHeartbeats(TimeSpan.FromSeconds(40), TimeSpan.FromSeconds(39)),
            Does.StartWith("> **Both heartbeats stopped at about the same time**")
        );
    }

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

    [Test]
    public void DescribeGraphics_MissingFields_SaysWhatIsUnknown()
    {
        var text = SystemEvidenceCollector.DescribeGraphics(
            new[] { new SystemEvidenceCollector.GraphicsAdapter(null, null, "not a date") }
        );

        Assert.That(text, Does.Contain("- an unnamed adapter, an unknown driver version"));
        Assert.That(text, Does.Not.Contain(" of "), "an unreadable date is left out");
    }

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

    [Test]
    public async Task EarlyFreezeDump_ReadsTheWaitChainsBeforeWritingTheDump()
    {
        var events = new List<string>();
        using var keeper = new EarlyFreezeDump(
            4242,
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

    [Test]
    public async Task EarlyFreezeDump_DumpFails_KeepsTheWaitChains()
    {
        using var keeper = new EarlyFreezeDump(
            4242,
            _root,
            (processId, path) => throw new IOException("the diagnostics pipe did not answer"),
            inBackground: work => Task.FromResult(work()),
            readWaitChains: processId => Chains("the chains")
        );

        keeper.Observe(TargetState.Suspect);

        Assert.That(await keeper.Claim()!, Is.Null, "sanity check: the dump failed");
        Assert.That((await keeper.WaitChains!)!.Section.Body, Is.EqualTo("the chains"));
    }

    [Test]
    public async Task EarlyFreezeDump_DumpStillBeingWritten_TheWaitChainsAreReadyAlready()
    {
        using var finishTheDump = new ManualResetEventSlim();
        using var keeper = new EarlyFreezeDump(
            4242,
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

    [Test]
    public void EarlyFreezeDump_NoWaitChainReader_HasNoWaitChains()
    {
        using var keeper = new EarlyFreezeDump(
            4242,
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

    [Test]
    public void WaitChainCollector_BloomGoneAndNoEarlyChains_DoesNotApply()
    {
        Assert.That(new WaitChainCollector().AppliesTo(GoneBloom(null)), Is.False);
    }
}
