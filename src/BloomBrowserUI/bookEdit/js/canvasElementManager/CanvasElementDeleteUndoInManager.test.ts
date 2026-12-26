import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

// CanvasElementDeleteUndo.test.ts tests the entry against a stand-in host. These tests run a
// delete and its undo through the real CanvasElementManager and the one undo stack, for what the
// manager itself does around the entry: the page's overflow mark, the ordering rule of a drag
// game, and a draggable's target.

// Comical wants paper.js and a real <canvas>, which jsdom doesn't give us. This is enough of it
// for a delete, an undo and the renumbering of levels: specs live in data-bubble with backquotes
// for double quotes, as in the real thing, and deleting from a family takes the element out of
// the DOM, which is what the real deleteBubbleFromFamily does at the end of its work.
vi.mock("comicaljs", () => {
    class Bubble {
        private spec: { level?: number };
        constructor(private element: HTMLElement) {
            this.spec = Bubble.getBubbleSpec(element);
        }
        static getBubbleSpec(element: HTMLElement): { level?: number } {
            return JSON.parse(
                element.getAttribute("data-bubble")!.replace(/`/g, '"'),
            );
        }
        getBubbleSpec() {
            return this.spec;
        }
        persistBubbleSpec() {
            this.element.setAttribute(
                "data-bubble",
                JSON.stringify(this.spec).replace(/"/g, "`"),
            );
        }
    }
    return {
        Bubble,
        Comical: {
            setSelectorForBubblesWhichTailMidpointMayOverlap: () => {},
            activateElement: () => {},
            findAncestors: () => [],
            findRelatives: () => [],
            update: () => {},
            deleteBubbleFromFamily: (
                element: HTMLElement,
                container: HTMLElement,
            ) => container.removeChild(element),
        },
    };
});

// These imports deliberately come after the vi.mock call above, so that the module graph they
// pull in gets the stubbed comicaljs.
import { CanvasElementManager } from "./CanvasElementManager";
import {
    getCanvasElementRotation,
    setCanvasElementRotation,
} from "./canvasElementRotation";
import { moveCanvasElementInZOrder } from "./CanvasElementZOrder";
import {
    canUndoImageOperation,
    clearImageOperationUndoState,
    pushUndoForCanvasElementRotation,
    undoImageOperation,
} from "../ImageUndoManager";
import { theOneUndoStack } from "../../undo/UndoStack";

let canvas: HTMLElement;

// One canvas element: its id, and the extra classes, the attributes and the content it gets. The
// elements are given levels 1, 2, 3... in the order listed, which is bottom of the stack first,
// unless one names its own level. One with an order is a member of the comic family at its level.
interface ITestElement {
    id: string;
    classes?: string;
    attributes?: string;
    content?: string;
    level?: number;
    order?: number;
}

function canvasElementHtml(element: ITestElement, level: number): string {
    const order = element.order ? `,\`order\`:${element.order}` : "";
    return `<div class="bloom-canvas-element ${element.classes ?? ""}" id="${element.id}" ${element.attributes ?? ""}
                 data-bubble="{\`version\`:\`1.0\`,\`style\`:\`none\`,\`tails\`:[],\`level\`:${element.level ?? level}${order}}">
                ${element.content ?? ""}
            </div>`;
}

function setUpCanvas(elements: ITestElement[], extraHtml = ""): void {
    document.body.innerHTML = `
        <div class="bloom-page">
            <div class="marginBox">
                <div class="bloom-canvas">
                    ${elements.map((element, index) => canvasElementHtml(element, index + 1)).join("")}
                    ${extraHtml}
                </div>
            </div>
        </div>`;
    canvas = document.querySelector(".bloom-canvas") as HTMLElement;
}

// Add a canvas element on top of the others, as creating one does.
function addOnTop(element: ITestElement): void {
    const levels = stackingOrder().map((id) => levelOf(id));
    canvas.insertAdjacentHTML(
        "beforeend",
        canvasElementHtml(element, Math.max(0, ...levels) + 1),
    );
}

function el(id: string): HTMLElement {
    const element = document.getElementById(id);
    if (!element) {
        throw new Error(`Test setup: no element ${id} on the page`);
    }
    return element;
}

function levelOf(id: string): number {
    return JSON.parse(el(id).getAttribute("data-bubble")!.replace(/`/g, '"'))
        .level;
}

// The ids of the canvas elements on the canvas, bottom of the stack first.
function stackingOrder(): string[] {
    return Array.from(canvas.children)
        .filter((child) => child.classList.contains("bloom-canvas-element"))
        .map((child) => child.id);
}

const textBox = (overflowClass: string) => `
    <div class="bloom-translationGroup">
        <div class="bloom-editable bloom-visibility-code-on ${overflowClass}">Text</div>
    </div>`;

describe("undoing a canvas element deletion through CanvasElementManager", () => {
    // A CanvasElementManager can be made only once in a test file (it sets up the one image
    // undo manager), so the tests share one.
    let manager: CanvasElementManager;
    beforeAll(() => {
        manager = new CanvasElementManager();
        // Rebuilding the editing UI needs the whole editor; it isn't what we're testing. The
        // stand-in does the one thing of it that these tests can see: with an element to set up,
        // it goes through page setup, which clears the picture undo steps
        // (initializeCanvasElementEditing).
        manager.refreshCanvasElementEditing = (_canvas, bubble) => {
            if (bubble) {
                clearImageOperationUndoState();
            }
        };
    });
    beforeEach(() => {
        theOneUndoStack.clear();
        // As it is on a page being edited, except while the Image Description tool is open.
        manager.isCanvasElementEditingOn = true;
    });

    test("one delete is one undo step, and undo and redo keep the page's overflow mark right (BL-17375)", () => {
        setUpCanvas([
            { id: "fits", content: textBox("") },
            { id: "tooMuch", content: textBox("overflow") },
        ]);
        const page = document.querySelector<HTMLElement>(".bloom-page")!;
        page.classList.add("pageOverflows");
        // sanity check: nothing to undo yet
        expect(theOneUndoStack.getEntryCount()).toBe(0);

        manager.deleteCanvasElement(el("tooMuch"));

        expect(theOneUndoStack.getEntryCount()).toBe(1);
        expect(stackingOrder()).toEqual(["fits"]);
        expect(page.classList.contains("pageOverflows")).toBe(false);

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["fits", "tooMuch"]);
        expect(page.classList.contains("pageOverflows")).toBe(true);

        void theOneUndoStack.redo();

        expect(stackingOrder()).toEqual(["fits"]);
        expect(page.classList.contains("pageOverflows")).toBe(false);

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["fits", "tooMuch"]);
        expect(page.classList.contains("pageOverflows")).toBe(true);
    });

    test("a rectangle that the user brought in front of a text box comes back in front of it", () => {
        setUpCanvas([
            { id: "background", classes: "bloom-backgroundImage" },
            { id: "text", content: textBox("") },
            {
                id: "rectangle",
                content: `<div class="bloom-rectangle"></div>`,
            },
        ]);

        manager.deleteCanvasElement(el("rectangle"));
        // sanity check
        expect(stackingOrder()).toEqual(["background", "text"]);

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["background", "text", "rectangle"]);
        expect(levelOf("text")).toBeLessThan(levelOf("rectangle"));
    });

    test("after two adjacent deletes are undone, the bubble levels follow the stacking order again", () => {
        setUpCanvas([{ id: "c" }, { id: "a" }, { id: "b" }, { id: "d" }]);

        manager.deleteCanvasElement(el("a"));
        manager.deleteCanvasElement(el("b"));
        // sanity check
        expect(stackingOrder()).toEqual(["c", "d"]);

        void theOneUndoStack.undo();
        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["c", "a", "b", "d"]);
        expect(stackingOrder().map(levelOf)).toEqual([1, 2, 3, 4]);
    });

    test("an element restored above a family that straddles another element is still drawn above that element", () => {
        // A child bubble is appended to the canvas when it is made, so its family straddles an
        // element that was made after the parent.
        setUpCanvas([
            { id: "head", level: 1, order: 1 },
            { id: "other", level: 2 },
            { id: "child", level: 1, order: 2 },
            { id: "top", level: 3 },
        ]);

        manager.deleteCanvasElement(el("top"));
        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["head", "other", "child", "top"]);
        expect(levelOf("other")).toBeLessThan(levelOf("top"));
        expect(levelOf("head")).toBeLessThan(levelOf("other"));
        expect(levelOf("child")).toBe(levelOf("head"));
    });

    test("a bubble restored after its family was brought to the front is drawn at the front with it", () => {
        setUpCanvas([
            { id: "head", level: 1, order: 1 },
            { id: "other", level: 2 },
            { id: "child", level: 1, order: 2 },
            { id: "front", level: 3 },
        ]);

        manager.deleteCanvasElement(el("head"));
        expect(moveCanvasElementInZOrder(el("child"), "front")).toBe(true);
        // sanity check: the child is drawn above everything
        expect(stackingOrder()).toEqual(["other", "front", "child"]);
        expect(levelOf("front")).toBeLessThan(levelOf("child"));

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["other", "front", "head", "child"]);
        expect(levelOf("front")).toBeLessThan(levelOf("child"));
        expect(levelOf("head")).toBe(levelOf("child"));
    });

    // A custom front cover with these pictures, bottom of the stack first; `thumbnail` is the one
    // that "Use for book thumbnail" has marked.
    function setUpCoverWithPictures(ids: string[], thumbnail: string): void {
        setUpCanvas(
            ids.map((id) => ({
                id,
                content: `<div class="bloom-imageContainer"><img src="${id}.png" /></div>`,
            })),
        );
        document
            .querySelector(".bloom-page")!
            .classList.add("bloom-customLayout", "outsideFrontCover");
        el(thumbnail)
            .querySelector("img")!
            .setAttribute("data-book", "coverImage");
    }

    // The ids of the pictures marked as the book's thumbnail.
    function thumbnails(): string[] {
        return Array.from(
            document.querySelectorAll('img[data-book="coverImage"]'),
        ).map((img) => img.closest(".bloom-canvas-element")!.id);
    }

    test("a deleted picture that was the book's thumbnail is the thumbnail again after undo", () => {
        setUpCoverWithPictures(["a", "b"], "b");

        manager.deleteCanvasElement(el("b"));
        // The delete hands the mark to a picture that is left.
        expect(thumbnails()).toEqual(["a"]);

        void theOneUndoStack.undo();

        expect(thumbnails()).toEqual(["b"]);

        void theOneUndoStack.redo();
        expect(thumbnails()).toEqual(["a"]);
        void theOneUndoStack.undo();
        expect(thumbnails()).toEqual(["b"]);
    });

    test("a thumbnail chosen after the delete stays the thumbnail when the delete is undone", () => {
        setUpCoverWithPictures(["a", "b", "c"], "b");

        manager.deleteCanvasElement(el("b"));
        // sanity check
        expect(thumbnails()).toEqual(["a"]);
        // "Use for book thumbnail" on c.
        el("a").querySelector("img")!.removeAttribute("data-book");
        el("c").querySelector("img")!.setAttribute("data-book", "coverImage");

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["a", "b", "c"]);
        expect(thumbnails()).toEqual(["c"]);
    });

    test("undoing a delete leaves the picture undo steps recorded before it", () => {
        setUpCanvas([{ id: "text", content: textBox("") }, { id: "other" }]);
        // A drag of the rotation handle on "text", recorded as the drag ends.
        setCanvasElementRotation(el("text"), 45);
        pushUndoForCanvasElementRotation(el("text"), 0);

        manager.setActiveElement(el("text"));
        // sanity check: the turn is what Undo would take back
        expect(canUndoImageOperation()).toBe(true);

        manager.deleteCanvasElement(el("text"));
        // sanity check: with its element gone, the turn is not on offer
        expect(canUndoImageOperation()).toBe(false);
        void theOneUndoStack.undo();
        // sanity check: it is back, still rotated
        expect(getCanvasElementRotation(el("text"))).toBe(45);

        // The restored element is selected at once, so the turn is on offer to an Undo that
        // comes straight after.
        expect(canUndoImageOperation()).toBe(true);
        expect(undoImageOperation()).toBe(true);
        expect(getCanvasElementRotation(el("text"))).toBe(0);
    });

    test("undoing a delete selects nothing while canvas element editing is off", () => {
        setUpCanvas([{ id: "text", content: textBox("") }, { id: "other" }]);
        manager.deleteCanvasElement(el("text"));
        // The Image Description tool turns canvas element editing off while it is open.
        manager.isCanvasElementEditingOn = false;

        void theOneUndoStack.undo();

        // sanity check: it is back
        expect(stackingOrder()).toEqual(["text", "other"]);
        expect(document.querySelectorAll("[data-bloom-active]").length).toBe(0);
    });

    test("in a drag game, a fixed piece restored after a draggable was added goes below the draggable", () => {
        setUpCanvas([{ id: "fixed", content: textBox("") }]);

        manager.deleteCanvasElement(el("fixed"));
        addOnTop({ id: "draggable", attributes: `data-draggable-id="d1"` });
        // sanity check
        expect(stackingOrder()).toEqual(["draggable"]);

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["fixed", "draggable"]);
        expect(levelOf("fixed")).toBeLessThan(levelOf("draggable"));
    });

    test("a draggable's target goes with it and comes back with it", () => {
        setUpCanvas(
            [
                { id: "fixed", content: textBox("") },
                { id: "draggable", attributes: `data-draggable-id="d1"` },
            ],
            `<div id="target" data-target-of="d1"></div>`,
        );

        manager.deleteCanvasElement(el("draggable"));

        expect(stackingOrder()).toEqual(["fixed"]);
        expect(document.getElementById("target")).toBeNull();

        void theOneUndoStack.undo();

        expect(stackingOrder()).toEqual(["fixed", "draggable"]);
        expect(el("target").parentElement).toBe(canvas);
        expect(el("target").getAttribute("data-target-of")).toBe("d1");
    });
});
