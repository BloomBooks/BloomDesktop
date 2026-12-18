using System.Security.Cryptography;
using BloomFreezeDoctor;
using BloomFreezeDoctor.Gathering;
using BloomFreezeDoctor.Protocol;
using NUnit.Framework;
using static BloomFreezeDoctor.Gathering.RecentPictureCollector;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// The Doctor attaches the picture Bloom was working on to a report about a freeze or a death, within
/// limits that keep the copy from filling the user's disk, and says why whenever it does not.
/// </summary>
[TestFixture]
public class RecentPictureCollectorTests
{
    private static readonly DateTimeOffset Trouble = new(2026, 12, 10, 9, 0, 0, TimeSpan.Zero);
    private const string Source = @"C:\Pictures\huge.jpg";
    private const string BookCopy = @"C:\Books\My Book\huge.jpg";
    private const long Plenty = 100L * 1024 * 1024 * 1024;

    private string _root = null!;

    /// <summary>Gives each test a folder of its own for pictures and reports.</summary>
    [SetUp]
    public void SetUp() =>
        _root = Path.Combine(
            Path.GetTempPath(),
            "RecentPictureCollectorTests-" + Guid.NewGuid().ToString("N")
        );

    /// <summary>Removes the test's folder.</summary>
    [TearDown]
    public void TearDown()
    {
        if (Directory.Exists(_root))
            Directory.Delete(_root, recursive: true);
    }

