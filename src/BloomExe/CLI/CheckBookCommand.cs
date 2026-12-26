using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Bloom.Book;
using Bloom.Collection;
using Bloom.SafeXml;
using Bloom.SubscriptionAndFeatures;
using BloomTemp;
using CommandLine;
using Newtonsoft.Json;
using SIL.IO;

namespace Bloom.CLI
{
    /// <summary>
    /// Says what a reader would get if a book were published now for phones and bloomlibrary.org: which
    /// pages Bloom would leave out and why, and which languages show on each page. Works on a temporary
    /// copy, so the book itself is not touched, and needs no window and no running Bloom:
    /// checkBook "C:\Users\Me\Documents\Bloom\My Books\The Moon"
    /// </summary>
    /// <remarks>
    /// This is for a person's AI, or any other program, that has added a page or a language to a book.
    /// Publishing leaves some pages out, and the book's files give no sign of it. For example, a page
    /// whose only text is French, with no picture or video, is not published unless French is ticked
    /// under Text Languages in the Publish tab, and neither is a page of a kind for which the
    /// collection's subscription is too low. The program can tell the person, or put it right.
    ///
    /// CreateArtifactsCommand makes the published book. This command compares that with the original,
    /// and gives the reason for each missing page from Bloom's own rules.
    ///
    /// Publishing changes things that belong to the whole program, such as which book's files
    /// BloomServer looks in, so a running Bloom does it only in its Publish tab. In a process of its own
    /// it can happen whatever the user is doing.
    /// </remarks>
    static class CheckBookCommand
    {
        /// <summary>One page of the book, not counting front and back matter.</summary>
        internal class PageReport
        {
            /// <summary>The number printed on the page.</summary>
            [JsonProperty("page")]
            public string Number;

            [JsonProperty("id")]
            public string Id;

            /// <summary>The languages that a reader sees at first, or null if the page is left out.</summary>
            [JsonProperty("shows", NullValueHandling = NullValueHandling.Ignore)]
            public string[] Shows;

            /// <summary>All the languages that the page has text in.</summary>
            [JsonProperty("languagesWithText")]
            public string[] LanguagesWithText;

            /// <summary>Why Bloom leaves the page out, or null if it does not.</summary>
            [JsonProperty("why", NullValueHandling = NullValueHandling.Ignore)]
            public string WhyDropped;
        }

        /// <summary>The answer. This is also the --json output.</summary>
        internal class Report
        {
            [JsonProperty("error", NullValueHandling = NullValueHandling.Ignore)]
            public string Error;

            /// <summary>
            /// Why the Publish tab would refuse to publish the book at all, or null if it would not.
            /// </summary>
            [JsonProperty("cannotPublish", NullValueHandling = NullValueHandling.Ignore)]
            public string CannotPublish;

            /// <summary>0 if Bloom could publish the book, otherwise 1.</summary>
            [JsonIgnore]
            public int ExitCode => Error == null && CannotPublish == null ? 0 : 1;

            [JsonProperty("bloomVersion")]
            public string BloomVersion = Shell.GetShortVersionInfo();

            /// <summary>The pages that a reader gets.</summary>
            [JsonProperty("pages")]
            public List<PageReport> Pages = new List<PageReport>();

            /// <summary>The pages that Bloom leaves out.</summary>
            [JsonProperty("dropped")]
            public List<PageReport> Dropped = new List<PageReport>();

            [JsonProperty("languagesInBook")]
            public string[] LanguagesInBook =>
                Sorted(Pages.Concat(Dropped).SelectMany(p => p.LanguagesWithText));

            /// <summary>The languages that a reader can choose.</summary>
            [JsonProperty("languagesPublished")]
            public string[] LanguagesPublished = Array.Empty<string>();

            [JsonProperty("fontProblems", NullValueHandling = NullValueHandling.Ignore)]
            public string FontProblems;
        }

        /// <summary>Each of these language tags once, in order.</summary>
        private static string[] Sorted(IEnumerable<string> tags) =>
            tags.Distinct().OrderBy(tag => tag, StringComparer.Ordinal).ToArray();

