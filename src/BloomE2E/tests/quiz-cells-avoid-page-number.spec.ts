// A Comprehension Quiz page keeps its answer "cells" clear of the page number, at the device sizes
// and at A5. Bloom draws the page number as the page's ::after (the appearance theme places it at
// the bottom of the page), and the quiz's cells sit in the page's margin box, so a quiz that grows
// too tall at a small size runs its last answers down over the number. That happened at Device
// 16x9 Landscape in Bloom 5.0 (BL-9823), and the Notion case notes that answers overran the page
// number again in Bloom 6.5.3019.
//
// Automates the manual test "Quiz Cells Avoid Page Number" (Test Case ID 531).
//
// The test adds a quiz page, types a question and one short answer in each of the six answer
// cells (the case assumes that the person keeps the text from overflowing, so every answer is one
// line), and then draws the book at each size the case names. At each size it measures the page
// number and every answer cell in the page's own CSS pixels, and expects every cell to end above
// the top of the number.

import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/bloomTest";
import {
    addPageAndGetId,
    editablePageFrame,
    goToPage,
    makeBookFromTemplate,
    typeInGroup,
    waitForSnapshotStreamIdle,
} from "../helpers/bookMaking";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { setPageSize } from "../helpers/pageSize";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "quiz-cells-avoid-page-number",
        languages: ["en"],
        // Quiz pages need a subscription.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

const LANG = "en";

// The sizes that the case names: Ebook 16x9 Landscape, Ebook 9x16 Portrait, and A5 in both
// orientations.
const kSizes = [
    "Device16x9Landscape",
    "Device16x9Portrait",
    "A5Portrait",
    "A5Landscape",
];

function groupWithStyle(style: string): string {
    // The template gives the group the style's class, and Bloom moves it onto the group's boxes.
    return `.bloom-translationGroup:is(.${style}, :has(> .${style}))`;
}

/** A rectangle in the page's own CSS pixels, from the top left corner of the page. */
interface IBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

interface IQuizPageLayout {
    /** The layout class on the page, e.g. "A5Portrait". */
    size: string;
    /** Where the page number is drawn. */
    pageNumber: IBox;
    /** Where each answer cell is, in the order of the page. */
    cells: IBox[];
}

/** Measure the page number and the answer cells of the quiz page being edited. */
async function measureQuizPage(
    page: Page,
    quizPageId: string,
): Promise<IQuizPageLayout> {
    const quizPage = editablePageFrame(page).locator(
        `.bloom-page[id="${quizPageId}"]`,
    );
    await quizPage.waitFor({ state: "visible", timeout: slowed(30000) });
    return quizPage.evaluate((element) => {
        if (!element.classList.contains("numberedPage"))
            throw new Error(
                `test setup: the quiz page should show a page number, but its classes are "${element.className}"`,
            );
        const pageRect = element.getBoundingClientRect();
        // The Edit tab may scale the page to its zoom; measure in the page's own pixels.
        const scale = pageRect.width / (element as HTMLElement).offsetWidth;
        const originX = pageRect.left + element.clientLeft * scale;
        const originY = pageRect.top + element.clientTop * scale;

        // The page number is the page's ::after, absolutely placed in the page, so its resolved
        // left, top, margins, width and height are in the page's pixels already.
        const n = getComputedStyle(element, "::after");
        if (n.display === "none" || n.content === "none" || n.content === "")
            throw new Error(
                `test setup: the quiz page draws no page number (display "${n.display}", content ${n.content})`,
            );
        const px = (value: string) => parseFloat(value) || 0;
        let width = px(n.width);
        let height = px(n.height);
        if (n.boxSizing !== "border-box") {
            width +=
                px(n.paddingLeft) +
                px(n.paddingRight) +
                px(n.borderLeftWidth) +
                px(n.borderRightWidth);
            height +=
                px(n.paddingTop) +
                px(n.paddingBottom) +
                px(n.borderTopWidth) +
                px(n.borderBottomWidth);
        }
        // At the device sizes the theme centers the number with auto margins between left: 0 and
        // right: 0, so its box starts at left plus the used left margin.
        const left = px(n.left) + px(n.marginLeft);
        const top = px(n.top) + px(n.marginTop);
        const pageNumber = {
            left,
            top,
            right: left + width,
            bottom: top + height,
        };

        const cells = Array.from(
            element.querySelectorAll(".checkbox-and-textbox-choice"),
        ).map((cell) => {
            const r = cell.getBoundingClientRect();
            return {
                left: (r.left - originX) / scale,
                top: (r.top - originY) / scale,
                right: (r.right - originX) / scale,
                bottom: (r.bottom - originY) / scale,
            };
        });
        const size =
            [...element.classList].find((c) =>
                /^[A-Za-z0-9]+(Portrait|Landscape)$/.test(c),
            ) ?? "";
        return { size, pageNumber, cells };
    });
}

