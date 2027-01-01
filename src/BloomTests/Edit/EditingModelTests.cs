using System;
using System.Linq;
using System.Reflection;
using Bloom;
using Bloom.Book;
using Bloom.Collection;
using Bloom.Edit;
using Bloom.SafeXml;
using Bloom.Utils;
using BloomTests.Utils;
using Moq;
using NUnit.Framework;
using SIL.Reflection;

namespace BloomTests.Edit
{
    [TestFixture]
    public class EditingModelTests
    {
        /// <summary>
        /// Build a page containing one img per given src, and return the src of the img that
        /// UpdateMetaData's XPath would pick for <paramref name="wantedFileName"/>, or null.
        /// </summary>
        private static string FindSrcMatchedFor(string wantedFileName, params string[] srcsOnPage)
        {
            var doc = SafeXmlDocument.Create();
            doc.LoadXml(
                "<div class='bloom-page'>"
                    + string.Join("", srcsOnPage.Select(s => $"<img src=\"{s}\"/>"))
                    + "</div>"
            );
            // Sanity check: the page really does hold the images we think it does, so a null
            // result below means the XPath missed, not that the fixture was empty.
            Assert.That(
                doc.DocumentElement.SafeSelectNodes(".//img").Length,
                Is.EqualTo(srcsOnPage.Length),
                "test setup: expected every img to be in the page"
            );

            var match = UrlPathString.CreateFromUnencodedString(wantedFileName).UrlEncoded;
            var found = doc
                .DocumentElement.SafeSelectNodes(EditingModel.MakeImgWithSrcXPath(match))
                .Cast<SafeXmlElement>()
                .FirstOrDefault();
            return found?.GetAttribute("src");
        }

        /// <summary>
        /// MergeCurrentPageThenSave cannot see inside the action it is given, so the action has to
        /// declare whether it changes the book -- and the DEFAULT has to be "yes".
        ///
        /// This is not a style preference. Getting it wrong in the "yes" direction costs a write
        /// that was not needed. Getting it wrong in the "no" direction means the action runs, the
        /// screen shows the result, and nothing is written: the merge marks the book dirty only
        /// when the page's own content changed, so a command used on a page the user never typed on
        /// leaves the book looking clean at the moment the action makes it dirty. That is how
        /// changing the page size, choosing a different layout and setting the copyright quietly
        /// failed to reach disk. Flipping this default would bring all of that back at once, in
        /// every caller, silently -- hence a test on the default itself.
        /// </summary>
        [Test]
        public void MergeCurrentPageThenSave_ActionChangesTheBook_DefaultsToTrue()
        {
            var parameter = typeof(EditingModel)
                .GetMethod(nameof(EditingModel.MergeCurrentPageThenSave))
                .GetParameters()
                .SingleOrDefault(p => p.Name == "actionChangesTheBook");

            Assert.That(
                parameter,
                Is.Not.Null,
                "test setup: MergeCurrentPageThenSave should still have an actionChangesTheBook parameter"
            );
            Assert.That(
                parameter.HasDefaultValue,
                Is.True,
                "actionChangesTheBook should be optional, so that a new caller gets the safe answer without thinking about it"
            );
            Assert.That(
                parameter.DefaultValue,
                Is.True,
                "actionChangesTheBook must default to TRUE: a caller that changes the book and does not say so has its change written nowhere"
            );
        }

        [Test]
        public void ImgWithSrcXPath_PlainSrc_Matches()
        {
            Assert.That(FindSrcMatchedFor("cat.png", "cat.png"), Is.EqualTo("cat.png"));
        }

        /// <summary>
        /// The reason this XPath was widened: a src usually carries a query string as well as the
        /// file name, and matching the src exactly found nothing on exactly those pages, so
        /// editing the image's copyright silently did nothing.
        /// </summary>
        [TestCase("cat.png?transparent=yes")]
        [TestCase("cat.png?thumbnail=1")]
        [TestCase("cat.png?12345")]
        public void ImgWithSrcXPath_SrcHasQueryString_StillMatches(string srcOnPage)
        {
            Assert.That(FindSrcMatchedFor("cat.png", srcOnPage), Is.EqualTo(srcOnPage));
        }

        /// <summary>
        /// Requiring the '?' is what stops the widened match from grabbing a different file whose
        /// name merely begins with the same characters.
        /// </summary>
        [Test]
        public void ImgWithSrcXPath_DifferentFileWithSamePrefix_DoesNotMatch()
        {
            Assert.That(FindSrcMatchedFor("cat.png", "cat2.png"), Is.Null);
            Assert.That(
                FindSrcMatchedFor("cat.png", "cat2.png", "cat.png?transparent=yes"),
                Is.EqualTo("cat.png?transparent=yes"),
                "it should skip the look-alike and find the real one"
            );
        }

