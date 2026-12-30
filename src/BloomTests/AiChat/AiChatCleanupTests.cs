using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Bloom.AiChat;
using NUnit.Framework;
using SIL.IO;
using SIL.TestUtilities;

namespace BloomTests.AiChat
{
    [TestFixture]
    public class AiChatCleanupTests
    {
        private static readonly DateTime kNow = new DateTime(
            2026,
            12,
            30,
            0,
            0,
            0,
            DateTimeKind.Utc
        );
        private TemporaryFolder _folder;
        private string _chats;
        private string _pages;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AiChatCleanupTests");
            _chats = Path.Combine(_folder.Path, "chats");
            _pages = Path.Combine(_folder.Path, "pages");
        }

        [TearDown]
        public void TearDown() => _folder.Dispose();

        /// <summary>Make a chat of 30 bytes: 10 in chat.json, 10 of scratch and 10 of a page's picture.</summary>
        private void MakeChat(string id, double daysAgo)
        {
            foreach (
                var file in new[]
                {
                    Path.Combine(_chats, id, "work", "copy", "book.png"),
                    Path.Combine(_pages, id, "page.jpeg"),
                    Path.Combine(_chats, id, "chat.json"),
                }
            )
            {
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                RobustFile.WriteAllBytes(file, new byte[10]);
                File.SetLastWriteTimeUtc(file, kNow.AddDays(-daysAgo));
            }
            Directory.SetLastWriteTimeUtc(Path.Combine(_pages, id), kNow.AddDays(-daysAgo));
        }

        private void Clean(long maxBytes, string openChat = null) =>
            AiChatCleanup.DeleteOld(_chats, _pages, id => id == openChat, kNow, maxBytes);

        private static string[] Names(string folder) =>
            Directory.GetDirectories(folder).Select(Path.GetFileName).OrderBy(n => n).ToArray();

        private bool HasScratch(string id) => Directory.Exists(Path.Combine(_chats, id, "work"));

        [Test]
        public void DeleteOld_ThereIsRoom_DeletesOnlyScratchOfOldChats()
        {
            MakeChat("old", 15);
            // As of a person who had to wait for the next week's tokens.
            MakeChat("waiting", 13);

            Clean(1000);

            Assert.That(HasScratch("old"), Is.False);
            Assert.That(HasScratch("waiting"), Is.True);
            Assert.That(Names(_chats), Is.EqualTo(new[] { "old", "waiting" }));
            Assert.That(Names(_pages), Is.EqualTo(new[] { "old", "waiting" }));
        }

        [Test]
        public void DeleteOld_TooMuch_DeletesTheOldestWithTheirPages_UntilTheRestFits()
        {
            MakeChat("a-newer", 20);
            MakeChat("b-oldest", 40);
            MakeChat("c-older", 30);

            // Without their scratch, each has 20.
            Clean(40);

            Assert.That(Names(_chats), Is.EqualTo(new[] { "a-newer", "c-older" }));
            Assert.That(Names(_pages), Is.EqualTo(new[] { "a-newer", "c-older" }));
        }

        [Test]
        public void DeleteOld_TooMuch_KeepsAllOfRecentChatsAndOfTheOpenOne()
        {
            MakeChat("recent", 13);
            MakeChat("open", 40);
            MakeChat("old", 15);

            Clean(0, "open");

            Assert.That(Names(_chats), Is.EqualTo(new[] { "open", "recent" }));
            Assert.That(HasScratch("open") && HasScratch("recent"), Is.True);
        }

        [Test]
        public void DeleteOld_PersonOpensOldChatMeanwhile_KeepsIt()
        {
            MakeChat("a-old", 40);
            MakeChat("b-opened-in-another-bloom", 30);
            MakeChat("c-opened", 20);
            var opened = false;

            AiChatCleanup.DeleteOld(
                _chats,
                _pages,
                id =>
                {
                    // The first comes to be deleted, after its scratch and that of the others.
                    if (id == "a-old" && !HasScratch("c-opened"))
                    {
                        File.SetLastWriteTimeUtc(
                            Path.Combine(_chats, "b-opened-in-another-bloom", "chat.json"),
                            kNow
                        );
                        opened = true;
                    }
                    return opened && id == "c-opened";
                },
                kNow,
                0
            );

            var kept = new[] { "b-opened-in-another-bloom", "c-opened" };
            Assert.That(Names(_chats), Is.EqualTo(kept));
            Assert.That(Names(_pages), Is.EqualTo(kept));
        }

