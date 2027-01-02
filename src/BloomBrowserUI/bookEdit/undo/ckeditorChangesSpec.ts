// Tests for which CKEditor an undo of typing goes to (getCkeditorsToUndo in ckeditorChanges.ts).
// Typing is undone in the box it was typed in, which need not be the box with the focus: "add a
// row, type in it, click another cell" leaves the typing in the new row's editor (BL-16900).

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { nextChangeOrder, resetChangeOrderForTests } from "./changeOrder";
import {
    getCkeditorsToUndo,
    getCkeditorToUndo,
    getCkeditorUndoOrder,
    ICkeditorChangeSource,
    resetCkeditorChangesForTests,
    trackCkeditorChanges,
    undoCkeditorTyping,
} from "./ckeditorChanges";
import { UndoStack } from "./UndoStack";

type FakeEditor = ICkeditorChangeSource & {
    canUndo: boolean;
    undos: number;
    box: HTMLElement;
    typed(): void;
    pasted(): void;
};

describe("which CKEditor an undo of typing goes to", () => {
    const page = window as unknown as {
        CKEDITOR?: { currentInstance?: ICkeditorChangeSource | null };
    };

    // Enough of a CKEditor for trackCkeditorChanges and the choice: its "change" listeners,
    // whether it has anything to undo, its undo, and the box it edits.
    function makeEditor(): FakeEditor {
        type Listener = (evt: { data?: { name?: string } }) => void;
        const changeListeners: Listener[] = [];
        const box = document.createElement("div");
        box.className = "bloom-editable";
        document.body.appendChild(box);
        const editor: FakeEditor = {
            canUndo: false,
            undos: 0,
            box,
            element: { $: box },
            undoManager: {
                undoable: () => editor.canUndo,
                undo: () => {
                    editor.undos++;
                    return editor.canUndo;
                },
            },
            on(eventName: string, listener: Listener) {
                if (eventName === "change") changeListeners.push(listener);
            },
            // A keystroke as CKEditor records it: it now has something to undo, and says so.
            typed() {
                editor.canUndo = true;
                changeListeners.forEach((l) => l({}));
            },
            // A change no keystroke led up to, as CKEditor records it: it says so, and only then
            // saves the snapshot that gives it something to undo.
            pasted() {
                changeListeners.forEach((l) => l({}));
                editor.canUndo = true;
            },
        };
        trackCkeditorChanges(editor, new UndoStack());
        return editor;
    }

    function focus(editor: FakeEditor | undefined): void {
        page.CKEDITOR = { currentInstance: editor ?? null };
    }

    beforeEach(() => {
        resetCkeditorChangesForTests();
        resetChangeOrderForTests();
        focus(undefined);
    });
    afterEach(() => {
        delete page.CKEDITOR;
        document.body.innerHTML = "";
    });

    it("goes to the box typed in last when the focused box has nothing to undo", () => {
        const newRow = makeEditor();
        const otherCell = makeEditor();
        newRow.typed();
        focus(otherCell);

        expect(getCkeditorToUndo()).toBe(newRow);
    });

    // "Type in the first cell, add a row, type in it, click the first cell": the new row's typing is
    // the newer, though the focused first cell has typing of its own.
    it("goes to newer typing in another box ahead of older typing in the focused box", () => {
        const firstCell = makeEditor();
        const newRow = makeEditor();
        firstCell.typed();
        newRow.typed();
        focus(firstCell);

        expect(getCkeditorToUndo()).toBe(newRow);
    });

    // "Type in cell A, add a row, type in many other cells, click A": A's typing is the oldest,
    // however many boxes changed since.
    it("keeps the place of typing in a box however many boxes change after it", () => {
        const cellA = makeEditor();
        cellA.typed();
        nextChangeOrder(); // the row
        const others = Array.from({ length: 15 }, () => makeEditor());
        others.forEach((cell) => cell.typed());
        focus(cellA);

        expect(getCkeditorToUndo()).toBe(others[others.length - 1]);
        expect(getCkeditorsToUndo()[others.length]).toBe(cellA);
    });

    // A first paste into a box is reported before CKEditor counts it as undoable, so it is not
    // in the record of changes; the focused box's own Undo still has to come first.
    it("goes to the focused box when it has something to undo of its own", () => {
        const typedEarlier = makeEditor();
        const pastedInto = makeEditor();
        typedEarlier.typed();
        pastedInto.canUndo = true; // the paste, which CKEditor reported before it was undoable
        focus(pastedInto);

        expect(getCkeditorToUndo()).toBe(pastedInto);
    });

    it("undoes a paste that is the page's first change", async () => {
        const box = makeEditor();
        focus(box);
        box.pasted();
        await Promise.resolve();

        expect(undoCkeditorTyping(0)).toBe(true);

        expect(box.undos).toBe(1);
    });

    // "Type, add a row, paste into another box": the paste is the newest change, ahead of the row.
    it("puts a paste made after a table change ahead of it", async () => {
        const typedIn = makeEditor();
        const pastedInto = makeEditor();
        typedIn.typed();
        const rowAddedAt = nextChangeOrder();
        focus(pastedInto);
        pastedInto.pasted();
        await Promise.resolve();

        expect(getCkeditorUndoOrder()).toBeGreaterThan(rowAddedAt);
        expect(undoCkeditorTyping(rowAddedAt)).toBe(true);
        expect(pastedInto.undos).toBe(1);
    });

    // "Paste into one box, type in another, click back into the first": the typing is newer.
    it("puts typing in another box after a paste ahead of the paste", async () => {
        const pastedInto = makeEditor();
        const typedIn = makeEditor();
        focus(pastedInto);
        pastedInto.pasted();
        await Promise.resolve();
        typedIn.typed();
        focus(pastedInto);

        expect(getCkeditorToUndo()).toBe(typedIn);
    });

    // CKEditor attaching itself to the cells a table operation builds can report a change that
    // becomes undoable; those cells do not have the focus, and the change is not the person's.
    it("does not record a late-undoable change in a box without the focus", async () => {
        const typedIn = makeEditor();
        const newCell = makeEditor();
        typedIn.typed();
        const typedAt = getCkeditorUndoOrder();
        focus(typedIn);

        newCell.pasted();
        await Promise.resolve();

        expect(getCkeditorUndoOrder()).toBe(typedAt);
    });

    it("lists the boxes typed in after the focused one, the most recent first", () => {
        const first = makeEditor();
        const second = makeEditor();
        const focused = makeEditor();
        first.typed();
        second.typed();
        focused.typed();
        focus(focused);

        expect(getCkeditorsToUndo()).toEqual([focused, second, first]);
    });

    // CKEditor can claim an undo it cannot perform; the next box's typing must not be passed over
    // for an older change on the stack.
    it("undoes in the next box when the first finds nothing to restore", () => {
        const newRow = makeEditor();
        const claimsButCannot = makeEditor();
        newRow.typed();
        claimsButCannot.typed();
        claimsButCannot.undoManager!.undo = () => {
            claimsButCannot.undos++;
            return false;
        };

        expect(undoCkeditorTyping()).toBe(true);

        expect(claimsButCannot.undos).toBe(1);
        expect(newRow.undos).toBe(1);
    });

    // "Type in a cell, add a row, type in the new row, undo that typing": what is left in the first
    // cell came before the row, and the row must go first.
    it("reports when the typing it would undo was done, not the latest change anywhere", () => {
        const firstCell = makeEditor();
        const newRow = makeEditor();
        firstCell.typed();
        const typedInFirstCellAt = getCkeditorUndoOrder();
        nextChangeOrder(); // the row
        newRow.typed();
        // Sanity check: the new row's typing is what would go first, and is the newer.
        expect(getCkeditorUndoOrder()).toBeGreaterThan(typedInFirstCellAt);

        newRow.canUndo = false; // its typing undone

        expect(getCkeditorUndoOrder()).toBe(typedInFirstCellAt);
    });

    it("leaves alone typing done before the stack's newest entry", () => {
        const firstCell = makeEditor();
        firstCell.typed();
        const rowAddedAt = nextChangeOrder();

        expect(undoCkeditorTyping(rowAddedAt)).toBe(false);

        expect(firstCell.undos).toBe(0);
    });

    it("passes over a box that has gone from the page", () => {
        const removedCell = makeEditor();
        const typedEarlier = makeEditor();
        typedEarlier.typed();
        removedCell.typed();

        removedCell.box.remove();

        expect(getCkeditorToUndo()).toBe(typedEarlier);
    });

    // "Type in one box, type in a canvas element, delete that element, Undo": the Undo puts the
    // same element back, and its typing is still the most recent.
    it("gives a box that comes back to the page its place in the order again", () => {
        const deletedBox = makeEditor();
        const typedEarlier = makeEditor();
        typedEarlier.typed();
        deletedBox.typed();
        const typedAt = getCkeditorUndoOrder();
        deletedBox.box.remove();
        // Looking for the box to undo in while this one is away passes over it, and must not
        // forget it.
        expect(getCkeditorToUndo()).toBe(typedEarlier);

        document.body.appendChild(deletedBox.box);

        expect(getCkeditorToUndo()).toBe(deletedBox);
        expect(getCkeditorUndoOrder()).toBe(typedAt);
    });

    it("finds nothing when no box has anything to undo", () => {
        focus(makeEditor());

        expect(getCkeditorToUndo()).toBeUndefined();
        expect(undoCkeditorTyping()).toBe(false);
    });

    it("finds nothing when CKEditor has not been loaded", () => {
        delete page.CKEDITOR;

        expect(getCkeditorToUndo()).toBeUndefined();
    });
});
