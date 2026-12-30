using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using SIL.IO;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Keeps the chats of the Assistant from filling the disk. Most of what they take is files with which the AI tried
    /// something, such as copies of a whole book.
    /// </summary>
    internal static class AiChatCleanup
    {
        /// <summary>
        /// The folder inside a chat's folder for files that the person is not to see. AssistantSkills.GetWordsForSidebar tells
        /// the AI about it.
        /// </summary>
        internal const string kScratchFolderName = "work";

        /// <summary>
        /// We delete nothing of a chat that was used more recently. The person can have stopped in the middle of something
        /// because they had no more tokens for the week.
        /// </summary>
        internal static readonly TimeSpan TimeToKeepAll = TimeSpan.FromDays(14);

        internal const string kMutexName = "BloomAiChatCleanup";

        private const long kMaxBytes = 100 * 1024 * 1024;

        // An AI can make a link to a book, or to a folder that the link is in. What is behind a link is not the chat's. See
        // IsLink for the folder where we begin.
        private static readonly EnumerationOptions kAllButLinks = new EnumerationOptions
        {
            RecurseSubdirectories = true,
            AttributesToSkip = FileAttributes.ReparsePoint,
        };

        /// <summary>
        /// Delete the scratch files of old chats. If all chats together still take too much, also delete whole old chats, the
        /// one that was not used for the longest time first.
        /// </summary>
        /// <param name="chatFolders">see AiChatApi.WorkFolders</param>
        /// <param name="pageFolders">see AiChatApi.TranscriptPageFolders</param>
        /// <param name="isOpen">Whether to leave the chat with this id alone. We ask it right before we delete, because the
        /// person can open an old chat meanwhile.</param>
        internal static void DeleteOld(
            string chatFolders,
            string pageFolders,
            Func<string, bool> isOpen,
            DateTime utcNow,
            long maxBytes = kMaxBytes
        )
        {
            // Two at once, also of two Blooms, would each count what the other deletes, and delete too much.
            using var onlyOne = new Mutex(false, kMutexName);
            try
            {
                onlyOne.WaitOne();
            }
            catch (AbandonedMutexException)
            {
                // The other Bloom ended in the middle of it. Now it is ours.
            }
            try
            {
                DeleteOldAlone(chatFolders, pageFolders, isOpen, utcNow, maxBytes);
            }
            finally
            {
                onlyOne.ReleaseMutex();
            }
        }

        private static void DeleteOldAlone(
            string chatFolders,
            string pageFolders,
            Func<string, bool> isOpen,
            DateTime utcNow,
            long maxBytes
        )
        {
            var chats = new[] { chatFolders, pageFolders }
                .Where(Directory.Exists)
                .SelectMany(Directory.GetDirectories)
                .Where(folder => !IsLink(folder))
                .GroupBy(Path.GetFileName)
                .ToList();
            bool IsOld(IGrouping<string, string> chat) =>
                !isOpen(chat.Key) && utcNow - chat.Max(GetLastUse) > TimeToKeepAll;

            var old = chats.Where(IsOld).OrderBy(c => c.Max(GetLastUse)).ToList();
            // So that we do not go through all files for nothing.
            if (!old.Any())
                return;
            // Only in the folders that we found, which are no links. The one with the pictures of pages has no scratch.
            foreach (var chat in old.Where(IsOld))
            foreach (var folder in chat)
                Delete(Path.Combine(folder, kScratchFolderName));

            var sizes = chats.ToDictionary(chat => chat.Key, GetSize);
            var bytes = sizes.Values.Sum();
            foreach (var chat in old)
            {
                if (bytes <= maxBytes)
                    return;
                // Again, because measuring and deleting take time in which the person can open the chat.
                if (!IsOld(chat))
                    continue;
                bytes -= sizes[chat.Key];
                foreach (var folder in chat)
                    Delete(folder);
            }
        }

        /// <summary>
        /// Bloom writes the file of a chat when the person opens it, also in another Bloom, and whenever something happens in it.
        /// </summary>
        private static DateTime GetLastUse(string folder)
        {
            var chat = Path.Combine(folder, SavedAiChat.kFileName);
            return RobustFile.Exists(chat)
                ? RobustFile.GetLastWriteTimeUtc(chat)
                : Directory.GetLastWriteTimeUtc(folder);
        }

        private static long GetSize(IEnumerable<string> folders) =>
            folders.SelectMany(GetFiles).Sum(f => f.Length);

        private static IEnumerable<FileInfo> GetFiles(string folder) =>
            Directory.Exists(folder) && !IsLink(folder)
                ? new DirectoryInfo(folder).EnumerateFiles("*", kAllButLinks)
                : Enumerable.Empty<FileInfo>();

        private static bool IsLink(string folder) =>
            new DirectoryInfo(folder).Attributes.HasFlag(FileAttributes.ReparsePoint);

        /// <summary>
        /// Delete all that we can of a folder. RobustIO cannot do this: when it could not delete everything at first, it goes
        /// through links and deletes what is behind them.
        /// </summary>
        private static void Delete(string folder)
        {
            if (!Directory.Exists(folder))
                return;
            try
            {
                foreach (var file in GetFiles(folder).Where(f => f.IsReadOnly))
                    file.IsReadOnly = false;
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                Logger.WriteError("AI chat could not make an old chat's files writable", e);
            }
            // If there is a link in the folder, the first try deletes that and all files, but not all folders.
            if (
                !RobustFileIO.TryDeleteDirectory(folder, recursive: true)
                && !RobustFileIO.TryDeleteDirectory(folder, recursive: true)
            )
                // Such as a file that is open in another program. A later cleanup tries again.
                Logger.WriteEvent("AI chat could not delete all of an old chat's files");
        }
    }
}
