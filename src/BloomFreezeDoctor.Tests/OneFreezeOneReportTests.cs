using BloomFreezeDoctor;
using BloomFreezeDoctor.Gathering;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// One freeze, however it ends, makes one card. A freeze that the person ends by closing Bloom can be
/// reported three ways: "UI frozen" once the Doctor's threshold passes, "UI froze, then the process died"
/// when the process goes, and an exit report when Windows records that it closed a hung program. These
/// tests check that all of them share one fingerprint, and that the exit examination leaves a death that
/// ended a freeze to the freeze report (see BL-17430).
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

    [Test]
    public void Decide_DiedWhileTheFreezeIsReported_TheFreezeReportHasIt()
    {
        Assert.That(
            WhoReportsTheDeath.Decide(
                weEndedIt: false,
                aDumpIsBeingReported: false,
                alreadyClaimed: false,
                aFreezeReportHasIt: true
            ),
            Is.EqualTo(ExitExamination.TheFreezeReportHasIt),
            "the exit examination must not file a second report about the death that ended a freeze"
        );
    }

    [Test]
    public void Decide_FreezeReportAndAStrongerReason_TheStrongerReasonWins()
    {
        // We ended it: the examination's answer stays "we caused it", whatever else is reporting.
        Assert.That(
            WhoReportsTheDeath.Decide(
                weEndedIt: true,
                aDumpIsBeingReported: false,
                alreadyClaimed: false,
                aFreezeReportHasIt: true
            ),
            Is.EqualTo(ExitExamination.WeCausedIt)
        );
        // A dump Bloom held its death open for beats a report that may have none.
        Assert.That(
            WhoReportsTheDeath.Decide(
                weEndedIt: false,
                aDumpIsBeingReported: true,
                alreadyClaimed: false,
                aFreezeReportHasIt: true
            ),
            Is.EqualTo(ExitExamination.TheDumpHasIt)
        );
        Assert.That(
            WhoReportsTheDeath.Decide(
                weEndedIt: false,
                aDumpIsBeingReported: false,
                alreadyClaimed: true,
                aFreezeReportHasIt: true
            ),
            Is.EqualTo(ExitExamination.AlreadyClaimed)
        );
    }

    [TestCase(TargetState.Suspect, ReportReason.DiedWhileFrozen)]
    [TestCase(TargetState.Frozen, ReportReason.DiedWhileFrozen)]
    [TestCase(TargetState.Healthy, ReportReason.ExitedWithoutProof)]
    [TestCase(TargetState.Zombie, ReportReason.ExitedWithoutProof)]
    [TestCase(TargetState.Exited, ReportReason.ExitedWithoutProof)]
    public void ReasonForAnExaminedExit_ByTheLastStateSeen(
        TargetState lastStateSeenAlive,
        ReportReason expected
    )
    {
        // Exited is what the watcher's own tick leaves behind; it reports a death during a freeze itself,
        // so the examination's reason only depends on the state the discovery sweep saw last.
        Assert.That(
            DoctorSupervisor.ReasonForAnExaminedExit(lastStateSeenAlive),
            Is.EqualTo(expected)
        );
    }
}