        /// <summary>
        /// Check the book and print the report. Returns 0 if Bloom could publish the book, otherwise 1.
        /// </summary>
        public static Task<int> Handle(CheckBookParameters options)
        {
            var output = CommandOutput.TakeStandardOutput();
            Report report;
            try
            {
                report = CheckBook(
                    Path.TrimEndingDirectorySeparator(Path.GetFullPath(options.BookFolder))
                );
            }
            catch (Exception e)
            {
                Console.Error.WriteLine(e);
                report = new Report { Error = e.Message };
            }
            output.WriteLine(JsonConvert.SerializeObject(report, Formatting.Indented));
            return Task.FromResult(report.ExitCode);
        }

        /// <summary>
        /// Have Bloom publish a copy of the book, and compare what comes out with the book.
        /// </summary>
        private static Report CheckBook(string bookFolder)
        {
            var collectionFolder = Path.GetDirectoryName(bookFolder);
            var settingsPath = BookInfo.IsBookFolder(bookFolder)
                ? CollectionSettings.GetSettingsFilePath(collectionFolder)
                : null;
            if (settingsPath == null)
                throw new ApplicationException(
                    $"{bookFolder} is not the folder of a book in a collection"
                );
            var source = new HtmlDom(
                XmlHtmlConverter.GetXmlDomFromHtmlFile(BookStorage.FindBookHtmlInFolder(bookFolder))
            );

            using (var temp = new TemporaryFolder("BloomCheckBook-" + Environment.ProcessId))
            {
                // Bloom brings a book up to date before it publishes it, so it gets a copy.
                var bookCopy = BookCopy.WithItsCollection(
                    bookFolder,
                    settingsPath,
                    temp.FolderPath,
                    out var settingsCopy
                );

                var publishedFolder = Path.Combine(temp.FolderPath, "published");
                var fontsPath = Path.Combine(temp.FolderPath, "fonts.txt");
                var exitCode = CreateArtifactsCommand.HandleInternal(
                    new CreateArtifactsParameters
                    {
                        BookPath = bookCopy,
                        CollectionPath = settingsCopy,
                        BloomDigitalOutputPath = publishedFolder,
                        ProblemFontsPath = fontsPath,
                        NoAnalytics = true,
                        Testing = true,
                    }
                );
                var publishedPath = Path.Combine(publishedFolder, "index.htm");
                if (!RobustFile.Exists(publishedPath))
                    throw new ApplicationException(
                        $"Bloom could not publish the book ({exitCode}). Its log has the details"
                    );
                var settings = new CollectionSettings(settingsCopy);
                var isDerivative = new BookData(source, settings, null).BookIsDerivative();
                var report = Compare(
                    source,
                    new HtmlDom(XmlHtmlConverter.GetXmlDomFromHtmlFile(publishedPath)),
                    settings.Subscription,
                    isDerivative
                );
                report.CannotPublish = WhyCannotPublish(
                    source,
                    settings.Subscription,
                    isDerivative || new BookInfo(bookCopy, false).IsPlayground
                );
                if (RobustFile.Exists(fontsPath))
                    report.FontProblems = RobustFile.ReadAllText(fontsPath).Trim();
                return report;
            }
        }

        /// <summary>
        /// Why the Publish tab would refuse to publish a book at all, or null if it would not. See
        /// PublishModel.GetFeaturePreventingPublishingOrNull.
        /// </summary>
        /// <param name="mayUseEverything">true for a translation of another book, and for the Playground</param>
        internal static string WhyCannotPublish(
            HtmlDom source,
            Subscription subscription,
            bool mayUseEverything
        )
        {
            var feature = mayUseEverything
                ? null
                : FeatureStatus.GetFirstFeatureThatIsInvalidForNewBooks(
                    subscription,
                    source.RawDom
                );
            return feature == null
                ? null
                : $"Page {feature.FirstPageNumber} uses {feature.FeatureName}, for which this collection needs a {feature.SubscriptionTier} subscription.";
        }

