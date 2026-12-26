import { afterEach, describe, it, expect, vi } from "vitest";
import $ from "jquery";
import { cleanupNiceScroll } from "bloom-player";
import OverflowChecker from "./OverflowChecker";
import { MeasureText } from "../../utils/measureText";
import {
    initializeCanvasElementManager,
    theOneCanvasElementManager,
} from "../js/canvasElementManager/CanvasElementManager";
import OverflowAncestorFixture from "./OverflowAncestorFixture.html?raw";
import OverflowFixture from "./OverflowFixture.html?raw";
import OverflowMarginFixture from "./OverflowMarginFixture.html?raw";

// These need real layout (computed heights, and the canvas that MeasureText draws on), so they
// run in the "browser" vitest project, not jsdom.
// Each fixture has elements with class "myTest" and a "name" attribute; those that should
// overflow also have class "expectToOverflow". The fixtures assume Arial is installed.
// The .html fixtures are compiled from the .pug beside them (see the note there).

interface IFixtureCase {
    index: number;
    name: string;
    expectToOverflow: boolean;
}

// Lists the test cases in a fixture, so that each one is reported as its own test.
function casesIn(fixture: string): IFixtureCase[] {
    const doc = new DOMParser().parseFromString(fixture, "text/html");
    return Array.from(doc.querySelectorAll(".myTest")).map((e, index) => ({
        index,
        name: e.getAttribute("name") ?? `unnamed test #${index}`,
        expectToOverflow: e.classList.contains("expectToOverflow"),
    }));
}

// Puts the fixture in the document and returns its test elements. It goes in a container
// rather than replacing the whole body, so it leaves alone anything else there, such as
// the hidden div MeasureText reuses between calls.
function loadFixture(fixture: string): HTMLElement[] {
    let root = document.getElementById("fixtureRoot");
    if (!root) {
        root = document.createElement("div");
        root.id = "fixtureRoot";
        document.body.appendChild(root);
    }
    root.innerHTML = fixture;
    return Array.from(root.querySelectorAll<HTMLElement>(".myTest"));
}

// Puts the fixture in the document and returns its index'th test element.
function loadTestElement(fixture: string, index: number): HTMLElement {
    return loadFixture(fixture)[index];
}

// What to report when a case fails, since the numbers are what you need to work out why.
function describeMeasurements(element: HTMLElement): string {
    const style = window.getComputedStyle(element);
    return (
        `height ${style.height}, overflow amounts ${OverflowChecker.getSelfOverflowAmounts(element).join(", ")}, ` +
        `font ${style.font}, style "${element.getAttribute("style") ?? ""}"`
    );
}

describe("OverflowChecker.IsOverflowingSelf", () => {
    const cases = casesIn(OverflowFixture);
    it("found the fixture's test cases", () => {
        expect(cases.length).toBe(8);
    });
    it.each(cases)("$name", (testCase) => {
        const element = loadTestElement(OverflowFixture, testCase.index);
        expect(
            OverflowChecker.IsOverflowingSelf(element),
            describeMeasurements(element),
        ).toBe(testCase.expectToOverflow);
    });
    // Bloom checks all the boxes on a page one after another, and MeasureText keeps state
    // between calls, so also check every case in turn in one document.
    it("gives the same answers checking every case in turn", () => {
        const elements = loadFixture(OverflowFixture);
        expect(elements.length).toBe(cases.length);
        const results = elements.map((e) => ({
            name: e.getAttribute("name"),
            overflows: OverflowChecker.IsOverflowingSelf(e),
        }));
        expect(results).toEqual(
            cases.map((c) => ({ name: c.name, overflows: c.expectToOverflow })),
        );
    });
});

