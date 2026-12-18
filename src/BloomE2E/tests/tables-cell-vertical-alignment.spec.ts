// Vertical alignment of the text in a table cell (BL-17278). The Cell menu offers Top, Middle and
// Bottom. The table library carries the choice out by aligning the cell's content box, but in
// Bloom that box is the text box's translation group, which fills the cell, so Bloom has to move
// the text inside it as it does for a text box whose Vertical Alignment is set. These tests choose
// each alignment in a cell that is much taller than its text, and check where the text lands, with
// one language showing and with two. With two, Middle and Bottom move both languages together.
//
// Tables are a Pro-tier feature behind the "tables" experiment; see tables-core.spec.ts for why
// the collection is given both this way.

import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import {
    cell,
    dragBoundary,
    makeBookWithTableOnCanvasPage,
    setCellVerticalAlignment,
    toggleCellLanguageInCellMenu,
    typeInCell,
} from "../helpers/tables";
import type { VerticalAlignment } from "../helpers/textBoxScrollBars";
import { getInlineImages, pastePictureIntoText } from "../helpers/inlineImages";
import { copyToClipboard } from "../helpers/clipboard";
import { kBird } from "../helpers/imagePasting";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "tables-cell-vertical-alignment",
        languages: ["en", "fr"],
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
    experimentalFeatures: ["tables"],
});

const ROW = 0;
const COLUMN = 0;

// How far, in CSS pixels, the text may sit from where the alignment puts it. The line height and
// the cell's padding are both well under the gap that a wrong alignment leaves in a tall row.
const kTolerancePx = 6;

// The most room, in CSS pixels, that may separate two languages' lines when the cell aligns its text
// to the middle or the bottom: the gap Bloom keeps between languages, and no share of the free
// space in the cell.
const kMaxGapBetweenLanguagesPx = 20;

// How far to drag the bottom boundary of the cell's row down: enough to leave far more room than
// two lines of text take, and still keep the table on the page.
const kGrowRowBy = 150;

/**
 * Where the visible text of a cell sits within the cell's content box (inside its padding and
 * borders): the gap above the first line, below the last, and the widest gap between two lines.
 */
async function measureTextInCell(target: Locator) {
    return target.evaluate((cellElement) => {
        const style = getComputedStyle(cellElement);
        const cellRect = cellElement.getBoundingClientRect();
        const contentTop =
            cellRect.top +
            parseFloat(style.borderTopWidth) +
            parseFloat(style.paddingTop);
        const contentBottom =
            cellRect.bottom -
            parseFloat(style.borderBottomWidth) -
            parseFloat(style.paddingBottom);
        const rects = Array.from(
            cellElement.querySelectorAll(
                ".bloom-editable.bloom-visibility-code-on p",
            ),
        )
            .filter((p) => (p.textContent ?? "").trim() !== "")
            .map((p) => p.getBoundingClientRect())
            .sort((a, b) => a.top - b.top);
        let widestGapBetweenLines = 0;
        for (let i = 1; i < rects.length; i++)
            widestGapBetweenLines = Math.max(
                widestGapBetweenLines,
                rects[i].top - rects[i - 1].bottom,
            );
        return {
            above: rects[0].top - contentTop,
            below: contentBottom - rects[rects.length - 1].bottom,
            widestGapBetweenLines,
        };
    });
}

/** Whether a cell's text sits where `alignment` puts it. */
function isAligned(
    alignment: VerticalAlignment,
    {
        above,
        below,
        widestGapBetweenLines,
    }: Awaited<ReturnType<typeof measureTextInCell>>,
): boolean {
    if (alignment === "top") return above <= kTolerancePx;
    // Middle and Bottom move the text as one block: the languages stay together rather than each
    // taking its own share of the cell.
    if (widestGapBetweenLines > kMaxGapBetweenLanguagesPx) return false;
    if (alignment === "bottom") return below <= kTolerancePx;
    return Math.abs(above - below) <= kTolerancePx;
}

for (const languages of [["en"], ["en", "fr"]]) {
    test(`a cell's text goes where its vertical alignment says, with ${languages.join(" and ")} showing`, async ({
        page,
    }) => {
        await makeBookWithTableOnCanvasPage(page, languages);
        // A new cell shows only the first language; a person ticks the second in the Cell menu.
        if (languages.length > 1)
            await toggleCellLanguageInCellMenu(page, ROW, COLUMN, "L2");
        for (const language of languages)
            await typeInCell(page, ROW, COLUMN, language, "Short");
        // Make the row far taller than the text needs, so that where the text sits shows.
        await dragBoundary(page, "row", ROW, kGrowRowBy);
        const target = await cell(page, ROW, COLUMN);
        const start = await measureTextInCell(target);
        expect(
            start.above + start.below + start.widestGapBetweenLines,
            "The cell is not much taller than its text, so it cannot show an alignment.",
        ).toBeGreaterThan(40);

        const alignments: VerticalAlignment[] = ["bottom", "center", "top"];
        for (const alignment of alignments) {
            await setCellVerticalAlignment(page, ROW, COLUMN, alignment);
            await expect
                .poll(
                    async () =>
                        isAligned(alignment, await measureTextInCell(target)),
                    {
                        timeout: slowed(5000),
                        message: `With the cell's vertical alignment set to ${alignment}, the text is not there.`,
                    },
                )
                .toBe(true);
        }
    });
}

// A text box that holds an inline picture lays its text out as a block (display: flow-root), so
// that the text wraps beside the picture; the rule that lets Middle and Bottom move a cell's text
// must not take that away.
for (const alignment of ["center", "bottom"] as const) {
    test(`text still wraps beside an inline picture in a cell set to ${alignment}`, async ({
        page,
    }) => {
        await makeBookWithTableOnCanvasPage(page, ["en"]);
        await typeInCell(page, ROW, COLUMN, "en", "Short");
        await setCellVerticalAlignment(page, ROW, COLUMN, alignment);
        const group = `.bloom-cell[data-valign="${alignment}"] > .bloom-translationGroup`;
        await copyToClipboard(page, { picture: kBird.path, text: kBird.path });
        await pastePictureIntoText(page, group, "en");
        const [block] = (await getInlineImages(page, group)).filter(
            (b) => b.languageTag === "en",
        );
        expect(
            block.display,
            "The text box that holds the picture is not laid out as a block, so its text cannot wrap beside the picture.",
        ).toBe("flow-root");
    });
}
