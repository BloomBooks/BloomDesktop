using BloomFreezeDoctor.Gathering;
using BloomFreezeDoctor.Outbox;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// The outbox is the reliability-critical part: it is what makes a report survive the dead network that
/// so often accompanies a freeze, and it runs on someone else's disk. These tests care as much about
/// what it refuses to do (duplicate cards, retry forever, grow without bound) as about the happy path.
/// </summary>
[TestFixture]
public class ReportOutboxTests
{
    private string _root = null!;
    private DateTimeOffset _now;

    [SetUp]
    public void SetUp()
    {
        _root = Path.Combine(
            Path.GetTempPath(),
            "FreezeDoctorTests",
            "outbox-" + Guid.NewGuid().ToString("N")
        );
        _now = DateTimeOffset.Parse("2026-08-19T10:00:00Z");
    }

    [TearDown]
    public void TearDown()
    {
        try
        {
            if (Directory.Exists(_root))
                Directory.Delete(_root, recursive: true);
        }
        catch (Exception) { }
    }

    private ReportOutbox NewOutbox() => new(_root, () => _now);

    /// <summary>A Bloom with this process id, all started at one moment unless a test says otherwise.</summary>
    private static ProcessIdentity Bloom(int processId) =>
        new(processId, new DateTime(2026, 12, 11, 8, 0, 0, DateTimeKind.Utc));

    /// <summary>
    /// An outbox that gives up on the drain gate almost at once, so the test below need not wait out the
    /// real twenty seconds.
    /// </summary>
    private ReportOutbox NewImpatientOutbox() =>
        new(_root, () => _now, drainGateWait: TimeSpan.FromMilliseconds(200));

    [Test]
    public async Task DrainAsync_AnotherDrainerHoldsGate_Refused()
    {
        // Two processes draining one queue means duplicate YouTrack cards and a combined total past the
        // deliberate three-a-day cap. The gate has to be a lock file rather than an in-process flag,
        // because `--drain` runs in another process, and the "somebody else holds it" case has to refuse
        // rather than fall through, or the whole gate is a no-op.
        var outbox = NewImpatientOutbox();
        outbox.Enqueue(Report(), "AUT", "Alpha", "Frozen");
        Assert.That(outbox.Pending(), Has.Count.EqualTo(1), "setup: one bundle should be waiting");

        var submitter = new FakeSubmitter();

        // Hold the gate exactly as another process would.
        var lockPath = Path.Combine(_root, ".drain.lock");
        using (
            var heldByOtherProcess = new FileStream(
                lockPath,
                FileMode.OpenOrCreate,
                FileAccess.ReadWrite,
                FileShare.None
            )
        )
        {
            var filed = (await outbox.DrainAsync(submitter, CancellationToken.None)).Filed;

            Assert.That(
                filed,
                Is.Zero,
                "nothing should be filed while another drainer holds the gate"
            );
            Assert.That(
                submitter.Submitted,
                Is.Empty,
                "it must not even attempt a submission - attempting is what duplicates a card"
            );
        }

        Assert.That(
            outbox.Pending(),
            Has.Count.EqualTo(1),
            "the bundle must still be pending, so whoever holds the gate can send it"
        );

        // Sanity check the other direction: with the gate free, the same outbox does drain. Without this
        // the test above would still pass if DrainAsync were broken outright.
        var filedAfter = (await outbox.DrainAsync(submitter, CancellationToken.None)).Filed;
        Assert.That(filedAfter, Is.EqualTo(1), "with the gate free it should file the bundle");
        Assert.That(submitter.Submitted, Has.Count.EqualTo(1));
    }

    private GatheredReport Report(
        string fingerprint = "abc123",
        bool mayFile = true,
        string[]? artifacts = null
    ) =>
        new()
        {
            Summary = $"Freeze Doctor: UI frozen ({fingerprint})",
            Body = "## What the Freeze Doctor saw\n\nthe UI thread is blocked",
            Fingerprint = fingerprint,
            Artifacts = artifacts ?? Array.Empty<string>(),
            Duration = TimeSpan.FromSeconds(6),
            MayFile = mayFile,
        };

    /// <summary>Writes a bundle's metadata the way the outbox does, to set up a state by hand.</summary>
    private static void WriteMetadata(string directory, BundleMetadata metadata) =>
        ReportOutbox.WriteMetadata(directory, metadata);

    /// <summary>Makes a throwaway file to stand in for a dump.</summary>
    private string MakeArtifact(string name)
    {
        var directory = Path.Combine(_root, "..", "artifacts-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(directory);
        var path = Path.Combine(directory, name);
        File.WriteAllText(path, "pretend this is a minidump");
        return path;
    }

    private sealed class FakeSubmitter : IReportSubmitter
    {
        public SubmitOutcome Outcome { get; set; } = SubmitOutcome.Filed;

        /// <summary>Stand in for a tracker that already has a card, so every send is a comment.</summary>
        public bool CommentsOnly { get; set; }

        /// <summary>
        /// Give each filing its own card id, so a test can tell WHICH cards a drain reported. Off by
        /// default because other tests here assert on the fixed id.
        /// </summary>
        public bool DistinctIds { get; set; }

        private int _cardsFiled;

        public List<string> Submitted { get; } = new();

        public Task<SubmitResult> SubmitAsync(QueuedBundle bundle, CancellationToken cancellation)
        {
            Submitted.Add(bundle.Metadata.Fingerprint);
            string? issueId = null;
            if (Outcome == SubmitOutcome.Filed)
            {
                _cardsFiled++;
                if (DistinctIds)
                    issueId = $"AUT-1000{_cardsFiled}";
                else
                    issueId = "BL-99999";
            }
            return Task.FromResult(
                new SubmitResult
                {
                    Outcome = Outcome,
                    IssueId = issueId,
                    Error = Outcome == SubmitOutcome.Filed ? null : "pretend failure",
                    // Stands in for opening a new card, which is the only thing the daily cap counts. Left
                    // at its default of false, this fake would spend none of the allowance and the cap could
                    // never engage, so the test that exists to prove the cap works would pass for the wrong
                    // reason.
                    CreatedNewCard = Outcome == SubmitOutcome.Filed && !CommentsOnly,
                }
            );
        }
    }

    [Test]
    public void Enqueue_WritesBundleWithArtifactsToDisk()
    {
        var outbox = NewOutbox();
        var artifact = MakeArtifact("bloom-1234.dmp");

        var bundle = outbox.Enqueue(
            Report(artifacts: new[] { artifact }),
            "BL",
            "Release",
            "Frozen"
        );

        Assert.That(File.Exists(bundle.ReportPath), Is.True, "the report body must be on disk");
        Assert.That(
            bundle.ArtifactPaths.All(File.Exists),
            Is.True,
            "artifacts must have been moved into the bundle"
        );
        Assert.That(
            File.Exists(artifact),
            Is.False,
            "and moved, not copied, so we do not leave dumps lying around"
        );
        Assert.That(outbox.Pending(), Has.Count.EqualTo(1));
    }

    [Test]
    public void List_StagingFolderPresent_NotListed()
    {
        // A half-written bundle must be invisible, or a drain could try to file an empty report.
        var outbox = NewOutbox();
        Directory.CreateDirectory(Path.Combine(_root, ".staging-20260819-100000-abc123"));

        Assert.That(outbox.List(), Is.Empty);
    }

    [Test]
    public void Enqueue_SameFingerprintTwice_OneBundleWithTwoOccurrences()
    {
        // This is what stops an offline user with a recurring freeze producing twenty cards.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("samefingerprint"), "BL", "Release", "Frozen");
        _now = _now.AddMinutes(10);
        outbox.Enqueue(Report("samefingerprint"), "BL", "Release", "Frozen");

        var pending = outbox.Pending();
        Assert.That(pending, Has.Count.EqualTo(1), "one bundle, not two");
        Assert.That(pending[0].Metadata.Occurrences, Is.EqualTo(2));
        Assert.That(
            pending[0].Metadata.LastOccurrenceUtc,
            Is.EqualTo(_now),
            "the card should be able to say when it last happened"
        );
    }

    /// <summary>
    /// A report that may not be filed (a simulated freeze, or one under a debugger) joins no pending
    /// bundle, whether it is the same problem again or more about the same Bloom: what it carries would
    /// otherwise be filed with that bundle. It gets a bundle of its own that is never filed.
    /// </summary>
    [TestCase(false, TestName = "Enqueue_MayNotFile_SameFingerprint_StaysApart")]
    [TestCase(true, TestName = "Enqueue_MayNotFile_SameBloom_StaysApart")]
    public void Enqueue_ReportThatMayNotBeFiled_JoinsNoPendingBundle(bool sameBloom)
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("samefingerprint"), "BL", "Release", "Frozen", bloom: Bloom(42));
        _now = _now.AddSeconds(30);
        var picture = MakeArtifact("picture-bbbb.png");

