using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json;
using SIL.IO;

namespace Bloom.AiChat
{
    /// <summary>
    /// The two programs that the Assistant needs beside the person's AI: Node, which runs the tools in assistant-skills,
    /// and Git, with which they keep copies of the person's books. They are too large for Bloom's installer, so the person
    /// downloads them in the Assistant's settings, as one zip from our own server.
    ///
    /// All Blooms on this computer share them. The name of their folder tells the versions, so a Bloom that needs others
    /// gets another folder.
    /// </summary>
    public class AssistantPrograms
    {
        /// <summary>
        /// The environment variable that names a folder to use in place of AppDataPath. It counts only under --e2e.
        /// </summary>
        internal const string kParentFolderVariable = "BLOOM_E2E_ASSISTANT_PROGRAMS";

        // These five are in assistant-programs.json, which build/get-assistant-programs.mjs reads too.
        [JsonProperty("folder")]
        internal string FolderName;

        [JsonProperty("url")]
        internal string Url;

        [JsonProperty("sha256")]
        internal string Sha256;

        /// <summary>How many bytes there are to download.</summary>
        [JsonProperty("size")]
        public long DownloadSize;

        /// <summary>What must be in the folder for both programs to work: themselves and the libraries that they load.</summary>
        [JsonProperty("files")]
        internal string[] Files;

        // Tests replace it.
        internal string ParentFolder =
            (
                Program.RunningE2eTests
                    ? Environment.GetEnvironmentVariable(kParentFolderVariable)
                    : null
            ) ?? ProjectContext.AppDataPath;

        /// <summary>Those that this version of Bloom needs.</summary>
        public static AssistantPrograms Default => _default.Value;

        private static readonly Lazy<AssistantPrograms> _default = new Lazy<AssistantPrograms>(() =>
            JsonConvert.DeserializeObject<AssistantPrograms>(
                RobustFile.ReadAllText(
                    FileLocationUtilities.GetFileDistributedWithApplication(
                        "assistant-programs.json"
                    )
                )
            )
        );

        internal string Folder => Path.Combine(ParentFolder, FolderName);

        /// <summary>The path of Node, also if it is not there.</summary>
        public string NodePath => Path.Combine(Folder, "node", "node.exe");

        /// <summary>Whether both are on this computer now, with all that they need to run.</summary>
        public bool AreInstalled => AreIn(Folder);

        // The snapshot tool finds Git by its place beside Node (see findGit in snapshot.mjs).
        private bool AreIn(string folder) =>
            Files.All(file => RobustFile.Exists(Path.Combine(folder, file)));

        /// <summary>
        /// Download both, and put them in their folder. Throws if that does not work, and then they do not count as installed.
        /// </summary>
        public async Task Install(AiInstaller installer, CancellationToken cancel)
        {
            var zip = await installer.DownloadAndCheckHash(
                Url,
                FolderName + ".zip",
                Sha256,
                cancel
            );
            // Another Bloom can be doing the same.
            var partial = $"{Folder}.{Guid.NewGuid():N}.partial";
            try
            {
                ZipFile.ExtractToDirectory(zip, partial);
                if (!AreIn(partial))
                    throw new ApplicationException("The download does not hold both programs");
                cancel.ThrowIfCancellationRequested();
                if (AreInstalled)
                    return;
                // An antivirus program can have taken one of them away.
                if (Directory.Exists(Folder))
                    RobustIO.DeleteDirectoryAndContents(Folder);
                RobustIO.MoveDirectory(partial, Folder);
            }
            catch (IOException) when (AreInstalled)
            {
                // Another Bloom put them there in this moment.
            }
            finally
            {
                if (Directory.Exists(partial))
                    RobustIO.DeleteDirectoryAndContents(partial);
            }
        }
    }
}
