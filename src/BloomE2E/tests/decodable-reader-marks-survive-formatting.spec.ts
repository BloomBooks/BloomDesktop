// Formatting text keeps the Decodable Reader's marks on it (BL-17304). Formatting rebuilds the text
// nodes that the marks' CSS highlights point into, so each formatting action has to ask for a
// markup pass of its own (updateMarkupAfterEditorAction in pageEditingMarkup.ts); without one, the
// marks stayed gone until the next key press.
//
// Each step runs one formatting action on the whole text, then checks the marks with no key press
// in between, and checks that the text is still all selected, since the markup pass must put the
// selection back as it was for the next action to format the same text.
//
// The book is "Defined by Allowed Words" from the English Decodable pack, whose last stage allows
// every word typed here except "zebras" (see reader-quick-test-english-allowed-words.spec.ts).

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { clickInGroup, goToPage, typeInGroup } from "../helpers/bookMaking";
import {
    setReaderPhase,
    waitForReaderToolToRestore,
} from "../helpers/readerTools";
import {
    expectMarkedNotDecodable,
    openReaderToolsPackBook,
} from "../helpers/readerToolsPacks";
import {
    chooseSelectionTextColor,
    toggleSelectionFormatting,
} from "../helpers/selectionToolbar";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: { name: "decodable-marks-formatting", languages: ["en"] },
});

/** The book's last page, which uses the allowed words of all 11 stages. */
const kLastPage = "9cd25642-3ee1-400d-9082-6d40a6b200f9";
const kTextGroup = ".bloom-translationGroup";
const kTyped = "I am Sam.\nI like zebras.";
/** A color of the selection toolbar's text palette. */
const kRed = "#ff1616";
const kAnyFormatting = "strong, b, em, i, u, sup, span[style*='color']";

/**
 * One formatting action on the selected text, and what it leaves: `selector` matches an element
 * in the box after it, or nothing when `none` is set.
 */
interface IFormattingStep {
    action: string;
    run: (page: Page, box: Locator) => Promise<void>;
    selector: string;
    none?: boolean;
}

const kSteps: IFormattingStep[] = [
    {
        action: "Control+B",
        run: (_page, box) => box.press("Control+b"),
        selector: "strong, b",
    },
    {
        action: "Control+I",
        run: (_page, box) => box.press("Control+i"),
        selector: "em, i",
    },
    {
        action: "Control+U",
        run: (_page, box) => box.press("Control+u"),
        selector: "u",
    },
    {
        action: "the toolbar's Superscript button",
        run: async (page) => {
            await toggleSelectionFormatting(page, "superscript");
        },
        selector: "sup",
    },
    {
        action: "the toolbar's Bold button, on bold text",
        run: async (page) => {
            await toggleSelectionFormatting(page, "bold");
        },
        selector: "strong, b",
        none: true,
    },
    {
        action: "a color from the toolbar's text color button",
        run: (page) => chooseSelectionTextColor(page, kRed),
        selector: "span[style*='color']",
    },
    {
        action: "Control+Space (Remove Formatting)",
        run: (_page, box) => box.press("Control+Space"),
        selector: kAnyFormatting,
        none: true,
    },
];

/**
 * Wait until the whole text of the box is selected, and fail with `message` if it never is. White
 * space is left out of the comparison: the selection has a line break between two paragraphs, and
 * the box's textContent has nothing there.
 */
async function expectAllSelected(box: Locator, message: string) {
    await expect
        .poll(
            () =>
                box.evaluate((element) => {
                    const withoutSpace = (text: string) =>
                        text.replace(/[\s​]+/g, "");
                    const selected = withoutSpace(
                        element.ownerDocument.getSelection()?.toString() ?? "",
                    );
                    const all = withoutSpace(element.textContent ?? "");
                    return selected === all
                        ? "all of it"
                        : `"${selected}" of "${all}"`;
                }),
            { timeout: slowed(15000), message },
        )
        .toBe("all of it");
}

test("the Decodable Reader keeps its marks through Bold, Italic, Underline, Superscript, a text color and Remove Formatting", async ({
    bloomApp,
}) => {
    const { page, book } = await openReaderToolsPackBook(
        bloomApp,
        "English Decodable",
        "Defined by Allowed Words",
    );
    await waitForReaderToolToRestore(page, "decodableReader", book);
    await goToPage(page, kLastPage);
    await setReaderPhase(page, "decodableReader", 11);
    await typeInGroup(page, kTextGroup, "en", kTyped);
    await expectMarkedNotDecodable(
        page,
        ["zebras"],
        'At stage 11, the Decodable Reader should mark "zebras", which is in no allowed-words list, and nothing else.',
    );

    const box = await clickInGroup(page, kTextGroup, "en");
    await box.press("Control+a");
    await expectAllSelected(box, "Control+A should have selected the text.");

    for (const step of kSteps) {
        await test.step(step.action, async () => {
            await step.run(page, box);
            const formatted = box.locator(step.selector);
            if (step.none) {
                await expect(
                    formatted,
                    `After ${step.action}, the text should have no "${step.selector}".`,
                ).toHaveCount(0);
            } else {
                await expect(
                    formatted.first(),
                    `After ${step.action}, the text should be in a "${step.selector}".`,
                ).toBeVisible();
            }
            await expectMarkedNotDecodable(
                page,
                ["zebras"],
                `After ${step.action}, the Decodable Reader should still mark "zebras", with no key press since.`,
            );
            await expectAllSelected(
                box,
                `The text should still be all selected after ${step.action}.`,
            );
        });
    }
});
