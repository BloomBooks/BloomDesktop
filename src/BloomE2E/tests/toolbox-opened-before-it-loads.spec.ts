// The Tools tab opens the toolbox by toggling a checkbox in the workspace, and the code in the
// toolbox's own frame learns of that from the checkbox's change event (toolbox.ts initialize). Right
// after Bloom starts, the Edit tab can show its Tools tab before that frame has loaded its script,
// and a click then toggles the checkbox while nothing listens. A moment later the toolbox restores
// the book's saved settings ("hidden", for a book whose toolbox has never been opened); if it took
// the unheard click for no change since it fetched them, it would shut the toolbox again and no
// tool would run (BL-17679).
//
// To make the click come first every time, the test holds back the toolbox frame's script from the
// moment the frame asks for it until the click has been made. The toolbox's frame loads once for
// each Bloom, so the test restarts Bloom to have it load again under the hold. The test also
// checks that the toolbox has the book remember it as open, as it does for a click that the
// toolbox heard.
//
// The toolbox's frame can also finish loading before the Edit tab has Bloom's answer to
// editView/frameSources, while the checkbox still shows its default, "showing". The second test
// holds that answer back to check that the toolbox does not then take the default for the person's
// choice and have the book remember it.
//
// The third holds back the book's page as well, so that the toolbox restores the book's settings
// while the Edit tab has applied that answer but the page frame is still blank, and checks that
// an early click is kept then too.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { getViteDevPort } from "../fixtures/launchBloom";
import { slowed } from "../fixtures/slowMode";
import {
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { clickBookTile, readBookId } from "../helpers/collection";
import { holdNextRequest, type IHeldRequest } from "../helpers/heldRequest";
import { getNarrationSentences } from "../helpers/talkingBook";
import {
    isToolboxShowing,
    nextVisibilityRememberedForBook,
    toolsTab,
} from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "toolbox-opened-early", languages: ["en"] },
});

test("a toolbox opened before its frame has loaded stays open and runs the Talking Book tool", async ({
    bloomApp,
    step,
}) => {
    let page = bloomApp.page;
    let bookId = "";
    await step("Make a book whose toolbox has never been opened", async () => {
        ({ bookId } = await makeBookThatNeverShowedItsToolbox(
            page,
            "Toolbox Opened Early",
        ));
    });

    let toolboxScript!: IHeldRequest;
    let visibilitySaved!: Promise<boolean>;
    await step(
        "Restart Bloom, holding back the toolbox frame's script",
        async () => {
            page = await bloomApp.restart();
            toolboxScript = await holdNextRequest(page, toolboxScriptUrl());
        },
    );

    await step(
        "Open the toolbox with the Tools tab before the toolbox frame can hear it",
        async () => {
            await clickBookTile(page, bookId);
            await switchTab(page, "edit");
            // A click before the Edit tab applies Bloom's answer to editView/frameSources is a
            // different race (BL-17683); this test's click comes after it.
            await waitForFrameSourcesApplied(page);
            await toolboxScript.requested;
            // The toolbox restores the book's saved settings once its tools are loaded, and in
            // doing so has the book remember whether it shows.
            visibilitySaved = nextVisibilityRememberedForBook(page);
            await toolsTab(page).click();
            await toolboxScript.release();
        },
    );

    await step(
        "The toolbox stays open and the Talking Book tool marks the page",
        async () => {
            await expect
                .poll(async () => (await getNarrationSentences(page)).length, {
                    timeout: slowed(30000),
                    message:
                        "The Talking Book tool never marked a sentence of the cover, so it never ran " +
                        "in the toolbox that the Tools tab opened.",
                })
                .toBeGreaterThan(0);
            expect(
                await isToolboxShowing(page),
                "The toolbox shut itself after the Tools tab opened it.",
            ).toBe(true);
        },
    );

    await step("The book remembers its toolbox as showing", async () => {
        expect(
            await visibilitySaved,
            "The book did not remember that the Tools tab opened its toolbox.",
        ).toBe(true);
    });
});