function describe(box: IBox): string {
    const r = (v: number) => Math.round(v * 10) / 10;
    return `(${r(box.left)}, ${r(box.top)})-(${r(box.right)}, ${r(box.bottom)})`;
}

test("A quiz page's answer cells do not run into the page number [Test Case ID 531]", async ({
    page,
    step,
}) => {
    test.setTimeout(slowed(600000));

    const quizPageId = await step(
        "Add a Comprehension Quiz page, with a question and a one-line answer in every cell",
        async () => {
            await makeBookFromTemplate(page, "Basic Book");
            const id = await addPageAndGetId(page, "Comprehension Quiz");
            await goToPage(page, id);
            await typeInGroup(
                page,
                groupWithStyle("QuizQuestion-style"),
                LANG,
                "Where did the cat sleep?",
            );
            const cellCount = await editablePageFrame(page)
                .locator(".checkbox-and-textbox-choice")
                .count();
            expect(
                cellCount,
                "Sanity check: the quiz template has six answer cells",
            ).toBe(6);
            for (let index = 0; index < cellCount; index++)
                await typeInGroup(
                    page,
                    groupWithStyle("QuizAnswer-style"),
                    LANG,
                    `Answer ${index + 1}`,
                    index,
                );
            await waitForSnapshotStreamIdle(page);
            return id;
        },
    );
    if (!quizPageId) throw new Error("The quiz page was not made.");

    for (const size of kSizes) {
        await step(
            `At ${size}, every answer cell ends above the page number`,
            async () => {
                await setPageSize(page, size);
                await goToPage(page, quizPageId);
                const layout = await measureQuizPage(page, quizPageId);
                expect(
                    layout.size,
                    `Sanity check: the quiz page is drawn at ${size}`,
                ).toBe(size);
                expect(
                    layout.cells.length,
                    "Sanity check: the quiz page still has its six answer cells",
                ).toBe(6);
                expect(
                    layout.pageNumber.right - layout.pageNumber.left > 0 &&
                        layout.pageNumber.bottom - layout.pageNumber.top > 0,
                    `Sanity check: the page number has a size at ${size} (${describe(layout.pageNumber)})`,
                ).toBe(true);
                // Every cell must end above the number. Checking only for overlap would let the
                // cells run on past the number when it happens to fall in the gap between two of
                // them, or beside them (at A5 the number sits in the side margin, outside the
                // cells' column). Half a pixel covers rounding in the zoomed page.
                const intoTheNumber = layout.cells
                    .map((cell, index) => ({ index, cell }))
                    .filter(
                        ({ cell }) => cell.bottom > layout.pageNumber.top + 0.5,
                    )
                    .map(
                        ({ index, cell }) =>
                            `cell ${index + 1} at ${describe(cell)} reaches ${Math.round((cell.bottom - layout.pageNumber.top) * 10) / 10}px below the number's top`,
                    );
                expect(
                    intoTheNumber,
                    `At ${size}, the answer cells should end above the page number at ${describe(layout.pageNumber)}`,
                ).toEqual([]);
            },
        );
    }
});