// When something other than the text's last line ends the box's content, all of it has to fit,
// however much room that line leaves below its descenders (BL-17118).
describe("OverflowChecker.IsOverflowingSelf, content that ends below the last line of text", () => {
    // One line of text at line spacing 2, which leaves a lot of room below the baseline, then a
    // picture docked below it, 30px tall, in a box 8px too short for both.
    const belowText = `
        <div class="myTest bloom-editable" style="font: 20px Arial; line-height: 2; width: 600px; height: 62px"><p style="margin: 0">summer</p><div class="lowest" style="height: 30px; width: 30px"></div></div>`;
    // The picture is copied into the box of every language, so a box can hold an empty paragraph
    // and a picture: an empty line (22.4px) and then 30px of picture, in a box 49px tall. It is
    // 3.4px too short, less than the room the empty line leaves below its baseline.
    const belowEmptyParagraph = `
        <div class="myTest bloom-editable" style="font: 16px Arial; line-height: 1.4; width: 300px; height: 49px"><p style="margin: 0"><br></p><div class="lowest" style="height: 30px; width: 30px"></div></div>`;
    // A picture docked at the side is a float before the text, and a box holding one contains
    // its floats (display: flow-root). Here it is 60px tall beside one 40px line, in a box 4px
    // too short for it.
    const besideText = `
        <div class="myTest bloom-editable" style="display: flow-root; font: 20px Arial; line-height: 2; width: 600px; height: 56px"><div class="lowest" style="float: left; height: 60px; width: 30px"></div><p style="margin: 0">summer</p></div>`;

    // The same, with the picture exactly as tall as the line beside it (40px) and the box 8px
    // short of both: none of the room below the line's descenders is free.
    const besideTextLevel = `
        <div class="myTest bloom-editable" style="display: flow-root; font: 20px Arial; line-height: 2; width: 600px; height: 32px"><div class="lowest" style="float: left; height: 40px; width: 30px"></div><p style="margin: 0">summer</p></div>`;
    // A blank paragraph after the text, where Enter was pressed: two 40px lines in a box 8px
    // too short for them.
    const blankParagraphAfterText = `
        <div class="myTest bloom-editable" style="font: 20px Arial; line-height: 2; width: 600px; height: 72px"><p style="margin: 0">summer</p><p class="lowest" style="margin: 0"><br></p></div>`;
    // A picture floated at the side with a bottom margin needs the box to hold that margin
    // too. Here a 35px picture with a 10px margin needs 45px beside a 40px line, in a
    // box 42px tall.
    const besideTextWithMargin = `
        <div class="myTest bloom-editable" style="display: flow-root; font: 20px Arial; line-height: 2; width: 600px; height: 42px"><div class="lowest" style="float: left; height: 35px; width: 30px; margin-bottom: 10px"></div><p style="margin: 0">summer</p></div>`;

    it.each([
        { name: "a picture below text", fixture: belowText },
        {
            name: "a picture below an empty paragraph",
            fixture: belowEmptyParagraph,
        },
        { name: "a picture beside the text", fixture: besideText },
        {
            name: "a picture as tall as the text beside it",
            fixture: besideTextLevel,
        },
        {
            name: "a blank paragraph after the text",
            fixture: blankParagraphAfterText,
        },
        {
            name: "the gap below a picture beside the text",
            fixture: besideTextWithMargin,
        },
    ])("reports what runs past the box: $name", ({ fixture }) => {
        const [element] = loadFixture(fixture);
        const lowest = element.querySelector<HTMLElement>(".lowest")!;
        expect(
            lowest.offsetTop +
                lowest.offsetHeight +
                parseFloat(getComputedStyle(lowest).marginBottom),
            "The lowest content (with its bottom margin) should end below the box, or this tests nothing.",
        ).toBeGreaterThan(element.clientHeight);
        expect(
            OverflowChecker.IsOverflowingSelf(element),
            describeMeasurements(element),
        ).toBe(true);
    });

    // The control for "the gap below a picture beside the text": the same box and picture
    // without the margin fit.
    it("does not report the same side picture without its bottom margin", () => {
        const [element] = loadFixture(
            besideTextWithMargin.replace(
                "margin-bottom: 10px",
                "margin-bottom: 0",
            ),
        );
        const [overflowX, overflowY] =
            OverflowChecker.getSelfOverflowAmounts(element);
        expect(overflowX, describeMeasurements(element)).toBe(0);
        expect(
            Number.isFinite(overflowY),
            `overflowY should be a number, not ${overflowY}`,
        ).toBe(true);
        expect(overflowY, describeMeasurements(element)).toBeLessThanOrEqual(0);
    });

    // At line spacing 1 the descenders of "gjpqy" are drawn a little below their line box, but
    // here the line sits beside a picture twice its height, so they are far above the bottom of
    // the box, which exactly fits the picture.
    it("does not report descenders below their line when a taller picture beside them fits", () => {
        const [element] = loadFixture(`
            <div class="myTest bloom-editable" style="display: flow-root; font: 20px Arial; line-height: 1; width: 600px; height: 40px"><div style="float: left; height: 40px; width: 30px"></div><p style="margin: 0">gjpqy</p></div>`);
        const descent = MeasureText.getDescentMeasurementsOfBox(element);
        expect(
            descent.actualDescent,
            "The descenders should be drawn below their line box, or this tests nothing.",
        ).toBeGreaterThan(descent.layoutDescent);
        expect(
            OverflowChecker.IsOverflowingSelf(element),
            describeMeasurements(element),
        ).toBe(false);
    });
});

describe("OverflowChecker.overflowingAncestor", () => {
    describe.each([
        { fixtureName: "margins", fixture: OverflowMarginFixture, count: 5 },
        {
            fixtureName: "fixed ancestors",
            fixture: OverflowAncestorFixture,
            count: 7,
        },
    ])("$fixtureName", ({ fixture, count }) => {
        const cases = casesIn(fixture);
        it("found the fixture's test cases", () => {
            expect(cases.length).toBe(count);
        });
        it.each(cases)("$name", (testCase) => {
            const element = loadTestElement(fixture, testCase.index);
            expect(
                OverflowChecker.overflowingAncestor(element) !== null,
                describeMeasurements(element),
            ).toBe(testCase.expectToOverflow);
        });
    });
});

