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
// each Bloom, so the test restarts Bloom to have it load again under the hold. A last restart
// checks that the book remembers the toolbox as open, as it does for a click that the toolbox
// heard.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import {
    editBook,
    findBookFolder,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import { clickBookTile, readBookId } from "../helpers/collection";
import { holdNextRequest, type IHeldRequest } from "../helpers/heldRequest";
import { getNarrationSentences } from "../helpers/talkingBook";
import { isToolboxShowing, toolsTab } from "../helpers/toolbox";
import { switchTab } from "../helpers/workspace";

test.use({
    collectionSpec: { name: "toolbox-opened-early", languages: ["en"] },
});

const kTitle = "Toolbox Opened Early";

test("a toolbox opened before its frame has loaded stays open and runs the Talking Book tool", async ({
    bloomApp,
    step,
}) => {
    let page = bloomApp.page;
    let bookFolder = "";
    let bookId = "";
    await step("Make a book whose toolbox has never been opened", async () => {
        await makeBookFromTemplate(page, "Basic Book");
        await typeInGroup(page, ".bookTitle", "en", kTitle);
        // Leaving the Edit tab saves the title.
        await switchTab(page, "collection");
        bookFolder = await findBookFolder(page, kTitle);
        bookId = readBookId(bookFolder);
    });

    let toolboxScript: IHeldRequest | undefined;
    await step(
        "Restart Bloom, holding back the toolbox frame's script",
        async () => {
            page = await bloomApp.restart();
            toolboxScript = await holdNextRequest(page, "**/toolboxBundle*");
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
            await toolboxScript!.requested;
            await toolsTab(page).click();
            await toolboxScript!.release();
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

    await step(
        "After another restart, the book opens with its toolbox showing",
        async () => {
            page = await bloomApp.restart();
            await editBook(page, bookFolder);
            expect(
                await isToolboxShowing(page),
                "The book did not remember that the Tools tab opened its toolbox.",
            ).toBe(true);
        },
    );
});

/**
 * Wait until the Edit tab has applied Bloom's answer to editView/frameSources, which says whether
 * this book shows its toolbox. Until then the checkbox shows a default. The tab points the page
 * frame away from about:blank in the same update in which it takes the answer's visibility.
 */
async function waitForFrameSourcesApplied(page: Page): Promise<void> {
    await expect
        .poll(() => page.frame({ name: "page" })?.url() ?? "", {
            timeout: slowed(30000),
            message:
                "The Edit tab never pointed its page frame at a page, so it never had Bloom's answer to editView/frameSources.",
        })
        .not.toMatch(/^(about:blank)?$/);
}
