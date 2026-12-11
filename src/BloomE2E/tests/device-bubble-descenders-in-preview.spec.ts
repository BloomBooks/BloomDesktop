// A speech bubble on a Device page, sized tight around its text by Auto Height, shows every letter
// in the BloomPUB preview, descenders included, and breaks its lines where the Edit tab does.
//
// Automates the part of the manual test "Device Format Display Match" (Test Case ID 322) that the
// desktop can reach: the Bloom Reader preview in Publish > BloomPUB. Seeing the same on a real Bloom
// Reader phone stays with a tester.
//
// The words are those of BL-7929, where the "y" of "baby" and the "g" of "going" were cut off in a
// Device16x9Portrait speech bubble in Bloom Player: the bubble's text box kept its height from the
// Edit tab, which was too short for the descenders as Bloom Player drew them. The bubble is made
// narrow enough that "baby" and "going" fall on two lines, so a descender of the first line and one
// of the last are both checked, and so is where the line breaks.

import { expect, test } from "../fixtures/bloomTest";
import {
    addPage,
    getContentPages,
    goToPage,
    makeBookFromTemplate,
    waitForPageToSettle,
} from "../helpers/bookMaking";
import {
    canvasElementTextBox,
    dragCanvasElementSide,
    dragPaletteItemOntoCanvas,
    getCanvasElementAutoHeight,
    selectCanvasElement,
    typeInCanvasElement,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { expectInside } from "../helpers/geometry";
import { getPageSize, setPageSize } from "../helpers/pageSize";
import {
    getPreviewTextBox,
    openPublishDestination,
    showBloomPubPreview,
    showPreviewPage,
} from "../helpers/publish";
import { getTextInk, type ITextInk } from "../helpers/textInk";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "device-bubble-descenders",
        languages: ["en"],
        // Below Pro, Bloom will not publish a book whose author put a canvas element in it.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const kWords = ["baby", "going"];

/**
 * Check that every line of the bubble's text shows all its letters: each line's ink lies inside
 * every element that clips the text, and inside the bubble.
 */
function expectEveryLetterShown(textInk: ITextInk, where: string): void {
    for (const line of textInk.lines) {
        expectInside(
            line.ink,
            textInk.clip,
            `In ${where}, the letters of "${line.text}"`,
            `the part of the page that ${textInk.clippedBy.join(" and ") || "nothing"} lets show`,
        );
        expectInside(
            line.ink,
            textInk.bubble,
            `In ${where}, the letters of "${line.text}"`,
            "the speech bubble",
        );
    }
}

test("a tight speech bubble on a Device page shows its descenders in the BloomPUB preview, with the Edit tab's line breaks [Test Case ID 322]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(300000));

    const canvasPage = await step(
        "Make a Device 16x9 Portrait book with a Canvas page",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            await addPage(page, "Canvas");
            const [contentPage] = await getContentPages(page);
            await goToPage(page, contentPage.id);
            await setPageSize(page, "Device16x9Portrait");
            expect(await getPageSize(page)).toBe("Device16x9Portrait");
            return contentPage;
        },
    );
    if (!canvasPage) throw new Error("The book has no content page.");

    const bubble = await step(
        `Add a speech bubble and type "${kWords.join(" ")}"`,
        async () => {
            const added = await dragPaletteItemOntoCanvas(page, "speech", {
                xFraction: 0.5,
                yFraction: 0.3,
            });
            await selectCanvasElement(page, added);
            expect(
                await getCanvasElementAutoHeight(page),
                "test setup: a new speech bubble should have Auto Height on, which keeps it tight around its text",
            ).toBe(true);
            await typeInCanvasElement(page, kWords.join(" "));
            return added;
        },
    );
    if (bubble === undefined) throw new Error("No bubble was added.");
    const editBox = canvasElementTextBox(page, bubble);

    const editInk = await step(
        "Narrow the bubble until each word has a line of its own",
        async () => {
            const before = await getTextInk(editBox);
            expect(
                before.lines.map((line) => line.text),
                "test setup: the words should start on one line",
            ).toEqual([kWords.join(" ")]);
            // Leave room for "going" and a little more, but not for "baby going".
            const oneLine = before.lines[0].ink.width;
            const roomWanted = oneLine * 0.75;
            await dragCanvasElementSide(
                page,
                "e",
                -(before.contentWidth - roomWanted),
            );
            await waitForPageToSettle(page);
            let ink = before;
            await expect
                .poll(
                    async () => {
                        ink = await getTextInk(editBox);
                        return ink.lines.map((line) => line.text);
                    },
                    {
                        timeout: slowed(15000),
                        message:
                            "test setup: the narrowed bubble should show each word on a line of its own",
                    },
                )
                .toEqual(kWords);
            // The bubble's Auto Height grows it to the two lines a moment after the text wraps.
            await expect
                .poll(
                    async () => {
                        ink = await getTextInk(editBox);
                        return (
                            ink.bubble.y +
                            ink.bubble.height -
                            (ink.lines[1].ink.y + ink.lines[1].ink.height)
                        );
                    },
                    {
                        timeout: slowed(15000),
                        message:
                            'The bubble did not grow to show the "g" of "going" below its first line.',
                    },
                )
                .toBeGreaterThanOrEqual(0);
            for (const line of ink.lines)
                expect(
                    line.descent,
                    `test setup: "${line.text}" should have a descender`,
                ).toBeGreaterThan(0);
            return ink;
        },
    );

    if (!editInk) throw new Error("The bubble's text was never measured.");

    await step("See every letter of both lines in the Edit tab", async () => {
        expectEveryLetterShown(editInk, "the Edit tab");
    });

    const previewInk = await step(
        "Open the BloomPUB preview and go to the page with the bubble",
        async () => {
            await openPublishDestination(page, "BloomPUB");
            const player = await showBloomPubPreview(page);
            const bookPage = await showPreviewPage(player, canvasPage.id);
            const box = getPreviewTextBox(bookPage, kWords[0]);
            await expect(
                box,
                "test setup: the preview should show the bubble's text",
            ).toHaveCount(1);
            return getTextInk(box);
        },
    );
    if (!previewInk) throw new Error("The BloomPUB preview never opened.");

    await step(
        "See the same line breaks as in the Edit tab, and every letter, descenders included",
        async () => {
            expect(
                previewInk.lines.map((line) => line.text),
                "The BloomPUB preview should break the bubble's lines where the Edit tab does.",
            ).toEqual(editInk.lines.map((line) => line.text));
            expectEveryLetterShown(previewInk, "the BloomPUB preview");
        },
    );
});
