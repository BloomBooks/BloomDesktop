import { afterEach, describe, expect, it, vi } from "vitest";
import { adjustContextControlPosition } from "./CanvasElementSelectionUi";

// Enough of comicaljs to read a bubble's tails: specs live in data-bubble, as in the real thing.
vi.mock("comicaljs", () => ({
    Bubble: {
        getBubbleSpec: (element: HTMLElement) =>
            JSON.parse(element.getAttribute("data-bubble") ?? '{"tails":[]}'),
    },
}));

// The window is this many pixels tall in every test.
const kViewportHeight = 1000;
// How tall the toolbar measures once it is drawn.
const kToolbarHeight = 26;

interface IRect {
    top: number;
    height: number;
}

// jsdom does no layout, so give an element the rectangle a browser would report for it. Every
// box here is 100 wide at left 100; only the vertical placement matters to these tests.
function setRect(element: Element, rect: IRect): void {
    element.getBoundingClientRect = () =>
        ({
            left: 100,
            width: 100,
            right: 200,
            top: rect.top,
            height: rect.height,
            bottom: rect.top + rect.height,
            x: 100,
            y: rect.top,
            toJSON: () => ({}),
        }) as DOMRect;
}

// A selected canvas element (a picture, a table or a speech bubble), with its control frame and
// toolbar. The canvas and the control frame are both given the rectangle `frame`, as when the
// element fills the canvas.
function setUpSelectedElement(options: {
    frame: IRect;
    rotateHandle?: IRect;
    isTable?: boolean;
    // For a speech bubble: how far below the top of the canvas the tip of each of its tails is.
    tailTips?: number[];
    // For an element in a table's cell: the rectangle of each table around it, innermost first.
    enclosingTables?: IRect[];
}): { controlFrame: HTMLElement; element: HTMLElement; toolbar: HTMLElement } {
    const tables = options.enclosingTables ?? [];
    const canvas = `
        <div class="bloom-canvas">
            <div class="bloom-canvas-element">
                ${options.isTable ? '<div class="bloom-table"></div>' : ""}
            </div>
            <div id="canvas-element-control-frame">
                <div class="bloom-ui-canvas-element-rotate-handle"></div>
            </div>
        </div>`;
    const wrapped = tables.reduce(
        (inner) =>
            `<div class="bloom-table"><div class="bloom-cell">${inner}</div></div>`,
        canvas,
    );
    document.body.innerHTML = `
        ${wrapped}
        <div id="canvas-element-context-controls"></div>`;
    // Document order puts the outermost table first; `tables` lists the innermost first.
    // (The table that an isTable element holds has no cell, so it is not one of them.)
    Array.from(document.querySelectorAll(".bloom-table:has(> .bloom-cell)"))
        .reverse()
        .forEach((table, index) => setRect(table, tables[index]));
    Object.defineProperty(document.documentElement, "clientHeight", {
        value: kViewportHeight,
        configurable: true,
    });
    const controlFrame = document.getElementById(
        "canvas-element-control-frame",
    )!;
    const element = document.querySelector(
        ".bloom-canvas-element",
    ) as HTMLElement;
    const toolbar = document.getElementById("canvas-element-context-controls")!;
    if (options.tailTips) {
        element.setAttribute(
            "data-bubble",
            JSON.stringify({
                tails: options.tailTips.map((tipY) => ({ tipY })),
            }),
        );
    }
    setRect(controlFrame, options.frame);
    setRect(document.querySelector(".bloom-canvas")!, options.frame);
    setRect(toolbar, { top: 0, height: kToolbarHeight });
    // A handle that is not displayed reports an empty rectangle.
    const handle = document.querySelector(
        ".bloom-ui-canvas-element-rotate-handle",
    )!;
    if (options.rotateHandle) {
        setRect(handle, options.rotateHandle);
    } else {
        handle.getBoundingClientRect = () =>
            ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect;
    }
    return { controlFrame, element, toolbar };
}

function toolbarTop(toolbar: HTMLElement): number {
    return parseFloat(toolbar.style.top);
}

