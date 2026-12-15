using System;
using System.Collections.Generic;
using Bloom.Edit;
using NUnit.Framework;

namespace BloomTests.Edit
{
    /// <summary>
    /// Tests for EditingStateMachine.SaveThenNavigate: what a page click, and every page-list
    /// command, does. The current page is saved from content the browser has already given us, the
    /// caller's action runs, the book is written, and we go to the page the action names -- all in
    /// one step, with nothing to wait for. See EditingModel.MergeCurrentPageThenSave.
    /// </summary>
    [TestFixture]
    public class EditingStateMachineTests
    {
        private List<string> _navigatedTo;
        private List<string> _navigationsAndWrites; // in the order they happened
        private List<string> _updatedWith;
        private int _saveBookCount;
        private bool _saveBookSucceeds;
        private List<Exception> _reportedFailures;
        private bool _editTabVisible;
        private List<string> _pagesToShowWhenVisible;
        private EditingStateMachine _stateMachine;

        [SetUp]
        public void Setup()
        {
            _navigatedTo = new List<string>();
            _navigationsAndWrites = new List<string>();
            _updatedWith = new List<string>();
            _saveBookCount = 0;
            _saveBookSucceeds = true;
            _reportedFailures = new List<Exception>();
            _editTabVisible = true;
            _pagesToShowWhenVisible = new List<string>();
            _stateMachine = new EditingStateMachine(
                navigate: pageId =>
                {
                    _navigatedTo.Add(pageId);
                    _navigationsAndWrites.Add("navigate " + pageId);
                },
                updateBookWithPageContents: (_, data) => _updatedWith.Add(data),
                saveBook: () =>
                {
                    _saveBookCount++;
                    _navigationsAndWrites.Add("write");
                    return _saveBookSucceeds;
                },
                hidePage: () => { },
                canShowPage: () => _editTabVisible,
                showPageWhenVisible: pageId => _pagesToShowWhenVisible.Add(pageId)
            );
        }

        private void GoToEditing(string pageId)
        {
            Assert.That(
                _stateMachine.ToNavigating(pageId),
                Is.True,
                "test setup: should be able to start navigating"
            );
            ArriveAt(pageId);
        }

        // The page we navigated to reports that it has loaded, as the Edit tab's page does.
        private void ArriveAt(string pageId)
        {
            Assert.That(
                _stateMachine.ToEditing(pageId, _stateMachine.NavigationNumber),
                Is.True,
                "test setup: should be able to get to Editing"
            );
        }

        private SaveOutcome SaveThenGoTo(string content, string pageId)
        {
            return SaveThenDoAndGoTo(content, () => pageId);
        }

        private SaveOutcome SaveThenDoAndGoTo(string content, Func<string> changeBookBeforeWriting)
        {
            return _stateMachine.SaveThenNavigate(
                content,
                changeBookBeforeWriting,
                e => _reportedFailures.Add(e)
            );
        }

        [Test]
        public void SaveThenNavigate_WhileEditing_SavesThenGoesToTheOtherPage()
        {
            GoToEditing("page1");
            _navigatedTo.Clear(); // the navigation that got us here is not what we're testing

            Assert.That(
                SaveThenGoTo("body<SPLIT-DATA>css", "page2"),
                Is.EqualTo(SaveOutcome.Saved)
            );

            Assert.That(_updatedWith, Is.EqualTo(new[] { "body<SPLIT-DATA>css" }));
            Assert.That(_saveBookCount, Is.EqualTo(1));
            Assert.That(
                _navigatedTo,
                Is.EqualTo(new[] { "page2" }),
                "should have gone to the clicked page, in the same step"
            );
            Assert.That(_reportedFailures, Is.Empty);
        }

        [Test]
        public void SaveThenNavigate_LandsInAStateThatCanAcceptTheNextPageClick()
        {
            // The bug this avoids: while the old SavePending state lasted, a further page click was
            // silently dropped.
            GoToEditing("page1");
            Assert.That(SaveThenGoTo("content", "page2"), Is.EqualTo(SaveOutcome.Saved));

            // Finish arriving, then click again, as an impatient user would.
            ArriveAt("page2");
            _navigatedTo.Clear();

            Assert.That(SaveThenGoTo("more content", "page3"), Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_navigatedTo, Is.EqualTo(new[] { "page3" }));
        }

