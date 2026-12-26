using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Bloom.AiChat;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests what Bloom notes for the snapshot tool about locked books. What the tool does with that is tested in
    /// AiChatApiTests, and in the tool's own locks.test.mjs.
    /// </summary>
    [TestFixture]
    public class LockRecordsTests
    {
        private const string kStores = "CONNECT_MY_AI_SNAPSHOTS";
        private const string kCollection = @"C:\books";
        private string _storesBefore;
        private TemporaryFolder _folder;
        private BookLocks _locks;
        private LockRecords _records;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("LockRecordsTests");
            _storesBefore = Environment.GetEnvironmentVariable(kStores);
            Environment.SetEnvironmentVariable(kStores, _folder.FolderPath);
            _locks = new BookLocks();
            _records = new LockRecords(_locks, kCollection);
        }

        [TearDown]
        public void TearDown()
        {
            _records.Dispose();
            _locks.Dispose();
            Environment.SetEnvironmentVariable(kStores, _storesBefore);
            _folder.Dispose();
        }

        private string[] Files
        {
            get
            {
                var folder = Path.Combine(_folder.FolderPath, "locks");
                return Directory.Exists(folder) ? Directory.GetFiles(folder) : new string[0];
            }
        }

        private int CountEnded =>
            Files.Count(f => f.EndsWith(".ended.json", StringComparison.Ordinal));

        private void Lock(string id, string chatId = null, int? processId = null) =>
            _locks.Lock(new[] { (id, Path.Combine(kCollection, id)) }, chatId, processId);

        /// <summary>A program that waits for input that never comes, in place of an AI's.</summary>
        private static Process StartProgram() =>
            Process.Start(
                new ProcessStartInfo("cmd.exe", "/c pause")
                {
                    RedirectStandardInput = true,
                    RedirectStandardOutput = true,
                    CreateNoWindow = true,
                }
            );

        [Test]
        public void Lock_NotesTheBookTheAiAndBloom()
        {
            using var program = StartProgram();
            Lock("cat", processId: program.Id);
            var note = JObject.Parse(File.ReadAllText(Files.Single()));
            program.Kill();

            Assert.That((string)note["collection"], Is.EqualTo(kCollection));
            Assert.That((string)note["book"], Is.EqualTo("cat"));
            Assert.That((string)note["chat"], Is.Null);
            Assert.That((int)note["ai"]["id"], Is.EqualTo(program.Id));
            Assert.That((int)note["bloom"]["id"], Is.EqualTo(Environment.ProcessId));
            Assert.That(note["ai"]["started"].Type, Is.Not.EqualTo(JTokenType.Null));
            Assert.That(note["bloom"]["started"].Type, Is.Not.EqualTo(JTokenType.Null));
        }

        [Test]
        public void Lock_OfAChat_NotesTheChat()
        {
            _locks.WorkingChatId = "c0de0003";
            Lock("cat", "c0de0003");
            var note = JObject.Parse(File.ReadAllText(Files.Single()));
            Assert.That((string)note["chat"], Is.EqualTo("c0de0003"));
        }

        [Test]
        public void Lock_WhileBloomUndoesSomething_IsNotNoted()
        {
            _locks.WorkingChatId = BookLocks.kUndo;
            Lock("cat", BookLocks.kUndo);
            Assert.That(_locks.IsLocked(Path.Combine(kCollection, "cat")), Is.True, "sanity check");
            Assert.That(Files, Is.Empty);
        }

        [TestCase("the AI has Bloom read the book again")]
        [TestCase("the person takes the book back")]
        [TestCase("the program of the AI ends")]
        [TestCase("the collection closes")]
        public void LockEnds_IsNoted(string how)
        {
            using var program = StartProgram();
            Lock("cat", processId: program.Id);
            Assert.That(Files.Length, Is.EqualTo(1), "sanity check");
            Assert.That(CountEnded, Is.EqualTo(0), "sanity check");

            if (how == "the AI has Bloom read the book again")
                _locks.ReleaseToReadAgain("cat");
            else if (how == "the person takes the book back")
                _locks.TakeBack("cat");
            else if (how == "the program of the AI ends")
                program.Kill();
            else
                _records.Dispose();

            Assert.That(() => CountEnded, Is.EqualTo(1).After(10000, 20));
            Assert.That(Files.Length, Is.EqualTo(1));
            if (!program.HasExited)
                program.Kill();
        }

        [Test]
        public void TurnOfAChatEnds_OnlyItsLocksAreNotedAsEnded()
        {
            _locks.WorkingChatId = "c0de0003";
            Lock("cat", "c0de0003");
            Lock("dog");
            _locks.ReleaseAllOf("c0de0003");

            var ended = Files.Single(f => f.EndsWith(".ended.json", StringComparison.Ordinal));
            Assert.That((string)JObject.Parse(File.ReadAllText(ended))["book"], Is.EqualTo("cat"));
            Assert.That(Files.Length, Is.EqualTo(2));
        }
    }
}