describe("OverflowChecker.AdjustSizeOrMarkOverflowSoon", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
    });

    // Puts one bloom-page per entry of `boxesPerPage` in the document, each with a margin box
    // holding that many text boxes, and returns the boxes page by page.
    function loadPages(boxesPerPage: number[]): HTMLElement[][] {
        const pages = boxesPerPage
            .map(
                (count) =>
                    `<div class="bloom-page"><div class="marginBox" style="width:25em;height:400px">` +
                    `<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on">Short.</div></div>`.repeat(
                        count,
                    ) +
                    `</div></div>`,
            )
            .join("");
        loadFixture(pages);
        return Array.from(
            document.querySelectorAll<HTMLElement>("#fixtureRoot .marginBox"),
        ).map((marginBox) =>
            Array.from(
                marginBox.querySelectorAll<HTMLElement>(".bloom-editable"),
            ),
        );
    }

    // The page-wide check measures every box in the margin box, so one per box would make a page
    // of n boxes do n * n measurements: over ten seconds of work for a page with a 28-cell table
    // (BL-16816).
    it("checks each box itself, and the page once, when all the boxes come due together", () => {
        const [boxes] = loadPages([6]);
        expect(boxes.length).toBe(6);
        vi.useFakeTimers();
        const selfChecks = vi
            .spyOn(OverflowChecker, "AdjustSizeAndMarkSelfOverflow")
            .mockImplementation(() => {});
        const pageChecks = vi
            .spyOn(OverflowChecker, "CheckPageAncestorOverflow")
            .mockImplementation(() => {});

        boxes.forEach((box) =>
            OverflowChecker.AdjustSizeOrMarkOverflowSoon(box),
        );
        vi.advanceTimersByTime(999);
        expect(
            selfChecks,
            "nothing should be checked before the second is up",
        ).not.toHaveBeenCalled();

        // Just the timers that are due: the boxes' own. (Fake timers give a timer made during
        // this run a delay of at least 1ms, where the browser runs it as soon as these are done,
        // so the page-wide check is run as a separate step below.)
        vi.runOnlyPendingTimers();
        expect(selfChecks.mock.calls.map((call) => call[0])).toEqual(boxes);
        expect(
            pageChecks,
            "the page-wide check should wait until every box has checked itself",
        ).not.toHaveBeenCalled();

        vi.runOnlyPendingTimers();
        expect(pageChecks).toHaveBeenCalledTimes(1);
    });

    it("checks each margin box once when boxes on two pages come due together", () => {
        const [firstPage, secondPage] = loadPages([3, 2]);
        expect([firstPage.length, secondPage.length]).toEqual([3, 2]);
        vi.useFakeTimers();
        vi.spyOn(
            OverflowChecker,
            "AdjustSizeAndMarkSelfOverflow",
        ).mockImplementation(() => {});
        const pageChecks = vi
            .spyOn(OverflowChecker, "CheckPageAncestorOverflow")
            .mockImplementation(() => {});

        [...firstPage, ...secondPage].forEach((box) =>
            OverflowChecker.AdjustSizeOrMarkOverflowSoon(box),
        );
        vi.runOnlyPendingTimers();
        vi.runOnlyPendingTimers();

        const marginBoxesChecked = pageChecks.mock.calls.map((call) =>
            call[0].closest(".marginBox"),
        );
        expect(marginBoxesChecked).toEqual([
            firstPage[0].closest(".marginBox"),
            secondPage[0].closest(".marginBox"),
        ]);
    });

    // The waiting check holds on to the last box that asked for it, but the other boxes still
    // need their page checked if that one is deleted.
    it("still checks the page when the last box to come due is deleted before the check runs", () => {
        const [boxes] = loadPages([3]);
        const marginBox = boxes[0].closest(".marginBox");
        vi.useFakeTimers();
        vi.spyOn(
            OverflowChecker,
            "AdjustSizeAndMarkSelfOverflow",
        ).mockImplementation(() => {});
        const pageChecks = vi
            .spyOn(OverflowChecker, "CheckPageAncestorOverflow")
            .mockImplementation(() => {});

        boxes.forEach((box) =>
            OverflowChecker.AdjustSizeOrMarkOverflowSoon(box),
        );
        vi.runOnlyPendingTimers();
        expect(
            pageChecks,
            "the page-wide check should still be waiting",
        ).not.toHaveBeenCalled();
        boxes[2].closest(".bloom-translationGroup")!.remove();
        vi.runOnlyPendingTimers();

        expect(pageChecks).toHaveBeenCalledTimes(1);
        expect(pageChecks.mock.calls[0][0].isConnected).toBe(true);
        expect(pageChecks.mock.calls[0][0].closest(".marginBox")).toBe(
            marginBox,
        );
    });

    // Bloom has been seen getting a window resize event about every 110 ms for many seconds, each
    // of which asks again for every box on the page. If each request restarted the box's second,
    // no box would be checked until the events stopped.
    it("checks a box a second after it was first asked, however often it is asked again", () => {
        const [[box]] = loadPages([1]);
        vi.useFakeTimers();
        const selfChecks = vi
            .spyOn(OverflowChecker, "AdjustSizeAndMarkSelfOverflow")
            .mockImplementation(() => {});
        vi.spyOn(
            OverflowChecker,
            "CheckPageAncestorOverflow",
        ).mockImplementation(() => {});

        OverflowChecker.AdjustSizeOrMarkOverflowSoon(box);
        for (let elapsed = 100; elapsed < 1000; elapsed += 100) {
            vi.advanceTimersByTime(100);
            OverflowChecker.AdjustSizeOrMarkOverflowSoon(box);
        }
        expect(
            selfChecks,
            "nothing should be checked before the second is up",
        ).not.toHaveBeenCalled();
        vi.advanceTimersByTime(100);
        expect(
            selfChecks,
            "the box should be checked one second after the first request",
        ).toHaveBeenCalledTimes(1);

        // A request after that check needs a check of its own.
        OverflowChecker.AdjustSizeOrMarkOverflowSoon(box);
        vi.advanceTimersByTime(1000);
        expect(selfChecks).toHaveBeenCalledTimes(2);
    });
});

// A text box in a table cell has to fit its cell, not the table's own box or the canvas element
// the table fills, which can be shorter than its rows once a row has been made taller by dragging
// its boundary. It still has to fit the marginBox.
describe("OverflowChecker.overflowingAncestor in a table cell", () => {
    // A table filling a 40px canvas element, whose single 120px row runs well past it, holding a
    // cell with a text box.
    function loadCellTextBox(
        textBoxStyle: string,
        marginBoxHeight = 600,
    ): HTMLElement {
        const [element] = loadFixture(`
            <div class="bloom-page">
                <div class="marginBox" style="height: ${marginBoxHeight}px">
                    <div class="bloom-canvas-element" style="height: 40px">
                        <div class="bloom-table" style="display: grid; height: 100%; grid-template-rows: 120px">
                            <div class="bloom-cell" style="overflow: clip">
                                <div class="bloom-translationGroup">
                                    <div class="myTest bloom-editable" style="${textBoxStyle}">text</div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`);
        return element;
    }

    it("does not report text that fits its cell but not the table's box", () => {
        const element = loadCellTextBox("height: 80px");
        const canvasElement = element.closest<HTMLElement>(
            ".bloom-canvas-element",
        )!;
        expect(
            element.getBoundingClientRect().bottom,
            "The text box should reach past the table's box and its canvas element, or this tests nothing.",
        ).toBeGreaterThan(canvasElement.getBoundingClientRect().bottom + 10);
        expect(OverflowChecker.overflowingAncestor(element)).toBe(null);
    });

    it("reports text that does not fit its cell", () => {
        const element = loadCellTextBox("height: 200px");
        expect(OverflowChecker.overflowingAncestor(element)).toBe(
            element.closest(".bloom-cell"),
        );
    });

    it("reports text that fits its cell but runs past the marginBox", () => {
        const element = loadCellTextBox("height: 110px", 100);
        const cell = element.closest<HTMLElement>(".bloom-cell")!;
        expect(
            element.getBoundingClientRect().bottom,
            "The text box should fit its cell, or this tests the cell instead.",
        ).toBeLessThanOrEqual(cell.getBoundingClientRect().bottom);
        expect(OverflowChecker.overflowingAncestor(element)).toBe(
            element.closest(".marginBox"),
        );
    });

    it("reports text in a nested table that fits its cell but not the outer table's cell", () => {
        // An outer table whose 100px row holds a nested table, whose own 160px row runs past
        // the outer cell.
        const [element] = loadFixture(`
            <div class="bloom-page">
                <div class="marginBox" style="height: 600px">
                    <div class="bloom-canvas-element" style="height: 300px">
                        <div class="bloom-table" style="display: grid; height: 100%; grid-template-rows: 100px 100px">
                            <div class="bloom-cell" data-content-type="table">
                                <div class="bloom-table" style="display: grid; height: 100%; grid-template-rows: 160px">
                                    <div class="bloom-cell" style="overflow: clip">
                                        <div class="bloom-translationGroup">
                                            <div class="myTest bloom-editable" style="height: 140px">text</div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div class="bloom-cell"></div>
                        </div>
                    </div>
                </div>
            </div>`);
        const innerCell = element.closest<HTMLElement>(".bloom-cell")!;
        const outerCell =
            innerCell.parentElement!.closest<HTMLElement>(".bloom-cell")!;
        expect(
            element.getBoundingClientRect().bottom,
            "The text should fit its own cell, or this tests the inner cell instead.",
        ).toBeLessThanOrEqual(innerCell.getBoundingClientRect().bottom);
        expect(OverflowChecker.overflowingAncestor(element)).toBe(outerCell);
    });
});

