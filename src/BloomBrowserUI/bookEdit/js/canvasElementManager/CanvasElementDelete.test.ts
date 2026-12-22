import { beforeAll, describe, expect, test, vi } from "vitest";
import $ from "jquery";
import "../../../lib/jquery.qtip.js"; // puts qtip into $.fn

// Comical wants paper.js and a real <canvas>, which jsdom doesn't give us. deleteCanvasElement
// only needs it to take the element out of the DOM, which is what the real
// deleteBubbleFromFamily does at the end of its work.
vi.mock("comicaljs", () => ({
    Bubble: class {},
    Comical: {
        setSelectorForBubblesWhichTailMidpointMayOverlap: () => {},
        activateElement: () => {},
        update: () => {},
        deleteBubbleFromFamily: (
            element: HTMLElement,
            container: HTMLElement,
        ) => container.removeChild(element),
    },
}));

// This import deliberately comes after the vi.mock call above, so that the module graph
// it pulls in gets the stubbed comicaljs.
import { CanvasElementManager } from "./CanvasElementManager";

// Attach a qtip the way BloomHintBubbles.makeHintBubbleCore does for a
// data-derived="topic" field: always showing, and rendered into the page scaling
// container rather than inside the element it annotates.
function makeTopicHintBubble(topicField: HTMLElement): void {
    $(topicField).qtip({
        content: "Choose topic",
        position: { container: $("div#page-scaling-container") },
        show: { ready: true },
        hide: { event: false },
        style: { classes: "topic-chooser-hint-bubble" },
    });
}

function setUpTwoTopicCanvasElements(): HTMLElement[] {
    document.body.innerHTML = `
        <div id="page-scaling-container">
            <div class="bloom-page">
                <div class="bloom-canvas">
                    <div class="bloom-canvas-element" id="ce1">
                        <div class="coverBottomBookTopic" data-derived="topic"
                             data-hint="Choose topic">Fiction</div>
                    </div>
                    <div class="bloom-canvas-element" id="ce2">
                        <div class="coverBottomBookTopic" data-derived="topic"
                             data-hint="Choose topic">Fiction</div>
                    </div>
                </div>
            </div>
        </div>`;
    const canvasElements = Array.from(
        document.querySelectorAll<HTMLElement>(".bloom-canvas-element"),
    );
    canvasElements.forEach((canvasElement) =>
        makeTopicHintBubble(
            canvasElement.querySelector("[data-derived]") as HTMLElement,
        ),
    );
    return canvasElements;
}