describe("adjustContextControlPosition", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("puts the toolbar below the picture when there is room", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 300, height: 200 },
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(500 + 11);
    });

    it("puts the toolbar above the picture when below would run off the bottom of the window", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 780, height: 200 },
        });
        // Sanity check: below, the toolbar would end past the bottom of the window.
        expect(980 + 11 + kToolbarHeight).toBeGreaterThan(kViewportHeight);
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(780 - 11 - kToolbarHeight);
    });

    it("keeps the toolbar above clear of the rotate handle", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 780, height: 200 },
            rotateHandle: { top: 742, height: 18 },
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(742 - 11 - kToolbarHeight);
    });

    it("leaves the toolbar below when it fits neither below nor above", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 20, height: 970 },
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(990 + 11);
    });

    it("does not move the toolbar above while the element is being dragged", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 780, height: 200 },
        });
        // During a drag the toolbar is hidden, so it measures nothing.
        toolbar.classList.add("moving");
        setRect(toolbar, { top: 0, height: 0 });
        vi.useFakeTimers();
        try {
            adjustContextControlPosition(controlFrame, element);
            expect(toolbarTop(toolbar)).toBe(980 + 11);
            // Placing it above with no height to measure would schedule a retry to measure it,
            // which during a drag would repeat on every mouse move.
            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("measures a toolbar that has not been drawn only once more", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 780, height: 200 },
        });
        // A toolbar that never measures any height, so every measurement finds nothing.
        setRect(toolbar, { top: 0, height: 0 });
        vi.useFakeTimers();
        try {
            adjustContextControlPosition(controlFrame, element);
            // Sanity check: with no height, it goes above (on the estimate) and waits to measure.
            expect(vi.getTimerCount()).toBe(1);
            vi.runOnlyPendingTimers();
            // The second try does not schedule a third: it leaves the toolbar on the estimate.
            expect(vi.getTimerCount()).toBe(0);
            expect(toolbarTop(toolbar)).toBe(780 - 11 - 30);
        } finally {
            vi.useRealTimers();
        }
    });

    it("puts the toolbar above a bubble whose tail points down when there is room", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 300, height: 200 },
            tailTips: [260],
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(300 - 11 - kToolbarHeight);
    });

    it("puts the toolbar below the lowest tail when there is no room above the bubble", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 20, height: 200 },
            tailTips: [240, 290],
        });
        // Sanity check: above, the toolbar would start past the top of the window.
        expect(20 - 11 - kToolbarHeight).toBeLessThan(0);
        adjustContextControlPosition(controlFrame, element);
        // The canvas starts at 20 too, so the tip of the lower tail is at 310.
        expect(toolbarTop(toolbar)).toBe(310 + 11);
    });

    it("leaves the toolbar above when it fits neither above the bubble nor below its tail", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 20, height: 200 },
            tailTips: [950],
        });
        // Sanity check: below the tail, the toolbar would end past the bottom of the window.
        expect(20 + 950 + 11 + kToolbarHeight).toBeGreaterThan(kViewportHeight);
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(20 - 11 - kToolbarHeight);
    });

    it("leaves a table's toolbar below, where it clears the table's own controls", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 780, height: 200 },
            isTable: true,
        });
        adjustContextControlPosition(controlFrame, element);
        // 28 is the band the table's own controls take below it.
        expect(toolbarTop(toolbar)).toBe(980 + 11 + 28);
    });

    it("puts the toolbar of a picture in a table's bottom row below the table's own controls", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 400, height: 100 },
            enclosingTables: [{ top: 300, height: 200 }],
        });
        adjustContextControlPosition(controlFrame, element);
        // Just below the picture (500 + 11) would be under the table's controls, which take
        // the 28 pixels below the table's bottom edge at 500.
        expect(toolbarTop(toolbar)).toBe(500 + 11 + 28);
    });

    it("leaves the toolbar of a picture in a table's top row just below the picture", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 300, height: 100 },
            enclosingTables: [{ top: 300, height: 200 }],
        });
        adjustContextControlPosition(controlFrame, element);
        // The toolbar ends at 400 + 11 + 26, well above the table's controls below 500.
        expect(toolbarTop(toolbar)).toBe(400 + 11);
    });

    it("puts the toolbar below a bubble's tail and below the controls of the table it is in", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 20, height: 200 },
            // No room above the bubble, so the toolbar goes below its tail, which ends at
            // 20 + 300: just above the table's bottom edge at 330.
            tailTips: [300],
            enclosingTables: [{ top: 10, height: 320 }],
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(330 + 28 + 11);
    });

    it("puts the toolbar of a picture in a nested table's bottom row below both tables' controls", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 400, height: 100 },
            // The inner table fills the outer table's bottom-row cell, so their bottoms meet.
            enclosingTables: [
                { top: 350, height: 150 },
                { top: 200, height: 300 },
            ],
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(500 + 11 + 28);
    });

    it("puts the toolbar below an outer table's controls when it clears only the inner table's", () => {
        const { controlFrame, element, toolbar } = setUpSelectedElement({
            frame: { top: 400, height: 100 },
            // The inner table sits in a cell of the outer table's next-to-last row, so the
            // toolbar that clears the inner table's controls lands on the outer table's.
            enclosingTables: [
                { top: 350, height: 150 },
                { top: 200, height: 340 },
            ],
        });
        adjustContextControlPosition(controlFrame, element);
        expect(toolbarTop(toolbar)).toBe(540 + 11 + 28);
    });
});
