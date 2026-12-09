// Flipping fast between the Collections, Edit and Publish tabs must not break Bloom.
//
// A tester used to try "various combinations" of fast tab switches by hand. This clicks the real
// top-bar tabs in bursts, one click straight after the other, without waiting for Bloom to finish
// a switch before the next click. After each burst it waits for Bloom to settle and checks that:
//
// - Bloom ends up on the last tab it was asked for, and the top bar shows that same tab (only
//   when a click came while Bloom still had a switch to answer; a burst that Bloom answered one
//   switch at a time is noted in the test's report instead);
// - no tab stays greyed out, in Bloom or in the top bar (the case allows them to be greyed for a
//   moment during the switches);
// - that tab shows what it should: the page being edited, the publish destinations, or the
//   preview of this book;
// - no script error and no "Bloom had a problem" dialog came up (the fixture fails a test on the
//   dialog by itself).
//
// The first burst starts in the Edit tab straight after typing and never goes back to it, so
// the one time it leaves Edit, mid-burst, has to save the page. The test checks the book file
// right after that burst, before any later burst leaves Edit again.

import * as fs from "node:fs";
import type { Page, Request } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForBloomToHaveTyping,
    waitForEditablePage,
} from "../helpers/bookMaking";
import { bookHtmlPath, readBook } from "../helpers/bookHtml";
import {
    collectionBookPreview,
    getSelectedBookId,
} from "../helpers/collection";
import { getPublishDestinationsOffered } from "../helpers/publish";
import { watchForScriptErrors } from "../helpers/scriptErrors";
import { getTabs, switchTab, type WorkspaceTabId } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "rapid-tab-switching", languages: ["en"] },
});

const kAllTabs: WorkspaceTabId[] = ["collection", "edit", "publish"];

// Each burst is clicked from whatever tab the previous one left Bloom on. Between them they go
// from every tab to every other, double back, and click the same tab twice running. The first
// leaves Edit once and does not come back (see above).
const kBursts: WorkspaceTabId[][] = [
    ["collection", "publish", "collection", "publish", "publish", "collection"],
    ["edit", "collection", "publish", "publish", "edit", "collection"],
    ["publish", "edit", "publish", "collection", "edit", "edit"],
    ["collection", "edit", "collection", "publish", "collection", "publish"],
];

/**
 * Keeps the workspace/selectTab requests the top bar sends, and which of them are still open as
 * far as Playwright has heard. Playwright can hear that a request finished after the page has
 * already sent the next one, so openCount() can be one too many for a moment.
 */
function watchTabRequests(page: Page) {
    const asked: WorkspaceTabId[] = [];
    const open = new Set<Request>();
    const isSelectTab = (request: Request) =>
        new URL(request.url()).pathname.endsWith("/workspace/selectTab");
    const onRequest = (request: Request) => {
        if (!isSelectTab(request)) return;
        asked.push(JSON.parse(request.postData() ?? "{}").tab);
        open.add(request);
    };
    const onDone = (request: Request) => {
        open.delete(request);
    };
    page.on("request", onRequest);
    page.on("requestfinished", onDone);
    page.on("requestfailed", onDone);
    return {
        asked: () => [...asked],
        openCount: () => open.size,
        stop: () => {
            page.off("request", onRequest);
            page.off("requestfinished", onDone);
            page.off("requestfailed", onDone);
        },
    };
}

/** The tabs the top bar draws greyed out, by their API names. */
async function tabsShownGreyed(page: Page): Promise<string[]> {
    const ids = await page
        .locator('[data-testid^="workspace-tab-"][aria-disabled="true"]')
        .evaluateAll((tabs) =>
            tabs.map((t) => t.getAttribute("data-testid") ?? ""),
        );
    return ids.map((id) => id.replace("workspace-tab-", ""));
}

/** The tab the top bar draws as the selected one, by its API name, or "" when none. */
async function tabShownSelected(page: Page): Promise<string> {
    const selected = page.locator(
        '[data-testid^="workspace-tab-"][aria-selected="true"]',
    );
    if ((await selected.count()) !== 1) return "";
    return ((await selected.getAttribute("data-testid")) ?? "").replace(
        "workspace-tab-",
        "",
    );
}

/**
 * Click the real top-bar tabs in order, each click straight after the one before. Returns whether
 * any click came while Bloom still had a request to change tabs to answer.
 */