// qtip renders its bubble after a show delay rather than synchronously, so wait for the
// bubbles to appear. Polling rather than sleeping a fixed time keeps this from becoming a
// race on a loaded machine.
async function waitForRenderedBubbles(expectedCount: number): Promise<void> {
    const deadline = Date.now() + 5000;
    const rendered = () => document.querySelectorAll("div.qtip").length;
    while (rendered() < expectedCount) {
        if (Date.now() > deadline) {
            throw new Error(
                `Test setup: only ${rendered()} of ${expectedCount} qtip bubbles rendered`,
            );
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

describe("CanvasElementManager.deleteCanvasElement", () => {
    // A CanvasElementManager can be made only once in a test file (it sets up the one image
    // undo manager), so the tests share one.
    let manager: CanvasElementManager;
    beforeAll(() => {
        manager = new CanvasElementManager();
        // Rebuilding the editing UI needs the whole editor; it isn't what we're testing.
        manager.refreshCanvasElementEditing = () => {};
    });

    test("removes the deleted element's topic chooser bubble but not another one's", async () => {
        const [canvasElement1, canvasElement2] = setUpTwoTopicCanvasElements();
        await waitForRenderedBubbles(2);

        const bubbleOf = (canvasElement: HTMLElement) =>
            document.getElementById(
                canvasElement
                    .querySelector("[data-derived]")!
                    .getAttribute("aria-describedby")!,
            );
        // Sanity check: each topic field starts out with its own bubble in the document.
        const bubble1 = bubbleOf(canvasElement1);
        const bubble2 = bubbleOf(canvasElement2);
        if (!bubble1 || !bubble2 || bubble1 === bubble2) {
            throw new Error(
                "Test setup failed to give each topic field its own qtip bubble",
            );
        }
        expect(document.querySelectorAll("div.qtip").length).toBe(2);

        manager.deleteCanvasElement(canvasElement1);

        expect(canvasElement1.isConnected).toBe(false);
        expect(bubble1.isConnected).toBe(false);
        expect(bubble2.isConnected).toBe(true);
        expect(document.querySelectorAll("div.qtip").length).toBe(1);
    });

    // BL-17375: deleting an overflowing text box must take the page's overflow mark off, or the
    // thumbnail keeps showing it, unless a box left on the page still overflows.
    test.each([
        { leftOnPage: "no other box", expectMark: false },
        { leftOnPage: "a box that fits", expectMark: false },
        { leftOnPage: "a box that overflows", expectMark: true },
    ])(
        "after the overflowing canvas element goes, with $leftOnPage left, the page is marked: $expectMark",
        (testCase) => {
            const boxLeft = (overflowClass: string) => `
                <div class="bloom-canvas-element">
                    <div class="bloom-translationGroup">
                        <div class="bloom-editable bloom-visibility-code-on ${overflowClass}">Text</div>
                    </div>
                </div>`;
            let otherBox = "";
            if (testCase.leftOnPage === "a box that fits") {
                otherBox = boxLeft("");
            } else if (testCase.leftOnPage === "a box that overflows") {
                otherBox = boxLeft("overflow");
            }
            document.body.innerHTML = `
                <div class="bloom-page pageOverflows">
                    <div class="marginBox">
                        <div class="bloom-canvas">
                            <div class="bloom-canvas-element" id="ce1">
                                <div class="bloom-translationGroup">
                                    <div class="bloom-editable bloom-visibility-code-on overflow">Too much text</div>
                                </div>
                            </div>
                            ${otherBox}
                        </div>
                    </div>
                </div>`;
            const page = document.querySelector<HTMLElement>(".bloom-page")!;
            const canvasElement = document.getElementById("ce1")!;
            // sanity check: the page is marked as the overflowing box leaves it
            expect(page.classList.contains("pageOverflows")).toBe(true);

            manager.deleteCanvasElement(canvasElement);

            expect(canvasElement.isConnected).toBe(false);
            expect(page.classList.contains("pageOverflows")).toBe(
                testCase.expectMark,
            );
        },
    );

    describe("a piece of a drag game", () => {
        // Two pieces and two targets that share an id, so that the pieces are interchangeable.
        function setUpInterchangeablePieces(targetsHtml: string): void {
            document.body.innerHTML = `<div id="page-scaling-container"><div class="bloom-page"><div class="bloom-canvas">
            <div class="bloom-canvas-element" id="p1" data-draggable-id="r"></div>
            <div class="bloom-canvas-element" id="p2" data-draggable-id="r"></div>
            ${targetsHtml}</div></div></div>`;
        }
        function deletePiece(id: string): void {
            manager.deleteCanvasElement(document.getElementById(id)!);
        }
        const targetIds = () =>
            Array.from(document.querySelectorAll("[data-target-of]")).map(
                (target) => target.id,
            );

        test("takes away the target of the deleted piece, not another with the same id", () => {
            setUpInterchangeablePieces(
                '<div id="t1" data-target-of="r"></div><div id="t2" data-target-of="r"></div>',
            );
            deletePiece("p1");
            expect(targetIds()).toEqual(["t2"]);
        });

        test("keeps a target that another piece shares", () => {
            setUpInterchangeablePieces(
                '<div id="t1" data-target-of="r" data-target-holds="any"></div>',
            );
            deletePiece("p1");
            expect(targetIds()).toEqual(["t1"]);
        });
    });
});
