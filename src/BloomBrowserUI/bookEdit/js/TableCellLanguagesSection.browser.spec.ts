import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { TableCellLanguagesSection } from "./TableCellLanguagesSection";
import { cellLanguagesOfCollection } from "./tableCellLanguages";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import {
    centerOf,
    IPoint,
    moveMouseAlong,
    nextFrame,
    sendMouse,
} from "../../utils/browserTestMouse";

// The Languages item opens its submenu on hover, and the person then moves the mouse across to the
// submenu's check boxes. These move the real mouse (through CDP) in headless Edge, the engine of
// WebView2, because what matters is which element the browser finds under the mouse on the way.
//
// When the table menu is taller than the window it has a scrollbar on its right, between the
// Languages item and a submenu that opens to the right, so on its way to the submenu the mouse is
// over the menu itself for a moment. Headless Edge hides scrollbars, so these stand the menu's own
// right padding in for the scrollbar: a strip, beside the item, where the browser finds the menu
// itself under the mouse.

const kScrollbarWidthPx = 17;
// How far the mouse moves in one step of a slow movement: well under the strip's width, so a
// movement across the strip lands in it.
const kStepPx = 6;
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
// near, and `offsetPx` how far from it, which decide the side the submenu opens on.
function showMenu(side: "left" | "right", offsetPx = 10): void {
    menu = document.createElement("div");
    menu.setAttribute("data-btable-menu", "cell");
    Object.assign(menu.style, {
        position: "fixed",
        top: "20px",
        [side]: `${offsetPx}px`,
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
    getTestRoot().appendChild(menu);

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
    item.textContent = text;
    item.style.padding = "6px 14px";
    return item;
}

function submenu(): HTMLElement | null {
    return menu.querySelector<HTMLElement>(
        "[data-table-cell-languages-submenu]",
    );
}

function languagesItem(): HTMLElement {
    return menu.querySelector<HTMLElement>(
        "[data-table-cell-languages] > [role=menuitem]",
    )!;
}

function firstCheckBox(): HTMLElement {
    return submenu()!.querySelector<HTMLElement>("input[type=checkbox]")!;
}

// Moves the mouse straight to `point` in one movement, and lets React draw.
async function moveMouseTo(point: IPoint): Promise<void> {
    await sendMouse("mouseMoved", point, false);
    await nextFrame();
}

// Moves the mouse in a straight line, a few pixels at a time as a hand would.
async function moveMouseSlowly(from: IPoint, to: IPoint): Promise<void> {
    const distance = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    await moveMouseAlong(from, to, Math.ceil(distance / kStepPx), false);
}

async function hoverLanguagesItem(): Promise<IPoint> {
    const point = centerOf(languagesItem());
    await moveMouseTo(point);
    expect(
        submenu(),
        "hovering the Languages item should open its submenu",
    ).not.toBeNull();
    return point;
}

// The middle of the strip that stands in for the scrollbar, level with the Languages item at
// `itemPoint`, after checking that the browser finds the menu itself there.
function stripBesideItem(itemPoint: IPoint): IPoint {
    const strip = {
        x: menu.getBoundingClientRect().right - kScrollbarWidthPx / 2,
        y: itemPoint.y,
    };
    expect(
        document.elementFromPoint(strip.x, strip.y),
        "the strip beside the item should be the menu itself, uncovered",
    ).toBe(menu);
    return strip;
}

beforeEach(async () => {
    // Leave the mouse away from where the menu will be.
    await moveMouseTo({ x: window.innerWidth / 2, y: window.innerHeight - 5 });
});

afterEach(() => {
    root.unmount();
    removeTestRoot();
});

describe("TableCellLanguagesSection submenu", () => {
    it("stays open while the mouse moves from the item to a check box", async () => {
        showMenu("left");
        const start = await hoverLanguagesItem();
        const target = centerOf(firstCheckBox());
        expect(
            target.x,
            "the submenu should open on the right",
        ).toBeGreaterThan(start.x);
        // The way to the submenu crosses the strip.
        stripBesideItem(start);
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
        const strip = stripBesideItem(start);
        await moveMouseSlowly(start, strip);
        expect(submenu()).not.toBeNull();

        // And from there the person can still reach the submenu.
        await moveMouseSlowly(strip, centerOf(firstCheckBox()));
        expect(submenu()).not.toBeNull();
    });

    it("opens on the right clear of the menu's scrollbar", async () => {
        // WebView2 gives the scrollbar a press on anything drawn over it, so a check box over the
        // scrollbar could not be ticked there. (Headless Edge has no scrollbar to take the press,
        // so this checks where the submenu is.)
        showMenu("left");
        await hoverLanguagesItem();
        expect(
            submenu()!.getBoundingClientRect().left,
            "the submenu should start at or beyond the menu's right edge",
        ).toBeGreaterThanOrEqual(menu.getBoundingClientRect().right);
    });

    it("stays inside the window when there is not room for it on either side", async () => {
        showMenu("left", 100);
        await hoverLanguagesItem();
        const opened = submenu()!;
        const width = opened.offsetWidth;
        expect(
            menu.getBoundingClientRect().right + width,
            "the setup should leave no room on the right",
        ).toBeGreaterThan(window.innerWidth);
        expect(
            languagesItem().getBoundingClientRect().left - width,
            "the setup should leave no room on the left",
        ).toBeLessThan(0);
        expect(opened.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
    });

    it("stays inside the window when the item is near the bottom of the window", async () => {
        showMenu("left");
        // Put the menu against the bottom of the window.
        menu.style.top = `${window.innerHeight - menu.offsetHeight}px`;
        await hoverLanguagesItem();
        const opened = submenu()!;
        expect(
            languagesItem().getBoundingClientRect().top + opened.offsetHeight,
            "the setup should leave no room below the item",
        ).toBeGreaterThan(window.innerHeight);
        expect(opened.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            window.innerHeight,
        );
    });

    it("closes when the mouse moves on to another item of the menu", async () => {
        showMenu("left");
        const start = await hoverLanguagesItem();
        await moveMouseSlowly(start, centerOf(menu.lastElementChild!));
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
        await moveMouseTo(below);
        expect(submenu()).toBeNull();
    });
});