        /// <summary>An AI can make a link to a book, or to the folder of its own chat, in place of a copy.</summary>
        [Test]
        public void DeleteOld_LinkInChat_DeletesNothingBehindIt(
            [Values("none", "read-only", "open", "read-only link")] string trouble,
            [Values("work", "")] string folderOfLink
        )
        {
            MakeChat("old", 15);
            MakeChat("older", 16);
            var page = Path.Combine(_folder.Path, "My Books", "Cat", "page.htm");
            Directory.CreateDirectory(Path.GetDirectoryName(page));
            RobustFile.WriteAllText(page, "book");
            var link = Path.Combine(_chats, "old", folderOfLink, "link");
            MakeLink(link, Path.GetDirectoryName(page));
            var scratch = Path.Combine(_chats, "old", "work", "copy", "book.png");
            if (trouble == "read-only")
                File.SetAttributes(scratch, FileAttributes.ReadOnly);
            if (trouble == "read-only link")
                File.SetAttributes(link, File.GetAttributes(link) | FileAttributes.ReadOnly);
            using (trouble == "open" ? File.OpenRead(scratch) : null)
                Clean(folderOfLink == "work" ? 1000 : 0);
            if (trouble == "read-only link")
                // Or TearDown could not delete it.
                File.SetAttributes(link, FileAttributes.Directory);

            Assert.That(File.Exists(page), Is.True);
            Assert.That(File.Exists(scratch), Is.EqualTo(trouble == "open"));
            Assert.That(HasScratch("older"), Is.False);
        }

        [Test]
        public void DeleteOld_ScratchFolderIsALink_LeavesTheBookAsItWas()
        {
            MakeChat("old", 15);
            var scratch = Path.Combine(_chats, "old", "work");
            var book = Path.Combine(_folder.Path, "Cat");
            Directory.Move(scratch, book);
            var picture = Path.Combine(book, "copy", "book.png");
            File.SetAttributes(picture, FileAttributes.ReadOnly);
            MakeLink(scratch, book);

            Clean(1000);

            Assert.That(HasScratch("old"), Is.False);
            Assert.That(new FileInfo(picture).IsReadOnly, Is.True);
            File.SetAttributes(picture, FileAttributes.Normal);
        }

        /// <summary>An AI can write in the folder of all chats, too.</summary>
        [Test]
        public void DeleteOld_LinkBesideTheChats_DeletesNothingBehindIt()
        {
            MakeChat("old", 15);
            var book = Path.Combine(_folder.Path, "Cat");
            var file = Path.Combine(book, "work", "page.htm");
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            RobustFile.WriteAllText(file, "book");
            MakeLink(Path.Combine(_chats, "link"), book);
            // Then the chat counts by these.
            Directory.CreateDirectory(Path.Combine(_pages, "link"));

            // The link is old then.
            var later = DateTime.UtcNow.AddDays(15);
            AiChatCleanup.DeleteOld(_chats, _pages, id => false, later, 0);

            Assert.That(File.Exists(file), Is.True);
            Assert.That(Names(_chats), Is.EqualTo(new[] { "link" }));
        }

        [Test]
        public void DeleteOld_LinkToItsOwnChat_DoesNotStopIt()
        {
            MakeChat("old", 15);
            MakeLink(Path.Combine(_chats, "old", "loop"), Path.Combine(_chats, "old"));
            File.SetLastWriteTimeUtc(Path.Combine(_chats, "old", "chat.json"), kNow.AddDays(-15));
            MakeChat("less-old", 15 - 1 / 24.0);

            // Without their scratch, each has 20, and what is behind the link does not count again.
            Clean(40);
            Assert.That(Names(_chats), Is.EqualTo(new[] { "less-old", "old" }));
            Clean(20);
            Assert.That(Names(_chats), Is.EqualTo(new[] { "less-old" }));
        }

        private static void MakeLink(string link, string target)
        {
            using var process = Process.Start(
                new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{target}\"")
                {
                    CreateNoWindow = true,
                }
            );
            process.WaitForExit();
            Assert.That(Directory.Exists(link), Is.True, "setup: no link");
        }

        [Test]
        public void DeleteOld_KeepsAnotherCleanupWaiting()
        {
            MakeChat("old", 15);
            bool? couldStart = null;
            AiChatCleanup.DeleteOld(
                _chats,
                _pages,
                id =>
                {
                    // On another thread, as the other cleanup is, because a thread can take a mutex twice.
                    couldStart ??= Task.Run(() =>
                    {
                        using var mutex = new Mutex(false, AiChatCleanup.kMutexName);
                        return mutex.WaitOne(0);
                    }).Result;
                    return false;
                },
                kNow,
                1000
            );
            Assert.That(couldStart, Is.False);
        }

        [Test]
        public void DeleteOld_NoChatsYet_DoesNothing() => Assert.DoesNotThrow(() => Clean(0));
    }
}
