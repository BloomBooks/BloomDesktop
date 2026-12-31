using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Bloom.AiChat;
using BloomTemp;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    [TestFixture]
    public class SavedAiChatTests
    {
        // Half an hour into the day, so that the day matters and not the number of hours.
        private static readonly DateTime kNow = new DateTime(
            2026,
            5,
            5,
            0,
            30,
            0,
            DateTimeKind.Local
        );

        /// <param name="books">the ids, with a space between them</param>
        private static SavedAiChat MakeChat(string books, int minutesAgo, string answer = "Done") =>
            new SavedAiChat
            {
                books = books.Split(' ', StringSplitOptions.RemoveEmptyEntries).ToHashSet(),
                lastUsed = kNow.AddMinutes(-minutesAgo).ToUniversalTime(),
                messages = new List<AiChatMessage>
                {
                    new AiChatMessage { kind = "person", text = "Hello" },
                    new AiChatMessage { kind = "assistant", text = answer },
                },
            };

        [TestCase("cat", 10, true, TestName = "ChooseForBook_ChatAboutThisBook_Stays")]
        [TestCase("cat", 40, true, TestName = "ChooseForBook_ChatAboutThisBook_Yesterday_Stays")]
        [TestCase("dog", 10, false, TestName = "ChooseForBook_ChatAboutOneOtherBook_GivesWay")]
        [TestCase("dog emu", 10, true, TestName = "ChooseForBook_ChatAboutSeveralBooks_Stays")]
        [TestCase(
            "dog emu",
            40,
            false,
            TestName = "ChooseForBook_ChatAboutSeveralBooks_Yesterday_GivesWay"
        )]
        [TestCase("", 10, true, TestName = "ChooseForBook_ChatAboutNoBook_Stays")]
        [TestCase("", 40, false, TestName = "ChooseForBook_ChatAboutNoBook_Yesterday_GivesWay")]
        public void ChooseForBook_KeepsOrLeavesTheChat(string books, int minutesAgo, bool stays)
        {
            var current = MakeChat(books, minutesAgo);
            Assert.That(
                SavedAiChat.ChooseForBook("cat", current, new[] { current }, kNow),
                Is.SameAs(stays ? current : null)
            );
        }

        [Test]
        public void ChooseForBook_BookHasChatsOfItsOwn_TheLatestOfTodayShows()
        {
            var current = MakeChat("dog", 1);
            var other = MakeChat("emu", 2);
            var latest = MakeChat("emu cat", 5);
            var earlier = MakeChat("cat", 10);
            var yesterday = MakeChat("cat", 40);

            SavedAiChat Choose(params SavedAiChat[] saved) =>
                SavedAiChat.ChooseForBook("cat", current, saved, kNow);

            Assert.That(Choose(current, other, latest, earlier, yesterday), Is.SameAs(latest));
            Assert.That(Choose(current, other, yesterday), Is.Null);
        }

        [TestCase("Which?\n<!--choose-->\n- A\n- B", 10, false, true)]
        [TestCase("Which?\n<!--check-->\n- A\n- B", 10, false, true)]
        [TestCase("Connect it first:\n<!--connect:OpenRouter-->", 10, false, true)]
        [TestCase("I get it:\n<!--correct:https://bloomlibrary.org/book/a1-->", 10, false, true)]
        [TestCase("Here:\n<!--upload:C:\\My books\\The cat-->", 10, false, true)]
        [TestCase("Which?\n<!-- Choose -->\n- A\n- B", 10, false, true)]
        [TestCase("Which?\n<!--choose-->\n- A\n- B", 10, true, false)]
        [TestCase("Which?\n<!--choose-->\n- A\n- B", 40, false, false)]
        public void ChooseForBook_AiWaitsForAChoice_StaysUntilThePersonHasAnswered(
            string answer,
            int minutesAgo,
            bool hasAnswered,
            bool stays
        )
        {
            var current = MakeChat("dog", minutesAgo, answer);
            if (hasAnswered)
                current.messages.Add(new AiChatMessage { kind = "person", text = "A" });
            Assert.That(
                SavedAiChat.ChooseForBook("cat", current, new[] { current }, kNow),
                Is.SameAs(stays ? current : null)
            );
        }

        [Test]
        public void Load_KeepsTheBooks_AndAnOldChatHasNone()
        {
            using var folder = new TemporaryFolder("SavedAiChatTests");
            var chat = MakeChat("cat dog", 10);
            chat.Folder = folder.FolderPath;
            chat.Save();
            var loaded = SavedAiChat.Load(folder.FolderPath);
            Assert.That(loaded.books, Is.EquivalentTo(new[] { "cat", "dog" }));
            Assert.That(loaded.lastUsed.ToLocalTime(), Is.EqualTo(chat.lastUsed.ToLocalTime()));

            File.WriteAllText(folder.Combine("chat.json"), "{\"messages\":[]}");
            Assert.That(SavedAiChat.Load(folder.FolderPath).books, Is.Empty);
        }
    }
}
