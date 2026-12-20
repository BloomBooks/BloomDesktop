// Bloom's error reporting, driven by its fake test errors. When the Edit tab shows a book whose title
// is one of a few special ones, Bloom raises a made-up problem of a matching kind
// (ErrorReportUtils.CheckForFakeTestErrors), in a Debug build or with the BloomSandbox environment
// variable set. The manual case gets those titles from the "Fake Error Report Collection"; the
// books in it matter only for their titles, so this test gives a book each title in turn.
// launchBloom sets BloomSandbox for every e2e run, so the Release build that the suite runs on
// raises them too.
//
// Each dialog's kind, title, message and buttons are checked through the DOM, and a notice's Report
// and extra buttons are pressed and what each brings up is checked. Not checked: how the dialogs
// look against the case's screenshots (BL-12226, an extra scroll bar, is a layout matter); and
// Submit, which an automated run must never press, since it sends a report to Bloom's servers.

import type { Page, Request, Route } from "@playwright/test";
import type { IProblemDialogWatcher } from "../fixtures/problemDialogWatcher";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { getUiString, type NoticeCloseSource } from "../helpers/api";
import { getSelectedBookId, scrollToBookTile } from "../helpers/collection";
import {
    editablePageFrame,
    makeBookFromTemplate,
    typeInGroup,
    waitForEditablePage,
} from "../helpers/bookMaking";
import {
    getForegroundWindow,
    readAndCloseMessageBox,
} from "../helpers/nativeDialogs";
import {
    doThroughOneProblemDialog,
    pressNoticeButtonOfOneProblemDialog,
    readAndCloseReportDialog,
    type IProblemDialogButton,
    type IProblemDialogShown,
} from "../helpers/problemDialogs";
import { setUiStateViaApi } from "../helpers/uiLanguage";
import { clickTab, switchTab, waitForActiveTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "fake-error-reports", languages: ["en"] },
});

// The message of every fake problem (fakeProblemMessage in ErrorReportUtils.cs), and of the
// exception that some of them report (GenerateFakeException). Bloom does not localize either.
const kFakeProblem = "Fake problem for development/testing purposes";
const kFakeException = "Fake exception for development/testing purposes";

// The two long messages, built as ErrorReportUtils.cs builds them, as the dialog reads them with
// runs of white space made one space.
function repeatedUntil(minimumLength: number, separatorLength: number) {
    const pieces: string[] = [];
    while (
        pieces.length * (kFakeProblem.length + separatorLength) <
        minimumLength
    )
        pieces.push(kFakeProblem);
    return pieces.join(" ");
}
// Appended with a space after each, until the text is at least 3000 characters long.
const kLongMessage = repeatedUntil(3000, 1);
// Appended as lines (each ends in "\r\n"), until the text is at least 500 characters long.
const kScrollbarMessage = repeatedUntil(500, 2);

// Buttons, as describeButtons names them.
const kClose = "Common.Close";
const kReport = "ErrorReport.Report";
const kSubmit = "ReportProblemDialog.SubmitButton";
const kQuit = "ReportProblemDialog.Quit";

/**
 * Name each button by its data-testid (a BloomButton's l10n key), which says which button it is in
 * any UI language. A button with none carries a label its caller gave, which Bloom does not
 * localize, so it is named by that label (and its id, when it has one).
 */
function describeButtons(buttons: IProblemDialogButton[]): string[] {
    return buttons.map(
        (b) => b.testId || (b.id ? `#${b.id} "${b.text}"` : `"${b.text}"`),
    );
}

interface IExpectedDialog {
    kind: IProblemDialogShown["kind"];
    level: "nonfatal" | "fatal";
    message: string;
    buttons: string[];
}

/** The title bars of the two levels of problem. */
type IDialogTitles = Record<IExpectedDialog["level"], string>;

/**
 * Put Bloom's UI in English, and return the title bars of the two levels of problem. In another UI
 * language a dialog shows its English title until the translation arrives, so a check of what it
 * showed could pass or fail on how quickly that came.
 */
async function pinEnglishAndReadDialogTitles(
    bloomApp: IBloomApp,
): Promise<IDialogTitles> {
    await setUiStateViaApi(bloomApp, "en", false);
    const page = bloomApp.page;
    return {
        nonfatal: await getUiString(
            page,
            "ReportProblemDialog.NonFatalTitle",
            "Bloom had a problem",
        ),
        fatal: await getUiString(
            page,
            "ReportProblemDialog.FatalTitle",
            "Bloom encountered an error and needs to quit",
        ),
    };
}

