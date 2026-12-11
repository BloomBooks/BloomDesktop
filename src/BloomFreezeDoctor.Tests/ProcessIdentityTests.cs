using System.Diagnostics;
using BloomFreezeDoctor;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// Whether a process id still means the process we think it does.
///
/// The Doctor spends its life holding ids of Blooms that are frozen, dying or already dead, and Windows
/// hands ids out of a pool. Every one of these tests is the difference between acting on our Bloom and
/// acting on whatever inherited its id.
/// </summary>
[TestFixture]
public class ProcessIdentityTests
{
    [Test]
    public void IsStillRunning_OwnIdAndStartTime_True()
    {
        var self = Process.GetCurrentProcess();

        Assert.That(new ProcessIdentity(self.Id, self.StartTime).IsStillRunning(), Is.True);
    }

    [Test]
    public void IsStillRunning_SameIdDifferentStartTime_False()
    {
        // The whole point. The id is live and real - it is this very process - so anything that looked only
        // at the id would say yes. Only the start time reveals that this is not who we meant.
        var self = Process.GetCurrentProcess();

        Assert.That(
            new ProcessIdentity(self.Id, self.StartTime.AddSeconds(-1)).IsStillRunning(),
            Is.False,
            "a reused id must not pass as the process we were watching"
        );
    }

    [Test]
    public void IsStillRunning_StartTimeOffByOneMillisecond_False()
    {
        // Deliberately pinned: a tolerance here would be the natural-looking mistake. Both values come from
        // the same kernel field so they agree to the tick, and a busy machine really can reuse an id within
        // a second - so any tolerance wide enough to "help" is wide enough to admit the case this guards.
        var self = Process.GetCurrentProcess();

        Assert.That(
            new ProcessIdentity(self.Id, self.StartTime.AddMilliseconds(1)).IsStillRunning(),
            Is.False,
            "even a millisecond's difference means it is not the process we recorded"
        );
    }

    [Test]
    public void IsStillRunning_NonexistentId_False()
    {
        Assert.That(new ProcessIdentity(999_999_9, DateTime.Now).IsStillRunning(), Is.False);
    }

    [Test]
    public void IsStillRunning_UnopenableId_False()
    {
        // Process id 0 is the System Idle Process, which cannot be opened. Failing to confirm has to mean
        // no: every caller is about to believe this process's evidence, or end it.
        Assert.That(new ProcessIdentity(0, DateTime.Now).IsStillRunning(), Is.False);
    }

    /// <summary>
    /// Process.StartTime is local time; a saved report holds UTC. Both make the same identity, so a report
    /// read back from disk still recognises its Bloom.
    /// </summary>
    [Test]
    public void Equality_LocalAndUtcStartTimes_AreTheSameIdentity()
    {
        var local = new DateTime(2026, 12, 11, 9, 30, 15, 123, DateTimeKind.Local);
        Assert.That(local.Kind, Is.EqualTo(DateTimeKind.Local), "sanity check");

        var fromLocal = new ProcessIdentity(42, local);
        var fromUtc = new ProcessIdentity(42, local.ToUniversalTime());

        Assert.That(fromLocal, Is.EqualTo(fromUtc));
        Assert.That(fromLocal.StartedUtc.Kind, Is.EqualTo(DateTimeKind.Utc));
        Assert.That(new ProcessIdentity(43, local), Is.Not.EqualTo(fromLocal), "the id counts too");
    }

    /// <summary>An identity saved with a report reads back as the same identity.</summary>
    [Test]
    public void Json_RoundTripWithTheOutboxOptions_KeepsTheIdentity()
    {
        var bloom = new ProcessIdentity(
            42,
            new DateTime(2026, 12, 11, 9, 30, 15, 123, DateTimeKind.Local).AddTicks(4567)
        );
        var json = System.Text.Json.JsonSerializer.Serialize<ProcessIdentity?>(
            bloom,
            Outbox.BundleMetadata.JsonOptions
        );

        var read = System.Text.Json.JsonSerializer.Deserialize<ProcessIdentity?>(
            json,
            Outbox.BundleMetadata.JsonOptions
        );

        Assert.That(read, Is.EqualTo(bloom), json);
    }
}
