import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { getThingsInDrawer, putDrawersAsSaved } from "bloom-player";
import { removeEditorChromeFromClone } from "../editorChromeCleanup";
import { GameButtonsObject } from "../gameButtons/GameButtonsObject";
import { theOneUndoStack } from "../../undo/UndoStack";
import {
    CanvasElementDrawers,
    canGoInDrawer,
    giveDrawerNewId,
} from "./CanvasElementDrawers";

// Putting things in a drawer, taking them out, and what is saved. In a real browser, because where something is dropped is a
// matter of layout. bloom-player's gameDrawer.test.ts tests where the things in a drawer stand.

let page: HTMLElement;
let canvas: HTMLElement;
let drawer: HTMLElement;
let drawers: CanvasElementDrawers;
let active: HTMLElement | undefined;

const kBubble =
    "{`version`:`1.0`,`style`:`none`,`tails`:[],`level`:2,`backgroundColors`:[`#ffeeaa`],`shadowOffset`:0}";

type Box = [left: number, top: number, width: number, height: number];

function add(className: string, [left, top, width, height]: Box) {
    const elt = document.createElement("div");
    elt.className = `bloom-canvas-element ${className}`;
    elt.setAttribute("data-bubble", kBubble);
    elt.setAttribute(
        "style",
        `position: absolute; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px;`,
    );
    canvas.appendChild(elt);
    return elt;
}

beforeEach(() => {
    theOneUndoStack.clear();
    active = undefined;
    page = document.createElement("div");
    page.className = "bloom-page";
    page.id = "drawer-test-page";
    canvas = document.createElement("div");
    canvas.className = "bloom-canvas";
    canvas.setAttribute(
        "style",
        "position: relative; width: 600px; height: 400px; overflow: hidden;",
    );
    page.appendChild(canvas);
    document.body.appendChild(page);
    // What shows is from x = 40 to x = 340.
    drawer = add("game-drawer", [0, 300, 380, 80]);
    giveDrawerNewId(drawer);
    drawer.setAttribute("data-drawer-controls", "buttons");
    // The row leaves it there. bloom-player's gameDrawer.test.ts has the default: for things on a color, as here, it is stacks.
    drawer.setAttribute("data-drawer-ends", "leave");
    drawers = new CanvasElementDrawers({
        getAllBloomCanvasesOnPage: () => [canvas],
        getActiveElement: () => active,
        setActiveElement: (element) => (active = element),
        followActiveElement: vi.fn(),
    });
    drawers.start();
});

afterEach(() => {
    drawers.stop();
    page.remove();
    delete (window.top as { bloomDrawerScroll?: unknown }).bloomDrawerScroll;
});

const pointOn = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();
    return { clientX: box.left + x, clientY: box.top + y };
};

// Things of 80 x 50, each dropped at the far end of the drawer.
function fillDrawer(count: number): HTMLElement[] {
    return Array.from({ length: count }, (_, i) => {
        const thing = add(`thing-${i}`, [200, 100, 80, 50]);
        drawers.putInDrawerAt(thing, pointOn(335, 340));
        return thing;
    });
}

function drag(thing: HTMLElement, middleX: number, middleY: number) {
    drawers.startDragging(thing);
    thing.style.left = `${middleX - 40}px`;
    thing.style.top = `${middleY - 25}px`;
    drawers.endChange();
}

const middleOf = (thing: HTMLElement) => ({
    x: thing.offsetLeft + 40,
    y: thing.offsetTop + 25,
});

test("what is dropped on the drawer goes in it, and the drawer scrolls to show it", () => {
    const things = fillDrawer(5);
    expect(getThingsInDrawer(drawer)).toEqual(things);
    const { x, y } = middleOf(things[4]);
    expect(x).toBeGreaterThan(40);
    expect(x).toBeLessThan(340);
    expect(y).toBe(340);
    expect(things[0].offsetLeft).toBeLessThan(0);

    const elsewhere = add("", [200, 100, 80, 50]);
    drawers.putInDrawerAt(elsewhere, pointOn(240, 125));
    expect(elsewhere.hasAttribute("data-in-drawer")).toBe(false);
});

test("a save removes the button row, drawer controls and repeated copies only from the clone", () => {
    const things = fillDrawer(5);
    const stars = add("stars", [10, 10, 120, 40]);
    stars.dataset.repeat = "points";
    // The player supplies this preview in the editor. Only the source picture belongs in the book.
    stars.innerHTML = `<div class="bloom-imageContainer"><img src="star.svg"></div>
        <div class="repeated-pictures bloom-ui"><div><div></div><div></div></div></div>`;
    canvas.insertAdjacentHTML(
        "beforeend",
        '<button class="check-button page-content game-button" style="position:absolute"></button>',
    );
    const buttons = new GameButtonsObject(vi.fn());
    try {
        buttons.start(page);
        const preview = [
            ".game-buttons-object",
            ".game-drawer-arrow",
            ".repeated-pictures",
        ];
        for (const selector of preview)
            expect(page.querySelector(selector), selector).toBeTruthy();
        expect(things[0].offsetLeft).toBeLessThan(0);
        const copy = page.cloneNode(true) as HTMLElement;
        putDrawersAsSaved(copy);
        removeEditorChromeFromClone(copy);
        for (const selector of preview) {
            expect(copy.querySelector(selector), selector).toBeNull();
            expect(page.querySelector(selector), selector).toBeTruthy();
        }
        expect(
            copy.querySelectorAll('[data-repeat="points"] img[src="star.svg"]'),
        ).toHaveLength(1);
        expect(copy.querySelectorAll(".check-button")).toHaveLength(1);
        expect(copy.querySelectorAll("[data-in-drawer]")).toHaveLength(5);
    } finally {
        buttons.stop();
    }
});

