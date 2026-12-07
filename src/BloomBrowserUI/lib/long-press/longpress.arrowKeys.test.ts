// While a letter is held down and the long-press panel shows, the arrow keys move the caret. Choosing
// a character from the panel afterwards must not overwrite the letter before the caret's new place
// (BL-2675): the character the person chose belongs where the held letter was typed, or nowhere.

import $ from "jquery";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "./jquery.longpress.js";

function key(el: HTMLElement, type: "keydown" | "keyup", k: string, which: number) {
    $(el).trigger($.Event(type, { key: k, which, keyCode: which }));
}

describe("long-press panel and the arrow keys (BL-2675)", () => {
    let textarea: HTMLTextAreaElement;

    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = "";
        textarea = document.createElement("textarea");
        document.body.appendChild(textarea);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ($(textarea) as any).longPress();
        textarea.focus();
    });

    afterEach(() => {
        key(textarea, "keyup", "a", 65);
        vi.useRealTimers();
    });

    it("leaves the letters before the caret alone when the caret moved with an arrow key", () => {
        // The letters list "p t k " with "a" just typed after it, and the caret after the "a".
        textarea.value = "p t k a";
        textarea.setSelectionRange(7, 7);
        // The "a" is held down: the first keydown typed it, the repeat opens the panel.
        key(textarea, "keydown", "a", 65);
        key(textarea, "keydown", "a", 65);
        vi.advanceTimersByTime(20);
        expect($(".long-press-popup").length, "the panel should show").toBe(1);

        // Left arrow while the panel shows: the browser moves the caret to just after the "p".
        key(textarea, "keydown", "ArrowLeft", 37);
        textarea.setSelectionRange(1, 1);
        key(textarea, "keyup", "ArrowLeft", 37);

        // The mouse goes over a character in the panel.
        $(".long-press-letter").eq(2).trigger("mouseenter");

        expect(textarea.value.startsWith("p t k "), `got "${textarea.value}"`).toBe(true);
    });
});
