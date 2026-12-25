using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Bloom.AiImages;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Properties;
using BloomTemp;
using CommandLine;
using L10NSharp;
using Newtonsoft.Json;
using SIL.IO;
using SIL.WritingSystems;

namespace Bloom.CLI
{
    /// <summary>
    /// Has the AI Image Editor's tools work on a book's pictures, with no window:
    /// aiImages "C:\Users\Me\AppData\Local\Temp\request.json"
    /// The file holds an AiImagesRequest. The reply on standard output is an AiImagesReply. Standard
    /// error gets a line "progress 3/12" after each picture.
    /// </summary>
    /// <remarks>
    /// See AiImageRuns for how it works. The API of a running Bloom (external/ai-images) runs this
    /// command for everything but "apply".
    /// </remarks>
    static class AiImagesCommand
    {
        /// <summary>
        /// Do what the request asks and print the reply. Returns 0 if all of it was done, 2 if the
        /// person must do something first, otherwise 1.
        /// </summary>
        public static async Task<int> Handle(AiImagesParameters options)
        {
            // As in CheckBookCommand: not the "OEM" code page, and nothing of what the work itself writes.
            var output = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false))
            {
                AutoFlush = true,
            };
            Console.SetOut(TextWriter.Null);
            var reply = await GetReply(options);
            output.WriteLine(JsonConvert.SerializeObject(reply, Formatting.Indented));
            if (reply.PersonMustAct)
                return 2;
            return reply.Error == null ? 0 : 1;
        }

        /// <summary>
        /// Do what the request asks. Never throws.
        /// </summary>
        private static async Task<AiImagesReply> GetReply(AiImagesParameters options)
        {
            try
            {
                var request = JsonConvert.DeserializeObject<AiImagesRequest>(
                    RobustFile.ReadAllText(options.RequestFile)
                );
                AiImageRuns.CheckBookFolder(request);
                var settingsPath = AiImageRuns.GetCollectionSettingsPath(request.BookFolder);
                switch (request.Action)
                {
                    case "tools":
                    case "estimate":
                    case "run":
                        return await AskEditorAboutCopy(request, settingsPath);
                    case "apply":
                        if (CollectionLock.IsOpenInAnotherBloom(settingsPath))
                            throw new AiImageRuns.RefusedException(
                                "Bloom has this collection open. Have that Bloom do this (external/ai-images)."
                            );
                        return await InCollection(
                            settingsPath,
                            context =>
                                AiImageRuns.Apply(
                                    context.BookServer.GetBookFromBookInfo(
                                        new BookInfo(
                                            request.BookFolder,
                                            true,
                                            new AlwaysEditSaveContext()
                                        )
                                    ),
                                    request.Results
                                )
                        );
                    default:
                        throw new AiImageRuns.RefusedException(
                            $"\"{request.Action}\" is not an action. It can be: tools, estimate, run, apply."
                        );
                }
            }
            catch (AiImageRuns.RefusedException e)
            {
                return new AiImagesReply { Error = e.Message, PersonMustAct = e.PersonMustAct };
            }
            catch (Exception e)
            {
                SIL.Reporting.Logger.WriteError("aiImages failed", e);
                Console.Error.WriteLine(e);
                return new AiImagesReply { Error = e.Message };
            }
        }

        /// <summary>
        /// Have the editor work on a copy of the book, in a copy of its collection's settings, so that a
        /// Bloom that has the collection open is not disturbed.
        /// </summary>
        private static async Task<AiImagesReply> AskEditorAboutCopy(
            AiImagesRequest request,
            string settingsPath
        )
        {
            using var temp = new TemporaryFolder("BloomAiImages-" + Environment.ProcessId);
            var bookCopy = CopyBookWithCollection(
                request.BookFolder,
                settingsPath,
                temp.FolderPath,
                out var settingsCopy
            );
            return await InCollection(
                settingsCopy,
                context =>
                    AiImageRuns.AskEditor(
                        context,
                        request,
                        bookCopy,
                        (done, total) => Console.Error.WriteLine($"progress {done}/{total}")
                    )
            );
        }

        private static readonly string[] kRecordingFolders = { "audio", "video" };

        /// <summary>
        /// Copy a book, without its recordings, and the files of its collection that decide how it looks, to
        /// <paramref name="destination"/>. Returns the folder of the copy.
        /// </summary>
        internal static string CopyBookWithCollection(
            string bookFolder,
            string settingsPath,
            string destination,
            out string settingsCopy
        )
        {
            var collectionCopy = Path.Combine(destination, "collection");
            Directory.CreateDirectory(collectionCopy);
            foreach (
                var file in Directory.EnumerateFiles(Path.GetDirectoryName(settingsPath), "*.css")
            )
                RobustFile.Copy(file, Path.Combine(collectionCopy, Path.GetFileName(file)));
            settingsCopy = Path.Combine(collectionCopy, Path.GetFileName(settingsPath));
            RobustFile.Copy(settingsPath, settingsCopy);
            var bookCopy = Path.Combine(
                collectionCopy,
                Path.GetFileName(Path.TrimEndingDirectorySeparator(bookFolder))
            );
            Directory.CreateDirectory(bookCopy);
            foreach (var file in Directory.EnumerateFiles(bookFolder))
                RobustFile.Copy(file, Path.Combine(bookCopy, Path.GetFileName(file)));
            // The recordings are large, and of no use here.
            foreach (
                var folder in Directory
                    .EnumerateDirectories(bookFolder)
                    .Where(folder => !kRecordingFolders.Contains(Path.GetFileName(folder)))
            )
                BookStorage.CopyDirectory(folder, Path.Combine(bookCopy, Path.GetFileName(folder)));
            return bookCopy;
        }

        /// <summary>
        /// Open a collection, without a window, and do something there.
        /// </summary>
        private static async Task<AiImagesReply> InCollection(
            string settingsPath,
            Func<ProjectContext, AiImagesReply> action
        )
        {
            Program.SetUpErrorHandling();
            using var applicationContainer = new ApplicationContainer();
            LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
            // As in ProcessBookCommand.
            WritingSystem.EnsureSldrInitialized();
            using var projectContext = applicationContainer.CreateProjectContext(
                settingsPath,
                justEnoughForHtmlDialog: true
            );
            Program.SetProjectContext(projectContext);
            // On another thread, because the pages that we load call back into Bloom, and some of those
            // calls may need this one.
            return await Task.Run(() => action(projectContext));
        }
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.
[Verb(
    "aiImages",
    HelpText = "Have the AI Image Editor's tools work on the pictures of a book, with no window."
)]
public class AiImagesParameters
{
    [Value(
        0,
        MetaName = "request",
        HelpText = "A JSON file that says what to do; see AiImagesRequest",
        Required = true
    )]
    public string RequestFile { get; set; }
}
