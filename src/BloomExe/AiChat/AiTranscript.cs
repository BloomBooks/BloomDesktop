using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Text;
using Bloom.Api;
using Bloom.ImageProcessing;
using Bloom.Utils;
using BloomTemp;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using SIL.IO;
using SIL.Reporting;
using SIL.Windows.Forms.ImageToolbox;

namespace Bloom.AiChat
{
    /// <summary>
    /// Makes files that tell the developers how a conversation in the Assistant went.
    /// </summary>
    public static class AiTranscript
    {
        // At this size, the text on a picture of Bloom's whole window, and on a page of a book, is
        // still easy to read.
        internal const int kMaxPictureSide = 1200;

        // What .claude/skills/improve-connect-my-ai/transcripts.mjs reads of a line, and what puts a line in
        // its place. The rest is about the person's account, or is there twice, such as toolUseResult.
        private static readonly string[] kFieldsToKeep =
        {
            "type",
            "uuid",
            "parentUuid",
            "timestamp",
            "cwd",
            "version",
            "message",
            "attachment",
            "origin",
            "promptSource",
            "isMeta",
            "isCompactSummary",
            "isSidechain",
        };

        /// <summary>
        /// Write the files about a conversation, and return their paths.
        /// </summary>
        /// <param name="sessionFile">where Claude Code keeps the conversation, or null. Without it, or if
        /// it has nothing that we can use, we write what the sidebar showed.</param>
        /// <param name="maxBytes">If the files would be larger together, pictures are left out. See
        /// WriteTrimmedCopy. Without a session file, that is the oldest first.</param>
        public static string[] MakeFiles(
            string sessionFile,
            List<AiChatMessage> messages,
            string folder,
            long maxBytes
        )
        {
            if (sessionFile != null)
            {
                var transcript = Path.Combine(folder, "Assistant transcript.jsonl");
                WriteTrimmedCopy(sessionFile, transcript, maxBytes);
                if (new FileInfo(transcript).Length > 0)
                    return new[] { transcript };
                Logger.WriteEvent(
                    $"AI transcript: Bloom found nothing it can use in {sessionFile}"
                );
                RobustFile.Delete(transcript);
            }
            var pictures = new Queue<string>(
                messages
                    .SelectMany(m => m.images)
                    .Where(RobustFile.Exists)
                    .Select(path => CopyPicture(path, folder))
            );
            var text = DescribeConversation(messages);
            var size = Encoding.UTF8.GetByteCount(text) + pictures.Sum(p => new FileInfo(p).Length);
            var leftOut = 0;
            while (size > maxBytes && pictures.TryDequeue(out var picture))
            {
                size -= new FileInfo(picture).Length;
                RobustFile.Delete(picture);
                leftOut++;
            }
            if (leftOut > 0)
                text += $"\n\n[Bloom left out {leftOut} of the pictures, to keep this small]";
            var conversation = Path.Combine(folder, "Assistant conversation.txt");
            RobustFile.WriteAllText(conversation, text);
            return pictures.Prepend(conversation).ToArray();
        }

        private static string CopyPicture(string path, string folder)
        {
            var original = RobustFile.ReadAllBytes(path);
            var (bytes, mediaType) = ShrinkPicture(original, kMaxPictureSide);
            var destination = Path.Combine(folder, Path.GetFileName(path));
            if (bytes != null)
                destination = Path.ChangeExtension(
                    destination,
                    mediaType == "image/jpeg" ? "jpg" : "png"
                );
            RobustFile.WriteAllBytes(destination, bytes ?? original);
            return destination;
        }

        /// <summary>
        /// The file in which Claude Code keeps a conversation, or null if there is none.
        /// </summary>
        /// <param name="configFolder">where Claude Code keeps its files, or null for the usual place</param>
        public static string FindClaudeSessionFile(string sessionId, string configFolder = null)
        {
            configFolder ??=
                Environment.GetEnvironmentVariable("CLAUDE_CONFIG_DIR")
                ?? Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
                    ".claude"
                );
            var projects = Path.Combine(configFolder, "projects");
            if (sessionId == null || !Directory.Exists(projects))
                return null;
            return Directory
                .EnumerateDirectories(projects)
                .Select(folder => Path.Combine(folder, sessionId + ".jsonl"))
                .FirstOrDefault(RobustFile.Exists);
        }

        /// <summary>
        /// Copy the file in which Claude Code keeps a conversation, without the records about the person's
        /// account, the AI's thinking, email addresses and the name of the Windows account. Pictures are
        /// made no larger than one needs to read them.
        /// </summary>
        /// <param name="maxBytes">If the copy would be larger, pictures are left out: first those that the
        /// AI made or read, then those that the person pasted, the oldest first.</param>
        public static void WriteTrimmedCopy(string sessionFile, string destination, long maxBytes)
        {
            var records = new List<JObject>();
            var picturesOfAi = new List<JObject>();
            var picturesOfPerson = new List<JObject>();
            // Claude Code may still have it open to write.
            using (var stream = RequestInfo.OpenSharedReadStreamWithRetry(sessionFile))
            using (var reader = new StreamReader(stream, Encoding.UTF8))
            {
                string line;
                while ((line = reader.ReadLine()) != null)
                {
                    var record = TrimRecord(line);
                    if (record == null)
                        continue;
                    records.Add(record);
                    foreach (var block in FindPictures(record))
                    {
                        ShrinkPicture((JObject)block["source"]);
                        // What a tool gave back is inside of a block of its own.
                        var isOfAi = block
                            .Ancestors()
                            .OfType<JObject>()
                            .Any(o => (string)o["type"] == "tool_result");
                        (isOfAi ? picturesOfAi : picturesOfPerson).Add(block);
                    }
                }
            }

            var size = records.Sum(r => (long)Encoding.UTF8.GetByteCount(ToLine(r)) + 1);
            foreach (var block in picturesOfAi.Concat(picturesOfPerson))
            {
                if (size <= maxBytes)
                    break;
                var note = new JObject
                {
                    ["type"] = "text",
                    ["text"] = "[Bloom left a picture out here, to keep this file small]",
                };
                size += ToLine(note).Length - ToLine(block).Length;
                block.Replace(note);
            }
            RobustFile.WriteAllLines(destination, records.Select(ToLine));
        }

