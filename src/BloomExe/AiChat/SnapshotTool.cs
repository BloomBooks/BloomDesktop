using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using SIL.Reporting;

namespace Bloom.AiChat
{
    /// <summary>
    /// Runs the Assistant's own tools (assistant-skills/tools) that record what an AI did to a collection and
    /// put it back.
    /// </summary>
    public static class SnapshotTool
    {
        /// <summary>
        /// The folder in which snapshot.mjs keeps its copies of every collection. See storesRoot there.
        /// </summary>
        public static string StoresFolder =>
            Environment.GetEnvironmentVariable("BLOOM_ASSISTANT_SNAPSHOTS")
            ?? Path.Combine(ProjectContext.AppDataPath, "snapshots");

        /// <summary>
        /// Every snapshot of the collection, oldest first: { snapshot, kind, description, booksChanged,
        /// byOther }, where byOther is whether another AI than that of the conversation recorded it.
        /// Empty if there are none yet.
        /// </summary>
        /// <param name="chatId">the conversation. See BookLock.ChatId.</param>
        public static List<JObject> List(string collectionFolder, string chatId)
        {
            // It fails when the collection has no snapshots yet.
            var (code, output, _) = RunTool(
                "snapshot/snapshot.mjs",
                "list",
                collectionFolder,
                "--chat",
                chatId,
                "--json"
            );
            return code == 0
                ? JObject.Parse(output)["snapshots"].Cast<JObject>().ToList()
                : new List<JObject>();
        }

        /// <summary>
        /// Put back everything that the AI of a conversation changed after a snapshot. Returns what snapshot.mjs says:
        /// { restored: [{ book }], refused, inTheWay: [{ book }] }. It refuses, and changes nothing,
        /// when the person or another AI has changed one of those books since (what Bloom does to a book by itself does
        /// not count), unless
        /// <paramref name="overwriteLaterEdits"/> is true. With <paramref name="dryRun"/>, it only says
        /// what it would do.
        /// </summary>
        public static JObject Restore(
            string collectionFolder,
            string chatId,
            int snapshot,
            bool overwriteLaterEdits,
            bool dryRun = false
        )
        {
            var arguments = new List<string>
            {
                "restore",
                collectionFolder,
                snapshot.ToString(),
                "--chat",
                chatId,
                "--json",
            };
            if (overwriteLaterEdits)
                arguments.Add("--overwrite-later-edits");
            if (dryRun)
                arguments.Add("--dry-run");
            var (_, output, errors) = RunTool("snapshot/snapshot.mjs", arguments.ToArray());
            if (string.IsNullOrWhiteSpace(output))
                throw new ApplicationException(errors);
            return JObject.Parse(output);
        }

        /// <summary>
        /// Record as the AI's work what it changed since the latest snapshot and did not record itself,
        /// so that it can be undone. Returns the names of those books' folders.
        /// </summary>
        /// <param name="isOfAi">whether a change to the book with this folder name must be the AI's</param>
        public static List<string> RecordUnfinishedWork(
            string collectionFolder,
            string chatId,
            Func<string, bool> isOfAi
        )
        {
            var output = RunToolOrThrow(
                "snapshot/snapshot.mjs",
                "changed",
                collectionFolder,
                "--json"
            );
            var books = FindWorkOfAi(JObject.Parse(output), isOfAi);
            if (!books.Any())
                return books;
            RunToolOrThrow(
                "snapshot/snapshot.mjs",
                new[] { "done", collectionFolder, "Not finished", "--chat", chatId }
                    .Concat(books.SelectMany(b => new[] { "--only", b }))
                    .ToArray()
            );
            return books;
        }

        /// <summary>
        /// The books in the output of "snapshot.mjs changed" with a change that Bloom does not make by
        /// itself, and that is the AI's. Files that stand beside the books are left out, since Bloom and
        /// the person change those at any time.
        /// </summary>
        internal static List<string> FindWorkOfAi(JObject changed, Func<string, bool> isOfAi) =>
            changed["books"]
                .Where(b =>
                    b["what"].Any()
                    && b["files"].Any(f => ((string)f["path"]).Contains('/'))
                    && isOfAi((string)b["book"])
                )
                .Select(b => (string)b["book"])
                .ToList();

        /// <summary>How many bytes some snapshots take on the disk. This can take seconds.</summary>
        /// <param name="which">"this" for those of this collection, "deleted" for those of collections that are gone, or "all"</param>
        public static long GetSize(string which, string collectionFolder) =>
            long.Parse(RunToolOrThrow("snapshot/storage.mjs", "size", which, collectionFolder));

        /// <summary>
        /// Delete some snapshots, except any that are in use. The books stay as they are. Nothing finds the snapshots after
        /// this, but their space is free only after FinishDeleting.
        /// </summary>
        /// <param name="which">see GetSize</param>
        public static void Delete(string which, string collectionFolder) =>
            RunToolOrThrow("snapshot/storage.mjs", "delete", which, collectionFolder);

        /// <summary>
        /// Free the space of deleted snapshots, on another thread. If Bloom quits meanwhile, the next call does the rest.
        /// </summary>
        public static void FinishDeleting() =>
            Task.Run(() =>
            {
                var (code, _, errors) = RunTool("snapshot/storage.mjs", "finish");
                if (code != 0)
                    Logger.WriteEvent("Some deleted snapshots still take space: " + errors);
            });

        /// <summary>Have this Bloom read again some books that changed on the disk.</summary>
        public static void Refresh(IReadOnlyCollection<string> bookFolders)
        {
            // The tool takes that for a mistake, but undoing the making of a book leaves none.
            if (bookFolders.Count == 0)
                return;
            RunToolOrThrow("bloom/bloom.mjs", new[] { "refresh" }.Concat(bookFolders).ToArray());
        }

        /// <summary>Run a tool, and return what it wrote. Throws what it says if it fails.</summary>
        private static string RunToolOrThrow(string tool, params string[] arguments)
        {
            var (code, output, errors) = RunTool(tool, arguments);
            return code == 0 ? output : throw new ApplicationException(errors);
        }

        /// <summary>
        /// How to run one of the Assistant's tools, given by its path in assistant-skills/tools, with no window.
        /// </summary>
        internal static ProcessStartInfo GetStartInfo(string tool, IEnumerable<string> arguments)
        {
            var start = new ProcessStartInfo
            {
                // Without a Node of our own, as when a developer runs Bloom, use the one on the PATH.
                FileName = AssistantSkills.NodePath ?? "node",
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            start.ArgumentList.Add(
                Path.Combine(Path.GetDirectoryName(AssistantSkills.FirstPagePath), "tools", tool)
            );
            foreach (var argument in arguments)
                start.ArgumentList.Add(argument);
            return start;
        }

        private static (int code, string output, string errors) RunTool(
            string tool,
            params string[] arguments
        )
        {
            using var process = Process.Start(GetStartInfo(tool, arguments));
            // Both must be read, or the tool could wait for room to write.
            var errors = process.StandardError.ReadToEndAsync();
            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit();
            return (process.ExitCode, output, errors.Result);
        }
    }
}
