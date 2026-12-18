using System.Diagnostics;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using BloomFreezeDoctor.Protocol;
using SIL.IO;

namespace BloomFreezeDoctor.Gathering;

/// <summary>
/// A copy of the picture Bloom was putting into a book when it froze or died.
///
/// A picture that Bloom cannot digest (huge, corrupt, an odd format) can freeze or kill it, and then
/// the picture is the evidence a developer most needs and the one thing nobody can get back from the
/// user later. Bloom records the picture it is working on in its session file (see
/// <see cref="DoctorSession.RecentPicture"/>); this copies it into the report when Bloom was still
/// working on it, or finished with it shortly before the trouble began.
///
/// The copy must never be what fills the user's disk, so it is capped in size and made only when the
/// drive will keep plenty of room afterwards. Whenever a limit keeps the picture out, the report says
/// which one, so a reader knows the picture existed and why it is missing.
/// </summary>
public sealed class RecentPictureCollector : IEvidenceCollector
{
    /// <summary>The largest picture the Doctor copies. Anything bigger is itself suspicious.</summary>
    internal const long MaxCopyBytes = 30L * 1024 * 1024;

    /// <summary>The free space the copy must leave on the drive that holds the report.</summary>
    internal const long MinFreeBytesAfterCopy = 2L * 1024 * 1024 * 1024;

    /// <summary>
    /// How long before the trouble began a finished picture still counts as a suspect. Long enough to
    /// cover the work Bloom does with a picture after saving it (thumbnails, the page refresh), and short
    /// enough that a picture from earlier in the session is not attached to an unrelated freeze.
    /// </summary>
    internal static readonly TimeSpan RecentWindow = TimeSpan.FromMinutes(2);

    /// <summary>How the name of every picture this collector attaches begins.</summary>
    public const string ArtifactPrefix = "picture-";

    /// <inheritdoc />
    public string Title => "The picture Bloom was working on";

    /// <inheritdoc />
    public TimeSpan Budget => TimeSpan.FromSeconds(30);

    /// <summary>
    /// Freezes and deaths only, and only for a Bloom that recorded a picture this run: a report about
    /// a session that never touched a picture has nothing to say here.
    /// </summary>
    public bool AppliesTo(GatherContext context) =>
        context.Session?.RecentPicture != null
        && (
            context.IsAboutTheUiBeingStuck
            || context.Verdict.Report == ReportReason.ExitedWithoutProof
        );

    /// <inheritdoc />
    public Task<ReportSection> CollectAsync(GatherContext context, CancellationToken cancellation)
    {
        var timer = Stopwatch.StartNew();
        var picture = context.Session!.RecentPicture!;
        var reference = ReferenceFor(context);
        var choice = Choose(
            picture,
            reference.When,
            LengthOf,
            FreeBytesOn(context.ArtifactDirectory)
        );

        var artifacts = new List<string>();
        var text = new StringBuilder();
        text.AppendLine(DescribePicture(picture, reference));
        text.AppendLine();
        var outcome = DescribeChoice(choice);
        if (choice.Verdict == PictureVerdict.Attach)
        {
            try
            {
                Directory.CreateDirectory(context.ArtifactDirectory);
                var copy = Path.Combine(context.ArtifactDirectory, "copying-picture");
                // Bloom may still hold the picture open while it works on it.
                WindowsExitEvidenceCollector.CopyWhileInUse(choice.Path!, copy);
                var named = Path.Combine(
                    context.ArtifactDirectory,
                    ArtifactName(copy, Path.GetFileName(choice.Path!))
                );
                RobustFile.Move(copy, named);
                artifacts.Add(named);
                outcome = DescribeChoice(choice with { Path = named });
            }
            catch (Exception e)
            {
                outcome =
                    $"**Copying it failed:** `{choice.Path}` ({Megabytes(choice.Bytes)} MB): "
                    + $"{e.GetType().Name}: {e.Message}";
            }
        }
        text.AppendLine(outcome);

        return Task.FromResult(
            new ReportSection
            {
                Title = Title,
                Body = text.ToString(),
                Duration = timer.Elapsed,
                Artifacts = artifacts,
                Headline = HeadlineFor(choice, picture),
            }
        );
    }

    /// <summary>What the Doctor decided to do about the picture.</summary>
    public enum PictureVerdict
    {
        /// <summary>The picture is attached.</summary>
        Attach,

