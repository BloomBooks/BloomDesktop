import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Where the mouse is over a table boundary is decided by bloom-table's dragToResize. These tests
// say where the boundary is, so they can move the mouse on and off it.
const tableEdge = vi.hoisted(() => ({
    current: undefined as "row" | "column" | undefined,
}));
vi.mock("bloom-table", () => ({
    dragToResize: {
        resizeEdgeAtPoint: () => tableEdge.current,
        beginResizeAtPoint: () => tableEdge.current !== undefined,
    },
}));
// Whether tables may be restructured; false stands for a book whose tables are frozen (a
// subscription below Pro, or the Tables experimental setting off).
const tableGate = vi.hoisted(() => ({ mayBeRestructured: true }));
vi.mock("../tableFeature", () => ({
    tablesMayBeRestructured: () => tableGate.mayBeRestructured,
}));
// The toolbar is a React component whose hooks ask Bloom's server for things; unit tests must
// not reach the network, and the toolbar has nothing to do with cursors.
vi.mock("./CanvasElementContextControls", () => ({
    renderCanvasElementContextControls: vi.fn(),
}));

// Comical wants a real <canvas>. All that matters here is which element a bubble is for.
vi.mock("comicaljs", () => ({
    Bubble: class {
        constructor(public content: HTMLElement) {}
        static getBubbleSpec() {
            return { level: 1 };
        }
        getBubbleSpec() {
            return { level: 1 };
        }
    },
    Comical: { isDraggableNear: () => false },
}));

// This import deliberately comes after the vi.mock calls above.
import {
    CanvasElementPointerInteractions,
    ICanvasElementPointerInteractionsHost,
} from "./CanvasElementPointerInteractions";
import { CanvasSnapProvider } from "./CanvasSnapProvider";
import { CanvasGuideProvider } from "./CanvasGuideProvider";

// A bloom-canvas holding a table cell, the control frame of a selected element with one of its
// handles, and an element that sets a resize cursor of its own.
function setUpCanvas(): {
    cell: HTMLElement;
    handle: HTMLElement;
    other: HTMLElement;
} {
    document.body.innerHTML = `
        <div class="bloom-page">
            <div class="bloom-canvas">
                <div class="bloom-canvas-element"><table><tr><td id="cell"></td></tr></table></div>
                <div id="other" style="cursor: nwse-resize"></div>
                <div id="canvas-element-control-frame">
                    <div id="handle" class="bloom-ui-canvas-element-side-handle bloom-ui-canvas-element-side-handle-n"></div>
                </div>
            </div>
        </div>`;
    const canvas = document.querySelector(".bloom-canvas") as HTMLElement;
    const interactions = new CanvasElementPointerInteractions(
        {
            getActiveElement: () => undefined,
            setActiveElement: () => {},
            getCanvasElementWeAreTextEditing: () => undefined,
        } as unknown as ICanvasElementPointerInteractionsHost,
        {} as CanvasSnapProvider,
        { startDrag: () => {} } as unknown as CanvasGuideProvider,
    );
    interactions.setMouseDragHandlers(canvas);
    return {
        cell: document.getElementById("cell") as HTMLElement,
        handle: document.getElementById("handle") as HTMLElement,
        other: document.getElementById("other") as HTMLElement,
    };
}
function moveMouseOver(element: HTMLElement): void {
    element.dispatchEvent(
        new MouseEvent("mousemove", { bubbles: true, buttons: 0 }),
    );
}

beforeEach(() => {
    tableEdge.current = undefined;
    tableGate.mayBeRestructured = true;
});

afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
});

test("pressing a canvas element brings the focus to the page's frame, so that Delete reaches the element after a click in the toolbox", () => {
    const { cell } = setUpCanvas();
    // Where the press is, is measured from Comical's canvas.
    document
        .querySelector(".bloom-canvas")!
        .appendChild(document.createElement("canvas"));
    // jsdom lays nothing out; the press is over the cell.
    document.elementsFromPoint = () => [cell];
    const focusFrame = vi.spyOn(window, "focus").mockImplementation(() => {});

    cell.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, button: 0 }),
    );

    expect(focusFrame).toHaveBeenCalled();
});

