import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import gamesCss from "../../../../content/templates/template books/Games/Games2027.less?inline";
import editModeCss from "../../css/editMode.less?inline";
import { theOneUndoStack } from "../../undo/UndoStack";
import { GameButtonsObject } from "./GameButtonsObject";

// The row of game buttons that the author moves. In a real browser, because where it stands is a matter of layout. bloom-player's
// gameButtonsPlace.test.ts tests the rule for the place.

const kTemplateButtons = `
    <button class="check-button page-content game-button" style="right: 10px; bottom: 10px"><img /></button>
    <button class="try-again-button page-content game-button" style="right: 130px; bottom: 10px"><img /></button>
    <button class="show-correct-button page-content game-button" style="right: 70px; bottom: 10px"><img /></button>`;

let around: HTMLElement;
let page: HTMLElement;
let style: HTMLStyleElement;
let buttons: GameButtonsObject;
const deselectOthers = vi.fn();

beforeEach(() => {
    theOneUndoStack.clear();
    deselectOthers.mockClear();
    style = document.createElement("style");
    style.textContent = gamesCss + editModeCss;
    document.head.append(style);
    around = document.createElement("div");
    around.innerHTML = `<div class="bloom-page game-theme-blue-on-white" data-activity="drag-image-to-target">
        <div class="marginBox" style="position: relative; width: 600px; height: 400px">${kTemplateButtons}</div>
    </div>`;
    page = around.firstElementChild as HTMLElement;
    document.body.append(around);
    buttons = new GameButtonsObject(deselectOthers);
    show("start");
    buttons.start(page);
});
afterEach(() => {
    buttons.stop();
    around.remove();
    style.remove();
});

const show = (tab: "start" | "correct" | "wrong" | "play") => {
    around.className = `drag-activity-${tab}`;
};
// The page changes, and the object hears of it before the browser draws.
const settle = () => new Promise((resolve) => setTimeout(resolve));
const setSettings = (settings: object) =>
    page.setAttribute("data-game-settings", JSON.stringify(settings));
const object = () => page.querySelector<HTMLElement>(".game-buttons-object");
const names = () =>
    Array.from(object()?.querySelectorAll("button.game-button") ?? []).map(
        (button) =>
            /(check|try-again|show-correct|play-again|next)-button/.exec(
                button.className,
            )![1],
    );
const boxOnPage = (elt: Element) => {
    const outer = page.querySelector(".marginBox")!.getBoundingClientRect();
    const box = elt.getBoundingClientRect();
    return {
        left: Math.round(box.left - outer.left),
        right: Math.round(outer.right - box.right),
        top: Math.round(box.top - outer.top),
        bottom: Math.round(outer.bottom - box.bottom),
    };
};
const send = (type: string, x: number, y: number, more = {}) =>
    (object() ?? document.body).dispatchEvent(
        new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: x,
            clientY: y,
            ...more,
        }),
    );
const dragBy = (dx: number, dy: number) => {
    const { left, top } = object()!.getBoundingClientRect();
    send("pointerdown", left + 5, top + 5);
    send("pointermove", left + 5 + dx / 2, top + 5 + dy / 2);
    send("pointermove", left + 5 + dx, top + 5 + dy);
    send("pointerup", left + 5 + dx, top + 5 + dy);
};
const press = (key: string, more = {}) =>
    document.body.dispatchEvent(
        new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
            ...more,
        }),
    );