        /// <summary>Bloom finished with it too long before the trouble to be a suspect.</summary>
        NotRecent,

        /// <summary>
        /// Bloom started on it after the trouble began (or, for a death, after the report began), so
        /// it is a picture placed after Bloom recovered, not one involved in the trouble.
        /// </summary>
        StartedAfter,

        /// <summary>Neither the chosen file nor the book's copy exists.</summary>
        NoFile,

        /// <summary>The file is bigger than <see cref="MaxCopyBytes"/>.</summary>
        TooLarge,

        /// <summary>The copy would leave less than <see cref="MinFreeBytesAfterCopy"/> free.</summary>
        TooLittleSpace,

        /// <summary>The Doctor could not tell how much space is free, so it did not risk the copy.</summary>
        SpaceUnknown,
    }

    /// <summary>
    /// The decision, the file it is about (null when there is none), that file's size, and the free
    /// space that ruled out the copy.
    /// </summary>
    internal readonly record struct PictureChoice(
        PictureVerdict Verdict,
        string? Path = null,
        long Bytes = 0,
        long FreeBytes = 0
    );

    /// <summary>The moment the picture is judged against, and how the report names it.</summary>
    internal readonly record struct Reference(DateTimeOffset When, string Label);

    /// <summary>
    /// When Bloom first looked frozen, for a report about a freeze that the watcher saw begin, and
    /// otherwise when the gather began, since a death is gathered moments after it happens.
    /// </summary>
    internal static Reference ReferenceFor(GatherContext context) =>
        context.IsAboutTheUiBeingStuck && context.TroubleBeganUtc is { } began
            ? new Reference(began, "Bloom first looked frozen")
            : new Reference(context.GatherStartedUtc, "the Doctor began this report");

    /// <summary>
    /// Decides whether to copy the picture, and which file: the one the user chose when it still
    /// exists, otherwise the copy Bloom saved in the book.
    /// </summary>
    /// <param name="lengthOf">The size of a file, or null when it does not exist.</param>
    /// <param name="freeBytes">Free space on the report's drive, or null when it cannot be read.</param>
    internal static PictureChoice Choose(
        DoctorSessionPicture picture,
        DateTimeOffset reference,
        Func<string, long?> lengthOf,
        long? freeBytes
    )
    {
        if (picture.FinishedAtUtc is { } finished && finished < reference - RecentWindow)
            return new PictureChoice(PictureVerdict.NotRecent);
        // The session is read a little after the report is requested, by which time a Bloom that
        // recovered may have started on another picture.
        if (picture.StartedAtUtc > reference)
            return new PictureChoice(PictureVerdict.StartedAfter);

        string? path = null;
        long bytes = 0;
        foreach (var candidate in new[] { picture.SourcePath, picture.BookCopyPath })
        {
            if (string.IsNullOrEmpty(candidate) || lengthOf(candidate) is not { } length)
                continue;
            path = candidate;
            bytes = length;
            break;
        }
        if (path == null)
            return new PictureChoice(PictureVerdict.NoFile);
        if (bytes > MaxCopyBytes)
            return new PictureChoice(PictureVerdict.TooLarge, path, bytes);
        if (freeBytes == null)
            return new PictureChoice(PictureVerdict.SpaceUnknown, path, bytes);
        if (freeBytes.Value - bytes < MinFreeBytesAfterCopy)
            return new PictureChoice(PictureVerdict.TooLittleSpace, path, bytes, freeBytes.Value);
        return new PictureChoice(PictureVerdict.Attach, path, bytes);
    }

    /// <summary>Which picture it was and when Bloom worked on it, relative to the trouble.</summary>
    internal static string DescribePicture(DoctorSessionPicture picture, Reference reference)
    {
        var source = string.IsNullOrEmpty(picture.SourcePath)
            ? "a picture with no source file (pasted, perhaps)"
            : $"`{picture.SourcePath}`";
        var text = new StringBuilder();
        text.AppendLine($"- **Picture:** {source}");
        if (!string.IsNullOrEmpty(picture.BookCopyPath))
            text.AppendLine($"- **Saved in the book as:** `{picture.BookCopyPath}`");
        text.AppendLine(
            $"- **Started:** {picture.StartedAtUtc:HH:mm:ss}Z, {Relative(picture.StartedAtUtc, reference)}"
        );
        text.Append(
            picture.FinishedAtUtc is { } finished
                ? $"- **Finished:** {finished:HH:mm:ss}Z, {Relative(finished, reference)}"
                : "- **Finished:** never; Bloom was still working on it"
        );
        return text.ToString();
    }

