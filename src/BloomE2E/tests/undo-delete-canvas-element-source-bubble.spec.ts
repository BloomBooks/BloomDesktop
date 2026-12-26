// Undoing the deletion of a canvas element that has a source bubble (BL-17003).
//
// A source bubble is not inside the text block it belongs to, so deleting the block destroys the
// bubble separately, and the Undo that puts the block back has to make the bubble again, once.
//
// The book is "Source Bubble Test Book 1 (from 6.2.1233 Alpha)" on the Bloom Library sandbox
// (https://dev.bloomlibrary.org/my-books/book/2GN0oyirik), which source-bubble-cursor-focus.spec.ts
// also uses: its tenth content page has a speech bubble on the picture, with English and French
// text for a source bubble to show. The test fetches it when it runs, so it needs
// dev.bloomlibrary.org to be reachable.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { slowed } from "../fixtures/slowMode";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import {
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromBookInCollection,
} from "../helpers/bookMaking";
import {
    deleteCanvasElement,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    clickIntoGroup,
    expectSourceBubbleStates,
    getShownSourceBubbleCount,
} from "../helpers/sourceBubbles";
import { clickUndoButton } from "../helpers/undo";
import { switchTab } from "../helpers/workspace";

// The canvas element's menu is part of the Canvas tool, a Pro feature, so the collection is on
// the Test enterprise subscription.
test.use({
    collectionSpec: {
        name: "undo-delete-source-bubble",
        languages: ["es"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/** "Source Bubble Test Book 1 (from 6.2.1233 Alpha)" on the Bloom Library sandbox. */
const kSandboxBookId = "2GN0oyirik";

/** The language the collection translates into; the book's boxes in it start empty. */
const kVernacular = "es";

// The content page "Picture on Left, with a speech bubble on the picture", counting from 0. Its
// translation groups, in document order, are the speech bubble's and the text box's.
const kSpeechBubblePage = 9;

/** The canvas elements on the page that hold text: here, the one speech bubble. */
function textCanvasElements(page: Page) {
    return editablePageFrame(page).locator(
        ".bloom-canvas-element:has(.bloom-translationGroup)",
    );
}

test("after Undo brings back a text block, its source bubble shows again, once", async ({
    bloomApp,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const downloaded = await step(
        "Download the book from the Bloom Library sandbox into the collection",
        async () => {
            let folder = "";
            await bloomApp.restart(async () => {
                folder = await downloadBookFromBloomLibrary(
                    kSandboxBookId,
                    bloomApp.collectionDir,
                    "sandbox",
                );
            });
            return folder;
        },
    );
    if (!downloaded) throw new Error("The book was not downloaded.");
    const page = bloomApp.page;

    await step(
        "Make a book from it and go to the speech bubble's page",
        async () => {
            await switchTab(page, "collection");
            await makeBookFromBookInCollection(page, downloaded);
            const contentPages = await getContentPages(page);
            await goToPage(page, contentPages[kSpeechBubblePage].id);
        },
    );
    // Bloom puts the insertion point in the speech bubble, so its source bubble is the one shown.
    await expectOneSourceBubbleOnTheSpeechBubble(page, "When the page opens");

    await step("Delete the speech bubble", () => deleteSpeechBubble(page));
    await step("Undo", () => undoTheDelete(page));
    // Bloom puts the insertion point in the bubble it brought back, a moment after the Undo.
    await expectOneSourceBubbleOnTheSpeechBubble(page, "After Undo");

    await step(
        "Delete it again, Undo, and click into the speech bubble at once",
        async () => {
            await deleteSpeechBubble(page);
            await undoTheDelete(page);
            // This click can arrive before Bloom has made the source bubble, and then no
            // focus is still to come that would show it.
            await clickIntoGroup(page, 0, kVernacular);
        },
    );
    await expectOneSourceBubbleOnTheSpeechBubble(
        page,
        "After Undo and a click in the speech bubble",
    );
});

/** Deletes the page's speech bubble, and checks that its source bubble went with it. */
async function deleteSpeechBubble(page: Page): Promise<void> {
    await expect(textCanvasElements(page)).toHaveCount(1);
    const sourceBubbleId = await textCanvasElements(page)
        .locator(".bloom-translationGroup")
        .getAttribute("aria-describedby");
    if (!sourceBubbleId)
        throw new Error("The speech bubble names no source bubble.");
    await selectCanvasElementAt(
        textCanvasElements(page).first(),
        "the speech bubble",
    );
    await deleteCanvasElement(page);
    await expect(textCanvasElements(page)).toHaveCount(0);
    // sanity check: the delete took the speech bubble's source bubble with it
    await expect(
        editablePageFrame(page).locator(`[id="${sourceBubbleId}"]`),
        "The deleted speech bubble's source bubble is still on the page.",
    ).toHaveCount(0, { timeout: slowed(15000) });
}

/** Clicks Undo, and waits for the speech bubble to be back on the page. */
async function undoTheDelete(page: Page): Promise<void> {
    await clickUndoButton(page);
    await expect(
        textCanvasElements(page),
        "Undo did not put the speech bubble back.",
    ).toHaveCount(1, { timeout: slowed(30000) });
}

/**
 * Waits for the page to show the speech bubble's source bubble in full, and no other source
 * bubble. `when` starts the message of a failure.
 */
async function expectOneSourceBubbleOnTheSpeechBubble(
    page: Page,
    when: string,
): Promise<void> {
    await expectSourceBubbleStates(
        page,
        ["full", "none"],
        `${when}, the speech bubble's source bubble is not the one showing in full.`,
    );
    expect(
        await getShownSourceBubbleCount(page),
        `${when}, the page does not show exactly one source bubble.`,
    ).toBe(1);
}
