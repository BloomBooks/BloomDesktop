using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Properties;
using Bloom.web.controllers;
using Bloom.WebLibraryIntegration;
using CommandLine;
using L10NSharp;
using Newtonsoft.Json;
using SIL.IO;
using SIL.WritingSystems;

namespace Bloom.CLI
{
    /// <summary>
    /// Finishes books whose files a program has changed: brings each one up to date, lays out every
    /// page in an off-screen browser, and saves it. This is what external/process-book does in a
    /// running Bloom, and "Update Book" on the Collection tab, but with no window and no running
    /// Bloom. Prints what happened to each book, in JSON. Typical command lines:
    /// processBook "C:\Users\Me\Documents\Bloom\My Books\The Moon" "C:\Users\Me\Documents\Bloom\My Books\The Sun"
    /// processBook "C:\Users\Me\Documents\Bloom\My Books"
    /// </summary>
    /// <remarks>
    /// Each book is processed with the settings of the collection it is in. We never touch a Team
    /// Collection, because saving a book there without checking it out loses the work or the
    /// team's copy of it. Nor do we touch a collection that a running Bloom has open, because that
    /// Bloom could save its own older copy of a book over ours.
    /// </remarks>
    static class ProcessBookCommand
    {
        /// <summary>
        /// What happened to one book. This is also its entry in the JSON that we print.
        /// </summary>
        internal class BookResult
        {
            /// <summary>The folder we were given.</summary>
            public string BookFolder;

            public bool Ok => Error == null;

            /// <summary>Why the book was not processed, or null.</summary>
            public string Error;

            /// <summary>Where the book is now: saving a book renames its folder to match its title.</summary>
            public string NewBookFolder;

            public string HtmPath;
            public int Pages;
        }

        /// <summary>
        /// Process the books, and print what happened to each. Returns 0 if every one was processed,
        /// otherwise 1.
        /// </summary>
        public static async Task<int> Handle(ProcessBookParameters options)
        {
            UploadCommand.UseUtf8ConsoleOutput();
            var output = Console.Out;
            // Processing a book writes many lines for the developers' terminal. They are also in
            // Bloom's log, and must not get in among the JSON.
            Console.SetOut(TextWriter.Null);

            var results = new List<BookResult>();
            try
            {
                var booksByCollection = FindBooks(options.Paths, results);

                Program.SetUpErrorHandling();
                using (var applicationContainer = new ApplicationContainer())
                {
                    LocalizationManager.SetUILanguage(Settings.Default.UserInterfaceLanguage);
                    // As in CreateArtifactsCommand, bringing a book up to date may need this.
                    WritingSystem.EnsureSldrInitialized();
                    foreach (var collection in booksByCollection)
                    {
                        await ProcessBooksInCollection(
                            applicationContainer,
                            collection.Key,
                            collection.Value,
                            results
                        );
                    }
                }
            }
            catch (Exception e)
            {
                // Not one book's failure: there is something we could not even start.
                Console.Error.WriteLine(e);
                results.Add(new BookResult { Error = e.Message });
            }

            var allOk = results.Count > 0 && results.All(r => r.Ok);
            output.WriteLine(
                JsonConvert.SerializeObject(
                    new { Ok = allOk, Books = results },
                    Formatting.Indented,
                    CollectionSettingsApi.kCamelCaseSettings
                )
            );
            return allOk ? 0 : 1;
        }

        /// <summary>
        /// Work out which books the user means by <paramref name="paths"/>, each the folder of a book,
        /// the folder of a collection (all its books) or a .bloomCollection file. Returns the book
        /// folders by the path of the .bloomCollection file whose settings they need. Adds a result to
        /// <paramref name="failures"/> for each path that we can't use.
        /// </summary>
        internal static Dictionary<string, List<string>> FindBooks(
            IEnumerable<string> paths,
            List<BookResult> failures
        )
        {
            var result = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
            foreach (var path in paths)
            {
                var folder = Path.TrimEndingDirectorySeparator(Path.GetFullPath(path));
                if (RobustFile.Exists(folder))
                    folder = Path.GetDirectoryName(folder); // presumably a .bloomCollection or .htm file

                void Fail(string why) =>
                    failures.Add(new BookResult { BookFolder = folder, Error = why });

                var settingsPath = CollectionSettings.GetSettingsFilePath(folder);
                var books = (
                    settingsPath == null ? new[] { folder } : Directory.EnumerateDirectories(folder)
                )
                    // Without the meta.json, a folder of some web page and its pictures would do, and
                    // processing it would shrink the pictures.
                    .Where(f =>
                        CommandLineBookUploader.IsBookFolder(f)
                        && RobustFile.Exists(Path.Combine(f, BookInfo.MetaDataFileName))
                    )
                    .ToList();
                if (books.Count == 0)
                {
                    Fail(
                        "there is no book here (a folder with an .htm file and a meta.json), and no collection with books"
                    );
                    continue;
                }
                settingsPath ??= CollectionSettings.GetSettingsFilePath(
                    Path.GetDirectoryName(folder)
                );
                if (settingsPath == null)
                {
                    Fail("there is no .bloomCollection file beside this book's folder");
                    continue;
                }
                if (
                    CollectionChooserApi.IsTeamCollectionFolder(Path.GetDirectoryName(settingsPath))
                )
                {
                    Fail(
                        "this is in a Team Collection. Check the book out in Bloom, and work on it there"
                    );
                    continue;
                }

                if (!result.TryGetValue(settingsPath, out var booksSoFar))
                    result[settingsPath] = booksSoFar = new List<string>();
                booksSoFar.AddRange(books.Except(booksSoFar, StringComparer.OrdinalIgnoreCase));
            }
            return result;
        }

