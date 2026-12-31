import { describe, expect, test, vi } from "vitest";

vi.mock("comicaljs", () => ({
    Bubble: class {
        public content: HTMLElement;
        public constructor(content: HTMLElement) {
            this.content = content;
        }
    },
    Comical: {
        update: vi.fn(),
        findRelatives: () => [],
        convertBubbleJsonToCanvas: vi.fn(),
    },
}));
vi.mock("../../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    postData: vi.fn(),
    postJson: vi.fn(),
}));

import { cloneCanvasElementHtmlStructure } from "./canvasElementCloneCleanup";
import {
    CanvasElementDuplication,
    ICanvasElementDuplicationHost,
} from "./CanvasElementDuplication";
import {
    getCanvasElementRotation,
    setCanvasElementRotation,
} from "./canvasElementRotation";

// Puts a canvas element with this attribute text and content on a page, and returns it with a function that
// duplicates it.
function setUp(attributes: string, content: string) {
    document.body.innerHTML = `<div class="bloom-canvas"><div class="bloom-canvas-element" ${attributes}>${content}</div></div>`;
    const bloomCanvas = document.body.firstElementChild!;
    const source = bloomCanvas.firstElementChild as HTMLElement;
    const state: {
        active: HTMLElement | undefined;
        rotationWhenMeasured?: number;
    } = { active: source };
    const spec = { style: "none", tails: [], level: 1, version: "1" };
    const host = {
        getPatriarchBubbleOfActiveElement: () => ({ content: source }),
        setActiveElement: (e: HTMLElement | undefined) => (state.active = e),
        getSelectedItemBubbleSpec: () => spec,
        updateSelectedItemBubbleSpec: vi.fn(),
        refreshCanvasElementEditing: vi.fn(),
        removeJQueryResizableWidget: vi.fn(),
        initializeCanvasElementEditing: vi.fn(),
        addCanvasElementFromOriginal: () => {
            const copy = document.createElement("div");
            copy.className = "bloom-canvas-element";
            bloomCanvas.appendChild(copy);
            return copy;
        },
        findBestLocationForNewCanvasElement: (parent: HTMLElement) => {
            state.rotationWhenMeasured = getCanvasElementRotation(parent);
            return { getScaledX: () => 20, getScaledY: () => 20 };
        },
        reorderRectangleCanvasElement: vi.fn(),
        addChildInternal: vi.fn(),
        adjustRelativePointToBloomCanvas: vi.fn(),
    } as unknown as ICanvasElementDuplicationHost;
    const duplicate = () =>
        new CanvasElementDuplication(host).duplicateCanvasElementBox(source)!;
    return { source, state, duplicate };
}

describe("CanvasElementDuplication keeps the angle of a rotated box (BL-16741)", () => {
    test("the copy of a rotated picture box is rotated by the same angle", () => {
        const { source, state, duplicate } = setUp(
            "",
            '<div class="bloom-imageContainer"><img src="a.png" style="transform: scale(-1, 1)" /></div>',
        );
        setCanvasElementRotation(source, 37);
        // Sanity check: the source really is rotated.
        expect(getCanvasElementRotation(source)).toBe(37);

        const copy = duplicate();

        expect(copy).toBeDefined();
        expect(copy).not.toBe(source);
        expect(state.active).toBe(copy);
        expect(getCanvasElementRotation(copy)).toBe(37);
        // The copy's place is measured from the source's upright box, not from the
        // larger rectangle a rotated element covers.
        expect(state.rotationWhenMeasured).toBe(0);
        expect(
            getCanvasElementRotation(source),
            "The source must get its angle back after the measuring",
        ).toBe(37);
        // The picture's own mirror comes with the copied contents.
        expect(copy.querySelector("img")!.style.transform).toBe("scale(-1, 1)");
    });
});