test("scrolling changes nothing in what is saved", () => {
    const things = fillDrawer(5);
    const save = () => {
        const copy = page.cloneNode(true) as HTMLElement;
        putDrawersAsSaved(copy);
        return copy.outerHTML;
    };
    const saved = save();
    const before = things[2].offsetLeft;
    drawers.reveal(things[0]);
    expect(things[2].offsetLeft).not.toBe(before);
    expect(save()).toBe(saved);
    expect(saved).not.toContain("game-drawer-arrow");
});

test("dragging changes the order, takes a thing out, and Undo and Redo go through each step", () => {
    const [a, b, c] = fillDrawer(3);
    theOneUndoStack.clear();

    drag(a, middleOf(c).x + 10, 340);
    expect(getThingsInDrawer(drawer)).toEqual([b, c, a]);

    drag(b, 300, 100);
    expect(getThingsInDrawer(drawer)).toEqual([c, a]);
    expect(middleOf(b)).toEqual({ x: 300, y: 100 });

    void theOneUndoStack.undo();
    expect(getThingsInDrawer(drawer)).toEqual([b, c, a]);
    expect(middleOf(b).y).toBe(340);
    void theOneUndoStack.undo();
    expect(getThingsInDrawer(drawer)).toEqual([a, b, c]);
    void theOneUndoStack.redo();
    void theOneUndoStack.redo();
    expect(getThingsInDrawer(drawer)).toEqual([c, a]);
    expect(middleOf(b)).toEqual({ x: 300, y: 100 });
});

test("things move with their drawer, and Undo takes both back", async () => {
    const [a] = fillDrawer(1);
    theOneUndoStack.clear();
    const before = middleOf(a);
    drawers.startDragging(drawer);
    drawer.style.top = "50px";
    drawers.endChange();
    expect(middleOf(a)).toEqual({ x: before.x, y: 90 });
    void theOneUndoStack.undo();
    expect(middleOf(a)).toEqual(before);
});