        private const string kOpenInBloom =
            "Bloom has this collection open. Close Bloom first, or have that Bloom process the book (external/process-book)";

        /// <summary>
        /// Open one collection, without a window, and process some of its books. Adds what happened to
        /// each to <paramref name="results"/>.
        /// </summary>
        private static async Task ProcessBooksInCollection(
            ApplicationContainer applicationContainer,
            string settingsPath,
            List<string> bookFolders,
            List<BookResult> results
        )
        {
            void FailAll(string why) =>
                results.AddRange(
                    bookFolders.Select(f => new BookResult { BookFolder = f, Error = why })
                );

            ProjectContext projectContext;
            try
            {
                if (new CollectionLock(settingsPath).IsOpenInAnotherBloom())
                {
                    FailAll(kOpenInBloom);
                    return;
                }
                // justEnoughForHtmlDialog leaves out the main window, which we have no use for. If we
                // made it, it would go on to select a book and bring that up to date.
                projectContext = applicationContainer.CreateProjectContext(
                    settingsPath,
                    justEnoughForHtmlDialog: true
                );
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e);
                FailAll("Bloom could not open the collection: " + e.Message);
                return;
            }
            using (projectContext)
            {
                Program.SetProjectContext(projectContext);
                foreach (var folder in bookFolders)
                {
                    // Somebody can open it while we are at work, and that Bloom does not know of us.
                    if (projectContext.IsCollectionOpenInAnotherBloom)
                    {
                        results.Add(new BookResult { BookFolder = folder, Error = kOpenInBloom });
                        continue;
                    }
                    // On another thread, because the pages being laid out call back into Bloom, and some
                    // of those calls may need this one.
                    results.Add(await Task.Run(() => ProcessOneBook(projectContext, folder)));
                }
            }
        }

        /// <summary>
        /// Process one book, and say what happened. Never throws.
        /// </summary>
        internal static BookResult ProcessOneBook(ProjectContext projectContext, string folder)
        {
            var result = new BookResult { BookFolder = folder, NewBookFolder = folder };
            try
            {
                // Every step that brings a book up to date saves it, and spends seconds on trying again.
                if (RobustIO.IsFileLocked(BookStorage.FindBookHtmlInFolder(folder)))
                    throw new ApplicationException(
                        "Bloom cannot write to this book's .htm file. It is read-only, or some program has it open"
                    );
                // We already know that this is not a Team Collection, so there is no checkout to respect.
                var book = projectContext.BookServer.GetBookFromBookInfo(
                    new BookInfo(folder, true, new AlwaysEditSaveContext())
                );
                try
                {
                    result.Pages = BookProcessor.ProcessBook(book);
                }
                finally
                {
                    // Even a book that failed may have been renamed, since the whole-book update that
                    // comes before the pages also saves.
                    result.NewBookFolder = book.FolderPath;
                    result.HtmPath = book.GetPathHtmlFile();
                }
                // ProcessBook does not throw when it finds that the book itself has errors.
                var bookErrors = book.CheckForErrors();
                if (!string.IsNullOrEmpty(bookErrors))
                    result.Error =
                        "Bloom found errors in the book, so it did not lay out the pages: "
                        + bookErrors;
            }
            catch (Exception e)
            {
                SIL.Reporting.Logger.WriteError("processBook failed for " + folder, e);
                result.Error = e.Message;
            }
            return result;
        }
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.
[Verb(
    "processBook",
    HelpText = "Finish books after their files were changed: bring them up to date and lay out every page, as Update Book does."
)]
public class ProcessBookParameters
{
    [Value(
        0,
        MetaName = "path",
        HelpText = "The folders of the books, or the folder of a collection to process all its books",
        Required = true
    )]
    public IEnumerable<string> Paths { get; set; }
}