// The rebuild of the page's scroll bars that is waiting, if any. MeasureText keeps a timer of its
// own, so counting timers would not tell the two apart.
const checker = OverflowChecker as unknown as {
    fixScrollBarsTimeout: number;
};

describe("OverflowChecker.AdjustSizeAndMarkSelfOverflow", () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // Puts in the document a box whose text does not fit it, with the given extra classes, and
    // sets up what its check needs. The box's overflow is set by a stylesheet, because an inline
    // one is how niceScroll marks a box that it has given a scroll bar (giveScrollBar).
    function setUpOverflowingBox(classes: string): HTMLElement {
        const [editable] = loadFixture(`
            <style>.myTest { overflow: hidden; }</style>
            <div class="bloom-page">
                <div class="marginBox" style="height: 600px">
                    <div class="myTest bloom-editable bloom-visibility-code-on ${classes}"
                        style="height: 20px; width: 100px; font: 16px Arial">${"words ".repeat(40)}</div>
                </div>
            </div>`);
        vi.useFakeTimers();
        initializeCanvasElementManager();
        // The box is not in a canvas element, so its size stays as it is.
        vi.spyOn(
            theOneCanvasElementManager,
            "adjustSizeOfContainingCanvasElementToMatchContent",
        ).mockImplementation((_element, overflowY) => overflowY);
        clearTimeout(checker.fixScrollBarsTimeout);
        checker.fixScrollBarsTimeout = 0;
        return editable;
    }

    // Puts a div with the given class around the box, where the box was, and returns the box.
    function wrapIn(editable: HTMLElement, className: string): HTMLElement {
        const wrapper = document.createElement("div");
        wrapper.classList.add(className);
        editable.before(wrapper);
        wrapper.appendChild(editable);
        return editable;
    }

    // The same box, inside a canvas element such as a speech bubble.
    function setUpOverflowingBubble(): HTMLElement {
        return wrapIn(setUpOverflowingBox(""), "bloom-canvas-element");
    }

    // The same box, as a cell of a table that is a canvas element.
    function setUpOverflowingCellOfCanvasTable(): HTMLElement {
        return wrapIn(setUpOverflowingBubble(), "bloom-cell");
    }

    // Marks the box as niceScroll does when it gives the box a scroll bar
    // (canvasElementScrollBar.browser.spec.ts checks the mark against the real niceScroll).
    function giveScrollBar(editable: HTMLElement): void {
        editable.style.overflow = "hidden";
    }

    // Checks the box with no rebuild waiting, and says whether the check asked for one.
    function rebuildIsWaitingAfterCheck(editable: HTMLElement): boolean {
        clearTimeout(checker.fixScrollBarsTimeout);
        checker.fixScrollBarsTimeout = 0;
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
        return checker.fixScrollBarsTimeout !== 0;
    }

    // A row drag checks a table's text on every frame, and rebuilding the scroll bars of a page
    // with a big table takes seconds on a slow computer, so a check that changes nothing must not
    // ask for a rebuild.
    it("asks for the scroll bars to be rebuilt only when a box's text starts or stops fitting", () => {
        const editable = setUpOverflowingBox("");

        expect(
            rebuildIsWaitingAfterCheck(editable),
            "The text does not fit, so the first check should ask for a rebuild.",
        ).toBe(true);
        expect(
            editable.classList.contains("overflow"),
            "The box should be marked, or this tests nothing.",
        ).toBe(true);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A check of text that still does not fit should not ask for a rebuild.",
        ).toBe(false);
        editable.textContent = "words";
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A check of text that now fits should ask for a rebuild.",
        ).toBe(true);
        expect(editable.classList.contains("overflow")).toBe(false);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A check of text that still fits should not ask for a rebuild.",
        ).toBe(false);
    });

    // A title box is never marked, but the page gives it a scroll bar when its text does not fit.
    it("asks for a rebuild when the text of a box that is never marked stops fitting", () => {
        const editable = setUpOverflowingBox("bloom-padForOverflow");

        expect(
            rebuildIsWaitingAfterCheck(editable),
            "The text does not fit, so the first check should ask for a rebuild.",
        ).toBe(true);
        expect(
            editable.classList.contains("overflow"),
            "A bloom-padForOverflow box should not be marked, or this tests the mark instead.",
        ).toBe(false);
        editable.textContent = "words";
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A check of text that now fits should ask for a rebuild.",
        ).toBe(true);
    });

    // A bubble whose text first runs only a little past it is given no scroll bar by the
    // rebuild, so the rebuild has to come again once more of its text is out of sight (BL-17233).
    it("asks for a rebuild when a bubble's text runs further past it while it has no scroll bar", () => {
        const editable = setUpOverflowingBubble();

        expect(
            rebuildIsWaitingAfterCheck(editable),
            "The text does not fit, so the first check should ask for a rebuild.",
        ).toBe(true);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A check of the same text should not ask for a rebuild.",
        ).toBe(false);
        const firstText = editable.textContent;
        editable.textContent += "more words ".repeat(20);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "The rebuild gave the bubble no scroll bar, so a check of text that runs further past it should ask for another.",
        ).toBe(true);
        // Deleting some of the text that runs past the bubble needs no rebuild.
        editable.textContent = firstText + "more words ".repeat(10);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "Text that runs past the bubble less far than at the last rebuild should not ask for another.",
        ).toBe(false);
        editable.textContent = firstText + "more words ".repeat(20);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "Text that runs past the bubble as far as at the last rebuild should not ask for another.",
        ).toBe(false);
        editable.textContent = firstText + "more words ".repeat(30);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "Text that runs past the bubble further than at the last rebuild should ask for another.",
        ).toBe(true);
        giveScrollBar(editable);
        editable.textContent += "more words ".repeat(20);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A bubble that has a scroll bar keeps it as its text grows, so no rebuild is needed.",
        ).toBe(false);
    });

    // bloom-player gives the scrolling-bubble class only to the boxes it treats as bubbles, so a
    // cell of a canvas table can have a scroll bar without it.
    it("does not ask for a rebuild when the text of a canvas table cell that has a scroll bar runs further past it", () => {
        const editable = setUpOverflowingCellOfCanvasTable();
        expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);
        giveScrollBar(editable);
        expect(
            editable.classList.contains("scrolling-bubble"),
            "The cell should not have the scrolling-bubble class, or this tests nothing.",
        ).toBe(false);

        editable.textContent += "more words ".repeat(20);

        expect(
            rebuildIsWaitingAfterCheck(editable),
            "A cell that has a scroll bar keeps it as its text grows, so no rebuild is needed.",
        ).toBe(false);
    });

    // Resizing a bubble by hand, or dragging a row of a table that is a canvas element, can push
    // more of the box's text out of sight without changing the text.
    it.each([
        { box: "a bubble", setUp: setUpOverflowingBubble },
        {
            box: "a cell of a canvas table",
            setUp: setUpOverflowingCellOfCanvasTable,
        },
    ])(
        "asks for a rebuild when the text of $box runs further past it because the box got smaller",
        ({ setUp }) => {
            const editable = setUp();
            expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);

            editable.style.height = "10px";
            expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);
            expect(
                rebuildIsWaitingAfterCheck(editable),
                "A box whose size is as it was at the last rebuild should not ask for another.",
            ).toBe(false);
        },
    );

    // Typing and deleting while a rebuild waits: the rebuild runs on the shorter text.
    it("asks for a rebuild when a bubble's text grows back after a rebuild that saw less of it", () => {
        const editable = setUpOverflowingBubble();
        const startText = editable.textContent;
        expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);

        // The rebuild is still waiting while the text grows and shrinks back.
        editable.textContent = startText + "more words ".repeat(20);
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
        editable.textContent = startText;
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);

        editable.textContent = startText + "more words ".repeat(20);
        expect(
            rebuildIsWaitingAfterCheck(editable),
            "The last rebuild saw the shorter text, so the longer text needs another.",
        ).toBe(true);
    });

    // Shift+Enter puts a line break in the text without changing the text itself.
    it("asks for a rebuild when a line break pushes a table cell's text further past it", () => {
        const editable = setUpOverflowingCellOfCanvasTable();
        expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);
        const textBefore = editable.textContent;

        editable.innerHTML =
            "words ".repeat(20) + "<br><br><br>" + "words ".repeat(20);
        expect(
            editable.textContent,
            "The line breaks should leave the text as it was, or this tests nothing.",
        ).toBe(textBefore);
        expect(rebuildIsWaitingAfterCheck(editable)).toBe(true);
    });

    // A box that is not in a canvas element gets a scroll bar whenever its text does not fit.
    it("does not ask for a rebuild when the text of a box outside a canvas element runs further past it", () => {
        const editable = setUpOverflowingBox("");
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
        editable.textContent += "more words ".repeat(20);
        expect(rebuildIsWaitingAfterCheck(editable)).toBe(false);
    });

    // While a drag goes on, a rebuild that a cell asked for waits until the checks stop.
    it("postpones a rebuild that is waiting when a check changes nothing", () => {
        const editable = setUpOverflowingBox("");
        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
        const waiting = checker.fixScrollBarsTimeout;
        expect(
            waiting,
            "The first check should have asked for a rebuild, or this tests nothing.",
        ).not.toBe(0);

        OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);

        expect(
            checker.fixScrollBarsTimeout,
            "The rebuild should still be waiting.",
        ).not.toBe(0);
        expect(
            checker.fixScrollBarsTimeout,
            "The rebuild should wait again from the start.",
        ).not.toBe(waiting);
    });

    // When CKEditor finishes loading a box, it writes its copy of the content back into the box,
    // replacing the paragraphs. A rebuild that started just before then watched the old
    // paragraphs, and the box never got its scroll bar (BL-17164's scroll-bar e2e test).
    it("gives an overflowing box its scroll bar when CKEditor replaces the box's paragraphs as it finishes loading", async () => {
        const [editable] = loadFixture(`
            <div class="bloom-page">
                <div class="marginBox" style="height: 600px">
                    <div class="bloom-translationGroup">
                        <div class="myTest bloom-editable bloom-visibility-code-on"
                            style="height: 40px; width: 100px; font: 16px Arial; overflow: hidden">${"<p>words</p>".repeat(10)}</div>
                    </div>
                </div>
            </div>`);
        vi.useFakeTimers();
        initializeCanvasElementManager();
        vi.spyOn(
            theOneCanvasElementManager,
            "adjustSizeOfContainingCanvasElementToMatchContent",
        ).mockImplementation((_element, overflowY) => overflowY);
        clearTimeout(checker.fixScrollBarsTimeout);
        checker.fixScrollBarsTimeout = 0;
        // A stand-in for the box's editor, which is still loading.
        const readyListeners: (() => void)[] = [];
        const editor = {
            instanceReady: false,
            on: (_event: string, listener: () => void) =>
                readyListeners.push(listener),
        };
        const w = window as { CKEDITOR?: unknown };
        w.CKEDITOR = { instances: { editor1: editor } };
        try {
            OverflowChecker.AdjustSizeAndMarkSelfOverflow(editable);
            expect(
                checker.fixScrollBarsTimeout,
                "The text does not fit, so the check should ask for a rebuild, or this tests nothing.",
            ).not.toBe(0);
            vi.advanceTimersByTime(200);

            // The editor finishes loading: it puts its copy of the content in the box, then says
            // it is ready.
            const editorsCopy = editable.innerHTML;
            editable.innerHTML = editorsCopy;
            editor.instanceReady = true;
            readyListeners.forEach((listener) => listener());
            vi.advanceTimersByTime(200);

            vi.useRealTimers();
            await vi.waitFor(
                () =>
                    expect(
                        document.querySelectorAll(".nicescroll-rails").length,
                        "The box does not fit its text, so it should have a scroll bar.",
                    ).toBeGreaterThan(0),
                { timeout: 3000 },
            );
        } finally {
            delete w.CKEDITOR;
            cleanupNiceScroll();
        }
    });
});

