using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.WebLibraryIntegration;
using BloomTemp;
using NUnit.Framework;
using SIL.IO;

namespace BloomTests.WebLibraryIntegration
{
    /// <summary>
    /// The tags that an upload puts in the book's metadata. A dry run works them out and saves them
    /// without contacting any server.
    /// </summary>
    [TestFixture]
    public class BookUploadTagTests
    {
        private const string kPlainDragPage =
            "<div class='bloom-page' data-activity='drag-image-to-target'><div data-target-of='a'></div></div>";

        [SetUp]
        public void Setup()
        {
            BookUpload.IsDryRun = true;
        }

        [TearDown]
        public void TearDown()
        {
            BookUpload.IsDryRun = false;
        }

        private static readonly string[] kPagesWithGames2027Features = BookStorage
            .GameMarkAttributes.Select(mark =>
                $"<div class='bloom-page' data-activity='drag-image-to-target'><div {mark}='x'></div></div>"
            )
            .Append(
                "<div class='bloom-page' data-activity='drag-image-to-target' data-game-script='measure.js'></div>"
            )
            .Append(
                "<div class='bloom-page' data-activity='drag-image-to-target' data-game-settings='{}'></div>"
            )
            .Append("<div class='bloom-page' data-activity='multiple-choice'></div>")
            .ToArray();

        [TestCaseSource(nameof(kPagesWithGames2027Features))]
        public async Task Upload_BookHasGames2027Feature_AddsTagOnce(string page)
        {
            Assert.That(
                await GetTagsAfterUpload(page, "topic:Math"),
                Is.EqualTo(new[] { "topic:Math", "tag:games-2027" })
            );
            Assert.That(
                await GetTagsAfterUpload(page, "topic:Math", "tag:games-2027"),
                Is.EqualTo(new[] { "topic:Math", "tag:games-2027" }),
                "a book that had the tag from an earlier upload"
            );
        }

        [Test]
        public async Task Upload_BookHasNoGames2027Feature_HasNoTag()
        {
            Assert.That(
                await GetTagsAfterUpload(kPlainDragPage, "topic:Math"),
                Is.EqualTo(new[] { "topic:Math" })
            );
            Assert.That(
                await GetTagsAfterUpload(kPlainDragPage, "topic:Math", "tag:games-2027"),
                Is.EqualTo(new[] { "topic:Math" }),
                "a book that lost its 2027 games since an earlier upload"
            );
        }

        // Does a dry run of uploading a book with this page and these tags, and returns the tags
        // that the book then has.
        private static async Task<string[]> GetTagsAfterUpload(
            string page,
            params string[] tagsBefore
        )
        {
            using (var folder = new TemporaryFolder("BookUploadTagTests"))
            {
                RobustFile.WriteAllText(
                    Path.Combine(folder.FolderPath, "Game.htm"),
                    $"<html><head></head><body>{page}</body></html>"
                );
                new BookMetaData
                {
                    Id = "some-id",
                    Title = "Game",
                    Tags = tagsBefore,
                }.WriteToFolder(folder.FolderPath);

                await new BookUpload(null, null, null).UploadBook_ForUnitTestAsync(
                    folder.FolderPath
                );

                return BookMetaData.FromFolder(folder.FolderPath).Tags;
            }
        }
    }
}