describe("the table resize cursor (BL-16741)", () => {
    test("a control frame handle lying over a table boundary gets no table cursor, because a press there drags the handle", () => {
        const { handle } = setUpCanvas();

        tableEdge.current = "row";
        moveMouseOver(handle);

        // The handle's own cursor comes from the stylesheet; an inline one would hide it.
        expect(handle.style.cursor).toBe("");
    });

    test("hovering an element leaves its own resize cursor alone", () => {
        const { other } = setUpCanvas();
        expect(other.style.cursor).toBe("nwse-resize");

        moveMouseOver(other);

        expect(other.style.cursor).toBe("nwse-resize");
    });

    test("the cursor shown over a table boundary goes when the mouse leaves the boundary, and only that one", () => {
        const { cell, other } = setUpCanvas();

        tableEdge.current = "row";
        moveMouseOver(cell);
        expect(cell.style.cursor).toBe("ns-resize");

        tableEdge.current = undefined;
        moveMouseOver(other);
        expect(cell.style.cursor).toBe("");
        expect(other.style.cursor).toBe("nwse-resize");
    });

    test("pressing a table line makes the canvas element holding the table active, after a cell's picture was", () => {
        document.body.innerHTML = `
            <div class="bloom-page">
                <div class="bloom-canvas" id="page-canvas">
                    <div class="bloom-canvas-element" id="table-element">
                        <div class="bloom-table">
                            <div class="bloom-cell" id="picture-cell">
                                <div class="bloom-canvas">
                                    <div class="bloom-canvas-element bloom-backgroundImage" id="picture-element"></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>`;
        const pictureCell = document.getElementById("picture-cell")!;
        const pictureElement = document.getElementById("picture-element")!;
        const tableElement = document.getElementById("table-element")!;
        let active: HTMLElement | undefined = pictureElement;
        const interactions = new CanvasElementPointerInteractions(
            {
                getActiveElement: () => active,
                setActiveElement: (element: HTMLElement | undefined) => {
                    active = element;
                },
                getCanvasElementWeAreTextEditing: () => undefined,
            } as unknown as ICanvasElementPointerInteractionsHost,
            {} as CanvasSnapProvider,
            {} as CanvasGuideProvider,
        );
        interactions.setMouseDragHandlers(
            document.getElementById("page-canvas")!,
        );
        // jsdom lays nothing out; the press is over the picture cell's edge.
        document.elementsFromPoint = () => [pictureElement, pictureCell];

        tableEdge.current = "column";
        pictureCell.dispatchEvent(
            new MouseEvent("mousedown", { bubbles: true, button: 0 }),
        );

        expect(active).toBe(tableElement);
    });

    test("a frozen table still shows the resize cursor and still resizes on a press (BL-17193)", () => {
        const { cell } = setUpCanvas();
        tableGate.mayBeRestructured = false;
        // jsdom lays nothing out; the press is over the cell's edge.
        document.elementsFromPoint = () => [cell];

        tableEdge.current = "row";
        moveMouseOver(cell);
        expect(cell.style.cursor).toBe("ns-resize");

        const press = new MouseEvent("mousedown", {
            bubbles: true,
            cancelable: true,
            button: 0,
        });
        cell.dispatchEvent(press);
        // The press was handed to the table's resize, which claims it.
        expect(press.defaultPrevented).toBe(true);
    });

    test("moving along a boundary from one element to another moves the cursor with it", () => {
        const { cell } = setUpCanvas();
        const otherCell = document.createElement("td");
        cell.parentElement!.appendChild(otherCell);

        tableEdge.current = "column";
        moveMouseOver(cell);
        moveMouseOver(otherCell);

        expect(cell.style.cursor).toBe("");
        expect(otherCell.style.cursor).toBe("ew-resize");
    });
});