    /// <summary>Writes a picture file for a test to copy, and returns its path.</summary>
    private string WritePicture(byte[] bytes)
    {
        var path = Path.Combine(_root, "chosen", "photo.png");
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, bytes);
        return path;
    }

    /// <summary>A recorded picture, finished the given seconds before the trouble, or still in progress when null.</summary>
    private static DoctorSessionPicture Picture(double? finishedSecondsBeforeTrouble) =>
        new()
        {
            SourcePath = Source,
            BookCopyPath = BookCopy,
            StartedAtUtc = Trouble - TimeSpan.FromMinutes(10),
            FinishedAtUtc = finishedSecondsBeforeTrouble is { } s
                ? Trouble - TimeSpan.FromSeconds(s)
                : null,
        };

    /// <summary>File sizes for the picture's two paths; null means that file does not exist.</summary>
    private static Func<string, long?> Files(long? source, long? bookCopy) =>
        path =>
        {
            if (path == Source)
                return source;
            if (path == BookCopy)
                return bookCopy;
            return null;
        };

    /// <summary>A gather context for a report of the given kind, with the picture recorded in its session.</summary>
    private GatherContext Context(
        ReportReason reason,
        DoctorSessionPicture? picture,
        DateTimeOffset? troubleBegan = null
    ) =>
        new()
        {
            Target = new BloomTargetFacts
            {
                ProcessId = 4242,
                ExePath = @"C:\Users\jt\AppData\Local\Bloom\current\Bloom.exe",
                Channel = "Release",
                CommandLine = "\"Bloom.exe\"",
                StartTime = new DateTime(2026, 12, 10, 8, 0, 0, DateTimeKind.Local),
            },
            Verdict = new DetectorVerdict
            {
                State = reason == ReportReason.Frozen ? TargetState.Frozen : TargetState.Exited,
                Report = reason,
                Explanation = "test",
            },
            ProcessWasAlive = reason == ReportReason.Frozen,
            ArtifactDirectory = Path.Combine(_root, "gather"),
            Session = picture == null ? null : new DoctorSession { RecentPicture = picture },
            TroubleBeganUtc = troubleBegan,
        };

    /// <summary>
    /// A picture Bloom was still working on, or finished with less than two minutes before the trouble,
    /// is attached; one it finished with earlier is not.
    /// </summary>
    [TestCase(null, PictureVerdict.Attach)]
    [TestCase(0.0, PictureVerdict.Attach)]
    [TestCase(119.0, PictureVerdict.Attach)]
    [TestCase(121.0, PictureVerdict.NotRecent)]
    public void Choose_ByWhenBloomFinishedWithThePicture(
        double? finishedSecondsBefore,
        PictureVerdict expected
    )
    {
        var choice = Choose(Picture(finishedSecondsBefore), Trouble, Files(1000, 900), Plenty);

        Assert.That(choice.Verdict, Is.EqualTo(expected));
    }

    /// <summary>
    /// The file the user chose is attached when it still exists, otherwise the book's copy; with
    /// neither left, there is nothing to attach.
    /// </summary>
    [TestCase(1000L, 900L, PictureVerdict.Attach, Source, 1000L)]
    [TestCase(null, 900L, PictureVerdict.Attach, BookCopy, 900L)]
    [TestCase(null, null, PictureVerdict.NoFile, null, 0L)]
    public void Choose_PrefersTheChosenFileOverTheBooksCopy(
        long? source,
        long? bookCopy,
        PictureVerdict expected,
        string? expectedPath,
        long expectedBytes
    )
    {
        var choice = Choose(Picture(null), Trouble, Files(source, bookCopy), Plenty);

        Assert.That(choice.Verdict, Is.EqualTo(expected));
        Assert.That(choice.Path, Is.EqualTo(expectedPath));
        Assert.That(choice.Bytes, Is.EqualTo(expectedBytes));
    }

    /// <summary>A picture of exactly 30 MB is copied; a bigger one is not.</summary>
    [TestCase(MaxCopyBytes, PictureVerdict.Attach)]
    [TestCase(MaxCopyBytes + 1, PictureVerdict.TooLarge)]
    public void Choose_BySize(long bytes, PictureVerdict expected)
    {
        var choice = Choose(Picture(null), Trouble, Files(bytes, null), Plenty);

        Assert.That(choice.Verdict, Is.EqualTo(expected));
    }

    /// <summary>A picture over 30 MB is not copied, and the report's headline calls it out.</summary>
    [Test]
    public void Choose_PictureOver30MB_IsNotCopiedAndMakesAHeadline()
    {
        var bytes = MaxCopyBytes + 1;
        var choice = Choose(Picture(null), Trouble, Files(bytes, null), Plenty);

        Assert.That(choice.Verdict, Is.EqualTo(PictureVerdict.TooLarge));
        Assert.That(choice.Path, Is.EqualTo(Source));
        Assert.That(
            HeadlineFor(choice, Picture(null)),
            Does.Contain("very large picture (30.0 MB, huge.jpg)")
        );
        Assert.That(DescribeChoice(choice), Does.Contain("Not attached because it is too large"));
    }

    /// <summary>
    /// The copy is made only when at least 2 GB will be free afterwards, and not at all when the free
    /// space cannot be read.
    /// </summary>
    [TestCase(MinFreeBytesAfterCopy + 1000, PictureVerdict.Attach)]
    [TestCase(MinFreeBytesAfterCopy + 999, PictureVerdict.TooLittleSpace)]
    [TestCase(null, PictureVerdict.SpaceUnknown)]
    public void Choose_ByFreeSpaceAfterTheCopy(long? freeBytes, PictureVerdict expected)
    {
        var choice = Choose(Picture(null), Trouble, Files(1000, null), freeBytes);

        Assert.That(choice.Verdict, Is.EqualTo(expected));
    }

    /// <summary>
    /// A report about a freeze that the watcher saw begin judges the picture against when the freeze
    /// began, and says so; any other report judges it against when the gather began.
    /// </summary>
    [TestCase(ReportReason.Frozen, true, true)]
    [TestCase(ReportReason.DiedWhileFrozen, true, true)]
    [TestCase(ReportReason.Frozen, false, false)]
    [TestCase(ReportReason.ExitedWithoutProof, true, false)]
    public void ReferenceFor_IsWhenTheFreezeBeganForAFreeze(
        ReportReason reason,
        bool watcherSawTrouble,
        bool expectTroubleTime
    )
    {
        var now = Trouble + TimeSpan.FromMinutes(5);
        var context = Context(reason, Picture(null), watcherSawTrouble ? Trouble : null) with
        {
            GatherStartedUtc = now,
        };

        var reference = ReferenceFor(context);

        if (expectTroubleTime)
            Assert.That(reference, Is.EqualTo(new Reference(Trouble, "Bloom first looked frozen")));
        else
            Assert.That(reference, Is.EqualTo(new Reference(now, "the Doctor began this report")));
    }

    /// <summary>
    /// A death is judged against when its gather began, not when this collector gets to run: the
    /// collectors before it (a dump, above all) can take minutes, and the picture that killed Bloom
    /// must not age out of its own report while they work.
    /// </summary>
    [Test]
    public async Task CollectAsync_Death_JudgesThePictureAgainstWhenTheGatherBegan()
    {
        var source = WritePicture(new byte[] { 1, 2, 3 });
        var gatherStarted = DateTimeOffset.UtcNow - TimeSpan.FromMinutes(10);
        var picture = new DoctorSessionPicture
        {
            SourcePath = source,
            StartedAtUtc = gatherStarted - TimeSpan.FromSeconds(2),
            FinishedAtUtc = gatherStarted - TimeSpan.FromSeconds(1),
        };
        var context = Context(ReportReason.ExitedWithoutProof, picture) with
        {
            GatherStartedUtc = gatherStarted,
        };

        var section = await new RecentPictureCollector().CollectAsync(
            context,
            CancellationToken.None
        );

        Assert.That(section.Artifacts, Has.Count.EqualTo(1));
        Assert.That(section.Body, Does.Contain("1 s before the Doctor began this report"));
    }

    /// <summary>
    /// The collector looks at freezes and deaths, and only when Bloom recorded a picture this run.
    /// </summary>
    [TestCase(ReportReason.Frozen, true, true)]
    [TestCase(ReportReason.RecoveredFromFreeze, true, true)]
    [TestCase(ReportReason.DiedWhileFrozen, true, true)]
    [TestCase(ReportReason.ExitedWithoutProof, true, true)]
    [TestCase(ReportReason.Zombie, true, false)]
    [TestCase(ReportReason.RequestedByPerson, true, false)]
    [TestCase(ReportReason.Frozen, false, false)]
    public void AppliesTo_FreezesAndDeathsWithARecordedPicture(
        ReportReason reason,
        bool hasPicture,
        bool expected
    )
    {
        var context = Context(reason, hasPicture ? Picture(null) : null);

        Assert.That(new RecentPictureCollector().AppliesTo(context), Is.EqualTo(expected));
    }

    /// <summary>
    /// Gathering a freeze while Bloom is still working on a picture copies the picture into the report,
    /// byte for byte, and the headline says Bloom was still processing it.
    /// </summary>
    [Test]
    public async Task CollectAsync_PictureStillBeingProcessed_IsAttached()
    {
        var bytes = new byte[] { 1, 2, 3, 4, 5, 6, 7 };
        var source = WritePicture(bytes);
        var picture = new DoctorSessionPicture
        {
            SourcePath = source,
            StartedAtUtc = DateTimeOffset.UtcNow,
        };

        var section = await new RecentPictureCollector().CollectAsync(
            Context(ReportReason.Frozen, picture, DateTimeOffset.UtcNow),
            CancellationToken.None
        );

        var expectedName =
            "picture-"
            + Convert.ToHexString(SHA256.HashData(bytes))[..12].ToLowerInvariant()
            + ".png";
        Assert.That(section.Artifacts, Has.Count.EqualTo(1));
        Assert.That(Path.GetFileName(section.Artifacts[0]), Is.EqualTo(expectedName));
        Assert.That(File.ReadAllBytes(section.Artifacts[0]), Is.EqualTo(bytes));
        Assert.That(section.Body, Does.Contain($"Attached: `{expectedName}` (0.0 MB)"));
        Assert.That(section.Body, Does.Contain("never; Bloom was still working on it"));
        Assert.That(section.Headline, Does.Contain("still processing a picture"));
    }

    /// <summary>
    /// Two copies of the same picture get the same name, even from files with different names (the image
    /// chooser names each download afresh), so a recurrence can tell that a card already has it; a
    /// different picture of the same name gets a different one.
    /// </summary>
    [Test]
    public void ArtifactName_DependsOnThePicturesBytes()
    {
        Directory.CreateDirectory(_root);
        var first = Path.Combine(_root, "first");
        var same = Path.Combine(_root, "same");
        var different = Path.Combine(_root, "different");
        File.WriteAllBytes(first, new byte[] { 1, 2, 3 });
        File.WriteAllBytes(same, new byte[] { 1, 2, 3 });
        File.WriteAllBytes(different, new byte[] { 1, 2, 4 });

        var name = ArtifactName(first, "bird.png");

        Assert.That(name, Does.StartWith(ArtifactPrefix).And.EndWith(".png"));
        Assert.That(ArtifactName(same, "bird.png"), Is.EqualTo(name));
        Assert.That(
            ArtifactName(same, "3f2a9c1e-download.png"),
            Is.EqualTo(name),
            "the same picture from a file with another name"
        );
        Assert.That(ArtifactName(different, "bird.png"), Is.Not.EqualTo(name));
    }

    /// <summary>A picture Bloom finished with long before the freeze is described, but not attached.</summary>
    [Test]
    public async Task CollectAsync_OldPicture_IsNotAttachedAndSaysWhy()
    {
        var source = WritePicture(new byte[] { 1, 2, 3 });
        var began = DateTimeOffset.UtcNow;
        var picture = new DoctorSessionPicture
        {
            SourcePath = source,
            StartedAtUtc = began - TimeSpan.FromMinutes(11),
            FinishedAtUtc = began - TimeSpan.FromMinutes(10),
        };

        var section = await new RecentPictureCollector().CollectAsync(
            Context(ReportReason.Frozen, picture, began),
            CancellationToken.None
        );

        Assert.That(section.Artifacts, Is.Empty);
        Assert.That(
            section.Body,
            Does.Contain(
                "Not attached: Bloom finished with it more than 2 minutes before the trouble"
            )
        );
        Assert.That(section.Body, Does.Contain("600 s before Bloom first looked frozen"));
        Assert.That(section.Headline, Is.Null);
    }

    /// <summary>
    /// A picture that a recovered Bloom started on after the freeze began, and is still working on
    /// when the Doctor reads the session, is not the freeze's picture: it is described, but not
    /// attached, and makes no headline.
    /// </summary>
    [Test]
    public async Task CollectAsync_PictureStartedAfterTheFreezeBegan_IsNotAttached()
    {
        var source = WritePicture(new byte[] { 1, 2, 3 });
        var began = DateTimeOffset.UtcNow - TimeSpan.FromMinutes(1);
        var picture = new DoctorSessionPicture
        {
            SourcePath = source,
            StartedAtUtc = began + TimeSpan.FromSeconds(30),
        };
        Assert.That(picture.FinishedAtUtc, Is.Null, "a picture still in progress");

        var section = await new RecentPictureCollector().CollectAsync(
            Context(ReportReason.Frozen, picture, began),
            CancellationToken.None
        );

        Assert.That(section.Artifacts, Is.Empty);
        Assert.That(
            section.Body,
            Does.Contain("Not attached: Bloom started on it after the trouble began")
        );
        Assert.That(section.Headline, Is.Null);
    }
}
