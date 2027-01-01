using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using Bloom.AiChat;
using BloomTemp;
using Newtonsoft.Json.Linq;
using NUnit.Framework;

namespace BloomTests.AiChat
{
    /// <summary>
    /// Tests the files that tell the developers how a conversation went. The lines are cut-down copies of
    /// those in a real session file of Claude Code.
    /// </summary>
    [TestFixture]
    public class AiTranscriptTests
    {
        private TemporaryFolder _folder;

        [SetUp]
        public void Setup()
        {
            _folder = new TemporaryFolder("AiTranscriptTests");
        }

        [TearDown]
        public void TearDown()
        {
            _folder.Dispose();
        }

        private const string kPersonLine =
            @"{""type"":""user"",""timestamp"":""2026-12-24T10:00:00.123Z"",""cwd"":""C:\\Users\\Ann Lee\\Books"",""promptSource"":""sdk"",""sessionId"":""s"",""message"":{""role"":""user"",""content"":[{""type"":""text"",""text"":""Write to ann@example.com""}]}}";
        private const string kThinkingLine =
            @"{""type"":""assistant"",""message"":{""model"":""claude-opus-5-6"",""content"":[{""type"":""thinking"",""thinking"":""secret thought"",""signature"":""abc""}]}}";
        private const string kCallLine =
            @"{""type"":""assistant"",""timestamp"":""2026-12-24T10:00:01Z"",""message"":{""model"":""claude-opus-5-6"",""content"":[{""type"":""text"",""text"":""I will look""},{""type"":""tool_use"",""id"":""t1"",""name"":""Read"",""input"":{""file_path"":""C:\\Users\\Ann Lee\\Books\\cat.htm""}}]}}";
        private const string kResultLine =
            @"{""type"":""user"",""toolUseResult"":{""stdout"":""twice""},""message"":{""content"":[{""type"":""tool_result"",""tool_use_id"":""t1"",""is_error"":true,""content"":""Bloom book text""}]}}";
        private const string kQueuedLine =
            @"{""type"":""attachment"",""attachment"":{""type"":""queued_command"",""prompt"":""and the dog"",""origin"":{""kind"":""human""}}}";

        private List<JObject> Trim(long maxBytes, params string[] lines)
        {
            var source = _folder.Combine("session.jsonl");
            var destination = _folder.Combine("trimmed.jsonl");
            File.WriteAllLines(source, lines);
            // Claude Code still has it open.
            using (new FileStream(source, FileMode.Open, FileAccess.Write, FileShare.ReadWrite))
                AiTranscript.WriteTrimmedCopy(source, destination, maxBytes);
            Assert.That(
                File.ReadAllLines(source),
                Is.EqualTo(lines),
                "the original must not change"
            );
            return File.ReadAllLines(destination).Select(ParseLine).ToList();
        }

        private static JObject ParseLine(string line) =>
            Newtonsoft.Json.JsonConvert.DeserializeObject<JObject>(
                line,
                new Newtonsoft.Json.JsonSerializerSettings
                {
                    DateParseHandling = Newtonsoft.Json.DateParseHandling.None,
                }
            );

        [Test]
        public void WriteTrimmedCopy_KeepsWhatTranscriptsMjsReads()
        {
            var records = Trim(long.MaxValue, kPersonLine, kCallLine, kResultLine, kQueuedLine);

            Assert.That((string)records[0]["timestamp"], Is.EqualTo("2026-12-24T10:00:00.123Z"));
            Assert.That((string)records[0]["cwd"], Is.EqualTo(@"C:\Users\[user]\Books"));
            Assert.That((string)records[0]["promptSource"], Is.EqualTo("sdk"));
            Assert.That(
                (string)records[0].SelectToken("message.content[0].text"),
                Is.EqualTo("Write to [email]")
            );
            Assert.That(
                (string)records[1].SelectToken("message.content[1].input.file_path"),
                Is.EqualTo(@"C:\Users\[user]\Books\cat.htm")
            );
            Assert.That(
                (string)records[1].SelectToken("message.model"),
                Is.EqualTo("claude-opus-5-6")
            );
            var result = records[2].SelectToken("message.content[0]");
            Assert.That((string)result["content"], Is.EqualTo("Bloom book text"));
            Assert.That((bool)result["is_error"], Is.True);
            Assert.That(
                (string)records[3].SelectToken("attachment.prompt"),
                Is.EqualTo("and the dog")
            );
        }