function expectDialog(
    titles: IDialogTitles,
    title: string,
    shown: IProblemDialogShown,
    expected: IExpectedDialog,
): void {
    const dialogTitle = titles[expected.level];
    expect(
        {
            kind: shown.kind,
            title: shown.title,
            message: shown.message,
            buttons: describeButtons(shown.buttons),
            buttonsInsideWindow: shown.buttonsInsideWindow,
        },
        `the dialog that the book "${title}" raises`,
    ).toEqual({
        kind: expected.kind,
        title: dialogTitle,
        message: expected.message,
        buttons: expected.buttons,
        buttonsInsideWindow: true,
    });
}

/** Give the book being edited a title, on its cover. */
async function typeBookTitle(page: Page, title: string): Promise<void> {
    await waitForEditablePage(page);
    // At the nightly's window size the cover title can lie under the suite's caption.
    await editablePageFrame(page)
        .locator(".bookTitle")
        .first()
        .evaluate((e) => e.scrollIntoView({ block: "center" }));
    await typeInGroup(page, ".bookTitle", "en", title);
}

/**
 * Switch to the Collections tab, and wait until it has drawn the selected book's tile and Bloom has
 * answered everything that the tab asked it as it loaded.
 *
 * The tests that use this check which notice each title raises, not what a click on Edit does while
 * the tab is still loading: the tab switch holds Bloom's main API lock for as long as the notice
 * shows, so the tab's unanswered requests can take all of the browser's connections to Bloom and
 * keep the notice from loading (BL-17459).
 */
async function switchToLoadedCollectionsTab(page: Page): Promise<void> {
    const unanswered = new Set<Request>();
    const onRequest = (request: Request) => {
        if (request.url().includes("/bloom/api/")) unanswered.add(request);
    };
    const onAnswered = (request: Request) => {
        unanswered.delete(request);
    };
    page.on("request", onRequest);
    page.on("requestfinished", onAnswered);
    page.on("requestfailed", onAnswered);
    try {
        await switchTab(page, "collection");
        const bookId = await getSelectedBookId(page);
        if (!bookId) throw new Error("a book should be selected");
        await expect(
            (await scrollToBookTile(page, bookId)).locator(".bookButton"),
            "the selected book's tile should be drawn as the selected one",
        ).toHaveClass(/\bselected\b/, { timeout: slowed(15000) });
        await expect
            .poll(() => [...unanswered].map((r) => r.url()), {
                timeout: slowed(30000),
                message:
                    "Bloom should answer everything that the Collections tab asked it as it loaded",
            })
            .toEqual([]);
    } finally {
        page.off("request", onRequest);
        page.off("requestfinished", onAnswered);
        page.off("requestfailed", onAnswered);
    }
}

/**
 * Give the book being edited a title, on its cover, and show it in the Edit tab again from the
 * Collections tab, the way a person opens a book: Bloom raises a fake problem as the Edit tab shows
 * a book with one of the special titles. Returns what the one problem dialog showed, once it has
 * been closed. Unless Bloom quits (pass the process id of a Bloom that should), waits until the Edit
 * tab shows the book's page again, which Bloom does only once closing the dialog was all.
 */
async function openBookTitled(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    title: string,
    bloomQuitsWithPid?: number,
): Promise<IProblemDialogShown> {
    await titleBookAndShowCollectionsTab(page, title);
    const shown = await doThroughOneProblemDialog(
        page,
        problemDialogWatcher,
        () => clickTab(page, "edit"),
        bloomQuitsWithPid,
    );
    if (!bloomQuitsWithPid) await waitForBookInEditTab(page);
    return shown;
}

/**
 * Give the book being edited a title, on its cover, and show it in the Edit tab again from the
 * Collections tab, as openBookTitled does, but press the notice's `closeSource` button (Report, or
 * its extra button) where openBookTitled closes it. `followUp` deals with what the button brings
 * up. Returns what the notice showed and what `followUp` returned, once the Edit tab shows the
 * book's page again.
 */
async function openBookTitledPressing<T>(
    page: Page,
    problemDialogWatcher: IProblemDialogWatcher,
    title: string,
    closeSource: NoticeCloseSource,
    followUp: () => Promise<T>,
): Promise<{ shown: IProblemDialogShown; followed: T }> {
    await titleBookAndShowCollectionsTab(page, title);
    const result = await pressNoticeButtonOfOneProblemDialog(
        page,
        problemDialogWatcher,
        () => clickTab(page, "edit"),
        closeSource,
        followUp,
    );
    await waitForBookInEditTab(page);
    return result;
}

/**
 * Give the book being edited a title, on its cover, and switch to the Collections tab, so that a
 * click on the Edit tab shows the book again and raises its title's problem.
 */
async function titleBookAndShowCollectionsTab(
    page: Page,
    title: string,
): Promise<void> {
    await typeBookTitle(page, title);
    await switchToLoadedCollectionsTab(page);
}

/** Wait until the Edit tab shows the book's page again, once its problem has been dealt with. */
async function waitForBookInEditTab(page: Page): Promise<void> {
    await waitForActiveTab(page, "edit");
    await waitForEditablePage(page);
}