test("a deleted drawer leaves all its things on the page, and Undo brings it back with them in it", () => {
    // More than the page has room for under each other in full.
    const things = fillDrawer(16);
    theOneUndoStack.clear();
    const finish = drawers.prepareForDelete(drawer);
    drawer.remove();
    finish();
    things.forEach((thing) => {
        expect(thing.hasAttribute("data-in-drawer")).toBe(false);
        expect(thing.style.clipPath).toBe("");
        expect(thing.offsetLeft).toBeGreaterThanOrEqual(0);
        expect(thing.offsetLeft + 80).toBeLessThanOrEqual(600);
        expect(thing.offsetTop).toBeGreaterThanOrEqual(0);
        expect(thing.offsetTop + 50).toBeLessThanOrEqual(400);
    });
    const places = things.map((t) => `${t.offsetLeft},${t.offsetTop}`);
    expect(new Set(places).size).toBe(16);

    void theOneUndoStack.undo();
    expect(canvas.contains(drawer)).toBe(true);
    expect(getThingsInDrawer(drawer)).toEqual(things);
    // Or it would cover them.
    expect(
        drawer.compareDocumentPosition(things[0]) &
            Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
});

test("a copy of a thing goes in after it, and a copy of a drawer is an empty one", () => {
    const [a, b] = fillDrawer(2);
    const copy = add("", [0, 0, 80, 50]);
    drawers.handleDuplicated(a, copy);
    expect(getThingsInDrawer(drawer)).toEqual([a, copy, b]);

    const other = add("", [0, 100, 380, 80]);
    drawers.handleDuplicated(drawer, other);
    expect(other.getAttribute("data-drawer-id")).not.toBe(
        drawer.getAttribute("data-drawer-id"),
    );
    expect(getThingsInDrawer(other)).toEqual([]);
});

test("a selected thing that is scrolled out of sight is no longer selected", () => {
    const things = fillDrawer(6);
    active = things[5];
    drawers.reveal(things[0]);
    expect(active).toBeUndefined();
});

test("a thing whose drawer is not on the page is an ordinary one", () => {
    const thing = add("", [100, 100, 80, 50]);
    thing.setAttribute("data-in-drawer", "gone");
    thing.style.clipPath = "polygon(0px 0px, 1px 0px, 1px 1px)";
    drawers.refresh();
    expect(thing.hasAttribute("data-in-drawer")).toBe(false);
    expect(thing.style.clipPath).toBe("");
});

test("a target of something dropped in the drawer is moved clear of the drawer and of other targets", () => {
    const addTarget = (id: string, [left, top]: number[]) => {
        const target = document.createElement("div");
        target.setAttribute("data-target-of", id);
        target.setAttribute(
            "style",
            `position: absolute; left: ${left}px; top: ${top}px; width: 80px; height: 50px;`,
        );
        canvas.appendChild(target);
        return target;
    };
    const targets = ["a", "b"].map((id) => {
        const thing = add("", [200, 100, 80, 50]);
        thing.setAttribute("data-draggable-id", id);
        const target = addTarget(id, [150, 270]);
        drawers.putInDrawerAt(thing, pointOn(200, 340));
        return target.getBoundingClientRect();
    });
    const tray = drawer.getBoundingClientRect();
    targets.forEach(({ bottom }) => expect(bottom).toBeLessThan(tray.top));
    const [one, two] = targets;
    expect(
        one.right < two.left ||
            two.right < one.left ||
            one.bottom < two.top ||
            two.bottom < one.top,
    ).toBe(true);
});

describe("canGoInDrawer", () => {
    test.each([
        ["", true],
        ["game-choice", true],
        ["bloom-backgroundImage", false],
        ["bloom-passive-element", false],
        ["game-drawer", false],
        ["drag-item-correct", false],
        ["drag-item-order-sentence", false],
    ])("an element with the class '%s': %s", (className, expected) => {
        expect(canGoInDrawer(add(className, [0, 0, 80, 50]))).toBe(expected);
    });

    test("not a text with a drawn bubble", () => {
        const thing = add("", [0, 0, 80, 50]);
        thing.setAttribute("data-bubble", kBubble.replace("none", "speech"));
        expect(canGoInDrawer(thing)).toBe(false);
    });
});

describe("the settings of a drawer", () => {
    test("show at once, can be undone, and always leave the author something to scroll with", () => {
        fillDrawer(6);
        theOneUndoStack.clear();
        const arrows = () => drawer.querySelectorAll(".game-drawer-arrow");
        expect(arrows()).toHaveLength(2);
        drawers.setOptions(drawer, { controls: "scrollbar" });
        expect(arrows()).toHaveLength(0);
        expect(drawer.querySelector(".game-drawer-bar")).not.toBeNull();
        // The reader gets nothing, and the author buttons that take no room.
        drawers.setOptions(drawer, { controls: "none" });
        expect(drawer.hasAttribute("data-drawer-controls")).toBe(false);
        expect(drawer.querySelectorAll(".game-drawer-arrow-over")).toHaveLength(
            2,
        );
        expect(drawer.getAttribute("data-drawer-ends")).toBe("leave");
        drawers.setOptions(drawer, { ends: "stack" });
        expect(drawer.hasAttribute("data-drawer-ends")).toBe(false);
        expect(
            drawer.querySelectorAll(".game-drawer-stack").length,
        ).toBeGreaterThan(0);
        for (let i = 0; i < 3; i++) void theOneUndoStack.undo();
        expect(drawer.getAttribute("data-drawer-controls")).toBe("buttons");
        expect(drawer.getAttribute("data-drawer-ends")).toBe("leave");
        expect(arrows()).toHaveLength(2);
    });

    test("two rows: what is dropped lower in a column goes after what is higher", () => {
        const things = fillDrawer(4);
        drawer.style.top = "200px";
        drawer.style.height = "180px";
        drawers.setOptions(drawer, { rows: 2 });
        drawers.reveal(things[0]);
        expect(things[1].offsetLeft).toBe(things[0].offsetLeft);
        expect(things[1].offsetTop).toBeGreaterThan(things[0].offsetTop);
        const [first, second] = [middleOf(things[0]), middleOf(things[1])];
        drag(things[3], first.x, (first.y + second.y) / 2);
        expect(getThingsInDrawer(drawer)).toEqual([
            things[0],
            things[3],
            things[1],
            things[2],
        ]);
    });
});

test("a picture that is taken out of a drawer goes on looking like a card, until the author says otherwise", () => {
    const [picture] = fillDrawer(1);
    picture.innerHTML = '<div class="bloom-imageContainer"></div>';
    drawers.refresh();
    expect(picture.classList.contains("game-card")).toBe(true);
    drag(picture, 300, 100);
    expect(picture.hasAttribute("data-in-drawer")).toBe(false);
    expect(picture.classList.contains("game-card")).toBe(true);
    drawers.showAsCard(picture, false);
    expect(picture.classList.contains("game-card")).toBe(false);
    // What the author said of the picture holds in the drawer too.
    drag(picture, 200, 340);
    expect(picture.hasAttribute("data-in-drawer")).toBe(true);
    expect(picture.classList.contains("game-card")).toBe(false);
});
