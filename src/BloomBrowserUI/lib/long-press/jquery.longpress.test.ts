import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import $ from "jquery";
import "./jquery.longpress.js";
import { kTableInTextClass } from "../../bookEdit/js/tableInTextConstants";

// Long-press offers alternates for a key that is held down: the second keydown of the same key,
// with no keyup between, is cancelled and starts the timer that shows the alternates. Which key
// was last pressed is shared by every box the plugin is attached to.
describe("long-press in a box whose text holds a table", () => {
    let outerBox: HTMLElement;
    let cellBox: HTMLElement;

    beforeEach(() => {
        // The timer that shows the alternates must not run: these tests are about which keys
        // start it, and the popup needs layout that jsdom does not have.
        vi.useFakeTimers();
        document.body.innerHTML = `
            <div class="bloom-translationGroup">
                <div class="bloom-editable" id="outerBox" contenteditable="true">
                    <p id="outerText">Above</p>
                    <div class="bloom-table ${kTableInTextClass}" contenteditable="false"><div class="bloom-cell"><div class="bloom-translationGroup">
                        <div class="bloom-editable" id="cellBox" contenteditable="true"><p id="cellText">Cell</p></div>
                    </div></div></div>
                </div>
            </div>`;
        outerBox = document.getElementById("outerBox")!;
        cellBox = document.getElementById("cellBox")!;
        // Bloom gives every box its own handler (activateLongPressFor), the cell's box included.
        $(outerBox).longPress();
        $(cellBox).longPress();
    });

    afterEach(() => {
        vi.clearAllTimers();
        vi.useRealTimers();
        document.body.innerHTML = "";
    });

    // Sends a keydown of `key` to `target`, as typing there does, and says whether anything
    // cancelled it.
    function keyDownWasCancelled(target: HTMLElement, key: string): boolean {
        const event = new KeyboardEvent("keydown", {
            key,
            bubbles: true,
            cancelable: true,
        });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    }

    // Releases `key` in `target`, which forgets the key that was last pressed.
    function keyUp(target: HTMLElement, key: string): void {
        target.dispatchEvent(
            new KeyboardEvent("keyup", { key, bubbles: true, cancelable: true }),
        );
    }

    it("takes a key held down in the box's own text for a long press", () => {
        const outerText = document.getElementById("outerText")!;
        expect(keyDownWasCancelled(outerText, "a")).toBe(false);
        expect(
            keyDownWasCancelled(outerText, "a"),
            "The second keydown of a key held down should be cancelled while long-press decides whether to show the alternates.",
        ).toBe(true);
        keyUp(outerText, "a");
    });

    it("does not cancel a key typed once in a cell's box, which the outer box's handler also sees", () => {
        const cellText = document.getElementById("cellText")!;
        // Sanity check: the cell's box is in the outer box, so its keys reach the outer handler.
        expect(outerBox.contains(cellBox)).toBe(true);

        expect(
            keyDownWasCancelled(cellText, "a"),
            "The outer box's handler took the cell's keystroke for the same key held down, and cancelled it.",
        ).toBe(false);
        keyUp(cellText, "a");
    });
});