async function makeBook(page: Page): Promise<void> {
    await switchTab(page, "collection");
    await makeBookFromTemplate(page, "Basic Book");
}

test("books with the fake notify titles show their notices, with the buttons each was given [Test Case ID 52]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(300000));
    const titles = await pinEnglishAndReadDialogTitles(bloomApp);
    // Read after the UI language is pinned: changing it gives Bloom a new shell page.
    const page = bloomApp.page;
    await makeBook(page);
    const cases: [string, string, string[]][] = [
        ["Error NotifyUser NoReport", kFakeProblem, [kClose]],
        ["Error NotifyUser NoReport 2", kFakeProblem, [kClose]],
        ["Error NotifyUser NoReport 3", kFakeProblem, [kClose]],
        ["Error NotifyUser LongMessage", kLongMessage, [kClose]],
        ["Error NotifyUser Report NoRetry", kFakeProblem, [kClose, kReport]],
        ["Error NotifyUser Report NoRetry 2", kFakeProblem, [kClose, kReport]],
        [
            "Error NotifyUser Report Retry",
            kFakeProblem,
            ['"Retry"', kClose, kReport],
        ],
        // The legacy interface is given its own label for the Report button.
        [
            "Error NotifyUser LegacyInterface",
            kFakeProblem,
            [kClose, '#errorReportButton "CustomReport"'],
        ],
    ];
    for (const [title, message, buttons] of cases) {
        await test.step(title, async () => {
            const shown = await openBookTitled(
                page,
                problemDialogWatcher,
                title,
            );
            expectDialog(titles, title, shown, {
                kind: "notify",
                level: "nonfatal",
                message,
                buttons,
            });
        });
    }
});

test("a fake notice's Report button brings up the problem report dialog, and its extra buttons run their actions [Test Case ID 52]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(300000));
    const titles = await pinEnglishAndReadDialogTitles(bloomApp);
    // Read after the UI language is pinned: changing it gives Bloom a new shell page.
    const page = bloomApp.page;
    await makeBook(page);

    // Report sends the notice's problem on to the Report a Problem dialog
    // (HtmlErrorReporter.DefaultOnReportClicked), which shows the notice's message.
    for (const title of [
        "Error NotifyUser Report NoRetry",
        "Error NotifyUser Report NoRetry 2",
    ]) {
        await test.step(`${title}: Report`, async () => {
            const { shown, followed: report } = await openBookTitledPressing(
                page,
                problemDialogWatcher,
                title,
                "closedByReportButton",
                () => readAndCloseReportDialog(page),
            );
            expect(
                describeButtons(shown.buttons),
                `the notice that the book "${title}" raises`,
            ).toEqual([kClose, kReport]);
            expectDialog(titles, title, report, {
                kind: "report",
                level: "nonfatal",
                message: kFakeProblem,
                buttons: [kSubmit, kClose],
            });
        });
    }

    // The extra button's action, and the legacy interface's answer to its own Report button, each
    // show a plain message box (ErrorReportUtils.TestAction, CheckForFakeTestErrors).
    const pressings: {
        title: string;
        closeSource: NoticeCloseSource;
        button: string;
        boxMessage: string;
    }[] = [
        {
            title: "Error NotifyUser Report Retry",
            closeSource: "closedByAlternateButton",
            button: '"Retry"',
            boxMessage: "Secondary Action button pressed.",
        },
        {
            title: "Error NotifyUser LegacyInterface",
            closeSource: "closedByReportButton",
            button: '#errorReportButton "CustomReport"',
            boxMessage: "Report button clicked. [Legacy]",
        },
    ];
    for (const { title, closeSource, button, boxMessage } of pressings) {
        await test.step(`${title}: ${button}`, async () => {
            const foregroundBefore = await getForegroundWindow();
            const { shown, followed: said } = await openBookTitledPressing(
                page,
                problemDialogWatcher,
                title,
                closeSource,
                () =>
                    readAndCloseMessageBox(
                        bloomApp.bloomPid,
                        slowed(60000),
                        foregroundBefore,
                    ),
            );
            expect(
                describeButtons(shown.buttons),
                `the notice that the book "${title}" raises should have the button that was pressed`,
            ).toContain(button);
            expect(
                said,
                `pressing ${button} on the notice that the book "${title}" raises`,
            ).toBe(boxMessage);
        });
    }
});