describe("OverflowChecker: a front cover's picture when its title's descender padding changes", () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
        theOneCanvasElementManager.isCanvasElementEditingOn = false;
    });

    // A front cover 400px high whose picture has the room that the title leaves. The picture, twice
    // as wide as it is high, is fitted to the 340px left below a title with no descender padding.
    // Checking the title gives it 3px of padding, which leaves 337px.
    async function setUpCoverWhoseTitleNeedsPadding() {
        const pixels = document.createElement("canvas");
        pixels.width = 200;
        pixels.height = 100;
        const [title] = loadFixture(`
            <div class="bloom-page outsideFrontCover">
                <div class="marginBox" style="height: 400px; width: 1000px; display: flex; flex-direction: column">
                    <div class="myTest bloom-editable bloom-visibility-code-on bloom-padForOverflow" data-book="bookTitle"
                        style="height: 60px; box-sizing: content-box; padding-bottom: 0px; flex: none; font: 16px Arial">Cap</div>
                    <div class="bloom-canvas" data-imgsizebasedon="1000,340" style="flex: 1; min-height: 0; position: relative">
                        <div class="bloom-canvas-element bloom-backgroundImage"
                            style="position: absolute; width: 680px; height: 340px; left: 160px; top: 0px">
                            <div class="bloom-imageContainer"><img src="${pixels.toDataURL()}"></div>
                        </div>
                    </div>
                </div>
            </div>`);
        const bloomCanvas = document.querySelector<HTMLElement>(
            "#fixtureRoot .bloom-canvas",
        )!;
        const picture = bloomCanvas.querySelector<HTMLElement>(
            ".bloom-backgroundImage",
        )!;
        await picture.querySelector("img")!.decode();
        // The check asks for the scroll bars to be rebuilt soon, which must not happen during
        // another test.
        vi.useFakeTimers();
        initializeCanvasElementManager();
        vi.spyOn(MeasureText, "getDescentMeasurementsOfBox").mockReturnValue({
            actualDescent: 8,
            layoutDescent: 5,
        });
        return { title, bloomCanvas, picture };
    }

    it("fits the picture to the room that is left", async () => {
        const { title, bloomCanvas, picture } =
            await setUpCoverWhoseTitleNeedsPadding();
        theOneCanvasElementManager.isCanvasElementEditingOn = true;

        OverflowChecker.AdjustSizeAndMarkSelfOverflow(title);

        expect(title.style.paddingBottom).toBe("3px");
        expect(bloomCanvas.clientHeight).toBe(337);
        // Bloom makes a picture overhang each edge it reaches by about a pixel.
        expect(
            picture.getBoundingClientRect().height,
            `The bloom-canvas cuts off part of the picture: ${picture.getAttribute("style")}`,
        ).toBeLessThanOrEqual(337 + 2.5);
        expect(bloomCanvas.getAttribute("data-imgsizebasedon")).toBe(
            "1000,337",
        );
    });

    // The Image Description tool, for one, lays the page out differently while it is open.
    // Turning canvas element editing on again refits the pictures.
    it("leaves the picture alone while canvas element editing is suspended", async () => {
        const { title, bloomCanvas, picture } =
            await setUpCoverWhoseTitleNeedsPadding();
        theOneCanvasElementManager.isCanvasElementEditingOn = false;

        OverflowChecker.AdjustSizeAndMarkSelfOverflow(title);

        expect(title.style.paddingBottom).toBe("3px");
        expect(picture.style.height).toBe("340px");
        expect(bloomCanvas.getAttribute("data-imgsizebasedon")).toBe(
            "1000,340",
        );
    });
});

