using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using Newtonsoft.Json.Linq;

namespace Bloom.AiChat
{
    /// <summary>
    /// Runs the guide's own tools (connect-my-ai/tools) that record what an AI did to a collection and
    /// put it back.
    /// </summary>
    public static class SnapshotTool
    {
        /// <summary>
        /// The folder in which snapshot.mjs keeps its copies of every collection. See storesRoot there.
        /// </summary>
        public static string StoresFolder =>
            Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "BloomConnectMyAI",
                "snapshots"
            );

        /// <summary>
        /// Every snapshot of the collection, oldest first: { snapshot, kind, description, booksChanged }.
        /// Empty if there are none yet.
        /// </summary>
        public static List<JObject> List(string collectionFolder)
        {
            // It fails when the collection has no snapshots yet.
            var (code, output, _) = RunTool(
                "snapshot/snapshot.mjs",
                "list",
                collectionFolder,
                "--json"
            );
            return code == 0
                ? JObject.Parse(output)["snapshots"].Cast<JObject>().ToList()
                : new List<JObject>();
        }

        /// <summary>
        /// Put back everything that an AI changed after a snapshot. Returns what snapshot.mjs says:
        /// { restored: [{ book }], refused, inTheWay: [{ book }] }. It refuses, and changes nothing,
        /// when the person has changed one of those books since, unless
        /// <paramref name="overwriteLaterEdits"/> is true.
        /// </summary>
        public static JObject Restore(
            string collectionFolder,
            int snapshot,
            bool overwriteLaterEdits
        )
        {
            var arguments = new List<string>
            {
                "restore",
                collectionFolder,
                snapshot.ToString(),
                "--json",
            };
            if (overwriteLaterEdits)
                arguments.Add("--overwrite-later-edits");
            var (_, output, errors) = RunTool("snapshot/snapshot.mjs", arguments.ToArray());
            if (string.IsNullOrWhiteSpace(output))
                throw new ApplicationException(errors);
            return JObject.Parse(output);
        }

        /// <summary>
        /// Whether the person really changed any of these books after a snapshot. Restore refuses too
        /// readily: when Bloom reads a book that the AI has changed, it saves the book in its own way,
        /// and renames the folder if the title is new, and Restore takes that for the person's work.
        /// </summary>
        /// <param name="books">the names of the books' folders, as Restore gives them</param>
        public static bool DidPersonChange(
            string collectionFolder,
            int snapshot,
            HashSet<string> books
        )
        {
            var snapshots = List(collectionFolder);
            // What was not the AI's work: what a snapshot of another kind found, and what has changed
            // since the latest one.
            return snapshots
                .Where(s =>
                    (int)s["snapshot"] > snapshot
                    && (string)s["kind"] != "done"
                    && (string)s["kind"] != "restored"
                )
                .Select(s =>
                    new[]
                    {
                        $"{collectionFolder}@{(int)s["snapshot"] - 1}",
                        $"{collectionFolder}@{s["snapshot"]}",
                    }
                )
                .Append(new[] { $"{collectionFolder}@{snapshots.Last()["snapshot"]}" })
                .Any(states => HasRealChange(states, books));
        }

        // What the person can choose that is only in meta.json. The rest of that file repeats what is in the
        // book, or is Bloom's own.
        private static readonly string[] kChoicesInMetaJson =
        {
            "draft",
            "nameLocked",
            "a11y_NoEssentialInfoByColor",
            "a11y_NoTextIncludedInAnyImages",
            "hazards",
            "a11yFeatures",
            "a11yLevel",
            "a11yCertifier",
            "internetLimits",
        };

        /// <summary>
        /// Whether somebody who reads or edits one of these books would find a difference between two
        /// states of the collection.
        /// </summary>
        private static bool HasRealChange(string[] states, HashSet<string> books)
        {
            var (code, output, errors) = RunTool(
                "compare/compare-books.mjs",
                states.Append("--json").ToArray()
            );
            if (code != 0)
                throw new ApplicationException(errors);
            var comparison = JObject.Parse(output);
            if (
                comparison["booksAdded"]
                    .Concat(comparison["booksRemoved"])
                    .Any(b => books.Contains((string)b))
            )
                return true;
            return comparison["books"]
                .Where(b =>
                    books.Contains((string)b["book"]) || books.Contains((string)b["renamedFrom"])
                )
                .Any(b =>
                    b["files"]["changed"].Any(file => (string)file != "meta.json")
                    || b["files"]["added"].Any()
                    || b["files"]["removed"].Any()
                    || b["settings"]
                        .Any(s =>
                            (string)s["file"] != "meta.json"
                            || kChoicesInMetaJson.Contains(((string)s["field"]).Split('.')[0])
                        )
                    || b["styles"].Any()
                    || b["audio"]["changed"].Any()
                    || b["layout"]["pages"].Any()
                    || new[] { "text", "pictures", "pages" }.Any(part =>
                        b[part].Children<JProperty>().Any(list => list.Value.Any())
                    )
                );
        }

        /// <summary>Have this Bloom read again some books that changed on the disk.</summary>
        public static void Refresh(IReadOnlyCollection<string> bookFolders)
        {
            // The tool takes that for a mistake, but undoing the making of a book leaves none.
            if (bookFolders.Count == 0)
                return;
            var (code, _, errors) = RunTool(
                "bloom/bloom.mjs",
                new[] { "refresh" }.Concat(bookFolders).ToArray()
            );
            if (code != 0)
                throw new ApplicationException(errors);
        }

        private static (int code, string output, string errors) RunTool(
            string tool,
            params string[] arguments
        )
        {
            var start = new ProcessStartInfo
            {
                // Without a Node of our own, as when a developer runs Bloom, use the one on the PATH.
                FileName = ConnectMyAi.NodePath ?? "node",
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8,
            };
            start.ArgumentList.Add(
                Path.Combine(Path.GetDirectoryName(ConnectMyAi.GuidePath), "tools", tool)
            );
            foreach (var argument in arguments)
                start.ArgumentList.Add(argument);
            using var process = Process.Start(start);
            // Both must be read, or the tool could wait for room to write.
            var errors = process.StandardError.ReadToEndAsync();
            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit();
            return (process.ExitCode, output, errors.Result);
        }
    }
}
