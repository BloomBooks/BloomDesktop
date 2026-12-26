using System;
using System.IO;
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
            var bookCopy = BookCopy.WithItsCollection(
                request.BookFolder,
                settingsPath,
                temp.FolderPath,
                out var settingsCopy,
                // Large, and of no use here. The editor works in the history of the real book.
                "audio",
                "video",
                AiImageEditorApi.kWorkingFolderName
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
