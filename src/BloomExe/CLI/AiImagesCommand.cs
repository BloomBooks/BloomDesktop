using System;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.AiImages;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Properties;
using Bloom.web.controllers;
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
    /// <remarks>See AiImageRuns for how it works.</remarks>
    static class AiImagesCommand
    {
        /// <summary>
        /// Do what the request asks and print the reply. Returns 0 if all of it was done, 2 if the
        /// person must do something first, otherwise 1.
        /// </summary>
        public static async Task<int> Handle(AiImagesParameters options)
        {
            UploadCommand.UseUtf8ConsoleOutput();
            var output = Console.Out;
            // What the rest of Bloom writes there must not get in among the JSON.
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
                var request =
                    JsonConvert.DeserializeObject<AiImagesRequest>(
                        RobustFile.ReadAllText(options.RequestFile)
                    ) ?? throw new AiImageRuns.RefusedException("The request file is empty.");
                AiImageRuns.CheckBookFolder(request);
                var settingsPath = CollectionSettings.GetSettingsFilePath(
                    Path.GetDirectoryName(request.BookFolder)
                );
                switch (request.Action)
                {
                    case "tools":
                    case "estimate":
                    case "run":
                        return await AskEditorAboutCopy(request, settingsPath);
                    case "apply":
                        RefuseIfOpen(new CollectionLock(settingsPath).IsOpenInAnotherBloom());
                        return await InCollection(
                            settingsPath,
                            context =>
                            {
                                var book = context.BookServer.GetBookFromBookInfo(
                                    new BookInfo(
                                        request.BookFolder,
                                        true,
                                        new AlwaysEditSaveContext()
                                    )
                                );
                                // Somebody can have opened it since, and that Bloom does not know of us.
                                RefuseIfOpen(context.IsCollectionOpenInAnotherBloom);
                                return AiImageRuns.Apply(
                                    book,
                                    request.Results,
                                    request.ReplaceChanged
                                );
                            }
                        );
                    default:
                        throw new AiImageRuns.RefusedException(
                            $"\"{request.Action}\" is not an action. It can be: tools, estimate, run, apply."
                        );
                }
            }
            catch (AiImageRuns.RefusedException e)
            {
                return e.ToReply();
            }
            catch (Exception e)
            {
                SIL.Reporting.Logger.WriteError("aiImages failed", e);
                Console.Error.WriteLine(e);
                return new AiImagesReply { Error = e.Message };
            }
        }

        /// <summary>
        /// Refuse to change a book that another Bloom could save its own older copy over.
        /// </summary>
        private static void RefuseIfOpen(bool isOpenInAnotherBloom)
        {
            if (isOpenInAnotherBloom)
                throw new AiImageRuns.RefusedException(
                    "Bloom has this collection open. Ask the person to close Bloom first.",
                    personMustAct: true
                );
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
            var bookCopy = CopyWithItsCollection(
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

        /// <summary>
        /// Copy a book into <paramref name="destination"/>, in a copy of its collection's own files: its
        /// settings, and any style sheet that all its books use. (Without TeamCollectionLink.txt, so the
        /// copy is not in a Team Collection.) Returns the folder of the copy.
        /// </summary>
        internal static string CopyWithItsCollection(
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

            var bookCopy = Path.Combine(collectionCopy, Path.GetFileName(bookFolder));
            Directory.CreateDirectory(bookCopy);
            // Not with BookStorage.CopyDirectory, which would keep a file read-only.
            foreach (var file in Directory.EnumerateFiles(bookFolder))
                RobustFile.Copy(file, Path.Combine(bookCopy, Path.GetFileName(file)));
            // Large, and of no use here. The editor works in the history of the real book.
            var foldersToSkip = new[] { "audio", "video", AiImageEditorApi.kWorkingFolderName };
            foreach (var folder in Directory.EnumerateDirectories(bookFolder))
            {
                var name = Path.GetFileName(folder);
                if (!foldersToSkip.Contains(name, StringComparer.OrdinalIgnoreCase))
                    BookStorage.CopyDirectory(folder, Path.Combine(bookCopy, name));
            }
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