        /// <summary>
        /// BL-16669: the name we search for is the encoded form, so a file whose name contains a
        /// literal '%' has to match the encoded src that ChangePicture wrote for it.
        /// </summary>
        [Test]
        public void ImgWithSrcXPath_FileNameContainsPercentEscape_Matches()
        {
            Assert.That(
                FindSrcMatchedFor("photo%41.png", "photo%2541.png?transparent=yes"),
                Is.EqualTo("photo%2541.png?transparent=yes")
            );
            // ...and must not match the name the old bug produced.
            Assert.That(FindSrcMatchedFor("photo%41.png", "photoA.png"), Is.Null);
        }

        /// <summary>
        /// An apostrophe would end the XPath string literal if it reached it unescaped; UrlEncoded
        /// turns it into %27 first, so the query stays well-formed.
        /// </summary>
        [Test]
        public void ImgWithSrcXPath_FileNameContainsApostrophe_DoesNotBreakTheQuery()
        {
            Assert.That(
                FindSrcMatchedFor("bob's cat.png", "bob%27s%20cat.png"),
                Is.EqualTo("bob%27s%20cat.png")
            );
        }

        // What a save does, case by case. See EditingModel.DecideSaveScope.
        private static EditingModel.SaveScope Scope(
            bool haveSelectedBook = true,
            bool selectedBookIsTheOneDisplayed = true,
            bool discardingForExternalChange = false,
            bool havePageToSave = true,
            bool editing = true
        ) =>
            EditingModel.DecideSaveScope(
                haveSelectedBook,
                selectedBookIsTheOneDisplayed,
                discardingForExternalChange,
                havePageToSave,
                editing
            );

        [Test]
        public void DecideSaveScope_PageBeingEdited_MergesThePageAndWrites()
        {
            Assert.That(Scope(), Is.EqualTo(EditingModel.SaveScope.PageAndBook));
        }

        [Test]
        public void DecideSaveScope_NoPageLoaded_StillWritesTheBook()
        {
            // No page is not a reason to leave anything else that is waiting unwritten.
            Assert.That(Scope(havePageToSave: false), Is.EqualTo(EditingModel.SaveScope.BookOnly));
        }

        [Test]
        public void DecideSaveScope_MidNavigation_WritesTheBookWithoutMerging()
        {
            // The page we left was merged when the navigation began.
            Assert.That(Scope(editing: false), Is.EqualTo(EditingModel.SaveScope.BookOnly));
        }

        [Test]
        public void DecideSaveScope_NoBook_WritesNothing()
        {
            Assert.That(
                Scope(haveSelectedBook: false, selectedBookIsTheOneDisplayed: false),
                Is.EqualTo(EditingModel.SaveScope.Nothing)
            );
        }

        [Test]
        public void DecideSaveScope_BetweenBooks_WritesNothing()
        {
            // The pending-write flags still belong to the book we are leaving; applying them to
            // the newly selected one would be wrong.
            Assert.That(
                Scope(selectedBookIsTheOneDisplayed: false),
                Is.EqualTo(EditingModel.SaveScope.Nothing)
            );
        }

        [Test]
        public void DecideSaveScope_AnotherProgramReplacedTheBook_WritesNothing()
        {
            // Writing would overwrite what that program put on disk.
            Assert.That(
                Scope(discardingForExternalChange: true, havePageToSave: false),
                Is.EqualTo(EditingModel.SaveScope.Nothing)
            );
        }

        /// <summary>
        /// An EditingModel built from fresh collaborators, listening to <paramref name="bookSelection"/>.
        /// It has no servers: neither the model's nor the view's constructor uses them, and making
        /// one would replace the server that the static BloomServer and BloomWebSocketServer
        /// references give to later tests.
        /// </summary>
        internal static EditingModel CreateModel(BookSelection bookSelection)
        {
            return new EditingModel(
                bookSelection,
                new PageSelection(),
                new TemplateInsertionCommand(),
                new PageListChangedEvent(),
                new RelocatePageEvent(),
                new BookRefreshEvent(),
                new PageRefreshEvent(),
                new SelectedTabChangedEvent(),
                new SelectedTabAboutToChangeEvent(),
                new CollectionClosing(),
                new LocalizationChangedEvent(),
                new CollectionSettings(),
                null,
                null,
                null
            );
        }

        /// <summary>
        /// BookSelection outlives the collection an EditingModel belongs to (BL-17411).
        /// </summary>
        [Test]
        public void Dispose_StopsListeningToTheApplicationWideBookSelection()
        {
            var bookSelection = new BookSelection();
            var model = CreateModel(bookSelection);
            Assert.That(
                SelectionChangedSubscribers(bookSelection),
                Has.Some.Matches<Delegate>(d => d.Target == model),
                "test setup: a new EditingModel should listen for book selection changes"
            );

            model.Dispose();

            Assert.That(
                SelectionChangedSubscribers(bookSelection),
                Has.None.Matches<Delegate>(d => d.Target == model),
                "a disposed EditingModel must not go on reacting to book selection"
            );
        }

