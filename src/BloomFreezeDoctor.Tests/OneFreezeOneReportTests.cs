using BloomFreezeDoctor;
using BloomFreezeDoctor.Gathering;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// One freeze, however it ends, makes one card. A freeze that the person ends by closing Bloom can be
/// reported under three reasons: "UI frozen" once the Doctor's threshold passes, "UI froze, then
/// recovered" if the person waits it out, and "UI froze, then the process died", which the exit
/// examination reports when the process goes, even though Windows records the close as a hang or an
/// application error. These tests check that all three share one fingerprint, and that the exit
/// examination reports a death that ended a freeze under the freeze's reason (see BL-17430).
/// </summary>
[TestFixture]
public class OneFreezeOneReportTests
{
    private static GatherContext ContextFor(ReportReason reason) =>
        new()
        {
            Target = new BloomTargetFacts
            {
                ProcessId = 1234,
                ExePath = @"C:\Users\someone\AppData\Local\BloomBeta\current\BloomBeta.exe",
                Channel = "Beta",
                StartTime = new DateTime(2026, 12, 10, 11, 25, 3),
                CommandLine = "",
            },
            Verdict = new DetectorVerdict
            {
                State = TargetState.Exited,
                Report = reason,
                Explanation = "whatever was seen",
            },
            ProcessWasAlive = false,
            ArtifactDirectory = Path.GetTempPath(),
        };

    private static readonly ReportSection[] AStuckUiThread =
    {
        new()
        {
            Title = "Managed stacks",
            Body =
                "### The UI thread\n"
                + "    Bloom.Edit.EditingView.SomethingSlow()\n"
                + "    System.Windows.Forms.Control.OnClick()\n",
        },
    };

    /// <summary>Frozen, DiedWhileFrozen and RecoveredFromFreeze give one stuck UI thread one fingerprint.</summary>
    [Test]
    public void For_TheThreeReasonsAFreezeIsReportedUnder_OneFingerprint()
    {
        var frozen = ReportFingerprint.For(ContextFor(ReportReason.Frozen), AStuckUiThread);

        Assert.That(
            ReportFingerprint.For(ContextFor(ReportReason.DiedWhileFrozen), AStuckUiThread),
            Is.EqualTo(frozen),
            "a freeze the person ended is the same problem as one the Doctor reported first"
        );
        Assert.That(
            ReportFingerprint.For(ContextFor(ReportReason.RecoveredFromFreeze), AStuckUiThread),
            Is.EqualTo(frozen),
            "a freeze the person waited out is the same problem too"
        );
    }

    /// <summary>A zombie or an unproven exit keeps a fingerprint of its own, apart from the freeze's.</summary>
    [Test]
    public void For_AFreezeAndAnotherKindOfReport_DifferentFingerprints()
    {
        // The family is only for the freeze reasons; folding everything together would put a zombie or a
        // crash on a freeze's card.
        var frozen = ReportFingerprint.For(ContextFor(ReportReason.Frozen), AStuckUiThread);

        Assert.That(
            ReportFingerprint.For(ContextFor(ReportReason.Zombie), AStuckUiThread),
            Is.Not.EqualTo(frozen)
        );
        Assert.That(
            ReportFingerprint.For(ContextFor(ReportReason.ExitedWithoutProof), AStuckUiThread),
            Is.Not.EqualTo(frozen)
        );
    }

    /// <summary>
    /// Only a death is looked up in the event log for the crash that caused it, and never a death during a
    /// freeze: an exception that finally ended a frozen Bloom would otherwise put that report on a card of
    /// its own instead of the freeze's.
    /// </summary>
    [TestCase(TargetState.Exited, ReportReason.ExitedWithoutProof, true)]
    [TestCase(TargetState.Exited, ReportReason.DiedWhileFrozen, false)]
    [TestCase(TargetState.Frozen, ReportReason.Frozen, false)]
    [TestCase(TargetState.Healthy, ReportReason.RecoveredFromFreeze, false)]
    [TestCase(TargetState.Zombie, ReportReason.Zombie, false)]
    public void MayHaveALateCrashIdentity_OnlyForADeathThatIsNotAFreeze(
        TargetState state,
        ReportReason reason,
        bool expected
    )
    {
        var verdict = new DetectorVerdict
        {
            State = state,
            Report = reason,
            Explanation = "whatever was seen",
        };

        Assert.That(DoctorSupervisor.MayHaveALateCrashIdentity(verdict), Is.EqualTo(expected));
    }

    /// <summary>
    /// The examination reports a death as DiedWhileFrozen exactly when the Bloom was last seen alive
    /// Suspect or Frozen.
    /// </summary>
    [TestCase(TargetState.Suspect, ReportReason.DiedWhileFrozen)]
    [TestCase(TargetState.Frozen, ReportReason.DiedWhileFrozen)]
    [TestCase(TargetState.Healthy, ReportReason.ExitedWithoutProof)]
    [TestCase(TargetState.Zombie, ReportReason.ExitedWithoutProof)]
    public void ReasonForAnExaminedExit_ByTheLastStateSeenAlive(
        TargetState lastStateSeenAlive,
        ReportReason expected
    )
    {
        Assert.That(
            DoctorSupervisor.ReasonForAnExaminedExit(lastStateSeenAlive),
            Is.EqualTo(expected)
        );
    }

    /// <summary>
    /// Bloom having just reported a problem itself silences the examination of an ordinary exit, but not
    /// of a death during a freeze: that is gathered and kept like any freeze report, and only its filing
    /// is held back.
    /// </summary>
    [TestCase(ReportReason.ExitedWithoutProof, true, true)]
    [TestCase(ReportReason.DiedWhileFrozen, true, false)]
    [TestCase(ReportReason.ExitedWithoutProof, false, false)]
    [TestCase(ReportReason.DiedWhileFrozen, false, false)]
    public void ExaminationSaysNothing_OnlyForAnOrdinaryExitBloomJustReported(
        ReportReason reason,
        bool bloomJustReported,
        bool expected
    )
    {
        Assert.That(
            DoctorSupervisor.ExaminationSaysNothing(reason, bloomJustReported),
            Is.EqualTo(expected)
        );
    }
}
