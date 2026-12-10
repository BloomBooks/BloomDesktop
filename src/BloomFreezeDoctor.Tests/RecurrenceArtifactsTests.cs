using BloomFreezeDoctor.Outbox;
using NUnit.Framework;

namespace BloomFreezeDoctor.Tests;

/// <summary>
/// What a repeat occurrence adds to a card that already exists.
///
/// The rule is a compromise between two failures: a card carrying a 16 MB dump for every crash on a
/// machine in a bad state, and a card carrying none at all because each occurrence assumed the first had
/// supplied it.
/// </summary>
[TestFixture]
public class RecurrenceArtifactsTests
{
    private static readonly string[] ADumpAndALog =
    {
        @"C:\outbox\20260831-191534-abc\bloom-103828.dmp",
        @"C:\outbox\20260831-191534-abc\bloom-log.txt",
    };

    /// <summary>The attachment names of a card that has none.</summary>
    private static readonly string[] NoAttachments = Array.Empty<string>();

    /// <summary>The description and comments of a card that has none.</summary>
    private static readonly string[] NoText = Array.Empty<string>();

    /// <summary>
    /// A picture too large to attach went to the support bucket and is linked, under its name, from
    /// the card's text; a recurrence does not add it again.
    /// </summary>
    [Test]
    public void WorthAttaching_PictureLinkedFromTheCard_ReturnsNothing()
    {
        var worth = RecurrenceArtifacts.WorthAttaching(
            new[] { APicture },
            cardAlreadyHasADump: false,
            NoAttachments,
            new[] { "- [picture-0123456789ab-bird.png](https://bucket/abc) (12.0 MB)" }
        );

        Assert.That(worth, Is.Empty);
    }

    /// <summary>
    /// The card's text also names a picture where the card does not have it: in a note that the
    /// tracker refused the upload, and in a recurrence comment whose attachment then failed. A later
    /// recurrence still supplies that picture.
    /// </summary>
    [TestCase("- `picture-0123456789ab-bird.png` (2.0 MB) — the tracker refused the upload.")]
    [TestCase(
        "**The picture Bloom was working on is added to this card**: `picture-0123456789ab-bird.png`."
    )]
    public void WorthAttaching_PictureOnlyNamedOnTheCard_ReturnsIt(string cardText)
    {
        Assert.That(
            cardText,
            Does.Contain("picture-0123456789ab-bird.png"),
            "sanity check: the card's text names the picture"
        );

        var worth = RecurrenceArtifacts.WorthAttaching(
            new[] { APicture },
            cardAlreadyHasADump: false,
            NoAttachments,
            new[] { cardText }
        );

        Assert.That(worth, Is.EqualTo(new[] { APicture }));
    }

    /// <summary>
    /// A picture too large to attach is uploaded rather than dropped, while a dump too large to attach
    /// is left in the user's folder as before; what fits is attached.
    /// </summary>
    [Test]
    public void WhatToAdd_TooLargeToAttach_UploadsThePictureButNotTheDump()
    {
        const string bigDump = @"C:\outbox\b\bloom-2.dmp";
        const string smallDump = @"C:\outbox\b\bloom-3.dmp";

        var (attach, upload) = RecurrenceArtifacts.WhatToAdd(
            new[] { smallDump },
            new[] { APicture, bigDump },
            cardAlreadyHasADump: false,
            NoAttachments,
            NoText
        );

        Assert.That(attach, Is.EqualTo(new[] { smallDump }));
        Assert.That(upload, Is.EqualTo(new[] { APicture }));
    }

    /// <summary>A picture the Doctor attached, named after a hash of its bytes.</summary>
    private const string APicture = @"C:\outbox\20260831-191534-abc\picture-0123456789ab-bird.png";

    /// <summary>
    /// A recurrence adds the picture Bloom was working on when the card does not have it, whatever the
    /// card has in the way of a dump.
    /// </summary>
    [TestCase(false)]
    [TestCase(true)]
    public void WorthAttaching_PictureTheCardLacks_ReturnsIt(bool cardHasADump)
    {
        var worth = RecurrenceArtifacts.WorthAttaching(
            new[] { APicture, @"C:\outbox\20260831-191534-abc\bloom-log.txt" },
            cardHasADump,
            new[] { "picture-ba9876543210-bird.png", "bloom-1.dmp" },
            new[] { "A comment linking [picture-ba9876543210-bird.png](https://example.com)" }
        );

        Assert.That(worth, Is.EqualTo(new[] { APicture }));
    }

    /// <summary>
    /// A picture whose name, and so whose bytes, the card already has is not attached again.
    /// </summary>
    [Test]
    public void WorthAttaching_PictureTheCardHas_ReturnsNothing()
    {
        var worth = RecurrenceArtifacts.WorthAttaching(
            new[] { APicture },
            cardAlreadyHasADump: false,
            new[] { "picture-0123456789ab-bird.png" },
            NoText
        );

        Assert.That(worth, Is.Empty);
    }