        [Test]
        public void SaveThenNavigate_WhileNavigating_DoesNothing()
        {
            Assert.That(_stateMachine.ToNavigating("page1"), Is.True);
            _navigatedTo.Clear();

            Assert.That(SaveThenGoTo("content", "page2"), Is.EqualTo(SaveOutcome.Declined));

            Assert.That(_updatedWith, Is.Empty);
            Assert.That(_saveBookCount, Is.EqualTo(0));
            Assert.That(_navigatedTo, Is.Empty);
            Assert.That(_reportedFailures, Is.Empty, "not being ready to save is not a failure");
        }

        [Test]
        public void SaveThenNavigate_FromNoPage_JustGoesThere()
        {
            // Nothing to save, but the click still means "show me that page".
            Assert.That(SaveThenGoTo("content", "page2"), Is.EqualTo(SaveOutcome.Saved));

            Assert.That(_updatedWith, Is.Empty, "there was no page to save");
            Assert.That(_navigatedTo, Is.EqualTo(new[] { "page2" }));
        }

        [Test]
        public void SaveThenNavigate_FromNoPage_StillAsksToWriteWhatTheActionDid()
        {
            // There is no browser content to merge here, but the action can still change the book
            // -- deleting a page, say -- and that has to reach disk. (Whether anything is actually
            // written is the saveBook action's decision; ours is to ask.)
            Assert.That(SaveThenDoAndGoTo("content", () => "page2"), Is.EqualTo(SaveOutcome.Saved));

            Assert.That(
                _saveBookCount,
                Is.EqualTo(1),
                "whatever the action changed must still be offered to disk"
            );
        }

        [Test]
        public void SaveThenNavigate_SaveFails_ReportsAndStaysPut()
        {
            GoToEditing("page1");
            _navigatedTo.Clear();

            Assert.That(
                SaveThenGoTo("ERROR: the browser could not gather it", "page2"),
                Is.EqualTo(SaveOutcome.Failed),
                "Failed, not Declined: the caller must not fall back and run the action again"
            );

            Assert.That(_updatedWith, Is.Empty, "we must not put an error message in the book");
            Assert.That(_saveBookCount, Is.EqualTo(0));
            Assert.That(_reportedFailures.Count, Is.EqualTo(1));
            Assert.That(
                _navigatedTo,
                Is.Empty,
                "going on to the clicked page would silently discard the edits we failed to save"
            );
        }

        [Test]
        public void SaveThenNavigate_WriteFails_ReportsFailedButStillNavigates()
        {
            // The write reports its own failure and the book stays marked as needing a full write,
            // so we go on to the page as usual -- but the caller must know the save did not reach
            // disk, because some callers do things only after one that did (running the per-page
            // pass, opening the AI image editor on the saved book).
            GoToEditing("page1");
            _navigatedTo.Clear();
            _saveBookSucceeds = false;

            var result = SaveThenGoTo("content", "page2");

            Assert.That(result, Is.EqualTo(SaveOutcome.Failed));
            Assert.That(
                _navigatedTo,
                Is.EqualTo(new[] { "page2" }),
                "we still go where we were told"
            );
            Assert.That(
                _reportedFailures,
                Is.Empty,
                "the write reported itself; nothing more to tell the user"
            );
        }

        [Test]
        public void SaveThenNavigate_RepeatedFailureOnSamePage_ReportsOnlyOnce()
        {
            GoToEditing("page1");

            SaveThenGoTo("ERROR: first try", "page2");
            SaveThenGoTo("ERROR: second try", "page2");

            Assert.That(
                _reportedFailures.Count,
                Is.EqualTo(1),
                "a page that always fails must not lock the user out with repeated dialogs"
            );
        }

        [Test]
        public void SaveThenNavigate_FailureOnDifferentPage_ReportsAgain()
        {
            GoToEditing("page1");
            SaveThenGoTo("ERROR: first page", "page2");
            Assert.That(_reportedFailures.Count, Is.EqualTo(1), "test setup");

            Assert.That(
                SaveThenGoTo("content", "page2"),
                Is.EqualTo(SaveOutcome.Saved),
                "test setup"
            );
            ArriveAt("page2");

            SaveThenGoTo("ERROR: second page", "page3");

            Assert.That(_reportedFailures.Count, Is.EqualTo(2));
        }