test("books with the fake non-fatal report titles show the problem report dialog [Test Case ID 52]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(300000));
    const titles = await pinEnglishAndReadDialogTitles(bloomApp);
    // Read after the UI language is pinned: changing it gives Bloom a new shell page.
    const page = bloomApp.page;
    await makeBook(page);
    const cases: [string, string][] = [
        // With no message of its own, the dialog says what the exception says.
        ["Error ReportNonFatalException", kFakeException],
        ["Error ReportNonFatalExceptionWithMessage", kFakeProblem],
        [
            "Error ReportNonFatalExceptionWithMessage Scrollbar",
            kScrollbarMessage,
        ],
        ["Error ReportNonFatalMessageWithStackTrace", kFakeProblem],
    ];
    for (const [title, message] of cases) {
        await test.step(title, async () => {
            const shown = await openBookTitled(
                page,
                problemDialogWatcher,
                title,
            );
            expectDialog(titles, title, shown, {
                kind: "report",
                level: "nonfatal",
                message,
                buttons: [kSubmit, kClose],
            });
        });
    }
});

test("books with the fake fatal titles show the fatal report dialog, and Bloom quits [Test Case ID 52]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(480000));
    const titles = await pinEnglishAndReadDialogTitles(bloomApp);
    const cases: [string, string][] = [
        ["Error ReportFatalException", kFakeException],
        ["Error ReportFatalMessageWithStackTrace", kFakeProblem],
        ["Error ReportFatalMessageWithStackTrace Scrollbar", kScrollbarMessage],
    ];
    for (const [title, message] of cases) {
        await test.step(title, async () => {
            // A new book each time: the one before keeps its title, and showing it in the Edit
            // tab would raise its fatal problem again.
            const page = bloomApp.page;
            await makeBook(page);
            const shown = await openBookTitled(
                page,
                problemDialogWatcher,
                title,
                bloomApp.bloomPid,
            );
            expectDialog(titles, title, shown, {
                kind: "report",
                level: "fatal",
                message,
                buttons: [kSubmit, kQuit],
            });
            await bloomApp.restart();
        });
    }
});

// A slow machine can still be drawing the Collections tab when the Edit tab is clicked, and each
// book button then asks Bloom for the editable collection's name just after the click. The fatal
// dialog shows while the tab switch holds Bloom's main API lock, and it needs the browser's few
// connections to Bloom for its message. This makes the slow machine's order happen every time: the
// book buttons' questions are held until the dialog asks Bloom for its message (by then the tab
// switch holds the lock), then let through to Bloom untouched, ahead of the dialog's question.
test("a fake fatal title's dialog gets its message while the Collections tab's book buttons are still asking Bloom about the collection [Test Case ID 52]", async ({
    bloomApp,
    problemDialogWatcher,
}) => {
    test.setTimeout(slowed(180000));
    const titles = await pinEnglishAndReadDialogTitles(bloomApp);
    const page = bloomApp.page;
    await makeBook(page);
    const title = "Error ReportFatalException";
    await typeBookTitle(page, title);

    const bookButtonsAsk = /\/collections\/getCurrentEditableCollectionName/;
    // The report dialog's question for its message. The dialog is a page of its own, so it is
    // routed on the browser context rather than on Bloom's shell page.
    const dialogAsks = /\/problemReport\/reportHeadingHtml/;
    const held: Route[] = [];
    let holding = true;
    // Continue the held requests before unrouting: unroute sends a pending request on by itself,
    // and a continue after it would fail as already handled.
    const letThrough = async (): Promise<number> => {
        holding = false;
        const sent = await Promise.allSettled(
            held.splice(0).map((route) => route.continue()),
        );
        await page.unroute(bookButtonsAsk).catch(() => undefined);
        return sent.filter((s) => s.status === "fulfilled").length;
    };
    await page.route(bookButtonsAsk, (route) =>
        holding ? held.push(route) : route.continue(),
    );
    let sentBeforeTheDialogAsked = 0;
    await page.context().route(dialogAsks, async (route) => {
        sentBeforeTheDialogAsked += await letThrough();
        await route.continue();
    });
    // The browser has six connections to Bloom, and the tab switch holds one of them.
    const kMoreThanTheConnections = 6;
    try {
        await switchTab(page, "collection");
        await expect
            .poll(() => held.length, {
                timeout: slowed(30000),
                message: `The Collections tab's book buttons should ask Bloom for the editable collection's name, at least ${kMoreThanTheConnections} times`,
            })
            .toBeGreaterThanOrEqual(kMoreThanTheConnections);
        const shown = await doThroughOneProblemDialog(
            page,
            problemDialogWatcher,
            () => clickTab(page, "edit"),
            bloomApp.bloomPid,
        );
        expectDialog(titles, title, shown, {
            kind: "report",
            level: "fatal",
            message: kFakeException,
            buttons: [kSubmit, kQuit],
        });
        expect(
            sentBeforeTheDialogAsked,
            "the book buttons' questions should have been sent on to Bloom before the dialog asked for its message",
        ).toBeGreaterThanOrEqual(kMoreThanTheConnections);
    } finally {
        await page
            .context()
            .unroute(dialogAsks)
            .catch(() => undefined);
        await letThrough();
    }
});