        outbox.Enqueue(
            Report(
                sameBloom ? "otherfingerprint" : "samefingerprint",
                mayFile: false,
                artifacts: new[] { picture }
            ),
            "BL",
            "Release",
            "Frozen",
            bloom: Bloom(sameBloom ? 42 : 7)
        );

        var pending = outbox.Pending();
        Assert.That(pending, Has.Count.EqualTo(1), "only the first report may be filed");
        Assert.That(pending[0].Metadata.Occurrences, Is.EqualTo(1));
        Assert.That(pending[0].Metadata.Artifacts, Is.Empty);
        var kept = outbox.List().Where(b => b.Metadata.State == BundleState.NotForFiling).ToList();
        Assert.That(kept, Has.Count.EqualTo(1), "the second report is kept on disk by itself");
        Assert.That(kept[0].Metadata.Artifacts, Is.EqualTo(new[] { "picture-bbbb.png" }));
    }

    /// <summary>
    /// Two reports that may not be filed, from the same Bloom, are one freeze told in two instalments, as
    /// they are for a filed freeze: the later one folds into the earlier, so a simulated freeze that
    /// someone then closes leaves one report.
    /// </summary>
    [Test]
    public void Enqueue_MayNotFile_SameBloomAsAnUnfiledReport_FoldsIn()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(
            Report("freezefingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "Frozen",
            bloom: Bloom(42)
        );
        _now = _now.AddSeconds(5);
        var dump = MakeArtifact("bloom-42.dmp");

        outbox.Enqueue(
            Report("deathfingerprint", mayFile: false, artifacts: new[] { dump }),
            "BL",
            "Developer/Debug",
            "DiedWhileFrozen",
            bloom: Bloom(42)
        );

        var bundles = outbox.List();
        Assert.That(bundles, Has.Count.EqualTo(1), "one freeze, one report");
        Assert.That(bundles[0].Metadata.State, Is.EqualTo(BundleState.NotForFiling));
        Assert.That(bundles[0].Metadata.Fingerprint, Is.EqualTo("freezefingerprint"));
        Assert.That(bundles[0].Metadata.FollowOnNotes, Has.Count.EqualTo(1));
        Assert.That(bundles[0].Metadata.Artifacts, Does.Contain("bloom-42.dmp"));
        Assert.That(outbox.Pending(), Is.Empty, "neither may be filed");
    }

    /// <summary>
    /// Two developer runs that fail alike are two runs: a report that may not be filed is not counted as
    /// a recurrence of another Bloom's unfiled report, and notes no card it belongs on.
    /// </summary>
    [Test]
    public void Enqueue_MayNotFile_SameFingerprintOtherBloom_StaysApart()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(
            Report("samefingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "Frozen",
            bloom: Bloom(42)
        );
        _now = _now.AddSeconds(5);

        outbox.Enqueue(
            Report("samefingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "Frozen",
            bloom: Bloom(7)
        );

        var bundles = outbox.List();
        Assert.That(bundles, Has.Count.EqualTo(2));
        Assert.That(bundles.Select(b => b.Metadata.Occurrences), Is.All.EqualTo(1));
        Assert.That(bundles.Select(b => b.Metadata.FollowOnNotes.Count), Is.All.EqualTo(0));
        Assert.That(bundles.Select(b => b.Metadata.CommentOnFingerprint), Is.All.Null);
        Assert.That(outbox.Pending(), Is.Empty);
    }

    /// <summary>
    /// Windows reuses process ids, so a report from a later Bloom that was given the id of one that has
    /// exited is not folded into that Bloom's report: the start times differ. A report from the same
    /// Bloom, whose start time is read back from the saved metadata, still is.
    /// </summary>
    [TestCase(true)]
    [TestCase(false)]
    public void Enqueue_SameProcessId_FoldsOnlyWhenTheStartTimeMatches(bool mayFile)
    {
        var outbox = NewOutbox();
        var started = new DateTime(2026, 12, 11, 16, 30, 15, 123, DateTimeKind.Utc);
        QueuedBundle EnqueueFor42(string fingerprint, string reason, DateTime startedUtc) =>
            outbox.Enqueue(
                Report(fingerprint, mayFile: mayFile),
                "BL",
                "Alpha",
                reason,
                bloom: new ProcessIdentity(42, startedUtc)
            );
        var first = EnqueueFor42("freezefingerprint", "Frozen", started);
        _now = _now.AddSeconds(5);

        var sameBloom = EnqueueFor42("deathfingerprint", "DiedWhileFrozen", started);
        _now = _now.AddSeconds(5);
        var laterBloom = EnqueueFor42("otherfingerprint", "Frozen", started.AddMinutes(3));

        Assert.That(sameBloom.Directory, Is.EqualTo(first.Directory), "the same Bloom folds in");
        Assert.That(laterBloom.Directory, Is.Not.EqualTo(first.Directory));
        Assert.That(laterBloom.Metadata.CommentOnFingerprint, Is.Null);
        Assert.That(laterBloom.Metadata.FollowOnNotes, Is.Empty);
        var bundles = outbox.List();
        Assert.That(bundles, Has.Count.EqualTo(2));
        Assert.That(
            bundles.Single(b => b.Directory == first.Directory).Metadata.FollowOnNotes,
            Has.Count.EqualTo(1),
            "only the same Bloom's report was folded in"
        );
    }

    /// <summary>
    /// An unfiled report that is promoted for sending while a later report from its Bloom is being
    /// folded in is no longer unfiled, so the later report, which may not be filed, does not go out with
    /// it. It keeps a bundle of its own that notes the card it belongs on, as any follow-on that cannot
    /// be folded in does.
    /// </summary>
    [Test]
    public void Enqueue_MayNotFile_SameBloomPromotedMidFold_StaysApart()
    {
        var outbox = NewOutbox();
        var first = outbox.Enqueue(
            Report("firstfingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "Frozen",
            bloom: Bloom(42)
        );
        outbox.BeforeAFollowOnIsRecorded = directory =>
            Assert.That(outbox.SendThisAfterAll(directory), Is.True, "setup: promote it");
        _now = _now.AddSeconds(5);

        var later = outbox.Enqueue(
            Report("laterfingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "DiedWhileFrozen",
            bloom: Bloom(42)
        );

        Assert.That(later.Directory, Is.Not.EqualTo(first.Directory));
        Assert.That(later.Metadata.State, Is.EqualTo(BundleState.NotForFiling));
        Assert.That(later.Metadata.CommentOnFingerprint, Is.EqualTo("firstfingerprint"));
        var promoted = outbox.Pending();
        Assert.That(
            promoted,
            Has.Count.EqualTo(1),
            "only the promoted report is waiting to be sent"
        );
        Assert.That(promoted[0].Metadata.FollowOnNotes, Is.Empty);
    }

    /// <summary>
    /// A request to send an unfiled report, made while a later report from its Bloom is being written
    /// into it, waits for the bundle's lock and is refused when it cannot have it. It never reports
    /// success for a promotion that the fold then overwrites, and it never overwrites the fold.
    /// The wait here is the lock's own deadline, since the fold holds the lock throughout.
    /// </summary>
    [Test]
    public void SendThisAfterAll_WhileAFollowOnIsBeingWritten_IsRefusedAndKeepsTheFollowOn()
    {
        var outbox = NewOutbox();
        var first = outbox.Enqueue(
            Report("firstfingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "Frozen",
            bloom: Bloom(42)
        );
        bool? promotedDuringTheFold = null;
        outbox.WhileRecordingAFollowOn = directory =>
            promotedDuringTheFold = outbox.SendThisAfterAll(directory);
        _now = _now.AddSeconds(5);

        var later = outbox.Enqueue(
            Report("laterfingerprint", mayFile: false),
            "BL",
            "Developer/Debug",
            "DiedWhileFrozen",
            bloom: Bloom(42)
        );

        Assert.That(later.Directory, Is.EqualTo(first.Directory), "setup: the report folded in");
        Assert.That(promotedDuringTheFold, Is.False, "the promotion could not have the lock");
        var bundle = outbox.List().Single();
        Assert.That(bundle.Metadata.State, Is.EqualTo(BundleState.NotForFiling));
        Assert.That(bundle.Metadata.FollowOnNotes, Has.Count.EqualTo(1));
        Assert.That(outbox.SendThisAfterAll(first.Directory), Is.True, "once the fold is done");
        Assert.That(outbox.Pending().Single().Metadata.FollowOnNotes, Has.Count.EqualTo(1));
    }

    /// <summary>
    /// A recurrence that joins a pending bundle brings the picture Bloom was working on when the bundle
    /// lacks it, and leaves its other artifacts behind as near-duplicates.
    /// </summary>
    [Test]
    public void Enqueue_RecurrenceWithANewPicture_AddsThePictureToTheBundle()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(
            Report("samefingerprint", artifacts: new[] { MakeArtifact("picture-aaaa.png") }),
            "BL",
            "Release",
            "Frozen"
        );
        _now = _now.AddMinutes(10);
        var secondPicture = MakeArtifact("picture-bbbb.png");
        var secondDump = MakeArtifact("bloom-2.dmp");

        outbox.Enqueue(
            Report("samefingerprint", artifacts: new[] { secondPicture, secondDump }),
            "BL",
            "Release",
            "Frozen"
        );

        var pending = outbox.Pending();
        Assert.That(pending, Has.Count.EqualTo(1), "sanity check: the recurrence merged");
        Assert.That(pending[0].Metadata.Occurrences, Is.EqualTo(2));
        Assert.That(
            pending[0].Metadata.Artifacts,
            Is.EquivalentTo(new[] { "picture-aaaa.png", "picture-bbbb.png" })
        );
        Assert.That(
            File.Exists(Path.Combine(pending[0].Directory, "picture-bbbb.png")),
            Is.True,
            "the picture must have been moved into the bundle"
        );
        Assert.That(File.Exists(secondDump), Is.True, "the dump is not taken");
    }

    /// <summary>
    /// A recurrence carrying a picture the bundle already has (the same name, so the same bytes) adds
    /// nothing.
    /// </summary>
    [Test]
    public void Enqueue_RecurrenceWithTheSamePicture_DoesNotAddItAgain()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(
            Report("samefingerprint", artifacts: new[] { MakeArtifact("picture-aaaa.png") }),
            "BL",
            "Release",
            "Frozen"
        );
        _now = _now.AddMinutes(10);
        var samePicture = MakeArtifact("picture-aaaa.png");

        outbox.Enqueue(
            Report("samefingerprint", artifacts: new[] { samePicture }),
            "BL",
            "Release",
            "Frozen"
        );

        var pending = outbox.Pending();
        Assert.That(pending[0].Metadata.Occurrences, Is.EqualTo(2), "sanity check: it merged");
        Assert.That(pending[0].Metadata.Artifacts, Is.EqualTo(new[] { "picture-aaaa.png" }));
        Assert.That(File.Exists(samePicture), Is.True, "the duplicate is left where it was");
    }

    [Test]
    public void Enqueue_DifferentFingerprints_SeparateBundles()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("fingerprintone"), "BL", "Release", "Frozen");
        outbox.Enqueue(Report("fingerprinttwo"), "BL", "Release", "Zombie");

        Assert.That(outbox.Pending(), Has.Count.EqualTo(2));
    }

    [Test]
    public void Enqueue_MayNotFile_KeptOnDiskButNotPending()
    {
        // Developer and automation runs are still gathered — that is how we exercise the gatherer
        // without touching the tracker — but they must never be waiting to be sent.
        var outbox = NewOutbox();

        var bundle = outbox.Enqueue(Report(mayFile: false), "BL", "Developer/Debug", "Frozen");

        Assert.That(bundle.Metadata.State, Is.EqualTo(BundleState.NotForFiling));
        Assert.That(outbox.Pending(), Is.Empty, "it must not be in the queue to send");
        Assert.That(outbox.List(), Has.Count.EqualTo(1), "but it must still be on disk");
    }

    [Test]
    public async Task DrainAsync_FilesPendingOldestFirst()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("oldest"), "BL", "Release", "Frozen");
        _now = _now.AddHours(1);
        outbox.Enqueue(Report("newest"), "BL", "Release", "Frozen");
        var submitter = new FakeSubmitter();

        var filed = (await outbox.DrainAsync(submitter)).Filed;

        Assert.That(filed, Is.EqualTo(2));
        Assert.That(
            submitter.Submitted,
            Is.EqualTo(new[] { "oldest", "newest" }),
            "the queue should drain in the order things happened"
        );
        Assert.That(outbox.Pending(), Is.Empty);
        Assert.That(
            outbox.List().All(b => b.Metadata.IssueId == "BL-99999"),
            Is.True,
            "the local record should say where each report went"
        );
    }

    [Test]
    public async Task DrainAsync_Offline_LeavesAllPendingAndStopsEarly()
    {
        // If one bundle cannot reach the tracker, neither will the next, and each attempt costs a
        // timeout. Stopping early matters on the connections our users actually have.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("one"), "BL", "Release", "Frozen");
        _now = _now.AddMinutes(1);
        outbox.Enqueue(Report("two"), "BL", "Release", "Frozen");
        var submitter = new FakeSubmitter { Outcome = SubmitOutcome.NetworkUnavailable };

        var filed = (await outbox.DrainAsync(submitter)).Filed;

        Assert.That(filed, Is.EqualTo(0));
        Assert.That(outbox.Pending(), Has.Count.EqualTo(2), "nothing may be lost by being offline");
        Assert.That(
            submitter.Submitted,
            Has.Count.EqualTo(1),
            "and we stop after the first failure"
        );
        Assert.That(
            outbox.Pending().Any(b => b.Metadata.AttemptCount == 1),
            Is.True,
            "the attempt should still be recorded"
        );
    }

    [Test]
    public async Task DrainAsync_PermanentRejection_NoFurtherRetries()
    {
        // An expired token would otherwise become an infinite retry loop against the tracker.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("rejected"), "BL", "Release", "Frozen");
        var submitter = new FakeSubmitter { Outcome = SubmitOutcome.RejectedPermanently };

        await outbox.DrainAsync(submitter);

        Assert.That(outbox.Pending(), Is.Empty, "it must not be tried again");
        var bundle = outbox.List().Single();
        Assert.That(bundle.Metadata.State, Is.EqualTo(BundleState.FailedPermanently));
        Assert.That(
            bundle.Metadata.LastError,
            Is.Not.Null,
            "and the reason must be recorded, loudly enough to notice"
        );
    }

    [Test]
    public async Task DrainAsync_DailyLimitReached_DefersRestUntilTomorrow()
    {
        var outbox = NewOutbox();
        for (var i = 0; i < ReportOutbox.MaxFilingsPerDay + 2; i++)
        {
            outbox.Enqueue(Report($"fingerprint{i}"), "BL", "Release", "Frozen");
            _now = _now.AddMinutes(1);
        }
        var submitter = new FakeSubmitter();

        var filed = (await outbox.DrainAsync(submitter)).Filed;

        Assert.That(filed, Is.EqualTo(ReportOutbox.MaxFilingsPerDay));
        Assert.That(
            outbox.Pending(),
            Has.Count.EqualTo(2),
            "the rest must still be queued, not discarded"
        );

        // A day later the queue moves again.
        _now = _now.AddDays(1).AddMinutes(1);
        var filedTomorrow = (await outbox.DrainAsync(submitter)).Filed;
        Assert.That(filedTomorrow, Is.EqualTo(2));
    }

    [Test]
    public void Enqueue_BundleOlderThanMaxAge_Pruned()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("ancient"), "BL", "Release", "Frozen");
        Assert.That(outbox.List(), Has.Count.EqualTo(1), "setup: should be there to begin with");

        // Well past the retention period, then something new arrives and triggers the prune.
        _now = _now.Add(ReportOutbox.MaxAge).AddDays(1);
        outbox.Enqueue(Report("recent"), "BL", "Release", "Frozen");

        var remaining = outbox.List();
        Assert.That(remaining, Has.Count.EqualTo(1));
        Assert.That(remaining[0].Metadata.Fingerprint, Is.EqualTo("recent"));
    }

    [Test]
    public void Enqueue_MoreThanMaxBundles_OldestPruned()
    {
        // This is disk on someone else's machine, and a user who is never online would otherwise
        // accumulate a bundle per freeze forever.
        var outbox = NewOutbox();
        for (var i = 0; i < ReportOutbox.MaxBundles + 5; i++)
        {
            outbox.Enqueue(Report($"fingerprint{i:00}"), "BL", "Release", "Frozen");
            _now = _now.AddMinutes(1);
        }

        Assert.That(outbox.List(), Has.Count.EqualTo(ReportOutbox.MaxBundles));
        Assert.That(
            outbox.List().Select(b => b.Metadata.Fingerprint),
            Does.Not.Contain("fingerprint00"),
            "the oldest should be the one evicted"
        );
    }

    [Test]
    public void Enqueue_MoreThanMaxBundles_OneUploading_CapHoldsAndUploadKept()
    {
        // A bundle being sent must never be deleted, but protecting it must not let the queue grow past
        // its cap: the surplus comes off the deletable bundles instead.
        var outbox = NewOutbox();
        var oldest = outbox.Enqueue(Report("fingerprint00"), "BL", "Release", "Frozen");
        var uploading = oldest.Metadata with
        {
            State = BundleState.Uploading,
            LastAttemptUtc = _now,
        };
        WriteMetadata(oldest.Directory, uploading);
        for (var i = 1; i < ReportOutbox.MaxBundles + 3; i++)
        {
            _now = _now.AddMinutes(1);
            outbox.Enqueue(Report($"fingerprint{i:00}"), "BL", "Release", "Frozen");
        }

        var remaining = outbox.List();
        Assert.That(remaining, Has.Count.EqualTo(ReportOutbox.MaxBundles));
        Assert.That(
            remaining.Select(b => b.Metadata.Fingerprint),
            Does.Contain("fingerprint00"),
            "the bundle being uploaded is kept, however old"
        );
        Assert.That(
            remaining.Select(b => b.Metadata.Fingerprint),
            Does.Not.Contain("fingerprint01"),
            "the oldest deletable bundle makes room for it"
        );
    }

    [Test]
    public void List_CorruptBundlePresent_OthersStillListed()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("good"), "BL", "Release", "Frozen");
        var junk = Path.Combine(_root, "20260819-110000-corrupt");
        Directory.CreateDirectory(junk);
        File.WriteAllText(Path.Combine(junk, ReportOutbox.MetadataFileName), "{ this is not json");

        var listed = outbox.List();

        Assert.That(listed, Has.Count.EqualTo(1), "the good bundle is still readable");
        Assert.That(listed[0].Metadata.Fingerprint, Is.EqualTo("good"));
    }

    [Test]
    public void Enqueue_SecondProblemSameProcess_FoldedIntoFirstBundle()
    {
        // One Bloom's collapse arrives in instalments: the UI freezes (one report), then the process
        // dies (another, with a different reason and so a different fingerprint). Unless the two are
        // recognised as related, two cards are filed for one event.
        var outbox = NewOutbox();
        var dump = MakeArtifact("dump-from-the-death.dmp");

        var first = outbox.Enqueue(
            Report("frozen-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(4242)
        );
        Assert.That(outbox.List(), Has.Count.EqualTo(1), "setup: the freeze report is queued");
        Assert.That(
            first.Metadata.FollowOnNotes,
            Is.Empty,
            "setup: nothing has followed on from it yet"
        );

        var second = outbox.Enqueue(
            Report("died-fp", artifacts: new[] { dump }),
            "AUT",
            "Alpha",
            "DiedWhileFrozen",
            bloom: Bloom(4242)
        );

        Assert.That(outbox.List(), Has.Count.EqualTo(1), "still one card's worth, not two");
        Assert.That(
            second.Directory,
            Is.EqualTo(first.Directory),
            "the death should have joined the freeze's bundle"
        );
        Assert.That(
            second.Metadata.Fingerprint,
            Is.EqualTo("frozen-fp"),
            "the first card's identity is what everything about this Bloom lands on"
        );
        Assert.That(
            second.Metadata.FollowOnNotes,
            Has.Count.EqualTo(1),
            "the death must be recorded, not merely swallowed"
        );
        Assert.That(second.Metadata.FollowOnNotes[0], Does.Contain("DiedWhileFrozen"));
        Assert.That(
            second.Metadata.Occurrences,
            Is.EqualTo(1),
            "a different problem is not the same one twice; counting it would make the card claim it was"
        );
        Assert.That(
            second.Metadata.Artifacts,
            Has.Some.StartsWith(ReportOutbox.FollowOnReportPrefix),
            "the follow-on report's own body is kept - 'and then it died' is new information"
        );
        Assert.That(
            second.Metadata.Artifacts,
            Contains.Item("dump-from-the-death.dmp"),
            "and its artifacts come with it, which for a crash is where the minidump is"
        );
        Assert.That(
            File.Exists(Path.Combine(second.Directory, "dump-from-the-death.dmp")),
            Is.True,
            "the artifact should really have been moved in, not just listed"
        );
    }

    /// <summary>A second freeze report from the same Bloom with the same fingerprint folds into the first and keeps the later evidence.</summary>
    [Test]
    public void Enqueue_SameFreezeSameProcessSameFingerprint_KeepsTheLaterReport()
    {
        // The instalments of one freeze share a fingerprint (see ReportFingerprint.FamilyOf), and the
        // later one, gathered after the person closed Bloom, carries what the first could not: the wait
        // chains read when it first stopped responding, and the early dump. Counting it as a recurrence
        // would throw all of that away.
        var outbox = NewOutbox();
        var dump = MakeArtifact("bloom-4242-early.dmp");
        var first = outbox.Enqueue(
            Report("freeze-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(4242)
        );

        var second = outbox.Enqueue(
            Report("freeze-fp", artifacts: new[] { dump }),
            "AUT",
            "Alpha",
            "DiedWhileFrozen",
            bloom: Bloom(4242)
        );

        Assert.That(second.Directory, Is.EqualTo(first.Directory), "still one card's worth");
        Assert.That(second.Metadata.Occurrences, Is.EqualTo(1), "not counted as a recurrence");
        Assert.That(second.Metadata.FollowOnNotes, Has.Count.EqualTo(1));
        Assert.That(
            second.Metadata.Artifacts,
            Has.Some.StartsWith(ReportOutbox.FollowOnReportPrefix),
            "the later report's body is kept"
        );
        Assert.That(second.Metadata.Artifacts, Contains.Item("bloom-4242-early.dmp"));
    }

    /// <summary>
    /// A follow-on carrying the picture the bundle already has (both instalments of one freeze usually
    /// carry it) does not add a second copy under another name.
    /// </summary>
    [Test]
    public void Enqueue_FollowOnWithTheSamePicture_DoesNotAddItAgain()
    {
        var outbox = NewOutbox();
        var first = outbox.Enqueue(
            Report("frozen-fp", artifacts: new[] { MakeArtifact("picture-aaaa.png") }),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(4242)
        );
        Assert.That(
            first.Metadata.Artifacts,
            Is.EqualTo(new[] { "picture-aaaa.png" }),
            "setup: the first report brought the picture"
        );
        var samePicture = MakeArtifact("picture-aaaa.png");
        var dump = MakeArtifact("dump-from-the-death.dmp");

        var second = outbox.Enqueue(
            Report("died-fp", artifacts: new[] { samePicture, dump }),
            "AUT",
            "Alpha",
            "DiedWhileFrozen",
            bloom: Bloom(4242)
        );

        Assert.That(second.Directory, Is.EqualTo(first.Directory), "sanity check: it folded");
        Assert.That(
            second.Metadata.Artifacts.Where(RecurrenceArtifacts.IsAPicture),
            Is.EqualTo(new[] { "picture-aaaa.png" }),
            "one copy of the picture, not a second under a follow-on name"
        );
        Assert.That(
            second.Metadata.Artifacts,
            Contains.Item("dump-from-the-death.dmp"),
            "the follow-on's other files still come in"
        );
        Assert.That(File.Exists(samePicture), Is.True, "the duplicate is left where it was");
    }

    [Test]
    public void Enqueue_DifferentProcess_SeparateBundle()
    {
        // The sanity check on the test above: folding is keyed on the process, so two Blooms in trouble
        // must still produce two cards however close together it happens.
        var outbox = NewOutbox();

        outbox.Enqueue(Report("fp-one"), "AUT", "Alpha", "Frozen", bloom: Bloom(111));
        outbox.Enqueue(Report("fp-two"), "AUT", "Alpha", "Frozen", bloom: Bloom(222));

        Assert.That(outbox.List(), Has.Count.EqualTo(2), "two Blooms, two problems, two cards");
    }

    [Test]
    public void Enqueue_SameProcessAfterFollowOnWindow_SeparateBundle()
    {
        // The fold is for instalments of one collapse, which arrive seconds apart. Windows reuses process
        // ids, so without a time bound a report still queued from a Bloom that died this morning could
        // swallow this afternoon's report about whatever process inherited its number.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("this-morning"), "AUT", "Alpha", "Frozen", bloom: Bloom(4242));

        _now = _now + ReportOutbox.FollowOnWindow + TimeSpan.FromMinutes(1);
        outbox.Enqueue(Report("this-afternoon"), "AUT", "Alpha", "Frozen", bloom: Bloom(4242));

        Assert.That(
            outbox.List(),
            Has.Count.EqualTo(2),
            "too far apart to be the same trouble, so two cards"
        );
    }

    [Test]
    public void Enqueue_FirstBundleAlreadyFiled_NotMerged()
    {
        // Merging is a read-then-write, and the supervisor drains on a timer as well as after each
        // gather, so a drain can finish in between - and a follow-on merge writes a report body and moves
        // a minidump before it writes metadata, which is plenty of time. Writing our stale copy back over
        // a filed bundle would restore Pending and drop its IssueId, and the queue would file the same
        // report a second time: the exact duplicate card that merging exists to prevent.
        var outbox = NewOutbox();
        var first = outbox.Enqueue(Report("shared-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(77));
        Assert.That(
            first.Metadata.State,
            Is.EqualTo(BundleState.Pending),
            "setup: it starts out mergeable"
        );

        // Exactly what a drain that won the race leaves behind.
        var filed = first.Metadata with
        {
            State = BundleState.Filed,
            IssueId = "AUT-1",
        };
        WriteMetadata(first.Directory, filed);

        // Same fingerprint, so this would have merged; and same process, so the follow-on path would
        // have too.
        var second = outbox.Enqueue(
            Report("shared-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(77)
        );

        Assert.That(
            second.Directory,
            Is.Not.EqualTo(first.Directory),
            "it must make its own bundle rather than reopening a filed one"
        );
        var reread = outbox.List().Single(b => b.Directory == first.Directory);
        Assert.That(
            reread.Metadata.State,
            Is.EqualTo(BundleState.Filed),
            "and the filed bundle must still be filed"
        );
        Assert.That(reread.Metadata.IssueId, Is.EqualTo("AUT-1"), "with its card still recorded");
    }

    /// <summary>
    /// A follow-on whose first bundle starts uploading while the follow-on is being folded in keeps its
    /// files: they end up listed in the bundle that it makes of its own.
    /// </summary>
    [Test]
    public void Enqueue_FirstBundleStartsUploadingMidFold_TheFollowOnKeepsItsDump()
    {
        var outbox = NewOutbox();
        var first = outbox.Enqueue(
            Report("freeze-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(4242)
        );
        var dump = MakeArtifact("bloom-4242-early.dmp");
        outbox.BeforeAFollowOnIsRecorded = directory =>
        {
            // What a drain that claims the first bundle at this moment leaves behind.
            var uploading = first.Metadata with
            {
                State = BundleState.Uploading,
            };
            WriteMetadata(directory, uploading);
        };

        var second = outbox.Enqueue(
            Report("freeze-fp", artifacts: new[] { dump }),
            "AUT",
            "Alpha",
            "DiedWhileFrozen",
            bloom: Bloom(4242)
        );

        Assert.That(
            second.Directory,
            Is.Not.EqualTo(first.Directory),
            "setup: the fold was refused, so the follow-on has a bundle of its own"
        );
        Assert.That(second.Metadata.Artifacts, Contains.Item("bloom-4242-early.dmp"));
        Assert.That(
            File.Exists(Path.Combine(second.Directory, "bloom-4242-early.dmp")),
            Is.True,
            "the dump is in the bundle that lists it, so it will be sent"
        );
    }

    /// <summary>
    /// A follow-on whose metadata cannot be written after its files were moved in keeps its dump: the
    /// dump goes into a bundle of its own that lists it.
    /// </summary>
    [Test]
    public void Enqueue_FollowOnMetadataWriteFails_TheFollowOnKeepsItsDump()
    {
        var outbox = NewOutbox();
        var first = outbox.Enqueue(
            Report("freeze-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(4242)
        );
        var dump = MakeArtifact("bloom-4242-early.dmp");
        var failedWrites = 0;
        outbox.WhileRecordingAFollowOn = _ =>
        {
            failedWrites++;
            throw new IOException("stands in for a metadata write that fails");
        };

        var second = outbox.Enqueue(
            Report("freeze-fp", artifacts: new[] { dump }),
            "AUT",
            "Alpha",
            "DiedWhileFrozen",
            bloom: Bloom(4242)
        );

        Assert.That(failedWrites, Is.EqualTo(1), "setup: one write failed, and was not retried");
        Assert.That(
            second.Directory,
            Is.Not.EqualTo(first.Directory),
            "setup: the fold failed, so the follow-on has a bundle of its own"
        );
        Assert.That(second.Metadata.Artifacts, Contains.Item("bloom-4242-early.dmp"));
        Assert.That(
            File.Exists(Path.Combine(second.Directory, "bloom-4242-early.dmp")),
            Is.True,
            "the dump is in the bundle that lists it, so it will be sent"
        );
    }

    /// <summary>
    /// Submits, and while it is "uploading" reads what the queue says about the bundle it was handed —
    /// which is the only way to check that the mark goes on *before* the network call rather than after.
    /// Optionally enqueues a second report at that same moment, standing in for a gather that arrives
    /// mid-upload.
    /// </summary>
    private sealed class NosySubmitter : IReportSubmitter
    {
        public NosySubmitter(ReportOutbox outbox) => _outbox = outbox;

        private readonly ReportOutbox _outbox;

        public BundleState StateSeenDuringUpload { get; private set; }
        public Func<QueuedBundle>? EnqueueDuringUpload { get; set; }
        public QueuedBundle? WhatTheGatherProduced { get; private set; }
        public string? CommentedOn { get; private set; }

        public Task<SubmitResult> SubmitAsync(QueuedBundle bundle, CancellationToken cancellation)
        {
            StateSeenDuringUpload = _outbox
                .List()
                .First(b => b.Directory == bundle.Directory)
                .Metadata.State;
            CommentedOn = bundle.Metadata.CommentOnIssueId;
            if (EnqueueDuringUpload != null)
                WhatTheGatherProduced = EnqueueDuringUpload();
            return Task.FromResult(
                new SubmitResult { Outcome = SubmitOutcome.Filed, IssueId = "AUT-4242" }
            );
        }
    }

    [Test]
    public async Task DrainAsync_MarksUploadingBeforeNetworkCall()
    {
        // The mark is the whole mechanism: it is what lets a gather arriving mid-upload tell "waiting to
        // be sent" from "going out right now", and those need opposite treatment. Marked afterwards it
        // would be useless, and there is no way to tell the two apart except from inside the upload.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(500));
        var submitter = new NosySubmitter(outbox);

        await outbox.DrainAsync(submitter, CancellationToken.None);

        Assert.That(
            submitter.StateSeenDuringUpload,
            Is.EqualTo(BundleState.Uploading),
            "the queue must say 'being sent right now' for the whole duration of the send"
        );
        Assert.That(
            outbox.List().Single().Metadata.State,
            Is.EqualTo(BundleState.Filed),
            "and settle to Filed once the answer comes back"
        );
    }

    [Test]
    public async Task DrainAsync_ReportArrivesMidUpload_CommentsOnSameCard()
    {
        // A freeze is reported and starts uploading; the same Bloom then dies, and that report wants to
        // join the first one's card. It cannot merge into a bundle that is
        // already going out - that is what would either be lost or overwrite the card id coming back - so
        // it takes a bundle of its own, remembers whose card it belongs on, and waits.
        var outbox = NewOutbox();
        outbox.Enqueue(Report("frozen-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(501));

        var submitter = new NosySubmitter(outbox);
        submitter.EnqueueDuringUpload = () =>
            outbox.Enqueue(Report("died-fp"), "AUT", "Alpha", "DiedWhileFrozen", bloom: Bloom(501));

        await outbox.DrainAsync(submitter, CancellationToken.None);

        var arrival = submitter.WhatTheGatherProduced;
        Assert.That(arrival, Is.Not.Null, "setup: the second report should have been enqueued");
        Assert.That(
            arrival!.Metadata.CommentOnFingerprint,
            Is.EqualTo("frozen-fp"),
            "it must remember whose card it belongs on - nothing could work that out later, because the "
                + "two fingerprints differ, which is what made this a follow-on rather than a recurrence"
        );
        Assert.That(
            arrival.Metadata.State,
            Is.EqualTo(BundleState.Pending),
            "and it must still be waiting, not filed as a card of its own"
        );

        // Second pass: the first bundle now has its card, so the waiting one goes out as a comment on it.
        var second = new NosySubmitter(outbox);
        await outbox.DrainAsync(second, CancellationToken.None);

        Assert.That(
            second.CommentedOn,
            Is.EqualTo("AUT-4242"),
            "the second report should be told which card to comment on, rather than opening another"
        );
    }

    /// <summary>
    /// Two follow-ons of one freeze that both arrive while the first report is uploading share its
    /// fingerprint, and both wait for its card. Once that card exists, both go out as comments on it,
    /// rather than each waiting for the other.
    /// </summary>
    [Test]
    public async Task DrainAsync_TwoFollowOnsArriveMidUpload_BothCommentOnTheCard()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("freeze-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(510));

        var tracker = new TrackerLikeSubmitter
        {
            DuringFirstUpload = () =>
            {
                // Each a second apart, so that the first report is unambiguously the earliest from
                // this Bloom, which is the one a follow-on tries to join.
                for (var i = 0; i < 2; i++)
                {
                    _now = _now.AddSeconds(1);
                    outbox.Enqueue(
                        Report("freeze-fp"),
                        "AUT",
                        "Alpha",
                        "DiedWhileFrozen",
                        bloom: Bloom(510)
                    );
                }
            },
        };
        await outbox.DrainAsync(tracker, CancellationToken.None);

        var followOns = WaitingFor(outbox, "freeze-fp");
        Assert.That(followOns, Has.Count.EqualTo(2), "setup: both follow-ons are waiting");
        Assert.That(
            followOns.Select(b => b.Metadata.State),
            Is.All.EqualTo(BundleState.Pending),
            "setup: neither went out before the card existed"
        );

        await outbox.DrainAsync(tracker, CancellationToken.None);

        var sent = WaitingFor(outbox, "freeze-fp");
        Assert.That(
            sent.Select(b => b.Metadata.State),
            Is.All.EqualTo(BundleState.Filed),
            "both follow-ons should have been sent once the card existed"
        );
        Assert.That(tracker.NewCards, Has.Count.EqualTo(1), "only the first report opened a card");
        Assert.That(
            sent.Select(b => b.Metadata.CommentOnIssueId),
            Is.All.EqualTo(tracker.NewCards[0]),
            "and both follow-ons went on it as comments"
        );
    }

    /// <summary>The bundles waiting to comment on the card of the bundle with this fingerprint.</summary>
    private static List<QueuedBundle> WaitingFor(ReportOutbox outbox, string fingerprint) =>
        outbox.List().Where(b => b.Metadata.CommentOnFingerprint == fingerprint).ToList();

    /// <summary>
    /// Behaves like the tracker: a bundle told which card to comment on goes there, and any other opens
    /// a card of its own. Can run a gather during the first upload and refuse that upload for good.
    /// </summary>
    private sealed class TrackerLikeSubmitter : IReportSubmitter
    {
        public Action? DuringFirstUpload { get; set; }
        public bool RejectTheFirst { get; set; }
        public List<string> NewCards { get; } = new();
        private bool _sentBefore;

        public Task<SubmitResult> SubmitAsync(QueuedBundle bundle, CancellationToken cancellation)
        {
            if (!_sentBefore)
            {
                _sentBefore = true;
                DuringFirstUpload?.Invoke();
                if (RejectTheFirst)
                    return Task.FromResult(
                        new SubmitResult
                        {
                            Outcome = SubmitOutcome.RejectedPermanently,
                            Error = "pretend rejection",
                        }
                    );
            }
            var isNew = bundle.Metadata.CommentOnIssueId == null;
            var card = bundle.Metadata.CommentOnIssueId ?? $"AUT-{5000 + NewCards.Count}";
            if (isNew)
                NewCards.Add(card);
            return Task.FromResult(
                new SubmitResult
                {
                    Outcome = SubmitOutcome.Filed,
                    IssueId = card,
                    CreatedNewCard = isNew,
                }
            );
        }
    }

    /// <summary>
    /// When the report that should have opened the card is refused for good, a waiting report that has
    /// its fingerprint opens the card instead, and a waiting report with a different fingerprint (a
    /// follow-on from the same Bloom) waits for that card rather than opening a second one.
    /// </summary>
    [Test]
    public async Task DrainAsync_OriginalRejected_WaitersStillShareOneCard()
    {
        var outbox = NewOutbox();
        outbox.Enqueue(Report("freeze-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(520));

        var first = new TrackerLikeSubmitter
        {
            RejectTheFirst = true,
            DuringFirstUpload = () =>
            {
                _now = _now.AddSeconds(1);
                // The same Bloom then died: a follow-on, with a fingerprint of its own.
                outbox.Enqueue(
                    Report("died-fp"),
                    "AUT",
                    "Alpha",
                    "DiedWhileFrozen",
                    bloom: Bloom(520)
                );
                _now = _now.AddSeconds(1);
                // Another Bloom froze the same way: a recurrence.
                outbox.Enqueue(Report("freeze-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(521));
            },
        };
        await outbox.DrainAsync(first, CancellationToken.None);

        Assert.That(
            WaitingFor(outbox, "freeze-fp").Select(b => b.Metadata.Fingerprint),
            Is.EquivalentTo(new[] { "died-fp", "freeze-fp" }),
            "setup: both later reports are waiting for the first one's card"
        );
        Assert.That(
            outbox.List().Count(b => b.Metadata.State == BundleState.FailedPermanently),
            Is.EqualTo(1),
            "setup: the first report was refused for good"
        );

        var tracker = new TrackerLikeSubmitter();
        await outbox.DrainAsync(tracker, CancellationToken.None);
        await outbox.DrainAsync(tracker, CancellationToken.None);

        var sent = WaitingFor(outbox, "freeze-fp");
        Assert.That(
            sent.Select(b => b.Metadata.State),
            Is.All.EqualTo(BundleState.Filed),
            "both later reports should have gone out"
        );
        Assert.That(tracker.NewCards, Has.Count.EqualTo(1), "one card, not two");
        Assert.That(
            sent.Select(b => b.Metadata.IssueId),
            Is.All.EqualTo(tracker.NewCards[0]),
            "and both are on it"
        );
    }

    [Test]
    public async Task DrainAsync_ReportWaitingOnCard_NotFiledBeforeCardExists()
    {
        // The sanity check on the test above, and the failure it guards against: a bundle waiting for a
        // sibling's card must not be sent before that card exists, or it opens the second card this whole
        // mechanism exists to prevent. The waiting one is deliberately the OLDER of the two, because the
        // queue drains oldest first - so it is reached while its sibling is still merely pending.
        var outbox = NewOutbox();
        var waiting = outbox.Enqueue(
            Report("orphan-fp"),
            "AUT",
            "Alpha",
            "Died",
            bloom: Bloom(503)
        );
        var meta = waiting.Metadata with { CommentOnFingerprint = "frozen-fp" };
        WriteMetadata(waiting.Directory, meta);

        _now = _now + TimeSpan.FromMinutes(1);
        outbox.Enqueue(Report("frozen-fp"), "AUT", "Alpha", "Frozen", bloom: Bloom(502));

        var submitter = new FakeSubmitter();
        await outbox.DrainAsync(submitter, CancellationToken.None);

        Assert.That(
            submitter.Submitted,
            Is.EqualTo(new[] { "frozen-fp" }),
            "only the bundle that owns the card should have gone out; the one waiting on it must hold"
        );
        Assert.That(
            outbox.List().Single(b => b.Metadata.Fingerprint == "orphan-fp").Metadata.State,
            Is.EqualTo(BundleState.Pending),
            "and it must still be waiting rather than given up on"
        );
    }

    [Test]
    public async Task DrainAsync_InterruptedUpload_RetriedAfterTimeout()
    {
        // Marking a bundle before the network call is what lets a gather see that it must not merge. The
        // hazard that creates: the drain only ever looks at Pending, so a mark left behind by a Doctor that
        // was killed mid-upload would make that report invisible to every future drain - never retried,
        // never filed, not even recorded as failed, just quietly evicted by age eventually. Protecting a
        // report must not become the way to lose it.
        var outbox = NewOutbox();
        var bundle = outbox.Enqueue(
            Report("interrupted-fp"),
            "AUT",
            "Alpha",
            "Frozen",
            bloom: Bloom(600)
        );

        // Exactly what a killed Doctor leaves on disk.
        var abandoned = bundle.Metadata with
        {
            State = BundleState.Uploading,
            LastAttemptUtc = _now,
        };
        WriteMetadata(bundle.Directory, abandoned);
        Assert.That(
            outbox.Pending(),
            Is.Empty,
            "setup: while marked, nothing considers it sendable"
        );

        // Not yet - an upload of a large dump on a poor connection is genuinely slow, and reclaiming one
        // still in flight would file it twice.
        var tooSoon = new FakeSubmitter();
        await outbox.DrainAsync(tooSoon, CancellationToken.None);
        Assert.That(
            tooSoon.Submitted,
            Is.Empty,
            "a send that may still be in flight must be left alone"
        );

        _now = _now + ReportOutbox.AbandonedUploadTimeout + TimeSpan.FromMinutes(1);
        var later = new FakeSubmitter();
        await outbox.DrainAsync(later, CancellationToken.None);

        Assert.That(
            later.Submitted,
            Contains.Item("interrupted-fp"),
            "once the send cannot still be running, the report must go out rather than being stranded"
        );
    }

    [Test]
    public void MaxSingleAttachmentBytes_IsBelowTrackerCeilingAndRealDumpSize()
    {
        // YouTrack will not take an attachment much over 10 MB, and a Normal dump of a real Bloom is
        // 16-17 MB. So the dump must be sorted into the upload pile, not the attach pile. Raising our own
        // attachment budget would not help: YouTrack's limit is the binding one.
        const long measuredDumpBytes = 17L * 1024 * 1024;
        const long youTrackCeilingBytes = 10L * 1024 * 1024;

        Assert.That(
            YouTrackSubmitter.MaxSingleAttachmentBytes,
            Is.LessThan(youTrackCeilingBytes),
            "attaching anything the tracker will refuse just trades a silent skip for a failed upload"
        );
        Assert.That(
            measuredDumpBytes,
            Is.GreaterThan(YouTrackSubmitter.MaxSingleAttachmentBytes),
            "sanity check on the premise: a measured dump really is over the attach limit, so this test is "
                + "about the routing and not a tautology"
        );
        Assert.That(
            YouTrackSubmitter.MaxAttachmentBytes,
            Is.GreaterThan(YouTrackSubmitter.MaxSingleAttachmentBytes),
            "the per-card total must leave room for at least one attachable file"
        );
    }

    [Test]
    public async Task DrainAsync_UserRequestedReportAtDailyCap_StillFiled()
    {
        // The cap exists to bound cards nobody asked for. Telling somebody who pressed "Report now" that
        // they have had their three for today would be absurd - and pressing it is also how anyone checks
        // that filing works at all, so a capped machine would have no way to test itself.
        var outbox = NewOutbox();
        for (var i = 0; i < ReportOutbox.MaxFilingsPerDay; i++)
        {
            outbox.Enqueue(Report($"automatic{i}"), "BL", "Release", "Frozen");
            _now = _now.AddMinutes(1);
        }
        var submitter = new FakeSubmitter();
        await outbox.DrainAsync(submitter);
        Assert.That(
            outbox.DailyLimitReached(),
            Is.True,
            "setup: the machine has now used its whole allowance on automatic reports"
        );

        outbox.Enqueue(
            Report("asked-for"),
            "BL",
            "Release",
            "RequestedByPerson",
            bloom: Bloom(900),
            userRequested: true
        );
        var second = new FakeSubmitter();
        await outbox.DrainAsync(second);

        Assert.That(
            second.Submitted,
            Contains.Item("asked-for"),
            "a report somebody deliberately asked for must go out regardless of the cap"
        );
    }

    [Test]
    public async Task DrainAsync_CommentOnExistingCardAtDailyCap_StillSent()
    {
        // "It happened again" is a few lines of text with no attachments. Counting it against the cap would
        // let three of them silence a machine for the rest of the day about problems nobody had heard of
        // yet, which is the opposite of what the cap is for.
        var outbox = NewOutbox();
        for (var i = 0; i < ReportOutbox.MaxFilingsPerDay; i++)
        {
            outbox.Enqueue(Report($"automatic{i}"), "BL", "Release", "Frozen");
            _now = _now.AddMinutes(1);
        }
        await outbox.DrainAsync(new FakeSubmitter());
        Assert.That(outbox.DailyLimitReached(), Is.True, "setup: allowance spent");

        // A second report of a problem whose card this machine has already filed: it can only ever add a
        // comment, and the outbox can see that locally.
        outbox.Enqueue(Report("automatic0"), "BL", "Release", "Frozen", bloom: Bloom(901));
        var second = new FakeSubmitter { CommentsOnly = true };
        await outbox.DrainAsync(second);

        Assert.That(
            second.Submitted,
            Contains.Item("automatic0"),
            "a report that can only add a comment must not be held back by the cap"
        );
    }

    [Test]
    public async Task DrainAsync_Comments_DoNotSpendDailyAllowance()
    {
        // The other half of the same rule, and the one that bites in the field: a machine that comments all
        // morning must still be able to open a card about something genuinely new in the afternoon.
        var outbox = NewOutbox();
        var submitter = new FakeSubmitter { CommentsOnly = true };
        for (var i = 0; i < ReportOutbox.MaxFilingsPerDay + 3; i++)
        {
            outbox.Enqueue(Report($"comment{i}"), "BL", "Release", "Frozen", bloom: Bloom(950 + i));
            _now = _now.AddMinutes(1);
            await outbox.DrainAsync(submitter);
        }

        Assert.That(
            outbox.DailyLimitReached(),
            Is.False,
            "comments must not consume an allowance that exists to bound new cards"
        );

        outbox.Enqueue(Report("something-new"), "BL", "Release", "Frozen", bloom: Bloom(999));
        var opener = new FakeSubmitter();
        await outbox.DrainAsync(opener);
        Assert.That(
            opener.Submitted,
            Contains.Item("something-new"),
            "and a genuinely new problem must still get a card"
        );
    }

    [Test]
    public void SendThisAfterAll_HeldBackBundle_BecomesPending()
    {
        // The Doctor declines to file on a developer build, on an automation run, and when the failure was
        // simulated on purpose. All three are right by default and all three are ones a developer sometimes
        // wants to override for the report in front of them - and gathering a whole new report instead is
        // impossible once that Bloom has died.
        var outbox = NewOutbox();
        var bundle = outbox.Enqueue(Report(mayFile: false), "AUT", "Developer/Debug", "Frozen");
        Assert.That(
            outbox.Pending(),
            Is.Empty,
            "setup: a report held back must not be queued for sending"
        );

        Assert.That(outbox.SendThisAfterAll(bundle.Directory), Is.True);

        Assert.That(outbox.Pending(), Has.Count.EqualTo(1), "and now the next drain will send it");
    }

    [Test]
    public void SendThisAfterAll_OrdinaryPendingBundle_Unchanged()
    {
        // Only a deliberate refusal is lifted. This is not a way to re-send something already filed, nor to
        // jog a queue that is merely slow - and a button that quietly re-sent a filed report would produce
        // duplicate cards from a single click.
        var outbox = NewOutbox();
        var ordinary = outbox.Enqueue(Report("waiting-its-turn"), "AUT", "Alpha", "Frozen");
        Assert.That(outbox.Pending(), Has.Count.EqualTo(1), "setup: it is pending, not held back");

        Assert.That(
            outbox.SendThisAfterAll(ordinary.Directory),
            Is.False,
            "a bundle that was already going to be sent is not ours to promote"
        );
        Assert.That(outbox.Pending(), Has.Count.EqualTo(1), "and it is untouched");
    }

    [Test]
    public void SendThisAfterAll_MissingBundle_ReturnsFalse()
    {
        var outbox = NewOutbox();

        Assert.That(
            outbox.SendThisAfterAll(Path.Combine(_root, "no-such-bundle")),
            Is.False,
            "so the window can say the report could not be sent rather than claiming it was"
        );
    }

    [Test]
    public async Task DrainAsync_ReportsFiledCardIds()
    {
        // Not a nicety: this is the only way anything downstream can learn a card id. Everything the Doctor
        // gathers is QUEUED and sent by a later drain, so the drain is where card ids come into existence.
        // With only a count, the window could announce "filed 1 report" but not offer to open it.
        var outbox = NewOutbox();
        var submitter = new FakeSubmitter { DistinctIds = true };
        outbox.Enqueue(Report("first-problem"), "AUT", "Alpha", "Frozen");
        outbox.Enqueue(Report("second-problem"), "AUT", "Alpha", "Frozen");
        Assert.That(outbox.Pending(), Has.Count.EqualTo(2), "setup: two bundles should be waiting");

        var outcome = await outbox.DrainAsync(submitter);

        Assert.That(outcome.Filed, Is.EqualTo(2), "setup: both should have been filed");
        Assert.That(
            outcome.FiledIssueIds,
            Is.EqualTo(new[] { "AUT-10001", "AUT-10002" }),
            "the outcome must name the cards, in the order they were filed"
        );
        Assert.That(
            outcome.Filed,
            Is.EqualTo(outcome.FiledIssueIds.Count),
            "and the count must be the ids' count, not a separate number that could drift from it"
        );
    }

    [Test]
    public async Task DrainAsync_NothingFiled_NamesNoCards()
    {
        // The other half of the property above: no ids without a filing. Worth pinning because the caller
        // reads FiledIssueIds[^1] to offer "Open card", so a stray id here would point the button at a
        // card that does not exist.
        var outbox = NewOutbox();
        var submitter = new FakeSubmitter { Outcome = SubmitOutcome.NetworkUnavailable };
        outbox.Enqueue(Report("cannot-send-this"), "AUT", "Alpha", "Frozen");

        var outcome = await outbox.DrainAsync(submitter);

        Assert.That(outcome.Filed, Is.Zero, "setup: the submitter refused it");
        Assert.That(outcome.FiledIssueIds, Is.Empty);
    }
}