    [Test]
    public void WorthAttaching_CardHasNoDump_ReturnsDump()
    {
        var worth = RecurrenceArtifacts.WorthAttaching(
            ADumpAndALog,
            cardAlreadyHasADump: false,
            NoAttachments,
            NoText
        );

        Assert.That(worth, Has.Count.EqualTo(1), "the dump is the one thing worth adding");
        Assert.That(worth[0], Does.EndWith("bloom-103828.dmp"));
    }

    [Test]
    public void WorthAttaching_CardAlreadyHasDump_ReturnsNothing()
    {
        // The case for attaching nothing: a second dump for the same fingerprint is a near-duplicate at
        // some 16 MB, and a machine crashing repeatedly would bury the card.
        var worth = RecurrenceArtifacts.WorthAttaching(
            ADumpAndALog,
            cardAlreadyHasADump: true,
            NoAttachments,
            NoText
        );

        Assert.That(
            worth,
            Is.Empty,
            "one dump per problem is what a developer needs; the rest is weight"
        );
    }

    [Test]
    public void WorthAttaching_LogOnly_ReturnsNothing()
    {
        // Logs are not attachments in the first place - the report body inlines the tail of Bloom's log in
        // a collapsed section - so an "it is missing" test would be true for every card and would attach a
        // log to all of them.
        var worth = RecurrenceArtifacts.WorthAttaching(
            new[] { @"C:\outbox\20260831-191534-abc\bloom-log.txt" },
            cardAlreadyHasADump: false,
            NoAttachments,
            NoText
        );

        Assert.That(worth, Is.Empty);
    }

    [Test]
    public void ShowsADump_AttachedDump_True()
    {
        Assert.That(
            RecurrenceArtifacts.ShowsADump(
                new[] { "bloom-99999.dmp", "bloom-log.txt" },
                Array.Empty<string>()
            ),
            Is.True
        );
    }

    [Test]
    public void ShowsADump_HandAttachedDumpAnyCase_True()
    {
        // Somebody has already put a dump on the card themselves. The Doctor's naming convention says
        // nothing about theirs, so the test is the extension - and case must not defeat it.
        Assert.That(
            RecurrenceArtifacts.ShowsADump(new[] { "from-the-user.DMP" }, Array.Empty<string>()),
            Is.True
        );
    }

    [Test]
    public void ShowsADump_DumpLinkedFromBucketComment_True()
    {
        // The reason the question is "does the card show a dump" rather than "does it have an
        // ATTACHMENT". A dump just over the attachment ceiling is uploaded to the bucket and linked from a
        // comment: the card plainly has the dump, and has no attachment at all. Asking only about
        // attachments would make the next occurrence upload a second copy and tell the reader the card had
        // none - a confident false statement, which is worse than silence.
        var comment =
            "**Files too large for a tracker attachment**, uploaded to Bloom's support bucket:\r\n\r\n"
            + "- [bloom-7928.dmp](https://s3.amazonaws.com/bloom-problem-books/freeze-doctor/"
            + "7502be8f254f4a1e96cf51851beaf47a/bloom-7928.dmp) (8.0 MB)\r\n";

        Assert.That(
            RecurrenceArtifacts.ShowsADump(Array.Empty<string>(), new[] { comment }),
            Is.True
        );
    }

    [Test]
    public void ShowsADump_CommentAboutUnsentDump_False()
    {
        // The trap in reading the card's text: the Doctor's own comments TALK about dumps. A comment saying
        // a dump could not be attached and names the folder it is still in must not be read as the card
        // carrying one, or the first failure would suppress every later attempt to supply it.
        var comment =
            "- `bloom-7928.dmp` (8.0 MB) - the tracker refused the upload. Still on the user's machine "
            + @"at `C:\Users\jt\AppData\Local\SIL\BloomFreezeDoctor\outbox\20260831-204053-abc`.";

        Assert.That(
            RecurrenceArtifacts.ShowsADump(Array.Empty<string>(), new[] { comment }),
            Is.False,
            "naming a dump is not the same as carrying one"
        );
    }

    [Test]
    public void ShowsADump_BookInSameBucket_False()
    {
        // The other half of that: the support bucket is shared with Bloom's problem-book uploads, so the
        // bucket name alone proves nothing.
        var comment =
            "The book is at https://s3.amazonaws.com/bloom-problem-books/somebody/book.bloomSource";

        Assert.That(
            RecurrenceArtifacts.ShowsADump(Array.Empty<string>(), new[] { comment }),
            Is.False
        );
    }

    [Test]
    public void ShowsADump_NothingOnCard_False()
    {
        Assert.That(
            RecurrenceArtifacts.ShowsADump(Array.Empty<string>(), Array.Empty<string>()),
            Is.False
        );
    }
}
