import { afterEach, describe, expect, it, vi } from "vitest";
import { restoreSelectionAfterMarkup } from "./markupSelectionPreservation";

// A stand-in for the CKEditor that Bloom attaches to each box: it records whether the caret was
// put back (selectBookmarks, which focuses the box) or only the marker spans taken out
// (moveToBookmark on a range of its own).
function makeBoxWithEditor() {
    const box = document.createElement("div");
    box.setAttribute("contenteditable", "true");
    box.innerHTML = "<p>A house in the hills.</p>";
    document.body.appendChild(box);
    const selectBookmarks = vi.fn();
    const moveToBookmark = vi.fn();
    (box as HTMLElement & { bloomCkEditor?: unknown }).bloomCkEditor = {
        getSelection: () => ({ selectBookmarks }),
        createRange: () => ({ moveToBookmark }),
    };
    return { box, selectBookmarks, moveToBookmark };
}

describe("restoreSelectionAfterMarkup", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("puts the caret back in a box that still has the focus", () => {
        const { box, selectBookmarks, moveToBookmark } = makeBoxWithEditor();
        box.focus();
        const bookmarks = [{ id: 1 }];

        restoreSelectionAfterMarkup(box, { bookmarks });

        expect(selectBookmarks).toHaveBeenCalledWith(bookmarks);
        expect(moveToBookmark).not.toHaveBeenCalled();
    });

    it("only takes the markers out of a box that the person has left, so that it does not take the focus back (BL-17244)", () => {
        const { box, selectBookmarks, moveToBookmark } = makeBoxWithEditor();
        const otherBox = document.createElement("div");
        otherBox.setAttribute("contenteditable", "true");
        document.body.appendChild(otherBox);
        otherBox.focus();
        const bookmarks = [{ id: 1 }, { id: 2 }];

        restoreSelectionAfterMarkup(box, { bookmarks });

        expect(selectBookmarks).not.toHaveBeenCalled();
        expect(moveToBookmark).toHaveBeenCalledTimes(2);
        expect(moveToBookmark).toHaveBeenCalledWith(bookmarks[0]);
        expect(moveToBookmark).toHaveBeenCalledWith(bookmarks[1]);
        expect(document.activeElement).toBe(otherBox);
    });
});