    /// <summary>What happened to the copy, in a sentence a reader of the card understands.</summary>
    internal static string DescribeChoice(PictureChoice choice) =>
        choice.Verdict switch
        {
            PictureVerdict.Attach =>
                $"Attached: `{Path.GetFileName(choice.Path)}` ({Megabytes(choice.Bytes)} MB).",
            PictureVerdict.NotRecent =>
                $"Not attached: Bloom finished with it more than {RecentWindow.TotalMinutes:0} minutes before the trouble, so it is probably not involved.",
            PictureVerdict.StartedAfter =>
                "Not attached: Bloom started on it after the trouble began, so it is a later picture, not one involved in the trouble.",
            PictureVerdict.NoFile =>
                "Not attached: the picture's file no longer exists, and Bloom had saved no copy in the book.",
            PictureVerdict.TooLarge =>
                $"**Not attached because it is too large:** `{choice.Path}` is {Megabytes(choice.Bytes)} MB, and the Doctor copies at most {Megabytes(MaxCopyBytes)} MB. A picture this large is itself a likely cause.",
            PictureVerdict.TooLittleSpace =>
                $"**Not attached to save disk space:** `{choice.Path}` is {Megabytes(choice.Bytes)} MB, and copying it would leave less than {MinFreeBytesAfterCopy / (1024 * 1024 * 1024)} GB free on the drive that holds the report ({Megabytes(choice.FreeBytes)} MB free).",
            PictureVerdict.SpaceUnknown =>
                $"**Not attached:** the Doctor could not tell how much space is free on the drive that holds the report, so it did not risk copying `{choice.Path}` ({Megabytes(choice.Bytes)} MB).",
            _ => throw new ArgumentOutOfRangeException(nameof(choice)),
        };

    /// <summary>
    /// A line for the top of the report when the picture is a strong suspect: Bloom was still working
    /// on it, or it was too large to copy, which a picture of that size makes very suspicious.
    /// </summary>
    internal static string? HeadlineFor(PictureChoice choice, DoctorSessionPicture picture)
    {
        if (choice.Verdict == PictureVerdict.TooLarge)
            return $"Bloom was working on a very large picture ({Megabytes(choice.Bytes)} MB, {Path.GetFileName(choice.Path)}), too large for the Doctor to attach";
        if (choice.Verdict == PictureVerdict.StartedAfter)
            return null;
        if (picture.FinishedAtUtc == null)
            return "Bloom was still processing a picture: see \"The picture Bloom was working on\"";
        return null;
    }

    /// <summary>
    /// The name to attach a picture under: <see cref="ArtifactPrefix"/>, a short hash of the picture's
    /// bytes, and the original file's extension, so the tracker still shows it as a picture. Two copies of
    /// the same picture therefore share a name whatever their files were called (the image chooser gives
    /// each download a fresh name), which is how a recurrence knows not to attach a picture that its card,
    /// or the report it joins, already has (see RecurrenceArtifacts.WorthAttaching). The report names the
    /// original file.
    /// </summary>
    internal static string ArtifactName(string copyPath, string originalName)
    {
        using var stream = RobustFile.OpenRead(copyPath);
        var hash = Convert.ToHexString(SHA256.HashData(stream))[..12].ToLowerInvariant();
        return $"{ArtifactPrefix}{hash}{Path.GetExtension(originalName)}";
    }

    private static string Relative(DateTimeOffset when, Reference reference)
    {
        var seconds = (reference.When - when).TotalSeconds;
        return seconds >= 0
            ? $"{seconds.ToString("0", CultureInfo.InvariantCulture)} s before {reference.Label}"
            : $"{(-seconds).ToString("0", CultureInfo.InvariantCulture)} s after {reference.Label}";
    }

    private static string Megabytes(long bytes) =>
        (bytes / (1024.0 * 1024)).ToString("0.0", CultureInfo.InvariantCulture);

    private static long? LengthOf(string path) =>
        RobustFile.Exists(path) ? new FileInfo(path).Length : null;

    private static long? FreeBytesOn(string directory)
    {
        try
        {
            return new DriveInfo(Path.GetPathRoot(Path.GetFullPath(directory))!).AvailableFreeSpace;
        }
        catch (Exception)
        {
            return null;
        }
    }
}