describe("CanvasElementDuplication keeps what the element is in a game or for navigation", () => {
    test.each([
        ["a card", { "data-show-as-card": "true" }],
        ["a picture that gets attention", { "data-get-attention": "wiggle" }],
        ["a Play again button", { "data-game-button": "playAgain" }],
        [
            "a level button",
            {
                "data-href": "#page-7",
                "data-game-level": "hard",
                "data-level-number": "2",
            },
        ],
    ])("%s", (_name, attributes) => {
        const { duplicate } = setUp(
            Object.entries(attributes)
                .map(([name, value]) => `${name}="${value}"`)
                .join(" "),
            "",
        );
        const copy = duplicate();
        expect(
            Object.fromEntries(
                Object.keys(attributes).map((name) => [
                    name,
                    copy.getAttribute(name),
                ]),
            ),
        ).toEqual(attributes);
    });

    test("a picture that is a card because of the drawer it was in", () => {
        const { source, duplicate } = setUp("", "");
        source.classList.add("game-card");
        expect(duplicate().classList.contains("game-card")).toBe(true);
    });

    test("an element without any of these", () => {
        const { duplicate } = setUp("", "");
        const copy = duplicate();
        expect(
            copy.getAttributeNames().filter((name) => name.startsWith("data-")),
        ).toEqual([]);
        expect(copy.classList.contains("game-card")).toBe(false);
    });
});

describe("CanvasElementDuplication clone cleanup", () => {
    test("removes data-book from duplicated images", () => {
        const sourceCanvasElement = document.createElement("div");
        sourceCanvasElement.innerHTML =
            '<div class="bloom-imageContainer"><img data-book="coverImage" id="source-image" src="cover.png" /></div>';

        const clonedHtml = cloneCanvasElementHtmlStructure(sourceCanvasElement);
        const wrapper = document.createElement("div");
        wrapper.innerHTML = clonedHtml;
        const clonedImage = wrapper.querySelector("img");
        const sourceImage = sourceCanvasElement.querySelector("img");

        expect(sourceImage?.getAttribute("data-book")).toBe("coverImage");
        expect(clonedImage).not.toBeNull();
        expect(clonedImage?.hasAttribute("data-book")).toBe(false);
        expect(clonedImage?.id).toBe("");
    });

    test("drops the wired-up marker from a duplicated table", () => {
        // attachSingleTable in tableEditing.ts writes data-table-attached on a table it has
        // wired up and skips any table that already carries it. A copy has never been wired
        // up, so the marker must not travel with it.
        const sourceCanvasElement = document.createElement("div");
        sourceCanvasElement.innerHTML =
            '<div class="bloom-table" data-table-attached="1" data-column-widths="fill,fill">' +
            '<div class="bloom-cell" data-content-type="text"></div></div>';
        expect(
            sourceCanvasElement
                .querySelector(".bloom-table")
                ?.hasAttribute("data-table-attached"),
        ).toBe(true);

        const clonedHtml = cloneCanvasElementHtmlStructure(sourceCanvasElement);
        const wrapper = document.createElement("div");
        wrapper.innerHTML = clonedHtml;
        const clonedTable = wrapper.querySelector(".bloom-table");

        expect(clonedTable).not.toBeNull();
        expect(clonedTable?.hasAttribute("data-table-attached")).toBe(false);
        expect(clonedTable?.getAttribute("data-column-widths")).toBe(
            "fill,fill",
        );
    });

    test("keeps data-book on non-image cloned nodes", () => {
        const sourceCanvasElement = document.createElement("div");
        sourceCanvasElement.innerHTML =
            '<div class="bloom-editable" data-book="bookTitle">Title</div>';

        const clonedHtml = cloneCanvasElementHtmlStructure(sourceCanvasElement);
        const wrapper = document.createElement("div");
        wrapper.innerHTML = clonedHtml;
        const clonedEditable = wrapper.querySelector(".bloom-editable");

        expect(clonedEditable?.getAttribute("data-book")).toBe("bookTitle");
    });
});
