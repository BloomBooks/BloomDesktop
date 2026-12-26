using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Properties;
using Bloom.TeamCollection;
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
    /// Bloom. Typical command lines:
    /// processBook "C:\Users\Me\Documents\Bloom\My Books\The Moon" "C:\Users\Me\Documents\Bloom\My Books\The Sun"
    /// processBook --json "C:\Users\Me\Documents\Bloom\My Books"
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
        /// What happened to one book. This is also its entry in the --json summary.
        /// </summary>
        internal class BookResult
        {
            /// <summary>The folder we were given.</summary>
            [JsonProperty("bookFolder")]
            public string BookFolder;

            [JsonProperty("ok")]
            public bool Ok;

            /// <summary>Why the book was not processed, or null.</summary>
            [JsonProperty("error")]
            public string Error;

            /// <summary>The page we failed on, or null. None of the pages' new layout was saved.</summary>
            [JsonProperty("failedPage")]
            public PageIdentity FailedPage;

            /// <summary>Where the book is now: saving a book renames its folder to match its title.</summary>
            [JsonProperty("newBookFolder")]
            public string NewBookFolder;

            [JsonProperty("htmPath")]
            public string HtmPath;

            [JsonProperty("pages")]
            public int Pages;

            [JsonProperty("seconds")]
            public double Seconds;

            [JsonIgnore]
            public List<PageTextFit> TextFitProblems = new List<PageTextFit>();

            [JsonProperty("pagesWhereTextDoesNotFit")]
            public List<PageTextFit> PagesWhereTextDoesNotFit =>
                PageTextFit.WhereTextDoesNotFit(TextFitProblems);

            [JsonProperty("pagesNotChecked")]
            public List<PageTextFit> PagesNotChecked => PageTextFit.NotChecked(TextFitProblems);

            /// <summary>
            /// The one line that we print for this book.
            /// </summary>
            public string ToLine()
            {
                if (!Ok)
                {
                    var where = FailedPage == null ? "" : $" on page {FailedPage}";
                    return $"FAILED{where}: {BookFolder}: {Error}";
                }
                var line = $"OK: {NewBookFolder} ({Pages} pages, {Seconds} s)";
                line += PageList("text does not fit on", p => p.Boxes.Any() && !p.ReaderCanScroll);
                line += PageList(
                    "the reader must scroll to see all the text on",
                    p => p.Boxes.Any() && p.ReaderCanScroll
                );
                line += PageList(
                    "could not check whether text fits on",
                    p => p.NotCheckedBecause != null
                );
                return line;
            }

            // "; <what> page 3, 5" for the pages that match, or "" when there are none.
            private string PageList(string what, Func<PageTextFit, bool> match)
            {
                var pages = TextFitProblems.Where(match).Select(p => p.Page.ToString()).ToList();
                return pages.Count == 0 ? "" : $"; {what} page {string.Join(", ", pages)}";
            }
        }

        /// <summary>
        /// Process the books, reporting on each as we go. Returns 0 if every one was processed,
        /// otherwise 1.
        /// </summary>
        public static async Task<int> Handle(ProcessBookParameters options)
        {
            var output = CommandOutput.TakeStandardOutput();
            // With --json, standard output holds nothing but the JSON.
            var lines = options.Json ? Console.Error : output;

            var results = new List<BookResult>();
            try
            {
                var booksByCollection = FindBooks(options.Paths, options.CollectionPath, results);
                foreach (var failure in results)
                    lines.WriteLine(failure.ToLine());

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
                            result =>
                            {
                                results.Add(result);
                                lines.WriteLine(result.ToLine());
                            }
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
            if (options.Json)
            {
                output.WriteLine(
                    JsonConvert.SerializeObject(
                        new { ok = allOk, books = results },
                        Formatting.Indented
                    )
                );
            }
            return allOk ? 0 : 1;
        }

        /// <summary>
        /// Work out which books the user means by <paramref name="paths"/>, each the folder of a book,
        /// the folder of a collection (all its books) or a .bloomCollection file. Returns the book
        /// folders by the path of the .bloomCollection file whose settings they need. Adds a result to
        /// <paramref name="failures"/> for each path that we can't use.
        /// </summary>
        /// <param name="collectionPath">If not empty, the .bloomCollection file to use for every book,
        /// in place of the one beside its folder</param>
        internal static Dictionary<string, List<string>> FindBooks(
            IEnumerable<string> paths,
            string collectionPath,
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

                if (!Directory.Exists(folder))
                {
                    Fail("there is no such folder");
                    continue;
                }
                var isCollection = CollectionSettings.GetSettingsFilePath(folder) != null;
                var books = isCollection
                    ? Directory.EnumerateDirectories(folder).Where(BookInfo.IsBookFolder).ToList()
                    : new List<string> { folder };
                if (!isCollection && !BookInfo.IsBookFolder(folder))
                {
                    Fail("this is not the folder of a book or of a collection");
                    continue;
                }
                if (books.Count == 0)
                {
                    Fail("this collection has no books");
                    continue;
                }
                var collectionFolder = isCollection ? folder : Path.GetDirectoryName(folder);
                var settingsPath = string.IsNullOrEmpty(collectionPath)
                    ? CollectionSettings.GetSettingsFilePath(collectionFolder)
                    : Path.GetFullPath(collectionPath);
                if (settingsPath == null || !RobustFile.Exists(settingsPath))
                {
                    Fail(
                        settingsPath == null
                            ? "there is no .bloomCollection file beside this book's folder. Say which collection's settings to use with --collectionPath"
                            : $"there is no such file as {settingsPath}"
                    );
                    continue;
                }
                if (
                    TeamCollectionManager.IsTeamCollectionFolder(collectionFolder)
                    || TeamCollectionManager.IsTeamCollectionFolder(
                        Path.GetDirectoryName(settingsPath)
                    )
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
        /// Open one collection, without a window, and process some books with its settings.
        /// </summary>
        /// <param name="report">called with the result of each book as soon as it is known</param>
        private static async Task ProcessBooksInCollection(
            ApplicationContainer applicationContainer,
            string settingsPath,
            List<string> bookFolders,
            Action<BookResult> report
        )
        {
            void FailAll(string why)
            {
                foreach (var folder in bookFolders)
                    report(new BookResult { BookFolder = folder, Error = why });
            }

            if (CollectionLock.IsOpenInAnotherBloom(settingsPath))
            {
                FailAll(kOpenInBloom);
                return;
            }

            ProjectContext projectContext;
            try
            {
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
                    if (
                        projectContext.IsCollectionOpenInAnotherBloom
                        || IsOwnCollectionOpenInBloom(folder, settingsPath)
                    )
                    {
                        report(new BookResult { BookFolder = folder, Error = kOpenInBloom });
                        continue;
                    }
                    // On another thread, because the pages being laid out call back into Bloom, and some
                    // of those calls may need this one.
                    report(await Task.Run(() => ProcessOneBook(projectContext, folder)));
                }
            }
        }

        /// <summary>
        /// Whether a Bloom has the collection open that this book is in, when that is another collection
        /// than the one whose settings we use (--collectionPath).
        /// </summary>
        internal static bool IsOwnCollectionOpenInBloom(string bookFolder, string settingsPath)
        {
            var ownSettingsPath = CollectionSettings.GetSettingsFilePath(
                Path.GetDirectoryName(bookFolder)
            );
            return ownSettingsPath != null
                && !ownSettingsPath.Equals(settingsPath, StringComparison.OrdinalIgnoreCase)
                && CollectionLock.IsOpenInAnotherBloom(ownSettingsPath);
        }

        /// <summary>
        /// Process one book, and say what happened. Never throws.
        /// </summary>
        private static BookResult ProcessOneBook(ProjectContext projectContext, string folder)
        {
            var result = new BookResult { BookFolder = folder, NewBookFolder = folder };
            var timer = Stopwatch.StartNew();
            try
            {
                // We already know that this is not a Team Collection, so there is no checkout to respect.
                var book = projectContext.BookServer.GetBookFromBookInfo(
                    new BookInfo(folder, true, new AlwaysEditSaveContext())
                );
                try
                {
                    result.Pages = BookProcessor.ProcessBook(
                        book,
                        textFitProblems: result.TextFitProblems
                    );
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
                result.Ok = string.IsNullOrEmpty(bookErrors);
                if (!result.Ok)
                    result.Error =
                        "Bloom found errors in the book, so it did not lay out the pages: "
                        + bookErrors;
            }
            catch (Exception e)
            {
                SIL.Reporting.Logger.WriteError("processBook failed for " + folder, e);
                result.Error = e.Message;
                result.FailedPage = (e as PageProcessingException)?.Page;
            }
            result.Seconds = Math.Round(timer.Elapsed.TotalSeconds, 1);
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

    [Option(
        "collectionPath",
        HelpText = "The .bloomCollection file whose settings to use, for books that are not in a collection",
        Required = false
    )]
    public string CollectionPath { get; set; }

    [Option(
        "json",
        HelpText = "Print a summary in JSON on standard output, and everything else on standard error",
        Required = false
    )]
    public bool Json { get; set; }
}
