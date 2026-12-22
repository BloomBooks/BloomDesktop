import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import { installPlayModeEditBlocker } from "./playModeEditBlocker";

// While a game page is in Play, keys and clipboard events that would edit the page must not reach
// any of the page's editing handlers; otherwise everything must pass through untouched.

let pageParent: HTMLElement;
let editable: HTMLElement;
let gameButton: HTMLElement;
let seenByPage: string[];

function press(target: HTMLElement, key: string, ctrlKey = false) {
    const e = new KeyboardEvent("keydown", {
        key,
        ctrlKey,
        bubbles: true,
        cancelable: true,
    });
    target.dispatchEvent(e);
    return e;
}

function setPlaying(playing: boolean) {
    pageParent.classList.toggle("drag-activity-play", playing);
}

describe("installPlayModeEditBlocker", () => {
    beforeAll(() => {
        installPlayModeEditBlocker(window);
        // Stands for all the page's own editing handlers, which listen on the document or below.
        document.addEventListener(
            "keydown",
            (e) => seenByPage.push((e.ctrlKey ? "Ctrl+" : "") + e.key),
            { capture: true },
        );
        document.addEventListener("paste", () => seenByPage.push("paste"), {
            capture: true,
        });
    });

    beforeEach(() => {
        seenByPage = [];
        document.body.innerHTML =
            '<div id="parent"><div class="bloom-page"><div class="bloom-editable" contenteditable="true"></div><button>Check</button></div></div>';
        pageParent = document.getElementById("parent")!;
        editable = document.querySelector(".bloom-editable")!;
        // jsdom doesn't compute isContentEditable from the attribute.
        Object.defineProperty(editable, "isContentEditable", { value: true });
        gameButton = document.querySelector("button")!;
    });

    it("in Play, stops keys that would edit the page", () => {
        setPlaying(true);
        expect(press(editable, "a").defaultPrevented).toBe(true); // typing
        expect(press(gameButton, "z", true).defaultPrevented).toBe(true); // undo
        expect(press(gameButton, "v", true).defaultPrevented).toBe(true); // paste
        expect(press(gameButton, "Delete").defaultPrevented).toBe(true);
        expect(press(gameButton, "ArrowLeft").defaultPrevented).toBe(true);
        expect(seenByPage, "none of them reached the page's handlers").toEqual(
            [],
        );
    });

    it("in Play, lets through keys that edit nothing", () => {
        setPlaying(true);
        expect(press(gameButton, "c", true).defaultPrevented).toBe(false); // copy
        expect(press(gameButton, "Enter").defaultPrevented).toBe(false); // press the button
        expect(press(gameButton, "+", true).defaultPrevented).toBe(false); // zoom
        expect(press(gameButton, "Control", true).defaultPrevented).toBe(false); // Ctrl alone
        expect(seenByPage).toEqual([
            "Ctrl+c",
            "Enter",
            "Ctrl++",
            "Ctrl+Control",
        ]);
    });

    it("in Play, stops pasting", () => {
        setPlaying(true);
        const e = new Event("paste", { bubbles: true, cancelable: true });
        editable.dispatchEvent(e);
        expect(e.defaultPrevented).toBe(true);
        expect(seenByPage).toEqual([]);
    });

    describe("in a box that the player types in", () => {
        const typeInto = (box: HTMLElement) => {
            const e = new InputEvent("beforeinput", {
                bubbles: true,
                cancelable: true,
            });
            box.dispatchEvent(e);
            return e;
        };
        function addBox(tag: "input" | "textarea", isScriptedPage: boolean) {
            const page = document.querySelector(".bloom-page")!;
            if (isScriptedPage) {
                page.setAttribute("data-game-script", "sum.js");
            }
            return page.appendChild(document.createElement(tag));
        }

        it.each(["input", "textarea"] as const)(
            "in Play, lets the player type in a game script's %s",
            (tag) => {
                const box = addBox(tag, true);
                setPlaying(true);
                for (const key of [
                    "7",
                    "Backspace",
                    "Delete",
                    "ArrowLeft",
                    "ArrowUp",
                    "Tab",
                    "Enter",
                ]) {
                    expect(press(box, key).defaultPrevented, key).toBe(false);
                }
                expect(typeInto(box).defaultPrevented).toBe(false);
            },
        );

        it("in Play, still stops typing in a text box of a scripted page, and undo in the input", () => {
            const box = addBox("input", true);
            setPlaying(true);
            expect(press(editable, "a").defaultPrevented).toBe(true);
            expect(typeInto(editable).defaultPrevented).toBe(true);
            expect(press(box, "z", true).defaultPrevented).toBe(true);
        });

        it("in Play, stops typing in an input of a page with no script", () => {
            const box = addBox("input", false);
            setPlaying(true);
            expect(press(box, "7").defaultPrevented).toBe(true);
            expect(typeInto(box).defaultPrevented).toBe(true);
        });
    });

    it("when not in Play, changes nothing", () => {
        setPlaying(false);
        expect(press(editable, "a").defaultPrevented).toBe(false);
        expect(press(gameButton, "z", true).defaultPrevented).toBe(false);
        editable.dispatchEvent(
            new Event("paste", { bubbles: true, cancelable: true }),
        );
        expect(seenByPage).toEqual(["a", "Ctrl+z", "paste"]);
    });
});