        [Test]
        public void SaveThenNavigate_AfterFailingThenSucceeding_ReportsAgainIfItFailsAgain()
        {
            GoToEditing("page1");
            SaveThenGoTo("ERROR: first try", "page2");
            Assert.That(_reportedFailures.Count, Is.EqualTo(1), "test setup");

            // A successful save of the same page, then failing on it again after coming back.
            Assert.That(SaveThenGoTo("good content", "page1"), Is.EqualTo(SaveOutcome.Saved));
            ArriveAt("page1");
            SaveThenGoTo("ERROR: later try", "page2");

            Assert.That(
                _reportedFailures.Count,
                Is.EqualTo(2),
                "a successful save should clear the 'already reported' memory"
            );
        }

        // The changeBookBeforeWriting form: what duplicate/delete/paste/move page do. The action has
        // to see the user's latest edits (so it must run AFTER the browser's content goes into the
        // book DOM) and its work has to reach disk (so it must run BEFORE the book is written).

        [Test]
        public void SaveThenNavigate_RunsTheActionBetweenTheDomUpdateAndTheDiskSave()
        {
            GoToEditing("page1");
            _navigatedTo.Clear();
            var domUpdatesWhenActionRan = -1;
            var saveBookCountWhenActionRan = -1;

            var result = SaveThenDoAndGoTo(
                "body<SPLIT-DATA>css",
                () =>
                {
                    domUpdatesWhenActionRan = _updatedWith.Count;
                    saveBookCountWhenActionRan = _saveBookCount;
                    return "theDuplicatedPage";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(
                domUpdatesWhenActionRan,
                Is.EqualTo(1),
                "the action must see the edits the browser just sent us"
            );
            Assert.That(
                saveBookCountWhenActionRan,
                Is.EqualTo(0),
                "the action must run before the disk save, so what it does gets written too"
            );
            Assert.That(_saveBookCount, Is.EqualTo(1), "and the disk save must still happen");
            Assert.That(_navigatedTo, Is.EqualTo(new[] { "theDuplicatedPage" }));
        }

        [Test]
        public void SaveThenNavigate_WrongState_DoesNotRunTheAction()
        {
            Assert.That(_stateMachine.ToNavigating("page1"), Is.True, "test setup");
            var actionRan = false;

            var result = SaveThenDoAndGoTo(
                "content",
                () =>
                {
                    actionRan = true;
                    return "page2";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Declined));
            Assert.That(
                actionRan,
                Is.False,
                "Declined tells the caller nothing happened, so the action must not have run"
            );
        }

        [Test]
        public void SaveThenNavigate_SaveFails_DoesNotRunTheAction()
        {
            GoToEditing("page1");
            var actionRan = false;

            var result = SaveThenDoAndGoTo(
                "ERROR: the browser could not gather it",
                () =>
                {
                    actionRan = true;
                    return "page2";
                }
            );

            Assert.That(
                result,
                Is.EqualTo(SaveOutcome.Failed),
                "Failed, not Declined -- see the next test for why the difference matters"
            );
            Assert.That(
                actionRan,
                Is.False,
                "deleting or duplicating a page we failed to save would act on stale content"
            );
        }

        [Test]
        public void SaveThenNavigate_ActionThrows_ReportsFailedSoTheCallerWillNotRetry()
        {
            // Found live: relocating a page threw part way through, the caller read the result as
            // "nothing happened", and the page got relocated a SECOND time. An action that has
            // already changed the book must never be reported as not having run.
            GoToEditing("page1");
            var timesActionRan = 0;

            var result = SaveThenDoAndGoTo(
                "good content",
                () =>
                {
                    timesActionRan++;
                    throw new ApplicationException("the action blew up after changing the book");
                }
            );

            Assert.That(timesActionRan, Is.EqualTo(1), "test setup: the action should have run");
            Assert.That(
                result,
                Is.EqualTo(SaveOutcome.Failed),
                "Declined here would invite the caller to run the action a second time"
            );
            Assert.That(_reportedFailures.Count, Is.EqualTo(1));
        }

        [Test]
        public void SaveThenNavigate_ActionNavigatesToTheSamePage_DoesNotNavigateTwice()
        {
            // Relocating a page raises RelocatePageEvent, and OnRelocatePage refreshes the display
            // of the page whose HTML just changed, so the action asks to navigate while we are
            // still in Editing. That is allowed while an action runs (the browser's content is
            // already in the book DOM, so there is nothing left to lose), but the navigation is
            // prevented because the book is being written; we go to the page the action returns.
            GoToEditing("page1");
            _navigatedTo.Clear();

            var result = SaveThenDoAndGoTo(
                "good content",
                () =>
                {
                    _stateMachine.ToNavigating("theMovedPage");
                    return "theMovedPage";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_reportedFailures, Is.Empty, "an action that navigates is legal here");
            Assert.That(_saveBookCount, Is.EqualTo(1));
            Assert.That(
                _navigatedTo,
                Is.EqualTo(new[] { "theMovedPage" }),
                "the action's navigation is prevented while the book is written, and we then go to the page it returned, once"
            );
        }

        [Test]
        public void SaveThenNavigate_ActionNavigates_PageIsShownOnlyAfterTheBookIsWritten()
        {
            // Writing the book can rename its folder: the first full save after a new book gets a
            // title. The page's URL is in that folder, so a page shown before the write is asked
            // for under the old folder and is gone by the time the browser asks (BL-17055). Closing
            // a picture's Copyright and License dialog does this: its action refreshes the page.
            GoToEditing("cover");
            _navigationsAndWrites.Clear();

            var result = SaveThenDoAndGoTo(
                "content",
                () =>
                {
                    _stateMachine.ToNavigating("cover"); // as RefreshDisplayOfCurrentPage does
                    return "cover";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_reportedFailures, Is.Empty);
            Assert.That(
                _navigationsAndWrites,
                Is.EqualTo(new[] { "write", "navigate cover" }),
                "the page must be shown after the book is written, and only once"
            );
        }

        [Test]
        public void SaveThenNavigate_ActionBlanksTheEditorAndShowsThePageAgain_ShowsItOnceAfterTheWrite()
        {
            // Changing the page's orientation does this inside its save's action
            // (EditingModel.SetLayout hides and re-shows the Edit tab).
            GoToEditing("page1");
            _navigationsAndWrites.Clear();

            var result = SaveThenDoAndGoTo(
                "content",
                () =>
                {
                    _stateMachine.ToNoPage();
                    _stateMachine.ToNavigating("page1");
                    return "page1";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_reportedFailures, Is.Empty);
            Assert.That(_navigationsAndWrites, Is.EqualTo(new[] { "write", "navigate page1" }));
            Assert.That(_stateMachine.Navigating, Is.True);
        }

        [Test]
        public void SaveThenNavigate_ActionNavigatesElsewhere_OurTargetWins()
        {
            GoToEditing("page1");
            _navigatedTo.Clear();

            var result = SaveThenDoAndGoTo(
                "good content",
                () =>
                {
                    _stateMachine.ToNavigating("somewhereTheActionWanted");
                    return "whereWeSaidToGo";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(
                _navigatedTo,
                Is.EqualTo(new[] { "whereWeSaidToGo" }),
                "the page the action returned is where we must end up, and the navigation it asked for along the way is replaced by that one"
            );
        }

        [Test]
        public void SaveThenNavigate_ActionAsksForAnotherSave_IgnoresItAndStillNavigates()
        {
            // An action is allowed to do things that would normally start a save -- changing the
            // page selection does, via PageListController.OnPageSelectedChanged. There is nothing
            // for that save to do: the content is already merged and the book is about to be
            // written. Accepting it would re-enter the whole save, including this action.
            GoToEditing("page1");
            _navigatedTo.Clear();
            var nestedSaveAccepted = true;

            var result = SaveThenDoAndGoTo(
                "good content",
                () =>
                {
                    nestedSaveAccepted =
                        _stateMachine.SaveThenNavigate(
                            "content from the nested save",
                            () => "pageTheNestedSaveWanted",
                            e => _reportedFailures.Add(e)
                        ) != SaveOutcome.Declined;
                    return "whereWeSaidToGo";
                }
            );

            Assert.That(
                nestedSaveAccepted,
                Is.False,
                "a save requested from inside the action should be refused"
            );
            Assert.That(
                _updatedWith,
                Is.EqualTo(new[] { "good content" }),
                "and the nested save must not have merged its content on top of ours"
            );
            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_saveBookCount, Is.EqualTo(1), "the book is written exactly once");
            Assert.That(
                _navigatedTo,
                Is.EqualTo(new[] { "whereWeSaidToGo" }),
                "the page we promised to go to must still be shown"
            );
        }

        [Test]
        public void SaveThenNavigate_NothingToMerge_StillRunsTheActionAndAsksToWriteTheBook()
        {
            // Null content means the page has not been changed since it loaded (see PageSnapshot:
            // a page nobody edited never produces a snapshot). There is nothing to merge, but the
            // action may itself change the book -- duplicating a page, say -- so it must still
            // run, the saveBook action must still get its chance, and we must still go where it
            // says.
            GoToEditing("page1");
            _navigatedTo.Clear();
            var actionRan = false;

            var result = SaveThenDoAndGoTo(
                null,
                () =>
                {
                    actionRan = true;
                    return "page2";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(actionRan, Is.True, "the action must run even with nothing to merge");
            Assert.That(
                _updatedWith,
                Is.Empty,
                "there was no page content, so nothing should have been merged into the book DOM"
            );
            Assert.That(_saveBookCount, Is.EqualTo(1), "the saveBook action must still be called");
            Assert.That(_navigatedTo, Is.EqualTo(new[] { "page2" }));
        }

        [Test]
        public void SaveThenNavigate_ActionReturnsNull_LeavesTheEditorBlank()
        {
            // Returning null from the action means "show a blank screen"; trying to navigate to no
            // page would leave a broken editor.
            GoToEditing("page1");
            _navigatedTo.Clear();

            var result = SaveThenDoAndGoTo("good content", () => null);

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(_saveBookCount, Is.EqualTo(1), "it must still write the book");
            Assert.That(_navigatedTo, Is.Empty, "there is no page to go to");
            Assert.That(
                _stateMachine.ToNavigating("page2"),
                Is.True,
                "we should be in NoPage, from which navigating is allowed again"
            );
        }

        [Test]
        public void ToNoPage_WhileEditingAndNoSaveUnderWay_StillThrows()
        {
            // As with ToNavigating, the relaxation must be scoped to the action.
            GoToEditing("page1");

            Assert.Throws<InvalidOperationException>(
                () => _stateMachine.ToNoPage(),
                "emptying an unsaved page must still be refused"
            );
        }

        [Test]
        public void ToNavigating_WhileEditingAndNoSaveUnderWay_StillThrows()
        {
            // The relaxation above must be scoped to the action; the ordinary guard against
            // leaving a page with unsaved edits has to stay.
            GoToEditing("page1");

            Assert.Throws<InvalidOperationException>(
                () => _stateMachine.ToNavigating("page2"),
                "navigating away from an unsaved page must still be refused"
            );
        }

        // Which load of a page may take us to Editing (BL-17089).

        [Test]
        public void ToEditing_ReportFromAPageLoadedOffScreen_IsIgnored()
        {
            // The page layout update loads every page of the book off-screen, and each one reports
            // that it has loaded, with no navigation number. One of them can be the very page we
            // are on our way to.
            Assert.That(_stateMachine.ToNavigating("page1"), Is.True, "test setup");

            Assert.That(_stateMachine.ToEditing("page1", null), Is.False);
            Assert.That(
                _stateMachine.CurrentState,
                Is.EqualTo(State.Navigating),
                "a page loaded off-screen is not the page the user is about to edit"
            );
        }

        [Test]
        public void ToEditing_ReportFromAnEarlierNavigationToTheSamePage_IsIgnored()
        {
            // Change Layout, importing a video and showing a page again after its book's folder was
            // renamed all load the same page again. A late report from the load before must not
            // count as the new one having arrived.
            GoToEditing("page1");
            var earlierNavigation = _stateMachine.NavigationNumber;
            Assert.That(SaveThenGoTo("content", "page1"), Is.EqualTo(SaveOutcome.Saved));
            Assert.That(
                _stateMachine.NavigationNumber,
                Is.Not.EqualTo(earlierNavigation),
                "test setup: each navigation should get its own number"
            );

            Assert.That(_stateMachine.ToEditing("page1", earlierNavigation), Is.False);
            Assert.That(_stateMachine.CurrentState, Is.EqualTo(State.Navigating));

            Assert.That(
                _stateMachine.ToEditing("page1", _stateMachine.NavigationNumber),
                Is.True,
                "the report from the load we started should still be accepted"
            );
        }

        [Test]
        public void ToNavigating_WhileAnotherPageLoads_LoadsTheNewPageAndIgnoresTheOldOnesReport()
        {
            // A page clicked while the page clicked before it is still loading: the save is
            // declined, and EditingModel.TryGoToPageInsteadOfTheOneLoading loads the new page in
            // place of the old one (BL-17258).
            GoToEditing("page1");
            SaveThenGoTo(null, "page2");
            var page2Navigation = _stateMachine.NavigationNumber;
            Assert.That(
                SaveThenGoTo(null, "page3"),
                Is.EqualTo(SaveOutcome.Declined),
                "test setup: a save while page2 loads should be declined"
            );
            _navigatedTo.Clear();

            Assert.That(_stateMachine.ToNavigating("page3"), Is.True);

            Assert.That(_navigatedTo, Is.EqualTo(new[] { "page3" }));
            Assert.That(
                _stateMachine.ToEditing("page2", page2Navigation),
                Is.False,
                "the late report of the abandoned load must not count as a page arriving"
            );
            ArriveAt("page3");
            Assert.That(_stateMachine.CurrentPageId, Is.EqualTo("page3"));
        }

        [Test]
        public void ToEditing_WhenNotNavigating_IsIgnoredEvenWithTheRightNumber()
        {
            GoToEditing("page1");
            _stateMachine.ToNoPageHavingSaved();

            Assert.That(_stateMachine.ToEditing("page1", _stateMachine.NavigationNumber), Is.False);
            Assert.That(_stateMachine.CurrentState, Is.EqualTo(State.NoPage));
        }

        // What happens to a request to show a page while the Edit tab is hidden (BL-17089).

        [Test]
        public void SaveThenNavigate_WhileHidden_SavesButLeavesThePageToBeShownLater()
        {
            // A click on a thumbnail can reach us after the user has gone to another tab. Leaving
            // the tab already saved the page and emptied the editor. Whatever the request's action
            // does to the book must still be written, but no page may be loaded where nobody can
            // see it.
            GoToEditing("page1");
            _stateMachine.ToNoPageHavingSaved();
            _editTabVisible = false;
            _navigatedTo.Clear();
            var actionRan = false;

            var result = SaveThenDoAndGoTo(
                "content",
                () =>
                {
                    actionRan = true;
                    return "page2";
                }
            );

            Assert.That(result, Is.EqualTo(SaveOutcome.Saved));
            Assert.That(actionRan, Is.True, "the action must still run");
            Assert.That(_saveBookCount, Is.EqualTo(1), "what the action did must still be written");
            Assert.That(_navigatedTo, Is.Empty, "no page may be loaded while the tab is hidden");
            Assert.That(_stateMachine.CurrentState, Is.EqualTo(State.NoPage));
            Assert.That(
                _pagesToShowWhenVisible,
                Is.EqualTo(new[] { "page2" }),
                "the page should be the one shown when the user comes back"
            );
        }

        [Test]
        public void LateClickThenOffScreenUpdate_LeavingTheNextTabDoesNotThrow()
        {
            // The sequence in BL-17089: the user clicks a page and then the Publish tab, and the
            // tab change reaches us first. Publish then runs the page layout update, whose
            // off-screen pages report that they have loaded, and the user goes on to another tab.
            GoToEditing("page1");
            _stateMachine.ToNoPageHavingSaved(); // leaving the Edit tab
            _editTabVisible = false;

            SaveThenGoTo(null, "page2"); // the click that arrived late
            _stateMachine.ToEditing("page2", null); // the off-screen load of that page

            Assert.That(_stateMachine.CurrentState, Is.EqualTo(State.NoPage));
            Assert.DoesNotThrow(
                () => _stateMachine.ToNoPage(), // what hiding the Edit tab again does
                "the Edit tab must not believe it is editing a page while it is hidden"
            );
        }
    }
}