async function clickTabsInABurst(
    page: Page,
    tabs: WorkspaceTabId[],
    requests: ReturnType<typeof watchTabRequests>,
): Promise<boolean> {
    // Measure first, so nothing between two clicks waits on the page. The tabs do not move while
    // a book is selected: all three are shown, at the left of the top bar.
    const centres = new Map<WorkspaceTabId, { x: number; y: number }>();
    for (const tab of kAllTabs) {
        const box = await page
            .getByTestId(`workspace-tab-${tab}`)
            .boundingBox();
        if (!box)
            throw new Error(`The ${tab} tab is not showing in the top bar.`);
        centres.set(tab, {
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
        });
    }
    let aClickCameWhileARequestWasOpen = false;
    for (const tab of tabs) {
        const { x, y } = centres.get(tab)!;
        if (requests.openCount() > 0) aClickCameWhileARequestWasOpen = true;
        await page.mouse.click(x, y);
    }
    return aClickCameWhileARequestWasOpen;
}

/** Wait until Bloom has answered every request to change tabs that it was sent. */
async function expectEveryRequestAnswered(
    requests: ReturnType<typeof watchTabRequests>,
) {
    await expect
        .poll(() => requests.openCount(), {
            timeout: slowed(60000),
            message: "Bloom never answered every request to change tabs.",
        })
        .toBe(0);
}

/**
 * Check that Bloom settled on the last tab it was asked for, with the top bar showing that same
 * tab as selected.
 *
 * The top bar holds a click that comes while a request is open and sends it once Bloom answers,
 * so a request can follow a moment when none is open. Which request was the last is therefore
 * read again each time the check is tried, and the check passes only once none is open.
 */
async function expectSettledOnTheLastTabAskedFor(
    page: Page,
    requests: ReturnType<typeof watchTabRequests>,
) {
    await expect
        .poll(
            async () => {
                const open = requests.openCount();
                if (open > 0)
                    return [
                        `${open} request(s) to change tabs not answered yet`,
                    ];
                const lastAsked = requests.asked().at(-1);
                const [{ tabStates }, shownSelected] = await Promise.all([
                    getTabs(page),
                    tabShownSelected(page),
                ]);
                const problems: string[] = [];
                // Only the three tabs: Bloom's reply carries other fields beside them.
                for (const t of kAllTabs) {
                    const expected = t === lastAsked ? "active" : "enabled";
                    if (tabStates[t] !== expected)
                        problems.push(
                            `Bloom has the ${t} tab ${tabStates[t]}, where the last request asked for ${lastAsked}`,
                        );
                }
                if (shownSelected !== lastAsked)
                    problems.push(
                        `the top bar shows ${shownSelected || "no tab"} as selected, where the last request asked for ${lastAsked}`,
                    );
                return problems;
            },
            {
                timeout: slowed(30000),
                message:
                    "Bloom did not settle on the last tab it was asked for.",
            },
        )
        .toEqual([]);
}

/** Check that Bloom unlocked navigation and left no tab greyed out, in Bloom or in the top bar. */
async function expectEveryTabAvailable(page: Page) {
    await expect
        .poll(
            async () => ({
                navigationLocked: (await getTabs(page)).navigationLocked,
                shownGreyed: await tabsShownGreyed(page),
            }),
            {
                timeout: slowed(30000),
                message:
                    "Bloom did not make every tab available again after the burst.",
            },
        )
        .toEqual({ navigationLocked: false, shownGreyed: [] });
}

/** Check that the tab now showing shows its content, not a blank or half-built screen. */
async function expectTabShowsItsContent(
    page: Page,
    tab: WorkspaceTabId,
    bookId: string,
    typed: string,
) {
    switch (tab) {
        case "edit":
            await waitForEditablePage(page);
            await expect(
                editablePageFrame(page).locator(".bloom-page"),
                "the Edit tab should show the page that was being edited",
            ).toContainText(typed, { timeout: slowed(30000) });
            break;
        case "publish":
            await expect
                .poll(
                    async () =>
                        (await getPublishDestinationsOffered(page)).length,
                    {
                        timeout: slowed(60000),
                        message:
                            "The Publish tab never offered anywhere to publish to.",
                    },
                )
                .toBeGreaterThan(0);
            break;
        case "collection":
            expect(
                await getSelectedBookId(page),
                "the Collections tab should still have the book selected",
            ).toBe(bookId);
            // The book has no title, so it is told apart by the text typed on its page.
            await expect(
                collectionBookPreview(page)
                    .locator(".bloom-page")
                    .getByText(typed)
                    .first(),
                "the Collections tab should preview this book, with the text typed on its page",
            ).toBeVisible({ timeout: slowed(60000) });
            break;
    }
}