        [Test]
        public void WriteTrimmedCopy_LosesAccountSessionThinkingAndRepeatedResults()
        {
            var records = Trim(
                long.MaxValue,
                @"{""type"":""session-owner"",""accountUuid"":""11"",""organizationUuid"":""22""}",
                @"{""type"":""api-request-blob"",""message"":{""content"":""hello""}}",
                @"{""type"":""attachment"",""attachment"":{""type"":""credential_org"",""org"":""22""}}",
                kPersonLine,
                kThinkingLine,
                kResultLine,
                // Claude Code is in the middle of writing this one.
                @"{""type"":""assistant"",""mess"
            );

            Assert.That(
                records.Select(r => (string)r["type"]),
                Is.EqualTo(new[] { "user", "user" })
            );
            Assert.That(records[0]["sessionId"], Is.Null);
            Assert.That(records[1]["toolUseResult"], Is.Null);
        }

        private static byte[] MakePicture(int width, int height)
        {
            using var bitmap = new Bitmap(width, height);
            // Something that does not compress to nothing.
            var random = new Random(1);
            for (var i = 0; i < width * height / 20; i++)
                bitmap.SetPixel(random.Next(width), random.Next(height), Color.Red);
            using var stream = new MemoryStream();
            bitmap.Save(stream, ImageFormat.Png);
            return stream.ToArray();
        }

        private static JObject PictureBlock(byte[] picture, string mediaType = "image/png") =>
            new JObject
            {
                ["type"] = "image",
                ["source"] = new JObject
                {
                    ["type"] = "base64",
                    ["media_type"] = mediaType,
                    ["data"] = Convert.ToBase64String(picture),
                },
            };

        private static string PersonLine(JObject block) => Line(new JArray(block));

        private static string ResultLine(JObject block) =>
            Line(
                new JArray(
                    new JObject
                    {
                        ["type"] = "tool_result",
                        ["tool_use_id"] = "t",
                        ["content"] = new JArray(block),
                    }
                )
            );

        private static string Line(JArray content) =>
            new JObject
            {
                ["type"] = "user",
                ["message"] = new JObject { ["content"] = content },
            }.ToString(Newtonsoft.Json.Formatting.None);

        [Test]
        public void WriteTrimmedCopy_PictureLargerThanNeeded_BecomesSmaller_AndTheTypeMatches()
        {
            var original = MakePicture(2400, 600);
            var source = Trim(long.MaxValue, PersonLine(PictureBlock(original)))
                .Single()
                .SelectToken("message.content[0].source");

            var bytes = Convert.FromBase64String((string)source["data"]);
            Assert.That(bytes.Length, Is.LessThan(original.Length));
            using var image = Image.FromStream(new MemoryStream(bytes));
            Assert.That(image.Size, Is.EqualTo(new Size(1200, 300)));
            Assert.That(
                (string)source["media_type"],
                Is.EqualTo(image.RawFormat.Equals(ImageFormat.Png) ? "image/png" : "image/jpeg")
            );
        }

        [Test]
        public void WriteTrimmedCopy_PictureThatWeCannotRead_StaysAsItWas()
        {
            var block = PictureBlock(new byte[] { 1, 2, 3 }, "image/webp");
            Assert.That(
                Trim(long.MaxValue, PersonLine(block)).Single().SelectToken("message.content[0]"),
                Is.EqualTo(block).Using<JToken>(JToken.DeepEquals)
            );
        }

