// A picture's description stays shown when the Edit tab's zoom changes. Image descriptions are
// hidden unless a tool shows them: the Image Description tool shows them while it is open, and the
// Talking Book tool shows them by itself on a page whose description has text, so that it can be
// recorded (talkingBookTool.tsx showImageDescriptionsIfAny). Zooming once hid them under the
// Talking Book tool until the book was opened again (BL-9115), so the test zooms under each tool,
// both ways, and goes to another page and back while zoomed, as that card's steps did.
//
// Automates the manual test "Image Description Survives Zoom" (Test Case ID 503).

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    setContentLanguages,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { enableToolForBook, expandToolByHeader } from "../helpers/toolbox";
import {
    clickZoomButton,
    expectPageDrawnAtZoom,
    getZoom,
    setZoom,
} from "../helpers/workspace";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-description-survives-zoom",
        languages: ["en"],
    },
});

const kFirstDescription = "A goat stands on a rock.";
const kSecondDescription = "Two birds sit in a tree.";

/**
 * Wait until the page being edited shows its picture's description, with `text` in it: the body
 * has the class that shows descriptions, and the description's text box is drawn with that text.
 * `when` names the moment in the failure message.
 */
async function expectDescriptionShown(
    page: Page,
    text: string,
    when: string,
): Promise<void> {
    const frame = editablePageFrame(page);
    await expect(
        frame.locator("body"),
        `${when}: the page is no longer set to show image descriptions.`,
    ).toHaveClass(/\bbloom-showImageDescriptions\b/, {
        timeout: slowed(30000),
    });
    const description = frame
        .locator(`${kImageDescriptionGroup} .bloom-editable[lang="en"]`)
        .first();
    await expect(
        description,
        `${when}: the picture's description is hidden.`,
    ).toBeVisible({ timeout: slowed(30000) });
    await expect(
        description,
        `${when}: the picture's description lost its text.`,
    ).toHaveText(text);
}

/**
 * Click the top bar's zoom button `clicks` times in `direction`, as a person does, and check after
 * each click, once the page is drawn at the new zoom, that it still shows its description.
 */
async function zoomAndExpectDescriptionShown(
    page: Page,
    direction: "in" | "out",
    clicks: number,
    text: string,
    tool: string,
): Promise<void> {
    for (let i = 0; i < clicks; i++) {
        const zoom = await clickZoomButton(page, direction);
        // Bloom reports the new zoom a moment before the page is drawn at it.
        await expectPageDrawnAtZoom(page, zoom);
        await expectDescriptionShown(
            page,
            text,
            `With the ${tool} open, after zooming ${direction} to ${zoom}%`,
        );
    }
}

test("a picture's description stays shown when the zoom changes, under the Image Description tool and the Talking Book tool [Test Case ID 503]", async ({
    page,
}) => {
    test.setTimeout(slowed(300000));

    const bookFolder = await makeBookFromTemplate(page, "Basic Book");
    await addPage(page, "Basic Text & Image", 2);
    await setContentLanguages(page, ["en"]);
    await enableToolForBook(page, bookFolder, "imageDescription");
    const [firstPage, secondPage] = await getContentPages(page);

    // Write a description for each page's picture with the Image Description tool, as a person
    // does.
    await goToPage(page, firstPage.id);
    await openImageDescriptionTool(page);
    await typeInGroup(page, kImageDescriptionGroup, "en", kFirstDescription);
    await goToPage(page, secondPage.id);
    await typeInGroup(page, kImageDescriptionGroup, "en", kSecondDescription);
    await goToPage(page, firstPage.id);

    const zoomWas = (await getZoom(page)).zoom;
    try {
        // Under the Image Description tool.
        await expectDescriptionShown(
            page,
            kFirstDescription,
            "With the Image Description tool open, before zooming",
        );
        await zoomAndExpectDescriptionShown(
            page,
            "in",
            2,
            kFirstDescription,
            "Image Description tool",
        );
        await zoomAndExpectDescriptionShown(
            page,
            "out",
            4,
            kFirstDescription,
            "Image Description tool",
        );

        // Under the Talking Book tool, which is where zooming once hid the description.
        await expandToolByHeader(page, "talkingBook");
        await expectDescriptionShown(
            page,
            kFirstDescription,
            "With the Talking Book tool open, before zooming",
        );
        await zoomAndExpectDescriptionShown(
            page,
            "in",
            3,
            kFirstDescription,
            "Talking Book tool",
        );

        // Another page, and back, while zoomed.
        await goToPage(page, secondPage.id);
        await expectDescriptionShown(
            page,
            kSecondDescription,
            "With the Talking Book tool open and the zoom changed, on the next page",
        );
        await goToPage(page, firstPage.id);
        await expectDescriptionShown(
            page,
            kFirstDescription,
            "With the Talking Book tool open and the zoom changed, back on the first page",
        );

        await zoomAndExpectDescriptionShown(
            page,
            "out",
            3,
            kFirstDescription,
            "Talking Book tool",
        );
    } finally {
        // Bloom keeps the zoom as a user setting.
        await setZoom(page, zoomWas);
    }
});