        /// <summary>
        /// A developer file change soon after a reload waits for two seconds of quiet with a timer,
        /// and further changes meanwhile share that timer. Disposing the model disposes the timer, so
        /// that no reload ticks on a disposed model.
        /// </summary>
        [Test]
        public void HandleDeveloperFileChange_SoonAfterAReload_StartsOneTimerThatDisposeRemoves()
        {
            var ui = new FakeUiThread();
            using (UiThread.ReplaceForTests(ui))
            {
                var model = CreateModel(BookSelectionWithABook());
                SetLastDeveloperReloadToNow(model);

                model.HandleDeveloperFileChange("branding/some.css");
                model.HandleDeveloperFileChange("branding/other.css");

                var running = ui.Timers.Where(t => t.Enabled).ToList();
                Assert.That(
                    running,
                    Has.Count.EqualTo(1),
                    "two changes soon after a reload should start one timer for the reload"
                );
                Assert.That(running[0].Interval, Is.EqualTo(2000));

                model.Dispose();

                Assert.That(
                    ui.Timers,
                    Is.Empty,
                    "Dispose should dispose the timer of a pending developer reload"
                );
            }
        }

        /// <summary>
        /// The watcher's thread queues a change for the UI thread. A change that comes up there
        /// after the model has been disposed does nothing.
        /// </summary>
        [Test]
        public void HandleDeveloperFileChange_ComesUpAfterDispose_DoesNothing()
        {
            var ui = new HoldingUiThread();
            using (UiThread.ReplaceForTests(ui))
            {
                var model = CreateModel(BookSelectionWithABook());
                SetLastDeveloperReloadToNow(model);

                model.HandleDeveloperFileChange("branding/some.css");
                Assert.That(ui.HeldCount, Is.EqualTo(1), "the change should be queued");
                Assert.That(
                    ui.Timers.Timers,
                    Is.Empty,
                    "nothing should happen until the UI thread gets to the change"
                );
                model.Dispose();
                ui.RunHeld();

                Assert.That(
                    ui.Timers.Timers,
                    Is.Empty,
                    "a change that comes up after Dispose should not start a reload timer"
                );

                // Sanity check: the same change for a model that is still there starts the timer,
                // so the empty list above is not because the change could never start one.
                var liveModel = CreateModel(BookSelectionWithABook());
                SetLastDeveloperReloadToNow(liveModel);
                liveModel.HandleDeveloperFileChange("branding/some.css");
                ui.RunHeld();
                Assert.That(ui.Timers.Timers.Where(t => t.Enabled).ToList(), Has.Count.EqualTo(1));
                liveModel.Dispose();
            }
        }

        /// <summary>
        /// A BookSelection whose current book is a bare Book. Mocked, because selecting a book
        /// for real also starts BookCollection's timer for folders to ignore.
        /// </summary>
        private static BookSelection BookSelectionWithABook()
        {
            var bookSelection = new Mock<BookSelection>();
            bookSelection.SetupGet(s => s.CurrentSelection).Returns(new Bloom.Book.Book());
            return bookSelection.Object;
        }

        /// <summary>
        /// Make the model believe it reloaded for a developer change just now, so that the next
        /// change waits for quiet rather than reloading at once. A reload needs a view and a real
        /// book, which these tests do not have.
        /// </summary>
        private static void SetLastDeveloperReloadToNow(EditingModel model)
        {
            const string fieldName = "_lastTimeWeReloadedBecauseOfDeveloperChange";
            var now = DateTime.Now;
            ReflectionHelper.SetField(model, fieldName, now);
            Assert.That(
                ReflectionHelper.GetField(model, fieldName),
                Is.EqualTo(now),
                "test setup: EditingModel should still record when it last reloaded"
            );
        }

        /// <summary>
        /// The handlers subscribed to bookSelection.SelectionChanged. The event has no public way to
        /// list them, so this reads the compiler-generated field behind it.
        /// </summary>
        private static Delegate[] SelectionChangedSubscribers(BookSelection bookSelection)
        {
            var field = typeof(BookSelection).GetField(
                nameof(BookSelection.SelectionChanged),
                BindingFlags.Instance | BindingFlags.NonPublic
            );
            Assert.That(
                field,
                Is.Not.Null,
                "test setup: expected SelectionChanged to be a field-like event"
            );
            var handlers = (Delegate)field.GetValue(bookSelection);
            return handlers?.GetInvocationList() ?? Array.Empty<Delegate>();
        }
    }
}
