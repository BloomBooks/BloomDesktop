// Every tool of the toolbox turned on in one book, and each one opened in turn on the same page:
// every tool still opens, and merely opening one writes nothing into the book.
//
// This automates "Use Multiple Tools Together" (Test Case ID 600), whose card asks only that
// several tools used at once all still work. Its automation note asks for the check that this
// test makes: open each tool on a page, touch nothing, leave the page, and confirm that the book
// file was not rewritten. A tool that adds editing-only markup to the page and never takes it off
// for saving makes the untouched page look edited, so Bloom writes the book.
// saved-book-stays-clean.spec.ts cannot see that, because its no-rewrite visits open no tools,
// and its leftovers check looks for a fixed list of names.
//
// The tools come from the toolbox itself (the check boxes under "More..." and the headers that
// the toolbox shows), not from a list in this test, so a tool added later is covered without
// anyone remembering to add it here.

import * as fs from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForBloomToHaveTyping,
    waitForPageToSettle,
} from "../helpers/bookMaking";
import { bookHtmlPath, readBookIgnoringOrder } from "../helpers/bookHtml";
import { selectBook } from "../helpers/collection";
import { selectPage } from "../helpers/pageThumbnails";
import {
    expandToolByHeader,
    getShownTools,
    setToolTurnedOn,
    showToolbox,
    toolboxFrame,
    type ToolId,
} from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tools-opened-together-leave-book-unchanged",
        languages: ["en"],
    },
});

/** The prefix of the test id on each tool's check box under "More..." (SettingsToolControls.tsx). */
const CHECKBOX_TEST_ID_PREFIX = "toolbox-tool-checkbox-";

/**
 * The tools that "More..." offers a check box for and that a person can tick in this collection,
 * read from the toolbox, so that a tool added later is included. A check box that the
 * collection's subscription does not allow is disabled, and is left out.
 */
async function toolsWithEnabledCheckboxes(page: Page): Promise<ToolId[]> {
    await expandToolByHeader(page, "settings");
    const rows = toolboxFrame(page).locator(
        `[data-testid^="${CHECKBOX_TEST_ID_PREFIX}"]`,
    );
    await rows.first().waitFor({ state: "visible", timeout: slowed(30000) });
    return rows.evaluateAll(
        (elements, prefix) =>
            elements
                .filter(
                    (row) =>
                        !(
                            row.querySelector(
                                'input[type="checkbox"]',
                            ) as HTMLInputElement | null
                        )?.disabled,
                )
                .map(
                    (row) =>
                        row
                            .getAttribute("data-testid")!
                            .slice(prefix.length) as ToolId,
                ),
        CHECKBOX_TEST_ID_PREFIX,
    );
}

/** Visit every page of the book once, touching nothing, and leave the Edit tab. */
async function visitEveryPage(page: Page, bookFolder: string) {
    await selectBook(page, bookFolder);
    await switchTab(page, "edit");
    const pages = await getPages(page);
    const [firstContentPage] = pages.filter((p) => p.isContentPage);
    for (const p of [firstContentPage, ...pages, firstContentPage]) {
        await selectPage(page, p.id);
        await waitForPageToSettle(page);
    }
    await switchTab(page, "collection");
}

test("with every tool turned on, opening each one on a page without touching it writes nothing to the book [Test Case ID 600]", async ({
    page,
}) => {
    test.setTimeout(slowed(600000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image", 1);
    const [contentPage] = await getContentPages(page);
    await goToPage(page, contentPage.id);
    const text = "This page has some text for the tools to work on.";
    await typeInGroup(page, ".bloom-translationGroup", "en", text);
    await waitForBloomToHaveTyping(page, text);

    // Turn on every tool that "More..." lets a person turn on, as a person does.
    const toTurnOn = await toolsWithEnabledCheckboxes(page);
    // sanity check: the toolbox offered check boxes to tick
    expect(
        toTurnOn.length,
        `"More..." offered too few tools to tick: ${toTurnOn.join(", ")}.`,
    ).toBeGreaterThanOrEqual(5);
    for (const tool of toTurnOn) await setToolTurnedOn(page, tool, true);
    await switchTab(page, "collection");

    // Showing a page for the first time may settle things once (the cover's title padding, for
    // example), so let that happen before the book is measured.
    await visitEveryPage(page, bookFolder);
    const before = await readBookIgnoringOrder(page, bookFolder);
    const writtenBefore = fs.statSync(bookHtmlPath(bookFolder)).mtimeMs;

    await selectBook(page, bookFolder);
    await switchTab(page, "edit");
    await goToPage(page, contentPage.id);
    await showToolbox(page);
    const tools = (await getShownTools(page)).filter(
        (tool) => tool !== "settings",
    ) as ToolId[];
    // Every tool turned on is offered on the page, beside the ones that are always on.
    expect(
        tools,
        "The toolbox does not offer every tool that was turned on under More....",
    ).toEqual(expect.arrayContaining(toTurnOn));
    // Each tool in turn: open it on the page, touch nothing, and leave the page, which is when
    // Bloom saves it. expandToolByHeader fails when the tool does not become the expanded one. Each
    // tool is measured against the book as the tool before it left it, so that the failure names
    // the tools whose visit wrote the book.
    const firstPage = (await getPages(page))[0];
    const wroteTheBook: string[] = [];
    let previous = before;
    let writtenPrevious = writtenBefore;
    for (const tool of tools) {
        await goToPage(page, contentPage.id);
        await expandToolByHeader(page, tool);
        await selectPage(page, firstPage.id);
        await waitForPageToSettle(page);
        const now = await readBookIgnoringOrder(page, bookFolder);
        const written = fs.statSync(bookHtmlPath(bookFolder)).mtimeMs;
        if (now !== previous || written !== writtenPrevious)
            wroteTheBook.push(
                now !== previous
                    ? `${tool} (changed what the book says)`
                    : tool,
            );
        previous = now;
        writtenPrevious = written;
    }
    await switchTab(page, "collection");

    expect(
        wroteTheBook,
        "Opening these tools on a page, without touching anything, made Bloom write the book.",
    ).toEqual([]);
    expect(
        await readBookIgnoringOrder(page, bookFolder),
        "After every tool was opened on a page, the book no longer says what it said.",
    ).toBe(before);
});