describe("OverflowChecker.AdjustSizeOrMarkOverflowOfAll", () => {
    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    // A canvas element holding a text box in each of two languages, both too small for their text.
    function setUpTwoLanguageCanvasElement(): HTMLElement[] {
        const boxStyle =
            "height: 20px; width: 100px; font: 16px Arial; overflow: hidden";
        const boxes = loadFixture(`
            <div class="bloom-page">
                <div class="marginBox" style="height: 600px">
                    <div class="bloom-canvas" style="height: 500px">
                        <div class="bloom-canvas-element" style="height: 40px">
                            <div class="bloom-translationGroup">
                                <div class="myTest bloom-editable bloom-visibility-code-on" style="${boxStyle}">${"words ".repeat(10)}</div>
                                <div class="myTest bloom-editable bloom-visibility-code-on" style="${boxStyle}">${"words ".repeat(10)}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`);
        vi.useFakeTimers();
        initializeCanvasElementManager();
        return boxes;
    }

    // Growing a canvas element to fit one box's text gives the boxes of its other languages
    // more room too, so the overflow the batch read for them beforehand no longer holds.
    it("measures a box again once another box has resized their canvas element", () => {
        const [first, second] = setUpTwoLanguageCanvasElement();
        const canvasElement = first.closest<HTMLElement>(
            ".bloom-canvas-element",
        )!;
        expect(
            OverflowChecker.getSelfOverflowAmounts(second)[1],
            "The second box's text should not fit it at first, or this tests nothing.",
        ).toBeGreaterThan(0);
        const overflowGivenFor = new Map<HTMLElement, number>();
        vi.spyOn(
            theOneCanvasElementManager,
            "adjustSizeOfContainingCanvasElementToMatchContent",
        ).mockImplementation((element, overflowY) => {
            overflowGivenFor.set(element, overflowY);
            if (element === first) {
                // What growing the canvas element does to both of its boxes.
                canvasElement.style.height = "320px";
                first.style.height = "150px";
                second.style.height = "150px";
                return 0;
            }
            return overflowY;
        });

        OverflowChecker.AdjustSizeOrMarkOverflowOfAll([first, second]);

        expect(
            overflowGivenFor.get(first),
            "The first box should have been checked while its text did not fit.",
        ).toBeGreaterThan(0);
        expect(
            overflowGivenFor.get(second),
            "The second box's text fits once the canvas element has grown.",
        ).toBeLessThanOrEqual(0);
        expect(second.classList.contains("overflow")).toBe(false);
    });

    // Puts in the document a margin box holding `count` boxes too small for their text.
    function loadPageOfTooFullBoxes(count: number): HTMLElement[] {
        const box =
            `<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" ` +
            `style="height: 10px; width: 100px; font: 16px Arial; overflow: hidden">${"words ".repeat(10)}</div></div>`;
        loadFixture(
            `<div class="bloom-page"><div class="marginBox">${box.repeat(count)}</div></div>`,
        );
        vi.useFakeTimers();
        initializeCanvasElementManager();
        // The boxes are not in canvas elements, so their sizes stay as they are.
        vi.spyOn(
            theOneCanvasElementManager,
            "adjustSizeOfContainingCanvasElementToMatchContent",
        ).mockImplementation((_element, overflowY) => overflowY);
        return Array.from(
            document.querySelectorAll<HTMLElement>(
                "#fixtureRoot .bloom-editable",
            ),
        );
    }

    // Types in `box`, on a page set up by AddOverflowHandlers, and lets the typing check run: it
    // checks a box a tenth of a second after the key comes up (the page's own first check waits a
    // second, which these tests never reach).
    function typeIn(box: HTMLElement): void {
        // The typing check repositions the language tips, which the qtip plugin does; it is not
        // loaded here.
        const jqueryPlugins = $.fn as unknown as { qtip?: () => void };
        const qtipWas = jqueryPlugins.qtip;
        jqueryPlugins.qtip = () => {};
        try {
            box.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true }));
            vi.advanceTimersByTime(150);
        } finally {
            jqueryPlugins.qtip = qtipWas;
        }
    }

    // A box added after the page loaded (a new table row, a language shown in a cell) is checked as
    // it is typed in, as the page's own boxes are, even when something at the box stops the key
    // from going further (CKEditor handles keys and pastes there), and once per key however often
    // the page is set up again (adding a canvas element sets up its canvas).
    it("checks a box added after the page was set up, once per key", () => {
        const boxes = loadPageOfTooFullBoxes(1);
        const container = document.getElementById("fixtureRoot")!;
        new OverflowChecker().AddOverflowHandlers(container);
        const group = boxes[0].parentElement!;
        const addedGroup = group.cloneNode(true) as HTMLElement;
        group.after(addedGroup);
        const added = addedGroup.querySelector<HTMLElement>(".bloom-editable")!;
        added.addEventListener("keyup", (e) => e.stopPropagation());
        new OverflowChecker().AddOverflowHandlers(container);
        // sanity check: nothing has checked the added box yet
        expect(added.classList.contains("overflow")).toBe(false);
        const check = vi.spyOn(OverflowChecker, "AdjustSizeOrMarkOverflow");

        typeIn(added);

        expect(
            check.mock.calls.map((call) => call[0]),
            "Typing in the added box should check it, once.",
        ).toEqual([added]);
        expect(added.classList.contains("overflow")).toBe(true);
    });

    // A dialog may hold a copy of a page's text box (the Letter Drag prompt); typing there is not
    // a page's text to check.
    it("does not check a text box that is not on the page", () => {
        const boxes = loadPageOfTooFullBoxes(1);
        new OverflowChecker().AddOverflowHandlers(
            document.getElementById("fixtureRoot")!,
        );
        const dialogBox = boxes[0].cloneNode(true) as HTMLElement;
        document.getElementById("fixtureRoot")!.appendChild(dialogBox);
        // sanity check: the copy is outside the page
        expect(dialogBox.closest(".bloom-page")).toBeNull();
        const check = vi.spyOn(OverflowChecker, "AdjustSizeOrMarkOverflow");

        typeIn(dialogBox);

        expect(check).not.toHaveBeenCalled();
        dialogBox.remove();
    });

    // BL-2892: a paste lands in a paragraph inside the box, and it is the box that is checked.
    it("checks the box, not the paragraph inside it that a key or paste comes from", () => {
        const boxes = loadPageOfTooFullBoxes(1);
        boxes[0].innerHTML = `<p>${"words ".repeat(10)}</p>`;
        new OverflowChecker().AddOverflowHandlers(
            document.getElementById("fixtureRoot")!,
        );
        const check = vi.spyOn(OverflowChecker, "AdjustSizeOrMarkOverflow");

        typeIn(boxes[0].querySelector("p")!);

        expect(
            check.mock.calls.map((call) => call[0]),
            "A key in a paragraph of the box should check the box.",
        ).toEqual([boxes[0]]);
    });

    // A person who goes on typing once their text no longer fits sees its scroll bar a fifth of a
    // second after it stopped fitting, not only once they stop typing (BL-17233). A drag, by
    // contrast, postpones the rebuild until it pauses ("postpones a rebuild that is waiting when a
    // check changes nothing").
    it("rebuilds the scroll bars while a person goes on typing in a box that no longer fits", () => {
        const boxes = loadPageOfTooFullBoxes(1);
        new OverflowChecker().AddOverflowHandlers(
            document.getElementById("fixtureRoot")!,
        );
        clearTimeout(checker.fixScrollBarsTimeout);
        checker.fixScrollBarsTimeout = 0;

        typeIn(boxes[0]);
        expect(
            checker.fixScrollBarsTimeout,
            "The box's text does not fit, so its first check should ask for a rebuild, or this tests nothing.",
        ).not.toBe(0);

        // A key every 150 ms, for most of a second.
        for (let key = 0; key < 5; key++) {
            typeIn(boxes[0]);
        }

        expect(
            checker.fixScrollBarsTimeout,
            "The rebuild should have run while the typing went on, not wait for it to stop.",
        ).toBe(0);
    });

    // BL-1260: Bloom does not check a page with more than 30 boxes, and AddOverflowHandlers clears
    // its marks, so marks put there by a table check would never be cleared. A page can also grow
    // past 30 while it is open (a row added to a table): its earlier marks go then. Its boxes are
    // still sized to their text, as typing sizes them.
    it("marks nothing on a page with more than 30 boxes, but sizes them, and clears a page that grows past 30", () => {
        const boxes = loadPageOfTooFullBoxes(30);
        OverflowChecker.AdjustSizeOrMarkOverflowOfAll(boxes);
        expect(
            boxes.filter((box) => box.classList.contains("overflow")).length,
            "A page of 30 too-full boxes should be marked, or this tests nothing.",
        ).toBe(30);

        const group = boxes[0].parentElement!;
        const thirtyFirst = group.cloneNode(true) as HTMLElement;
        group.after(thirtyFirst);
        const all = Array.from(
            document.querySelectorAll<HTMLElement>(
                "#fixtureRoot .bloom-editable",
            ),
        );
        expect(all.length).toBe(31);
        const sizeToText = vi.mocked(
            theOneCanvasElementManager.adjustSizeOfContainingCanvasElementToMatchContent,
        );
        sizeToText.mockClear();
        OverflowChecker.AdjustSizeOrMarkOverflowOfAll(all);

        expect(
            all.filter((box) => box.classList.contains("overflow")),
            "No box on a page of 31 should be marked.",
        ).toEqual([]);
        expect(
            all.filter(
                (box) => !sizeToText.mock.calls.some((call) => call[0] === box),
            ),
            "Every box checked on a page of 31 should still be sized to its text.",
        ).toEqual([]);

        // Back under the limit (a row deleted), a check of one box, as a table's check asks,
        // marks the whole page again: nothing else would restore the marks just cleared.
        thirtyFirst.remove();
        OverflowChecker.AdjustSizeOrMarkOverflowOfAll([boxes[0]]);
        expect(
            boxes.filter((box) => box.classList.contains("overflow")).length,
            "Every box on the page, not only the one checked, should be marked again.",
        ).toBe(30);
    });

    // Typing in a box of a page that has grown past the limit since it loaded (a row added to a
    // table) must not mark it, since the page is no longer marked by any other check either; but
    // the box must still be sized to its text (a canvas text box grows as it is typed in).
    it("marks nothing, but still sizes the box, when typing on a page that grew past 30 boxes", () => {
        const boxes = loadPageOfTooFullBoxes(30);
        new OverflowChecker().AddOverflowHandlers(
            document.getElementById("fixtureRoot")!,
        );
        typeIn(boxes[0]);
        expect(
            boxes[0].classList.contains("overflow"),
            "Typing on a page of 30 should mark the box, or this tests nothing.",
        ).toBe(true);

        const group = boxes[0].parentElement!;
        const thirtyFirst = group.cloneNode(true) as HTMLElement;
        group.after(thirtyFirst);
        const sizeToText = vi.mocked(
            theOneCanvasElementManager.adjustSizeOfContainingCanvasElementToMatchContent,
        );
        sizeToText.mockClear();
        typeIn(boxes[1]);

        expect(
            sizeToText.mock.calls.map((call) => call[0]),
            "The box typed in should still be sized to its text.",
        ).toContain(boxes[1]);
        expect(
            Array.from(
                document.querySelectorAll<HTMLElement>(
                    "#fixtureRoot .bloom-editable",
                ),
            ).filter((box) => box.classList.contains("overflow")),
            "Typing on a page grown to 31 should mark nothing, and clear what was marked.",
        ).toEqual([]);

        // Back under the limit, the next table check marks the whole page again. This also
        // leaves the page's record of being cleared (module state) as the next test expects.
        thirtyFirst.remove();
        OverflowChecker.AdjustSizeOrMarkOverflowOfAll([boxes[0]]);
        expect(
            boxes.filter((box) => box.classList.contains("overflow")).length,
            "Every box on the page should be marked again once it is back under 30.",
        ).toBe(30);
    });

    // A page that is over the limit when it loads is not checked, and a resize does not check its
    // boxes one at a time (split-pane set-up resizes as the page loads). Once it is back under the
    // limit, however it got there, typing in one box checks every box, and resizes are checked.
    it("checks a page that loaded over 30 boxes whole, and then its resizes, once typing finds it back under", () => {
        const boxes = loadPageOfTooFullBoxes(31);
        // What page setup passes is the body that holds the page, not the page itself.
        const container = document.getElementById("fixtureRoot")!;
        // The fixture root is shared by every test, so it still has the resize handlers that the
        // earlier tests' page setups added.
        $(container).off("buttonCanvasElementResized");
        new OverflowChecker().AddOverflowHandlers(container);
        expect(
            boxes.filter((box) => box.classList.contains("overflow")),
            "A page of 31 should not have been checked when it loaded, or this tests nothing.",
        ).toEqual([]);
        const checkSoon = vi.spyOn(
            OverflowChecker,
            "AdjustSizeOrMarkOverflowSoon",
        );
        $(container).trigger("buttonCanvasElementResized");
        expect(
            checkSoon,
            "A resize on a page loaded over 30 should check no box.",
        ).not.toHaveBeenCalled();

        // Typing while it is still over the limit sizes the box typed in and marks nothing.
        const sizeToText = vi.mocked(
            theOneCanvasElementManager.adjustSizeOfContainingCanvasElementToMatchContent,
        );
        sizeToText.mockClear();
        typeIn(boxes[2]);
        expect(
            sizeToText.mock.calls.map((call) => call[0]),
            "Typing on a page loaded over 30 should size the box typed in, and no other.",
        ).toEqual([boxes[2]]);
        expect(
            boxes.filter((box) => box.classList.contains("overflow")),
            "Typing on a page still over 30 should mark nothing.",
        ).toEqual([]);

        boxes[30].parentElement!.remove();
        typeIn(boxes[1]);
        expect(
            boxes
                .slice(0, 30)
                .filter((box) => box.classList.contains("overflow")).length,
            "Typing in one box of a page back under 30 should mark every box on it.",
        ).toBe(30);

        $(container).trigger("buttonCanvasElementResized");
        expect(
            checkSoon,
            "Once the page has been checked whole, a resize should check its boxes.",
        ).toHaveBeenCalled();
    });
});