describe("what a tab shows", () => {
    test("is what a reader gets there, and showing it changes nothing that is saved", async () => {
        const before = page.cloneNode(true) as HTMLElement;
        expect(names()).toEqual(["check"]);
        show("wrong");
        await settle();
        expect(names()).toEqual(["try-again", "show-correct"]);
        expect(boxOnPage(object()!)).toMatchObject({ right: 70, bottom: 10 });
        show("correct");
        await settle();
        expect(object()).toBeNull();
        show("play");
        await settle();
        expect(object()).toBeNull();
        before.querySelectorAll(".bloom-ui").forEach((e) => e.remove());
        expect(page.outerHTML).toBe(before.outerHTML);
    });

    test("follows the settings", async () => {
        setSettings({ allowTriesPerTask: 1 });
        show("wrong");
        await settle();
        expect(names()).toEqual(["play-again", "next"]);
        setSettings({ offerShowAnswer: false });
        await settle();
        expect(names()).toEqual(["try-again"]);
        expect(boxOnPage(object()!)).toMatchObject({ right: 130, bottom: 10 });
        show("correct");
        await settle();
        expect(names()).toEqual(["play-again", "next"]);
    });

    test("without Check, Start has no row, and Correct and Wrong have one that moves", async () => {
        page.setAttribute("data-game-script", "x.js");
        setSettings({ showCheckButton: false });
        await settle();
        expect(object()).toBeNull();

        show("correct");
        await settle();
        expect(names()).toEqual(["play-again", "next"]);
        dragBy(-540, 0);
        expect(page.getAttribute("data-game-buttons-correct")).toMatch(
            /^left /,
        );
        expect(page.hasAttribute("data-game-buttons")).toBe(false);

        show("wrong");
        await settle();
        expect(names()).toEqual(["try-again", "show-correct"]);
        expect(boxOnPage(object()!)).toMatchObject({ right: 70, bottom: 10 });
        dragBy(0, -300);
        expect(page.getAttribute("data-game-buttons-wrong")).toMatch(/ top /);

        show("start");
        await settle();
        expect(object()).toBeNull();
    });

    const caption = () =>
        object()!.querySelector<HTMLElement>(".game-buttons-caption")!;
    test("a caption names the buttons that the page can show, while the author points at them or has selected them", async () => {
        expect(caption().textContent).toBe(
            "Game buttons: Check, Try Again, Show Answer",
        );
        expect(getComputedStyle(caption()).visibility).toBe("hidden");
        send("pointerdown", 0, 0);
        send("pointerup", 0, 0);
        expect(getComputedStyle(caption()).visibility).toBe("visible");
        setSettings({ showCheckButton: false, allowTriesPerTask: 1 });
        show("correct");
        await settle();
        expect(caption().textContent).toBe("Game buttons: Play again, Next");
    });

    test.each([
        "left 0% top 0%",
        "right 0% top 0%",
        "left 0% bottom 0%",
        "right 0% bottom 0%",
        "center 50% top 45%",
    ])(
        "the caption is wholly on the page beside a row at %s",
        async (place) => {
            page.setAttribute("data-game-buttons", place);
            await settle();
            send("pointerdown", 0, 0);
            send("pointerup", 0, 0);
            // With its menu button, which React adds a moment later.
            await vi.waitFor(() =>
                expect(caption().querySelector("button")).not.toBeNull(),
            );
            await vi.waitFor(() => {
                const { left, right, top, bottom } = boxOnPage(caption());
                expect(
                    Math.min(left, right, top, bottom),
                ).toBeGreaterThanOrEqual(0);
            });
            const [a, b] = [boxOnPage(caption()), boxOnPage(object()!)];
            // It covers none of the row.
            expect(a.bottom >= 400 - b.top || a.top >= 400 - b.bottom).toBe(
                true,
            );
        },
    );
});

