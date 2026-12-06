// Comic books made before Bloom 6 still show their bubbles where their author put them once Bloom
// moves them to canvas elements: each bubble and text box keeps its place and width on the picture,
// keeps its style (a text box with no bubble stays one, and does not become a bubble), shows all
// of its text with nothing overflowing, and, when selected, has its handles where it is.
//
// Automates "Comic Bubbles Migration" (Test Case ID 789), a regression check for BL-14761, in which
// Bloom 6.2 read the percentages that older books stored for a bubble's place as pixels, and moved
// every bubble of an old comic book towards the picture's top left corner.
//
// The books are the case's, fetched from Bloom Library when the test runs
// (helpers/bloomLibraryDownload.ts), as its tester downloads them, so the test needs Bloom Library
// to be reachable. Two of them, "Hannah and Asher go to the bookstore" and "Hamza Overcomes", were
// last uploaded from Bloom 5.4 and still keep every bubble's place as percentages of its picture
// box; the test checks that the book on Bloom Library is still like that before it relies on it.
// The case's third book, "The Drought", and the extra book its notes name (mtpBEpRapj) have since
// been uploaded again from Bloom 6.4, so their bubbles are already canvas elements placed in
// pixels and no longer test the migration; the test leaves them out.
//
// "Where their author put them" is what the old book says: before Bloom opens the book, the test
// reads each bubble's place, size and style from the downloaded HTML, and then expects each
// canvas element on the page Bloom shows to cover that share of its canvas.
//
// The test leaves out a page whose old book had a bubble or text box that already reached below
// the bottom of its picture, such as page 3 of "Hamza Overcomes" (BL-17303). Bloom does not move
// such a box back onto the picture, so the box cannot grow to fit its text and Bloom rightly marks
// it overflowing; that is a page the author left that way, not a migration that went wrong.

import * as fs from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test, type IBloomApp } from "../fixtures/bloomTest";
import { downloadBookFromBloomLibrary } from "../helpers/bloomLibraryDownload";
import {
    editablePageFrame,
    editBook,
    waitForEditTabSettled,
} from "../helpers/bookMaking";
import { findBookHtmlPath } from "../helpers/bookHtml";
import {
    canvasElements,
    getRect,
    selectCanvasElementAt,
} from "../helpers/canvasElements";
import { kEnterpriseSubscriptionCode } from "../helpers/collectionSettings";
import { expectNoOverflowMarks } from "../helpers/overflowMarks";
import { selectPage } from "../helpers/pageThumbnails";
import {
    getHandleDrawingAt,
    isDrawingClearAt,
    readBubbleFamilySpec,
} from "../helpers/speechBubbleTail";
import { slowed } from "../fixtures/slowMode";

test.use({
    collectionSpec: {
        name: "comic-bubbles-migration",
        languages: ["en"],
        // The case's tester enters this code first; Hamza Overcomes' pages are enterprise-only.
        subscriptionCode: kEnterpriseSubscriptionCode,
    },
});

/**
 * How far a migrated canvas element's edge may be from where the old book's percentage puts it, in
 * the canvas's own pixels. Bloom rounds a position when it converts it to pixels.
 */
const kPlaceTolerancePx = 2;

/**
 * How far the selected element's control frame, which carries its handles, may reach beyond the
 * element on its left and right, in the canvas's own pixels. Bloom widens the frame of an element
 * that holds text by 3 pixels on each side, so that the side handles stay off the text
 * (alignControlFrameWithActiveElement in CanvasElementSelectionUi.ts); one more allows for
 * rounding.
 */
const kHandleFrameSideMarginPx = 4;

/** How far the control frame's top and bottom may be from the element's, in the canvas's pixels. */
const kHandleFrameEndTolerancePx = 1;

/** A Bloom Library book the test opens. */
interface IComicBook {
    /** The book's title, for the test's title. */
    name: string;
    /** The id in the book's Bloom Library link, https://bloomlibrary.org/book/<id>. */
    bloomLibraryId: string;
}

const kBooks: IComicBook[] = [
    {
        // From the case: https://bloomlibrary.org/my-books/book/1ayWSnUb1v. Speech, thought,
        // caption and pointed-arc bubbles, and text boxes with no bubble.
        name: "Hannah and Asher go to the bookstore",
        bloomLibraryId: "1ayWSnUb1v",
    },
    {
        // From the case: https://bloomlibrary.org/Create-Seeds/book/UHuZOinEA3. Every element is a
        // text box with no bubble.
        name: "Hamza Overcomes",
        bloomLibraryId: "UHuZOinEA3",
    },
];