describe("OverflowChecker.AddOverflowHandlers", () => {
    // BL-17375: a page saved while one of its boxes overflowed keeps the "pageOverflows" class,
    // which puts the overflow mark on its thumbnail. If every text box has since been deleted
    // (the page is left with just a picture), setting the page up again must still take that
    // class off: no box check will ever run to do it.
    it("takes the page's overflow mark off a page that has no text boxes", () => {
        loadFixture(
            `<div class="bloom-page pageOverflows"><div class="marginBox">` +
                `<div class="bloom-canvas"><div class="bloom-canvas-element bloom-backgroundImage">` +
                `<div class="bloom-imageContainer"><img src="placeHolder.png" alt="" /></div>` +
                `</div></div></div></div>`,
        );
        const page = document.querySelector<HTMLElement>(
            "#fixtureRoot .bloom-page",
        )!;
        // sanity check: the page starts out marked, and has no box to check
        expect(page.classList.contains("pageOverflows")).toBe(true);
        expect(page.querySelectorAll(".bloom-editable").length).toBe(0);

        // What page setup passes is the body that holds the page, not the page itself.
        new OverflowChecker().AddOverflowHandlers(
            document.getElementById("fixtureRoot")!,
        );

        expect(
            page.classList.contains("pageOverflows"),
            "A page with no text boxes cannot overflow, so it should lose its overflow mark.",
        ).toBe(false);
    });
});
