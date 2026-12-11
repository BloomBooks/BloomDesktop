using BloomFreezeDoctor;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// Which running Blooms actually stand between the user and a new Bloom.
///
/// Worth testing on its own because both ways of getting it wrong are quiet. Include too much and the
/// Doctor offers to kill somebody's working Bloom; include too little and it starts a Bloom that finds the
/// token held and vanishes, which looks exactly like the "Bloom will not start" the user came about.
/// </summary>
[TestFixture]
public class RestartBlockersTests
{
    private static LiveBloom Bloom(int pid, TargetState state, bool? holdsToken) =>
        new(
            new ProcessIdentity(pid, new DateTime(2026, 12, 11, 8, 0, 0, DateTimeKind.Utc)),
            state,
            holdsToken
        );

    [Test]
    public void IsInTheWay_HoldsToken_True()
    {
        Assert.That(
            RestartBlockers.IsInTheWay(Bloom(100, TargetState.Frozen, holdsToken: true)),
            Is.True
        );
    }

    [Test]
    public void IsInTheWay_HoldsNoToken_False()
    {
        // The case that makes this class necessary: an --automation run bypasses the token, so a developer
        // with two worktrees open has a live Bloom that blocks nothing, and asking to kill a healthy Bloom
        // would be a regression the user would meet before any freeze did.
        Assert.That(
            RestartBlockers.IsInTheWay(Bloom(101, TargetState.Healthy, holdsToken: false)),
            Is.False
        );
    }

    [Test]
    public void IsInTheWay_TokenUnknown_True()
    {
        // The asymmetry is the whole design. A Bloom that cannot tell us is one that wrote no session file
        // - it predates the Doctor entirely, or died before it got that far - and such a Bloom holds the
        // shared token just as well as one that reports. Guess "no" and we leave the real blocker running.
        Assert.That(
            RestartBlockers.IsInTheWay(Bloom(102, TargetState.Frozen, holdsToken: null)),
            Is.True,
            "silence must not be read as 'not blocking'"
        );
    }

    [Test]
    public void InTheWay_MixedBlooms_KeepsOnlyBlockers()
    {
        var watched = new[]
        {
            Bloom(1, TargetState.Healthy, holdsToken: false), // an --automation run
            Bloom(2, TargetState.Frozen, holdsToken: true), // the real blocker
            Bloom(3, TargetState.Healthy, holdsToken: false), // another worktree
            Bloom(4, TargetState.Zombie, holdsToken: null), // wrote no session file
        };

        var inTheWay = RestartBlockers.InTheWay(watched);

        Assert.That(
            inTheWay.Select(bloom => bloom.Bloom.Id),
            Is.EqualTo(new[] { 2, 4 }),
            "the token holder and the one we cannot rule out"
        );
    }

    [TestCase(TargetState.Healthy, "running normally")]
    [TestCase(TargetState.Frozen, "frozen")]
    [TestCase(TargetState.Zombie, "running with no window")]
    public void Describe_EachState_NamesWhatItIsDoing(TargetState state, string expected)
    {
        // Calling every blocker "frozen" would be wrong for most of them, and telling somebody their
        // working Bloom is frozen is how they stop believing the rest of what the Doctor says.
        var described = RestartBlockers.Describe(Bloom(55, state, holdsToken: true));

        Assert.That(described, Does.Contain("process 55"));
        Assert.That(described, Does.Contain(expected));
    }

    [Test]
    public void Describe_TokenUnknown_SaysSo()
    {
        var guessed = RestartBlockers.Describe(Bloom(56, TargetState.Frozen, holdsToken: null));
        var known = RestartBlockers.Describe(Bloom(57, TargetState.Frozen, holdsToken: true));

        Assert.That(
            guessed,
            Does.Contain("left no report saying"),
            "ending this one may achieve nothing, so the person deciding should be told"
        );
        Assert.That(known, Does.Not.Contain("left no report saying"));
    }
}