        /// <summary>
        /// Compare the pages of a book with the pages of what Bloom published from it.
        /// </summary>
        internal static Report Compare(
            HtmlDom source,
            HtmlDom published,
            Subscription subscription,
            bool isDerivative
        )
        {
            var publishedPages = published
                .GetPageElements()
                .ToDictionary(page => page.GetAttribute("id"));
            var report = new Report
            {
                LanguagesPublished = Sorted(
                    publishedPages
                        .Values.Where(page => !page.HasAttribute("data-xmatter-page"))
                        .SelectMany(page => LanguagesWithText(page))
                ),
            };
            foreach (var page in source.GetPageElements())
            {
                if (page.HasAttribute("data-xmatter-page"))
                    continue;
                var pageReport = new PageReport
                {
                    Number = page.GetAttribute("data-page-number"),
                    Id = page.GetAttribute("id"),
                    LanguagesWithText = LanguagesWithText(page),
                };
                if (publishedPages.TryGetValue(pageReport.Id, out var publishedPage))
                {
                    pageReport.Shows = LanguagesWithText(publishedPage, onlyVisible: true);
                    report.Pages.Add(pageReport);
                }
                else
                {
                    pageReport.WhyDropped = WhyDropped(
                        page,
                        pageReport,
                        subscription,
                        isDerivative
                    );
                    report.Dropped.Add(pageReport);
                }
            }
            return report;
        }

        /// <summary>
        /// Why publishing leaves out a page. The order is that in which BloomPubMaker removes pages:
        /// Book.RemoveNonPublishablePages, its ProcessQuizzes,
        /// PublishHelper.RemovePagesByFeatureSystem, Book.RemoveBlankPages.
        /// </summary>
        private static string WhyDropped(
            SafeXmlElement page,
            PageReport report,
            Subscription subscription,
            bool isDerivative
        )
        {
            if (page.HasClass("bloom-noreader"))
                return "The page is marked as not for readers, as instructions to translators are.";
            if (page.HasClass("questions"))
                return "Its questions are published as a quiz instead.";
            switch (
                FeatureStatus.ShouldPageBeRemovedForPublishing(
                    page,
                    subscription,
                    isDerivative,
                    PublishingMediums.BloomPub
                )
            )
            {
                case FeatureStatus.ReasonForRemoval.InsufficientSubscription:
                    return "The page uses something that needs a higher Bloom subscription than this collection has.";
                case FeatureStatus.ReasonForRemoval.UnsupportedMedium:
                    return "The page uses something that does not work on phones or bloomlibrary.org.";
            }
            if (report.LanguagesWithText.Length == 0)
                return "The page has no text, picture or video.";
            return $"The page has no picture or video, and its text is only in {string.Join(", ", report.LanguagesWithText)}, which is not chosen for publishing. See Text Languages in Bloom's Publish tab.";
        }

        /// <summary>
        /// The languages of the text boxes on <paramref name="page"/> that have text, sorted.
        /// </summary>
        private static string[] LanguagesWithText(SafeXmlElement page, bool onlyVisible = false) =>
            Sorted(
                page.SafeSelectNodes(".//div[contains(@class, 'bloom-editable') and @lang]")
                    .Cast<SafeXmlElement>()
                    .Where(box => !onlyVisible || box.HasClass("bloom-visibility-code-on"))
                    .Where(box => !string.IsNullOrWhiteSpace(box.InnerText))
                    .Select(box => box.GetAttribute("lang"))
                    // "z" is the empty box that new languages are copied from, and "*" is no language.
                    .Where(tag => tag.Length > 1)
            );
    }
}

// Used with https://github.com/gsscoder/commandline, which we get via nuget.
[Verb(
    "checkBook",
    HelpText = "Say, in JSON, which pages and languages a reader would get if the book were published now for phones and bloomlibrary.org. Does not change the book."
)]
public class CheckBookParameters
{
    [Value(
        0,
        MetaName = "path",
        HelpText = "The folder of the book, which must be in a collection",
        Required = true
    )]
    public string BookFolder { get; set; }
}