test("a toolbox that loads before the Edit tab hears about its frames does not save the default as the book's choice", async ({
    bloomApp,
    step,
}) => {
    let page = bloomApp.page;
    let bookId = "";
    await step("Make a book whose toolbox has never been opened", async () => {
        ({ bookId } = await makeBookThatNeverShowedItsToolbox(
            page,
            "Toolbox Never Opened",
        ));
    });

    let frameSources!: IHeldRequest;
    let visibilitySaved!: Promise<boolean>;
    await step(
        "Restart Bloom, holding back the Edit tab's request for its frames",
        async () => {
            page = await bloomApp.restart();
            frameSources = await holdNextRequest(
                page,
                "**/editView/frameSources*",
            );
            // The toolbox restores the book's saved settings once its tools are loaded, and in
            // doing so has the book remember whether it shows.
            visibilitySaved = nextVisibilityRememberedForBook(page);
        },
    );

    await step(
        "Open the book while the toolbox loads with the default checkbox",
        async () => {
            await clickBookTile(page, bookId);
            await switchTab(page, "edit");
            await frameSources.requested;
            expect(
                await visibilitySaved,
                "The toolbox had the book remember the checkbox's default as the person's choice.",
            ).toBe(false);
            await frameSources.release();
        },
    );

    await step("The book opens with its toolbox hidden", async () => {
        await waitForFrameSourcesApplied(page);
        expect(
            await isToolboxShowing(page),
            "The toolbox showed for a book that had never shown it.",
        ).toBe(false);
    });
});

test("a toolbox opened before its frame has loaded stays open while the book's page is still loading", async ({
    bloomApp,
    step,
}) => {
    let page = bloomApp.page;
    let bookId = "";
    await step("Make a book whose toolbox has never been opened", async () => {
        ({ bookId } = await makeBookThatNeverShowedItsToolbox(
            page,
            "Toolbox Opened While Page Loads",
        ));
    });

    let toolboxScript!: IHeldRequest;
    let bookPage!: IHeldRequest;
    let visibilitySaved!: Promise<boolean>;
    await step(
        "Restart Bloom, holding back the toolbox frame's script and the book's page",
        async () => {
            page = await bloomApp.restart();
            toolboxScript = await holdNextRequest(page, toolboxScriptUrl());
            // The Edit tab asks for the page it shows with a navigation number (EditingModel's
            // GetUrlForCurrentPage); holding it keeps the page frame at about:blank.
            bookPage = await holdNextRequest(page, "**/*navigation=*");
            visibilitySaved = nextVisibilityRememberedForBook(page);
        },
    );

    await step(
        "Open the toolbox once the Edit tab has the book's saved visibility, before the page or the toolbox frame has loaded",
        async () => {
            await clickBookTile(page, bookId);
            await switchTab(page, "edit");
            // The Edit tab points the page frame at the page only once it has applied Bloom's
            // answer to editView/frameSources.
            await bookPage.requested;
            await toolboxScript.requested;
            expect(
                await isToolboxShowing(page),
                'The Edit tab did not apply the book\'s saved "hidden".',
            ).toBe(false);
            await toolsTab(page).click();
            await toolboxScript.release();
            expect(
                await visibilitySaved,
                "The toolbox's restore, running while the book's page was still loading, did not keep the toolbox that the Tools tab opened.",
            ).toBe(true);
            await bookPage.release();
        },
    );

    await step("The toolbox is still open", async () => {
        await waitForFrameSourcesApplied(page);
        expect(
            await isToolboxShowing(page),
            "The toolbox shut itself after the Tools tab opened it.",
        ).toBe(true);
    });
});

/**
 * Make a Basic Book with the given title, which leaves its toolbox at the default for a new book
 * (hidden), and return to the Collection tab, which saves the title.
 */
async function makeBookThatNeverShowedItsToolbox(
    page: Page,
    title: string,
): Promise<{ bookId: string }> {
    await makeBookFromTemplate(page, "Basic Book");
    await typeInGroup(page, ".bookTitle", "en", title);
    await switchTab(page, "collection");
    const bookFolder = await findBookFolder(page, title);
    return { bookId: readBookId(bookFolder) };
}

/**
 * The URL of the toolbox frame's script: the built bundle, or the module that a Vite dev server
 * serves in its place when the fixture has Bloom use one (getViteDevPort).
 */
function toolboxScriptUrl(): string {
    return getViteDevPort()
        ? "**/bookEdit/toolbox/toolboxBootstrap.ts*"
        : "**/toolboxBundle*";
}

/**
 * Wait until the Edit tab has applied Bloom's answer to editView/frameSources, which says whether
 * this book shows its toolbox. Until then the checkbox shows a default.
 */
async function waitForFrameSourcesApplied(page: Page): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(() =>
                    (
                        window as unknown as {
                            workspaceBundle: {
                                editTabHasAppliedTheBooksVisibility(): boolean;
                            };
                        }
                    ).workspaceBundle.editTabHasAppliedTheBooksVisibility(),
                ),
            {
                timeout: slowed(30000),
                message:
                    "The Edit tab never applied Bloom's answer to editView/frameSources.",
            },
        )
        .toBe(true);
}
