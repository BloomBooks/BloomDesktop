import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cdp } from "vitest/browser";
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { TableCellLanguagesSection } from "./TableCellLanguagesSection";
import { cellLanguagesOfCollection } from "./tableCellLanguages";

// The Languages item opens its submenu on hover, and the person then moves the mouse across to the
// submenu's check boxes. These move the real mouse (through CDP) in headless Edge, the engine of
// WebView2, because what matters is which element the browser finds under the mouse on the way.
//
// When the table menu is taller than the window it has a scrollbar, and WebView2 paints that
// scrollbar over the left edge of a submenu that opens to the right, so on its way to the submenu
// the mouse is over the menu itself for a moment. Headless Edge hides scrollbars, so these stand
// the menu's own right padding in for the scrollbar: a strip, beside the item, where the browser
// finds the menu itself under the mouse.

interface IPoint {
    x: number;
    y: number;
}

const kScrollbarWidthPx = 17;
const kLanguages = cellLanguagesOfCollection({
    language1Name: "Tok Pisin",
    language1Tag: "tpi",
    language2Name: "English",
    language2Tag: "en",
    language3Name: "Spanish",
    language3Tag: "es",
});

let menu: HTMLElement;
let root: Root;

// Builds a menu like the one bloom-table opens (openMenu in its dist file): fixed, with the host's
// Languages section between ordinary items. `side` says which edge of the window the menu is
// against, which decides the side the submenu opens on.
function showMenu(side: "left" | "right"): void {
    menu = document.createElement("div");
    menu.setAttribute("data-btable-menu", "cell");
    Object.assign(menu.style, {
        position: "fixed",
        top: "20px",
        [side]: "10px",
        zIndex: "2147483647",
        width: "200px",
        paddingRight: `${kScrollbarWidthPx}px`,
        background: "#fff",
        fontSize: "13px",
        overflowY: "auto",
        overflowX: "hidden",
        boxSizing: "border-box",
    });
    menu.appendChild(makeItem("Before"));
    const container = document.createElement("div");
    container.setAttribute("data-btable-host-section", "cell");
    menu.appendChild(container);
    menu.appendChild(makeItem("After"));
    document.body.appendChild(menu);

    const group = document.createElement("div");
    group.setAttribute("data-default-languages", "CL1,N1");
    root = createRoot(container);
    flushSync(() =>
        root.render(
            React.createElement(TableCellLanguagesSection, {
                groups: [group],
                languages: kLanguages,
            }),
        ),
    );
}

function makeItem(text: string): HTMLElement {
    const item = document.createElement("div");
    item.setAttribute("role", "menuitem");
    item.setAttribute("data-test-item", text);
    item.textContent = text;
    item.style.padding = "6px 14px";
    return item;
}

function languagesItem(): HTMLElement {
    return menu.querySelector<HTMLElement>(
        "[data-table-cell-languages] > [role=menuitem]",
    )!;
}

function submenu(): HTMLElement | null {
    return menu.querySelector<HTMLElement>(
        "[data-table-cell-languages-submenu]",
    );
}

// Sends a real mouse movement, at a point in this test page's own coordinates. The browser takes
// mouse coordinates in the outer page, which shows the test page in a scaled iframe.
async function moveMouse(point: IPoint): Promise<void> {
    const frame = window.frameElement!.getBoundingClientRect();
    const scale = frame.width / window.innerWidth;
    await cdp().send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: frame.left + point.x * scale,
        y: frame.top + point.y * scale,
        button: "none",
        buttons: 0,
    });
    await nextFrame();
}

function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function middleOf(element: HTMLElement): IPoint {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

// Moves the mouse in a straight line, a few pixels at a time as a hand would, letting React draw
// after each step.
async function moveMouseSlowly(from: IPoint, to: IPoint): Promise<void> {
    const steps = Math.ceil(
        Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) / 3,
    );
    for (let step = 1; step <= steps; step++) {
        await moveMouse({
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
        });
    }
}

async function hoverLanguagesItem(): Promise<IPoint> {
    const point = middleOf(languagesItem());
    await moveMouse(point);
    expect(
        submenu(),
        "hovering the Languages item should open its submenu",
    ).not.toBeNull();
    return point;
}

function firstCheckBox(): HTMLElement {
    return submenu()!.querySelector<HTMLElement>("input[type=checkbox]")!;
}

beforeEach(async () => {
    // Leave the mouse away from where the menu will be.
    await moveMouse({ x: window.innerWidth / 2, y: window.innerHeight - 5 });
});

afterEach(() => {
    root.unmount();
    menu.remove();
});

describe("TableCellLanguagesSection submenu", () => {
    it("stays open while the mouse moves from the item to a check box", async () => {
        showMenu("left");
        const start = await hoverLanguagesItem();
        const target = middleOf(firstCheckBox());
        expect(
            target.x,
            "the submenu should open on the right",
        ).toBeGreaterThan(start.x);
        await moveMouseSlowly(start, target);
        expect(submenu()).not.toBeNull();
        expect(document.elementFromPoint(target.x, target.y)).toBe(
            firstCheckBox(),
        );
    });

    it("stays open while the mouse is over the menu itself, as over its scrollbar", async () => {
        // Against the right edge, the submenu opens on the left and leaves the strip beside the
        // item uncovered.
        showMenu("right");
        const start = await hoverLanguagesItem();
        const strip = {
            x: menu.getBoundingClientRect().right - kScrollbarWidthPx / 2,
            y: start.y,
        };
        expect(
            document.elementFromPoint(strip.x, strip.y),
            "the strip beside the item should be the menu itself",
        ).toBe(menu);
        await moveMouseSlowly(start, strip);
        expect(submenu()).not.toBeNull();

        // And from there the person can still reach the submenu.
        await moveMouseSlowly(strip, middleOf(firstCheckBox()));
        expect(submenu()).not.toBeNull();
    });

    it("closes when the mouse moves on to another item of the menu", async () => {
        showMenu("left");
        const start = await hoverLanguagesItem();
        const other = menu.querySelector<HTMLElement>(
            "[data-test-item=After]",
        )!;
        await moveMouseSlowly(start, middleOf(other));
        expect(submenu()).toBeNull();
    });

    it("closes when the mouse leaves the menu", async () => {
        showMenu("left");
        const start = await hoverLanguagesItem();
        const below = {
            x: start.x,
            y: menu.getBoundingClientRect().bottom + 30,
        };
        expect(document.elementFromPoint(below.x, below.y)).not.toBe(menu);
        // Straight down from the item crosses the After item, so jump out instead.
        await moveMouse(below);
        expect(submenu()).toBeNull();
    });
});