        [Test]
        public void WriteTrimmedCopy_TooLarge_LeavesOutTheOldestPicturesOfTheAiFirst()
        {
            var picture = PictureBlock(MakePicture(200, 200));
            var lines = new[]
            {
                PersonLine(picture),
                ResultLine(picture),
                ResultLine(picture),
                PersonLine(picture),
            };
            string[] TypesWith(long maxBytes) =>
                Trim(maxBytes, lines)
                    .Select(r =>
                        (string)(
                            r.SelectToken("message.content[0].content[0].type")
                            ?? r.SelectToken("message.content[0].type")
                        )
                    )
                    .ToArray();
            var size = lines.Sum(l => l.Length + 1);

            Assert.That(TypesWith(size), Is.EqualTo(new[] { "image", "image", "image", "image" }));
            Assert.That(
                TypesWith(size - 1),
                Is.EqualTo(new[] { "image", "text", "image", "image" })
            );
            Assert.That(
                TypesWith(size / 2 + 1000),
                Is.EqualTo(new[] { "image", "text", "text", "image" })
            );
            Assert.That(TypesWith(1000), Is.EqualTo(new[] { "text", "text", "text", "text" }));
        }

        [Test]
        public void MakeFiles_WithoutASessionFile_TooLarge_LeavesOutTheOldestPictures()
        {
            string Paste(string name)
            {
                var path = _folder.Combine(name);
                File.WriteAllBytes(path, MakePicture(50, 50));
                return path;
            }
            var messages = new List<AiChatMessage>
            {
                new AiChatMessage
                {
                    kind = "person",
                    text = "Two",
                    images = new List<string> { Paste("old.png"), Paste("new.png") },
                },
            };
            var destination = Directory.CreateDirectory(_folder.Combine("files")).FullName;
            var all = AiTranscript.MakeFiles(null, messages, destination, long.MaxValue);
            Assert.That(all.Length, Is.EqualTo(3), "sanity check");

            var some = AiTranscript.MakeFiles(
                null,
                messages,
                destination,
                all.Sum(f => new FileInfo(f).Length) - 1
            );

            Assert.That(
                some.Select(Path.GetFileNameWithoutExtension),
                Is.EqualTo(new[] { "Assistant conversation", "new" })
            );
            Assert.That(File.ReadAllText(some[0]), Does.Contain("left out 1 of the pictures"));
        }

        [Test]
        public void MakeFiles_WithoutASessionFile_WritesTheConversationAndThePastedPictures()
        {
            var picture = _folder.Combine("pasted-1.png");
            File.WriteAllBytes(picture, MakePicture(50, 50));
            var destination = Directory.CreateDirectory(_folder.Combine("files")).FullName;

            var files = AiTranscript.MakeFiles(
                null,
                new List<AiChatMessage>
                {
                    new AiChatMessage
                    {
                        kind = "person",
                        text = "Like this, ann@example.com",
                        images = new List<string> { picture },
                    },
                    new AiChatMessage
                    {
                        kind = "assistant",
                        text = "Done",
                        // This is only for the person.
                        how = new AiHow
                        {
                            steps =
                            {
                                new AiStep { label = "Look", command = "ls" },
                            },
                        },
                    },
                },
                destination,
                long.MaxValue
            );

            Assert.That(
                File.ReadAllText(files[0]),
                Is.EqualTo("[person]\nLike this, [email]\npasted-1\n\n[assistant]\nDone")
            );
            Assert.That(Path.GetFileNameWithoutExtension(files[1]), Is.EqualTo("pasted-1"));
            Assert.That(
                files.All(f =>
                    File.Exists(f) && f.StartsWith(destination, StringComparison.Ordinal)
                )
            );
        }

        [Test]
        public void FindClaudeSessionFile_FindsItInAnyProject()
        {
            var project = Directory
                .CreateDirectory(_folder.Combine("projects", "C--Books"))
                .FullName;
            var file = Path.Combine(project, "abc.jsonl");
            File.WriteAllText(file, "");
            Assert.That(
                AiTranscript.FindClaudeSessionFile("abc", _folder.FolderPath),
                Is.EqualTo(file)
            );
            Assert.That(AiTranscript.FindClaudeSessionFile("d", _folder.FolderPath), Is.Null);
            Assert.That(AiTranscript.FindClaudeSessionFile(null, _folder.FolderPath), Is.Null);
        }
    }
}
