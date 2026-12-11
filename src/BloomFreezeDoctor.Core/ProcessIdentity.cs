using System.Diagnostics;

namespace BloomFreezeDoctor;

/// <summary>
/// Tells whether a process id still refers to the process we think it does.
///
/// **A process id is not an identity.** Windows hands ids out of a pool and reuses them, so
/// <c>Process.GetProcessById(id)</c> succeeding proves only that SOMETHING with that id is running. The
/// Doctor spends its life holding ids of Blooms that are frozen, dying, or already dead, and acting on one
/// of those after the id has been handed to somebody else means reading another process's evidence, or -
/// on the paths that end a stuck Bloom - killing a stranger.
///
/// **The open handle is not a substitute for this check.** While the Doctor is watching a Bloom it holds
/// an open handle to that process (see <see cref="WindowsTargetProbe"/>), and Windows will not reuse an
/// id while any handle to the process object remains open, so the reuse cannot happen while the probe is
/// alive. But that safety is a side effect of a line whose stated purpose is detecting a debugger, it ends
/// the moment the probe is disposed, and nothing would fail if somebody removed it. An identity check
/// makes each call site safe on its own terms.
///
/// The pair is the id plus the process's start time, which is the conventional Windows identity: an id
/// that has been reused necessarily belongs to a process that started later than the one we knew. The two
/// travel together as this one value, so that no caller can hold, store or compare the id without the
/// start time. Two identities are equal only when both parts are; that is how the outbox recognises a
/// later report about the same Bloom (it is saved with each report), and how a gather finds the early
/// dump taken of its own Bloom.
/// </summary>
public readonly record struct ProcessIdentity
{
    /// <summary>
    /// An identity from a process id and its start time. The start time is kept in UTC, whatever kind
    /// it arrives as (Process.StartTime is local time), so identities compare equal however they were
    /// made, including one read back from a saved report. It is also the constructor that reads one back:
    /// without the attribute, System.Text.Json would build a struct with its empty constructor, and every
    /// saved identity would read back as id 0.
    /// </summary>
    [System.Text.Json.Serialization.JsonConstructor]
    public ProcessIdentity(int id, DateTime startedUtc)
    {
        Id = id;
        StartedUtc = startedUtc.ToUniversalTime();
    }

    /// <summary>The process id.</summary>
    public int Id { get; }

    /// <summary>When the process started, in UTC.</summary>
    public DateTime StartedUtc { get; }

    /// <summary>
    /// True when <see cref="Id"/> is running AND is still the process that started at
    /// <see cref="StartedUtc"/>.
    ///
    /// Compared exactly, not within a tolerance, and deliberately. Both values come from the same kernel
    /// field, so repeated reads agree to the tick; a tolerance would buy nothing and would blind us to the
    /// case this exists for, since a busy machine can genuinely reuse an id within a second. Where the
    /// comparison is wrong it is wrong in the safe direction - we treat a live process as gone, and so
    /// decline to act on it, rather than acting on the wrong one.
    /// </summary>
    public bool IsStillRunning()
    {
        try
        {
            using var process = Process.GetProcessById(Id);
            return !process.HasExited && process.StartTime.ToUniversalTime() == StartedUtc;
        }
        catch (Exception)
        {
            // No such id, or we may not ask. Either way we cannot confirm it is ours, and "not confirmed"
            // has to mean no: every caller is about to either believe its evidence or end it.
            return false;
        }
    }
}