/** Check that the typing is in the book file, which Bloom writes as the Edit tab is left. */
async function expectTypingSaved(
    page: Page,
    bookFolder: string,
    typed: string,
) {
    const saved = await readBook(page, bookFolder);
    expect(
        saved.pages.map((p) => p.text).join("\n"),
        "the book file should hold what was typed just before the tabs flipped",
    ).toContain(typed);
}

test("flipping fast between the Collections, Edit and Publish tabs [Test Case ID 102]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));
    const typed = "typed just before the tabs flipped";

    const made = await step("Make a book with a page of text", async () => {
        const folder = await makeBookFromTemplate(page, "Basic Book");
        await addPage(page, "Basic Text & Image");
        const [contentPage] = await getContentPages(page);
        await goToPage(page, contentPage.id);
        await typeInGroup(page, ".bloom-translationGroup", "en", typed);
        await waitForBloomToHaveTyping(page, typed);
        const id = await getSelectedBookId(page);
        if (!id) throw new Error("test setup: Bloom has no book selected");
        return { bookFolder: folder, bookId: id };
    });
    if (!made) throw new Error("test setup: the book was not made");
    const { bookFolder, bookId } = made;
    // Sanity check: the burst below starts by leaving Edit, which is what has to save the typing.
    expect((await getTabs(page)).tabStates.edit, "test setup").toBe("active");
    expect(
        fs.readFileSync(bookHtmlPath(bookFolder), "utf8"),
        "test setup: the typing must not be in the file before Edit is left",
    ).not.toContain(typed);

    const scriptErrors = watchForScriptErrors(page);
    const requests = watchTabRequests(page);
    try {
        for (const [index, burst] of kBursts.entries()) {
            await step(
                `Flip the tabs fast: ${burst.join(", ")} (burst ${index + 1} of ${kBursts.length})`,
                async () => {
                    const askedBefore = requests.asked().length;
                    const overlapped = await clickTabsInABurst(
                        page,
                        burst,
                        requests,
                    );
                    // The top bar ignores a click on the tab already showing or on a greyed one,
                    // and while a request is open it sends only the latest click once Bloom
                    // answers, so which clicks became requests depends on timing. Bloom should
                    // end on the last tab it was asked for, whichever that was.
                    await expect
                        .poll(() => requests.asked().length, {
                            timeout: slowed(10000),
                            message:
                                "The burst of clicks sent Bloom no request to change tabs.",
                        })
                        .toBeGreaterThan(askedBefore);
                    await expectEveryRequestAnswered(requests);
                    await expectEveryTabAvailable(page);
                    // The check of where Bloom settled is for switches that overlap: a click came
                    // while Bloom still had a switch to answer. page.mouse.click() returns only
                    // once the page has handled the click, and after a tab change the page is
                    // busy, so on a slow machine Bloom can answer each switch before the next
                    // click comes. Such a burst never reaches the race this test is for, so it
                    // is noted in the report, and which tab it settled on is not checked.
                    if (overlapped) {
                        await expectSettledOnTheLastTabAskedFor(page, requests);
                    } else {
                        test.info().annotations.push({
                            type: "burst did not overlap",
                            description: `burst ${index + 1}: Bloom answered each request to change tabs before the next click came, so where it settled was not checked`,
                        });
                    }
                    const settledOn = requests.asked().at(-1)!;
                    await expectTabShowsItsContent(
                        page,
                        settledOn,
                        bookId,
                        typed,
                    );
                    if (index === 0)
                        await expectTypingSaved(page, bookFolder, typed);
                },
            );
        }

        await step("Go to each tab once more, the ordinary way", async () => {
            const current = (requests.asked().at(-1) ??
                "edit") as WorkspaceTabId;
            const others = kAllTabs.filter((t) => t !== current);
            for (const tab of [...others, current]) {
                await switchTab(page, tab);
                await expectTabShowsItsContent(page, tab, bookId, typed);
            }
        });

        expect(
            scriptErrors.errors(),
            "Bloom's UI should report no script error while the tabs flip",
        ).toEqual([]);
    } finally {
        requests.stop();
        scriptErrors.stop();
    }
});