        /// <summary>What the sidebar showed, with the names of the pictures' files.</summary>
        internal static string DescribeConversation(IEnumerable<AiChatMessage> messages) =>
            PersonalDetails.Remove(
                string.Join(
                    "\n\n",
                    messages.Select(m =>
                        string.Join(
                            "\n",
                            new[] { $"[{m.kind}]", m.text, m.details }
                                .Concat(m.images.Select(Path.GetFileNameWithoutExtension))
                                .Where(line => !string.IsNullOrEmpty(line))
                        )
                    )
                )
            );

        private static string ToLine(JToken token) => token.ToString(Formatting.None);

        /// <summary>
        /// Parse a line of Claude Code's file, and return what we keep of it. Null if that is nothing.
        /// </summary>
        private static JObject TrimRecord(string line)
        {
            JObject record;
            try
            {
                using var reader = new JsonTextReader(new StringReader(line))
                {
                    // Otherwise a time would come out in another form.
                    DateParseHandling = DateParseHandling.None,
                    MaxDepth = null,
                };
                record = JObject.Load(reader);
            }
            catch (JsonException)
            {
                // The last line, while Claude Code is still writing it.
                return null;
            }
            var type = (string)record["type"];
            // The other attachments are what Claude Code tells the AI about the computer and the account.
            var isWanted =
                type == "user"
                || type == "assistant"
                || (
                    type == "attachment"
                    && (string)record.SelectToken("attachment.type") == "queued_command"
                );
            if (!isWanted)
                return null;
            foreach (var property in record.Properties().ToList())
            {
                if (!kFieldsToKeep.Contains(property.Name))
                    property.Remove();
            }
            if (record.SelectToken("message.content") is JArray content)
            {
                foreach (
                    var block in content
                        .Where(b =>
                            ((string)b["type"])?.EndsWith("thinking", StringComparison.Ordinal)
                            == true
                        )
                        .ToList()
                )
                    block.Remove();
                if (!content.Any())
                    return null;
            }
            foreach (
                var text in record
                    .Descendants()
                    .OfType<JValue>()
                    .Where(v => v.Type == JTokenType.String && !IsPictureData(v))
                    .ToList()
            )
                text.Value = PersonalDetails.Remove((string)text);
            return record;
        }

        private static bool IsPictureData(JValue value) =>
            value.Parent is JProperty { Name: "data" } data
            && (string)data.Parent["type"] == "base64";

        /// <summary>The blocks with a picture: { type: "image", source: { type, media_type, data } }.</summary>
        private static List<JObject> FindPictures(JObject record) =>
            record
                .Descendants()
                .OfType<JObject>()
                .Where(o =>
                    (string)o["type"] == "image" && (string)o.SelectToken("source.type") == "base64"
                )
                .ToList();

        /// <summary>
        /// Replace the picture with one that is no larger than one needs to read it, if that has fewer
        /// bytes. A picture that we cannot read stays as it is.
        /// </summary>
        private static void ShrinkPicture(JObject source)
        {
            var original = Convert.FromBase64String((string)source["data"]);
            var (bytes, mediaType) = ShrinkPicture(original, kMaxPictureSide);
            if (bytes == null)
                return;
            source["data"] = Convert.ToBase64String(bytes);
            source["media_type"] = mediaType;
        }

        /// <summary>
        /// Make a picture no larger than <paramref name="maxSide"/> pixels, as a PNG or a JPEG, whichever
        /// Bloom would use for it in a book. Returns null if that does not make it any smaller.
        /// </summary>
        internal static (byte[] bytes, string mediaType) ShrinkPicture(byte[] original, int maxSide)
        {
            try
            {
                using var folder = new TemporaryFolder("BloomAiTranscriptPicture" + Guid.NewGuid());
                var pngPath = folder.Combine("picture.png");
                var jpegPath = folder.Combine("picture.jpg");
                using (var stream = new MemoryStream(original))
                using (var image = Image.FromStream(stream))
                using (
                    var smaller = ImageUtils.ResizeImageIfNecessary(
                        new Size(maxSide, maxSide),
                        image,
                        false
                    )
                )
                    RobustImageIO.SaveImage(smaller, pngPath, ImageFormat.Png);
                bool isJpeg;
                using (var png = PalasoImage.FromFileRobustly(pngPath))
                {
                    png.SetCurrentFilePath(pngPath);
                    isJpeg = ImageUtils.TryChangeFormatToJpegIfHelpful(png, jpegPath);
                }
                var bytes = RobustFile.ReadAllBytes(isJpeg ? jpegPath : pngPath);
                return bytes.Length < original.Length
                    ? (bytes, isJpeg ? "image/jpeg" : "image/png")
                    : (null, null);
            }
            catch (Exception e)
            {
                Logger.WriteError("AI transcript: could not make a picture smaller", e);
                return (null, null);
            }
        }
    }
}
