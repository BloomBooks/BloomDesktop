using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Newtonsoft.Json;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>How far the AI of a conversation is with Bloom's own words, which tell it to read assistant-skills.</summary>
    internal enum AiIntroduction
    {
        Needed,

        // The AI has the words. It may have been stopped before it had read assistant-skills.
        Given,
        Read,
    }

    /// <summary>
    /// What Bloom needs to show a chat of the Assistant again and to go on with it. It is in a file in the chat's folder, beside
    /// the pictures of the chat.
    /// </summary>
    internal class SavedAiChat
    {
        internal const string kFileName = "chat.json";

        // An answer and the list of requests share the AiWork, which must be so again after reading.
        private static readonly JsonSerializerSettings kSettings = new JsonSerializerSettings
        {
            PreserveReferencesHandling = PreserveReferencesHandling.Objects,
        };

        [JsonIgnore]
        public string Folder;

        public string collectionId;
        public string collectionFolder;

        /// <summary>What the list of chats shows.</summary>
        public string name;

        /// <summary>When the person last asked for something.</summary>
        public DateTime lastUsed;

        /// <summary>
        /// The ids of the books that it has been about: those that were open in the Edit tab when the person said something,
        /// and those that the AI changed or made. Empty for a chat from before Bloom kept this.
        /// </summary>
        public HashSet<string> books = new HashSet<string>();

        /// <summary>Where the chat was before Bloom switched to a collection for correcting a book, or null.</summary>
        public EarlierCollection cameFrom;

        /// <summary>See AiProgram.Id.</summary>
        public string assistant;

        /// <summary>See AiAccount.id.</summary>
        public string account;

        /// <summary>See AiAssistant.SessionId.</summary>
        public string sessionId;
        public AiIntroduction introduction;
        public AiRequestLog requests;
        public List<AiChatMessage> messages;

        /// <summary>Write this into Folder.</summary>
        public void Save()
        {
            // Windows or the person can have cleaned up the temp folder.
            Directory.CreateDirectory(Folder);
            RobustFile.WriteAllText(
                Path.Combine(Folder, kFileName),
                JsonConvert.SerializeObject(this, kSettings)
            );
        }

        /// <summary>The chat in this folder, or null if nobody has said anything in it.</summary>
        public static SavedAiChat Load(string folder)
        {
            var path = Path.Combine(folder, kFileName);
            if (!RobustFile.Exists(path))
                return null;
            SavedAiChat chat;
            try
            {
                chat = JsonConvert.DeserializeObject<SavedAiChat>(
                    RobustFile.ReadAllText(path),
                    kSettings
                );
            }
            catch (JsonException e)
            {
                // Bloom or Windows was cut off while it wrote. The other chats must still show. The message can quote the chat.
                Logger.WriteEvent("AI chat could not read a saved chat: {0}", e.GetType());
                return null;
            }
            // An empty file has no chat in it.
            if (chat?.messages == null)
                return null;
            chat.Folder = folder;
            // Bloom can have closed in the middle of these.
            foreach (var message in chat.messages)
            {
                if (message.answer == "asking")
                    message.answer = "refused";
                if (message.undo == "undoing")
                    message.undo = "available";
            }
            return chat;
        }

        /// <summary>
        /// Which chat to show when the person opens a book in the Edit tab: <paramref name="current"/>, another one, or null
        /// for a new one. A chat about one other book gives way. One about several books, or about none, is about a job that
        /// can go on in this book.
        /// </summary>
        /// <param name="current">the chat that shows now</param>
        /// <param name="saved">all the chats of the collection, the latest first</param>
        /// <param name="now">in local time</param>
        public static SavedAiChat ChooseForBook(
            string bookId,
            SavedAiChat current,
            IEnumerable<SavedAiChat> saved,
            DateTime now
        )
        {
            bool WasUsedToday(SavedAiChat chat) => chat.lastUsed.ToLocalTime().Date == now.Date;
            if (current.books.Contains(bookId))
                return current;
            if (WasUsedToday(current) && (current.books.Count != 1 || current.WaitsForAnswer))
                return current;
            return saved.FirstOrDefault(c => c.books.Contains(bookId) && WasUsedToday(c));
        }

        /// <summary>
        /// Whether the AI has ended with choices, check boxes, or a button to connect a service or to get a book, and the person
        /// has not answered yet. See AiChatChoices.tsx, AiChatCheckBoxes.tsx, AiChatConnect.tsx and AiChatCorrect.tsx.
        /// </summary>
        private bool WaitsForAnswer =>
            messages.LastOrDefault(m => m.kind == "person" || m.kind == "assistant")
                is { kind: "assistant" } last
            && AiChatAnalytics.HasLineForAnswer(last.text);

        /// <summary>All the chats of a collection, the latest first.</summary>
        /// <param name="chatFolders">see AiChatApi.WorkFolders</param>
        /// <param name="id">see CollectionSettings.CollectionId. It finds the chats after the collection has moved. But some old
        /// collections have none, and a copy of a collection has the id of the original.</param>
        public static List<SavedAiChat> FindAll(string chatFolders, string id, string collection) =>
            Directory.Exists(chatFolders)
                ? Directory
                    .GetDirectories(chatFolders)
                    .Select(Load)
                    .Where(c =>
                        c != null
                        && (
                            c.collectionFolder == collection
                            || (c.collectionId == id && !Directory.Exists(c.collectionFolder))
                        )
                    )
                    .OrderByDescending(c => c.lastUsed)
                    .ToList()
                : new List<SavedAiChat>();
    }
}