/** One bubble or text box of an old comic page, as the downloaded book stores it. */
interface IOldBubble {
    /** The ComicalJS style in its data-bubble: "speech", "caption", "none" (no bubble), etc. */
    style: string;
    /** Its place and size, as percentages of its picture box. */
    leftPct: number;
    topPct: number;
    widthPct: number;
    /** Its height as a percentage of its picture box, when the old book gives one. */
    heightPct?: number;
    /** The text of each of its language boxes, by language tag. */
    texts: Record<string, string>;
}

/** A page of the old book that has bubbles. */
interface IOldComicPage {
    id: string;
    /** The page's number as the page list shows it. */
    number: string;
    bubbles: IOldBubble[];
}

/**
 * Every page of the downloaded book in `bookFolder` that has bubbles, with each bubble as the old
 * book stores it: a .bloom-textOverPicture in a .bloom-imageContainer, placed by percentages.
 * Fails when a bubble is not placed that way, since the book would then not test the migration.
 * `page` is used only as a DOM parser.
 */
async function readOldComicPages(
    page: Page,
    bookFolder: string,
): Promise<IOldComicPage[]> {
    const html = fs.readFileSync(findBookHtmlPath(bookFolder), "utf8");
    return page.evaluate((source) => {
        const dom = new DOMParser().parseFromString(source, "text/html");
        const percent = (value: string, what: string) => {
            if (!value.endsWith("%"))
                throw new Error(
                    `A bubble's ${what} is "${value}", not a percentage, so the book on Bloom ` +
                        `Library no longer has bubbles that need migrating.`,
                );
            return parseFloat(value);
        };
        return Array.from(dom.querySelectorAll(".bloom-page[id]"))
            .map((p) => ({
                id: p.id,
                number: p.getAttribute("data-page-number") ?? "",
                bubbles: Array.from(
                    p.querySelectorAll(
                        ".bloom-imageContainer .bloom-textOverPicture",
                    ),
                ).map((b) => {
                    const box = b as HTMLElement;
                    const spec = JSON.parse(
                        (box.getAttribute("data-bubble") ?? "{}").replace(
                            /`/g,
                            '"',
                        ),
                    ) as { style?: string };
                    return {
                        style: spec.style ?? "none",
                        leftPct: percent(box.style.left, "left"),
                        topPct: percent(box.style.top, "top"),
                        widthPct: percent(box.style.width, "width"),
                        heightPct: box.style.height.endsWith("%")
                            ? parseFloat(box.style.height)
                            : undefined,
                        texts: Object.fromEntries(
                            Array.from(
                                box.querySelectorAll(".bloom-editable[lang]"),
                            ).map((ed) => [
                                ed.getAttribute("lang") ?? "",
                                ed.textContent ?? "",
                            ]),
                        ),
                    };
                }),
            }))
            .filter((p) => p.bubbles.length > 0);
    }, html);
}

/**
 * Whether the old book already had a bubble of `old` reaching below the bottom of its picture.
 * Bloom fits a box's height to its text but never past the bottom of its canvas, and does not move
 * the box up, so such a box is marked overflowing whatever the migration does, and the page does
 * not test the migration. (A box past the right edge is no problem: Bloom does not change widths.)
 */
function hasBubbleBelowItsPicture(old: IOldComicPage): boolean {
    return old.bubbles.some(
        (b) => b.heightPct !== undefined && b.topPct + b.heightPct > 100,
    );
}

/** One canvas element of the page Bloom shows, measured in its canvas's own pixels. */
interface IShownElement {
    style: string;
    left: number;
    top: number;
    width: number;
    height: number;
    /** The size of the canvas it is on (its padding box, which a percentage was of). */
    canvasWidth: number;
    canvasHeight: number;
    /** The text it shows, in the collection's language. */
    text: string;
    /** The language tag of the text box that it shows. */
    lang: string;
    /** Whether Bloom marks the element, or a text box in it, as holding more text than it shows. */
    overflowing: boolean;
}

/**
 * Every canvas element of the page being edited other than a canvas's background picture, in
 * document order, measured in its canvas's own (unzoomed) pixels.
 */
async function readShownElements(page: Page): Promise<IShownElement[]> {
    return editablePageFrame(page).evaluate(() =>
        Array.from(
            document.querySelectorAll(
                ".bloom-page .bloom-canvas-element:not(.bloom-backgroundImage)",
            ),
        ).map((e) => {
            const element = e as HTMLElement;
            const canvas = element.closest(".bloom-canvas") as HTMLElement;
            const spec = JSON.parse(
                (element.getAttribute("data-bubble") ?? "{}").replace(
                    /`/g,
                    '"',
                ),
            ) as { style?: string };
            const editable = Array.from(
                element.querySelectorAll(".bloom-editable"),
            ).find((ed) => getComputedStyle(ed).display !== "none") as
                | HTMLElement
                | undefined;
            return {
                style: spec.style ?? "none",
                left: element.offsetLeft,
                top: element.offsetTop,
                width: element.offsetWidth,
                height: element.offsetHeight,
                canvasWidth: canvas.clientWidth,
                canvasHeight: canvas.clientHeight,
                text: editable?.innerText.trim() ?? "",
                lang: editable?.getAttribute("lang") ?? "",
                overflowing:
                    element.matches(".childOverflowingThis") ||
                    !!element.querySelector(
                        ".overflow, .thisOverflowingParent, .childOverflowingThis",
                    ),
            };
        }),
    );
}

/**
 * Wait until Bloom has fitted every text box of the page being edited to its text, and return the
 * canvas elements as readShownElements does then. When Bloom changes a canvas element's height to
 * fit its text, it also moves the element from the old book's percentages to a place in pixels
 * (convertCanvasElementPositionToAbsolute in CanvasElementManager.ts), and that is where BL-14761
 * went wrong; measured any earlier, the browser would still be placing the elements by the old
 * percentages, and they would be right whatever Bloom then did. Bloom fits each box on a timer
 * that it starts as it sets the page up, and keeps the timer on the box as overflowCheckTimeout
 * until it has run (OverflowChecker.AdjustSizeOrMarkOverflowSoon).
 */
async function readElementsOnceFitted(
    page: Page,
    where: string,
): Promise<IShownElement[]> {
    await waitForEditTabSettled(page);
    await expect
        .poll(
            () =>
                editablePageFrame(page).evaluate(
                    () =>
                        Array.from(
                            document.querySelectorAll(
                                ".bloom-page .bloom-canvas-element .bloom-editable",
                            ),
                        ).filter(
                            (box) =>
                                (
                                    box as unknown as {
                                        overflowCheckTimeout?: number;
                                    }
                                ).overflowCheckTimeout !== undefined,
                        ).length,
                ),
            {
                timeout: slowed(30000),
                message: `Bloom should finish fitting the text boxes of ${where} to their text`,
            },
        )
        .toBe(0);
    // Each box's timer clears overflowCheckTimeout before it starts the page-wide check that marks
    // a box reaching past its canvas (CheckPageAncestorOverflow, on a setTimeout(0)), so let the
    // page's pending timers run before reading the marks.
    await editablePageFrame(page).evaluate(
        () =>
            new Promise<void>((resolve) =>
                setTimeout(() => setTimeout(resolve, 0), 0),
            ),
    );
    return readShownElements(page);
}

/** Download the book into the collection Bloom has open, restarting Bloom so that it sees it. */
async function downloadIntoCollection(
    bloomApp: IBloomApp,
    book: IComicBook,
): Promise<string> {
    let folder = "";
    await bloomApp.restart(async () => {
        folder = await downloadBookFromBloomLibrary(
            book.bloomLibraryId,
            bloomApp.collectionDir,
        );
    });
    if (!folder) throw new Error("The book was not downloaded.");
    return folder;
}

/** Round to a tenth, for readable failure messages. */
function tenth(n: number): number {
    return Math.round(n * 10) / 10;
}

/**
 * Check that each canvas element on the page Bloom shows is where, and as wide as, the old book's
 * bubble at the same place in the page puts it, has its style, and shows its text in full. Its
 * height is not compared: Bloom fits a text box's height to its text when it loads the page, so a
 * box the author left taller than its text gets shorter.
 */
function expectElementsMatchOldBubbles(
    shown: IShownElement[],
    old: IOldComicPage,
): void {
    const where = `page ${old.number}`;
    expect(
        shown.map((s) => s.style),
        `${where} should have each of its old bubbles and text boxes, with its style, as a canvas element`,
    ).toEqual(old.bubbles.map((b) => b.style));
    const misplaced = shown.flatMap((s, i) => {
        const b = old.bubbles[i];
        const expected = {
            left: (b.leftPct / 100) * s.canvasWidth,
            top: (b.topPct / 100) * s.canvasHeight,
            width: (b.widthPct / 100) * s.canvasWidth,
        };
        const off = (["left", "top", "width"] as const).filter(
            (k) => Math.abs(s[k] - expected[k]) > kPlaceTolerancePx,
        );
        return off.length === 0
            ? []
            : [
                  `${b.style} element ${i}: ${off
                      .map(
                          (k) =>
                              `${k} ${tenth(s[k])}px where the old book's ${tenth(b[`${k}Pct`])}% puts ${tenth(expected[k])}px`,
                      )
                      .join(", ")}`,
              ];
    });
    expect(
        misplaced,
        `every element on ${where} should cover the share of its picture that the old book gave it`,
    ).toEqual([]);
    expect(
        shown.flatMap((s, i) => (s.text ? [] : [`${s.style} element ${i}`])),
        `every element on ${where} should show its text`,
    ).toEqual([]);
    // Whitespace is left out of the comparison: the shown text has line breaks between
    // paragraphs, while the old book's textContent runs them together.
    const withoutSpace = (text: string) => text.replace(/\s+/g, "");
    expect(
        shown.flatMap((s, i) => {
            const oldText = old.bubbles[i].texts[s.lang];
            return oldText !== undefined &&
                withoutSpace(oldText) === withoutSpace(s.text)
                ? []
                : [
                      `${s.style} element ${i} shows "${s.text}" in "${s.lang}" where the old book has "${oldText}"`,
                  ];
        }),
        `every element on ${where} should show all of the old book's text in its language`,
    ).toEqual([]);
    expect(
        shown.flatMap((s, i) =>
            s.overflowing ? [`${s.style} element ${i} ("${s.text}")`] : [],
        ),
        `Bloom should find that the text of every element on ${where} fits in it`,
    ).toEqual([]);
}

/**
 * Check that ComicalJS draws a bubble behind each element that has a bubble style, and nothing
 * behind a text box with no bubble.
 */
async function expectBubblesDrawnOnlyForBubbles(
    page: Page,
    where: string,
): Promise<void> {
    const elements = canvasElements(page);
    const count = await elements.count();
    for (let i = 0; i < count; i++) {
        const element = elements.nth(i);
        if (
            await element.evaluate((e) =>
                e.classList.contains("bloom-backgroundImage"),
            )
        )
            continue;
        const style = (
            JSON.parse(
                ((await element.getAttribute("data-bubble")) ?? "{}").replace(
                    /`/g,
                    '"',
                ),
            ) as { style?: string }
        ).style;
        const box = await getRect(element, `element ${i} on ${where}`);
        const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const hasBubble = !!style && style !== "none";
        expect(
            !(await isDrawingClearAt(page, middle)),
            hasBubble
                ? `the ${style} bubble (element ${i}) on ${where} should be drawn behind its text`
                : `the text box with no bubble (element ${i}) on ${where} should have no bubble drawn behind it`,
        ).toBe(hasBubble);
    }
}

/**
 * Select one element of the page, the first with a tail that points somewhere if there is one (not
 * a child bubble, whose one tail only joins it to its parent), and check that its handles
 * are where it is: the control frame that carries its resize handles covers the element, and the
 * tip handle of its tail is drawn where its tail's tip is, on the canvas.
 */
async function expectHandlesWhereTheElementIs(
    page: Page,
    where: string,
): Promise<void> {
    const elements = canvasElements(page);
    const count = await elements.count();
    const pointingTailOf = async (element: Locator) =>
        (await element.getAttribute("data-bubble"))
            ? (await readBubbleFamilySpec(element)).tails.find((t) => !t.joiner)
            : undefined;
    let firstWithTail = -1;
    let firstForeground = -1;
    for (let i = 0; i < count && firstWithTail < 0; i++) {
        const element = elements.nth(i);
        if (
            await element.evaluate((e) =>
                e.classList.contains("bloom-backgroundImage"),
            )
        )
            continue;
        if (firstForeground < 0) firstForeground = i;
        if (await pointingTailOf(element)) firstWithTail = i;
    }
    const chosen = firstWithTail >= 0 ? firstWithTail : firstForeground;
    const element = await selectCanvasElementAt(
        elements.nth(chosen),
        `element ${chosen} on ${where}`,
    );
    // Compared in the canvas's own pixels: the frame and the element share a parent.
    const placements = await element.evaluate((e) => {
        const el = e as HTMLElement;
        const frame = el.ownerDocument.getElementById(
            "canvas-element-control-frame",
        ) as HTMLElement | null;
        const of = (x: HTMLElement) => ({
            left: x.offsetLeft,
            top: x.offsetTop,
            width: x.offsetWidth,
            height: x.offsetHeight,
        });
        return { element: of(el), frame: frame ? of(frame) : undefined };
    });
    expect(
        placements.frame,
        `selecting element ${chosen} on ${where} should show its handles`,
    ).toBeDefined();
    const frame = placements.frame!;
    const el = placements.element;
    const reach = {
        left: el.left - frame.left,
        right: frame.left + frame.width - (el.left + el.width),
        top: Math.abs(frame.top - el.top),
        bottom: Math.abs(frame.top + frame.height - (el.top + el.height)),
    };
    expect(
        reach.left >= 0 &&
            reach.left <= kHandleFrameSideMarginPx &&
            reach.right >= 0 &&
            reach.right <= kHandleFrameSideMarginPx &&
            reach.top <= kHandleFrameEndTolerancePx &&
            reach.bottom <= kHandleFrameEndTolerancePx,
        `the handles' frame of the selected element on ${where} should be on the element ` +
            `(frame ${JSON.stringify(frame)}, element ${JSON.stringify(el)})`,
    ).toBe(true);
    const tail = await pointingTailOf(element);
    if (tail) {
        const size = await element.evaluate((e) => {
            const c = e.closest(".bloom-canvas") as HTMLElement;
            return { width: c.offsetWidth, height: c.offsetHeight };
        });
        expect(
            tail.tipX >= 0 &&
                tail.tipX <= size.width &&
                tail.tipY >= 0 &&
                tail.tipY <= size.height,
            `the tail tip (${tenth(tail.tipX)}, ${tenth(tail.tipY)}) of the selected bubble on ${where} should be on its ${size.width}x${size.height} canvas`,
        ).toBe(true);
        await expect
            .poll(() => getHandleDrawingAt(page, tail.tipX, tail.tipY), {
                timeout: slowed(15000),
                message: `the tail tip handle of the selected bubble on ${where} should be drawn where its tip is`,
            })
            .not.toBe("none");
    }
}

for (const book of kBooks) {
    test(`An old comic book's bubbles keep their places after migration: ${book.name} [Test Case ID 789]`, async ({
        bloomApp,
        step,
    }) => {
        test.setTimeout(slowed(300000));

        let folder = "";
        await step("Download the book from Bloom Library", async () => {
            folder = await downloadIntoCollection(bloomApp, book);
        });
        // Restarting Bloom gave it a new page.
        const page = bloomApp.page;
        let oldPages: IOldComicPage[] = [];
        await step("Read where the old book puts each bubble", async () => {
            const all = await readOldComicPages(page, folder);
            oldPages = all.filter((p) => !hasBubbleBelowItsPicture(p));
            for (const p of all.filter(hasBubbleBelowItsPicture))
                test.info().annotations.push({
                    type: "page left out",
                    description: `page ${p.number}: the old book has a box reaching below its picture`,
                });
        });
        expect(
            oldPages.length,
            "the book on Bloom Library should still have old-style comic pages",
        ).toBeGreaterThan(0);

        await step("Open the book for editing", () => editBook(page, folder));

        for (const old of oldPages) {
            const where = `page ${old.number}`;
            await step(`Look at the bubbles of ${where}`, async () => {
                await selectPage(page, old.id);
                await expect
                    .poll(() => canvasElements(page).count(), {
                        timeout: slowed(30000),
                        message: `${where} should show its bubbles as canvas elements`,
                    })
                    .toBeGreaterThan(0);
                expectElementsMatchOldBubbles(
                    await readElementsOnceFitted(page, where),
                    old,
                );
                await expectNoOverflowMarks(
                    page,
                    `${where} should show no overflow marks`,
                );
                await expectBubblesDrawnOnlyForBubbles(page, where);
                await expectHandlesWhereTheElementIs(page, where);
            });
        }
    });
}
