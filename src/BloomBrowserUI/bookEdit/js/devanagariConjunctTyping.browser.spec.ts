import { afterEach, describe, expect, it } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { EditableDivUtils } from "./editableDivUtils";

// BL-17288. These need Chromium's own editing - where it puts the insertion point inside a
// grapheme cluster - so they run in the "browser" vitest project, not jsdom.
//
// Built from code points so no invisible character hides in the source.
const ii = String.fromCharCode(0x0908); // Devanagari letter II
const sha = String.fromCharCode(0x0936); // SHA
const wa = String.fromCharCode(0x0935); // VA
const virama = String.fromCharCode(0x094d);
const zwj = String.fromCharCode(0x200d);
const raIiYa = String.fromCharCode(0x0930, 0x0940, 0x092f); // RA, vowel sign II, YA

// A box like the Edit tab's. Its keydown runs the same repair that pageEditingMarkup's
// keydown handler runs before each key lands. Its keyup does what the markup pass after each
// key does to the text: ckeditor makes a bookmark (a hidden span inserted at the caret, which
// splits the text node there), then selectBookmarks puts the caret where the span was and
// removes it, leaving the paragraph in two text nodes with the caret at the split.
function makeBox(text: string): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "bloom-editable";
    div.contentEditable = "true";
    div.style.font = "24px 'Annapurna SIL Nepal', 'Nirmala UI', sans-serif";
    div.innerHTML = `<p>${text}</p>`;
    div.addEventListener("keydown", () =>
        EditableDivUtils.mergeAdjacentTextNodes(div),
    );
    div.addEventListener("keyup", () => {
        const selection = document.getSelection()!;
        const bookmark = document.createElement("span");
        bookmark.style.display = "none";
        selection.getRangeAt(0).insertNode(bookmark);
        const parent = bookmark.parentNode!;
        selection.collapse(
            parent,
            Array.from(parent.childNodes).indexOf(bookmark),
        );
        bookmark.remove();
    });
    document.body.appendChild(div);
    div.focus();
    return div;
}

// Type one character the way a keyboard layout does: a key event that carries the text.
async function typeCharacter(character: string) {
    await cdp().send("Input.dispatchKeyEvent", {
        type: "keyDown",
        text: character,
        unmodifiedText: character,
    });
    await cdp().send("Input.dispatchKeyEvent", { type: "keyUp" });
}

// The code points of `text`, so a failure shows where an invisible character went.
function codePoints(text: string): string {
    return Array.from(text, (c) => c.codePointAt(0)!.toString(16)).join(" ");
}

describe("typing in a Devanagari conjunct (BL-17288)", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("replacing the second consonant of a conjunct with ZWJ + consonant gives the half form", async () => {
        // The reporter's edit: click after SHA+virama+VA in II SHA virama VA RA II YA,
        // Backspace twice (taking out VA, then the virama), then type virama, ZWJ, VA to get
        // a half-form SHA followed by a full VA.
        // We start from where the first Backspace leaves things in Bloom, measured in Bloom
        // 6.4.3 with the reporter's book and font: VA is gone, and the paragraph is split,
        // with the caret at the split, just after the virama. (Headless Chromium, without
        // Bloom's ckeditor, puts the caret after RA+II at that Backspace instead, so we can't
        // start earlier.)
        const box = makeBox(ii + sha + virama + raIiYa);
        const p = box.querySelector("p")!;
        (p.firstChild as Text).splitText(3);
        document.getSelection()!.collapse(p.firstChild!, 3);
        // sanity check the setup
        expect(
            Array.from(p.childNodes, (n) => codePoints(n.textContent!)),
        ).toEqual([codePoints(ii + sha + virama), codePoints(raIiYa)]);

        await userEvent.keyboard("{Backspace}");
        // sanity check: the second Backspace took out the virama, as in any text editor
        expect(codePoints(p.textContent!)).toBe(codePoints(ii + sha + raIiYa));

        await typeCharacter(virama);
        await typeCharacter(zwj);
        await typeCharacter(wa);

        expect(codePoints(p.textContent!)).toBe(
            codePoints(ii + sha + virama + zwj + wa + raIiYa),
        );
    });
});