describe("moving", () => {
    test("on Start moves the row on every tab, and Undo puts everything back", async () => {
        const before = page.cloneNode(true) as HTMLElement;
        before.querySelectorAll(".bloom-ui").forEach((e) => e.remove());
        dragBy(-520, -330);
        expect(deselectOthers).toHaveBeenCalled();
        const at = boxOnPage(object()!);
        expect(at).toMatchObject({ left: 20, top: 20 });
        expect(page.getAttribute("data-game-buttons")).toMatch(
            /^left 3\.33% top 5%$/,
        );
        expect(boxOnPage(page.querySelector(".check-button")!)).toEqual(at);
        show("wrong");
        await settle();
        expect(boxOnPage(object()!)).toMatchObject({ left: 20, top: 20 });
        expect(
            boxOnPage(page.querySelector(".marginBox > .show-correct-button")!)
                .left,
        ).toBe(80);

        theOneUndoStack.undo();
        buttons.stop();
        expect(page.outerHTML).toBe(before.outerHTML);
        theOneUndoStack.redo();
        expect(page.getAttribute("data-game-buttons")).toMatch(/^left/);
    });

    test("on Wrong moves it only there, until the menu's command puts it back", async () => {
        const saved = page.querySelector(
            ".marginBox > .try-again-button",
        )!.outerHTML;
        show("wrong");
        await settle();
        dragBy(-200, -200);
        expect(page.getAttribute("data-game-buttons-wrong")).toMatch(
            /^center /,
        );
        expect(page.hasAttribute("data-game-buttons")).toBe(false);
        show("start");
        await settle();
        expect(boxOnPage(object()!)).toMatchObject({ right: 10, bottom: 10 });
        show("wrong");
        await settle();

        const button = await vi.waitFor(() => {
            send("pointerdown", 0, 0);
            send("pointerup", 0, 0);
            const found = document.querySelector<HTMLElement>(
                "[data-testid='game-buttons-menu-button']",
            );
            expect(found).toBeTruthy();
            return found!;
        });
        button.click();
        const command = await vi.waitFor(() => {
            const found =
                document.querySelector<HTMLElement>("[role='menuitem']");
            expect(found).toBeTruthy();
            return found!;
        });
        command.click();
        expect(page.hasAttribute("data-game-buttons-wrong")).toBe(false);
        expect(
            page.querySelector(".marginBox > .try-again-button")!.outerHTML,
        ).toBe(saved);
    });

    test("the menu is there only when another tab shows the place that all share", async () => {
        const menuButton = () =>
            document.querySelector("[data-testid='game-buttons-menu-button']");
        const select = () => {
            send("pointerdown", 0, 0);
            send("pointerup", 0, 0);
        };
        page.setAttribute("data-game-script", "x.js");
        page.setAttribute("data-game-buttons-correct", "left 5% top 5%");
        setSettings({ showCheckButton: false });
        show("correct");
        await settle();
        select();
        // Wrong shows Try Again there.
        await vi.waitFor(() => expect(menuButton()).not.toBeNull());
        page.setAttribute("data-game-buttons-wrong", "left 5% top 50%");
        await settle();
        await vi.waitFor(() => {
            expect(object()!.classList).toContain("game-buttons-selected");
            expect(menuButton()).toBeNull();
        });
    });

    test("keeps the room for longer words on the page", async () => {
        setSettings({ allowTriesPerTask: 1 });
        show("correct");
        await settle();
        const width = object()!.offsetWidth;
        // Far past the left edge, and then to the middle.
        dragBy(-900, 0);
        expect(boxOnPage(object()!).left).toBe(0);
        // The room shows only while the row is dragged. At rest it would be an empty box.
        const room = () => object()!.querySelector(".game-buttons-room");
        send("pointerdown", 0, 0);
        expect(room()).toBeNull();
        send("pointermove", 4, 0);
        expect(room()!.getBoundingClientRect().width).toBeGreaterThan(
            width * 1.4,
        );
        send("pointerup", 4, 0);
        expect(object()!.classList).toContain("game-buttons-selected");
        expect(room()).toBeNull();
        dragBy((600 - width) / 2, 0);
        expect(page.getAttribute("data-game-buttons-correct")).toMatch(
            /^center 50% /,
        );
    });

    test("the arrow keys move it, Delete does nothing, and a click elsewhere lets go of it", () => {
        const { left, top } = object()!.getBoundingClientRect();
        send("pointerdown", left + 5, top + 5);
        send("pointerup", left + 5, top + 5);
        expect(page.hasAttribute("data-game-buttons")).toBe(false);
        press("ArrowLeft");
        press("ArrowUp", { ctrlKey: true });
        expect(boxOnPage(object()!)).toMatchObject({ right: 20, bottom: 11 });
        const deleted = press("Delete");
        expect(deleted).toBe(false); // nobody else gets it
        expect(names()).toEqual(["check"]);
        document.body.dispatchEvent(
            new PointerEvent("pointerdown", { bubbles: true }),
        );
        press("ArrowLeft");
        expect(boxOnPage(object()!)).toMatchObject({ right: 20 });
    });
});

test("a page of another kind has no such row", () => {
    page.querySelectorAll(".game-button").forEach((b) => b.remove());
    buttons.start(page);
    expect(object()).toBeNull();
});
