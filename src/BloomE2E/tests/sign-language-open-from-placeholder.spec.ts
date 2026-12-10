// Clicking an empty video placeholder brings up the Sign Language tool, whichever tool was showing
// before. Double-clicking it does the same, since a person may still double-click as older Bloom
// versions asked.
//
// Test Case ID 588, "Open SL From Placeholder". The placeholder is the empty video box of a "Video
// Over Text" page; the Talking Book tool is expanded before each click, so the Sign Language tool
// can only be expanded afterwards because the click on the placeholder brought it up.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForEditablePage,
} from "../helpers/bookMaking";
import { realClick } from "../helpers/realClick";
import {
    enableToolForBook,
    expandToolByHeader,
    expectExpandedTool,
    getExpandedTool,
    showToolbox,
} from "../helpers/toolbox";
import { getVideoSource, videoBoxes } from "../helpers/videos";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "sign-language-open-from-placeholder",
        languages: ["en"],
    },
});

/** Add a "Video Over Text" page, go to it, and return its empty video placeholder. */
async function addVideoPageAndFindPlaceholder(page: Page) {
    const before = new Set((await getContentPages(page)).map((p) => p.id));
    await addPage(page, "Video Over Text");
    const added = (await getContentPages(page)).filter(
        (p) => !before.has(p.id),
    );
    expect(added, 'test setup: adding a "Video Over Text" page').toHaveLength(
        1,
    );
    await goToPage(page, added[0].id);
    await waitForEditablePage(page);
    await expect(
        videoBoxes(page),
        'test setup: a "Video Over Text" page has one video box',
    ).toHaveCount(1);
    const placeholder = videoBoxes(page).first();
    expect(
        await getVideoSource(placeholder),
        "test setup: the new page's video box should be an empty placeholder",
    ).toBe("");
    return placeholder;
}

/** Expand the Talking Book tool, so that the Sign Language tool is not the expanded one. */
async function expandAnotherTool(page: Page): Promise<void> {
    await expandToolByHeader(page, "talkingBook");
    expect(
        await getExpandedTool(page),
        "test setup: the Talking Book tool should be the expanded tool before the click",
    ).toBe("talkingBook");
}

test("clicking or double-clicking an empty video placeholder opens the Sign Language tool [Test Case ID 588]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));
    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await enableToolForBook(page, bookFolder, "talkingBook");
    await showToolbox(page);
    const placeholder = await addVideoPageAndFindPlaceholder(page);

    await test.step("a single click", async () => {
        await expandAnotherTool(page);
        await realClick(placeholder);
        await expectExpandedTool(
            page,
            "signLanguage",
            "A single click on the empty video placeholder did not open the Sign Language tool.",
        );
    });

    await test.step("a double click", async () => {
        await expandAnotherTool(page);
        await placeholder.dblclick({ timeout: slowed(15000) });
        await expectExpandedTool(
            page,
            "signLanguage",
            "A double click on the empty video placeholder did not open the Sign Language tool.",
        );
    });

    expect(
        await getVideoSource(placeholder),
        "Clicking the placeholder should leave it empty",
    ).toBe("");
});
