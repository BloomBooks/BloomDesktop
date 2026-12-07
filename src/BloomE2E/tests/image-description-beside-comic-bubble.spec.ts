// A speech bubble on the right side of a comic page does not stop a person from typing the page's
// image description. The Image Description tool shows the description box on the right of the
// picture, where such a bubble sits, and in Bloom 4.7 to 4.9 the bubble lay over that box, so a
// click meant for the description landed in the bubble and the description could not be typed
// (BL-8515). Now the tool shrinks the picture, with its bubbles, into the left half of its box, so
// the description box is clear. The test clicks in the description box and types, the way a
// person does: a click that the bubble catches would leave the box without the focus, and the
// test would fail there. It then checks that the description, and not the bubble, got the words,
// and that the book saved both.
//
// Automates the manual test "Overlay Bubble Image Description" (Test Case ID 578).

import { expect, test } from "../fixtures/bloomTest";
import {
    readSavedCanvasTexts,
    readSavedTextBoxTexts,
} from "../helpers/bookHtml";
import {
    addPage,
    editablePageFrame,
    getContentPages,
    getPages,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
} from "../helpers/bookMaking";
import {
    canvasElement,
    dragPaletteItemOntoCanvas,
    getCanvasElementText,
    getCanvasRect,
    getRect,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { expectNoOverlap } from "../helpers/geometry";
import {
    kImageDescriptionGroup,
    openImageDescriptionTool,
} from "../helpers/imageDescription";
import { enableToolForBook } from "../helpers/toolbox";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "image-description-beside-comic-bubble",
        languages: ["en"],
        // Below Pro, the Canvas tool's palette sits behind a subscription notice.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const BUBBLE_TEXT = "TC578 the bubble's words";
const DESCRIPTION = "TC578 a picture with a speech bubble on its right.";

/** The class the Image Description tool puts on the page's body while it shows descriptions. */
const kShowingDescriptions = /\bbloom-showImageDescriptions\b/;

test("a speech bubble on the right of a comic page leaves the picture's description free to type in [Test Case ID 578]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const made = await step(
        "Make a Digital Comic Book and put a speech bubble on the right side of its comic page",
        async () => {
            const bookFolder = await makeBookFromTemplate(
                page,
                "Digital Comic Book",
            );
            await enableToolForBook(page, bookFolder, "imageDescription");
            // A new Digital Comic Book has only its front and back matter.
            await addPage(page, "Comic", 1, "Digital Comic Book");
            const [comicPage] = await getContentPages(page);
            if (!comicPage)
                throw new Error("The Digital Comic Book has no comic page.");
            await goToPage(page, comicPage.id);

            const bubble = await dragPaletteItemOntoCanvas(page, "speech", {
                xFraction: 0.8,
                yFraction: 0.5,
            });
            await selectCanvasElement(page, bubble);
            await typeInCanvasElement(page, BUBBLE_TEXT);

            // Sanity check: the bubble really is on the right side of the page's picture, where
            // the description box will show.
            const canvasRect = await getCanvasRect(page);
            const bubbleRect = await getRect(
                canvasElement(page, bubble),
                "the speech bubble",
            );
            expect(
                bubbleRect.x,
                "test setup: the speech bubble should lie in the right half of the comic page's picture",
            ).toBeGreaterThan(canvasRect.x + canvasRect.width / 2);
            return { bookFolder, pageId: comicPage.id, bubble };
        },
    );
    if (!made) throw new Error("The comic page was never made.");

    await step(
        "Open the Image Description tool and check that the bubble does not lie over the description box",
        async () => {
            await openImageDescriptionTool(page);
            await expect(editablePageFrame(page).locator("body")).toHaveClass(
                kShowingDescriptions,
            );
            const description = editablePageFrame(page)
                .locator(`.bloom-canvas ${kImageDescriptionGroup}:visible`)
                .first();
            await expect(
                canvasElement(page, made.bubble),
                "With the Image Description tool open, the speech bubble should still be showing",
            ).toBeVisible();
            // The tool shrinks the picture, with its bubbles, over a moment, so wait until the
            // bubble is clear of the description box.
            await expect
                .poll(
                    async () => {
                        const bubbleRect = await getRect(
                            canvasElement(page, made.bubble),
                            "the speech bubble",
                        );
                        const descriptionRect = await getRect(
                            description,
                            "the picture's description box",
                        );
                        try {
                            expectNoOverlap(
                                [
                                    {
                                        name: "the speech bubble",
                                        rect: bubbleRect,
                                    },
                                    {
                                        name: "the description box",
                                        rect: descriptionRect,
                                    },
                                ],
                                "With the Image Description tool open",
                            );
                            return "clear";
                        } catch (e) {
                            return (e as Error).message;
                        }
                    },
                    {
                        message:
                            "the speech bubble should move clear of the description box",
                        timeout: slowed(15000),
                    },
                )
                .toBe("clear");
        },
    );

    await step(
        "Click in the description box and type a description, as a person does",
        async () => {
            // typeInGroup clicks in the box and fails unless the box then has the focus, so a
            // bubble that caught the click would stop the test here.
            await typeInGroup(page, kImageDescriptionGroup, "en", DESCRIPTION);
            expect(
                await getCanvasElementText(page, made.bubble),
                "Typing the description should leave the speech bubble's words as they were",
            ).toBe(BUBBLE_TEXT);
        },
    );

    await step(
        "Leave the page and check that the book saved the description and the bubble's words",
        async () => {
            const cover = (await getPages(page))[0];
            await goToPage(page, cover.id);
            expect(
                (
                    await readSavedTextBoxTexts(
                        page,
                        made.bookFolder,
                        made.pageId,
                        kImageDescriptionGroup,
                    )
                ).en,
                "the saved comic page's image description",
            ).toBe(DESCRIPTION);
            expect(
                (
                    await readSavedCanvasTexts(
                        page,
                        made.bookFolder,
                        made.pageId,
                        "en",
                    )
                ).map((saved) => saved.text),
                "the saved comic page's speech bubble",
            ).toEqual([BUBBLE_TEXT]);
        },
    );
});
