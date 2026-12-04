// A text box that the table library copies (Duplicate Row, Duplicate Column) or rebuilds from the
// table's saved markup (Undo) needs Bloom's setup as much as the empty box of a new row, although
// its markup looks set up (boxesSetUp.ts says why). Without it the box has no long-press, so holding
// a letter down in it offers no special characters (BL-17337).
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import {
    duplicateColumnAt,
    duplicateRowAt,
    removeRowAt,
    tableHistoryManager,
} from "bloom-table";

vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    // A new video cell asks the server for the placeholder, and SetupTableEditing asks for the
    // table feature's status; there is no server here.
    post: () => {},
    get: () => {},
}));
// What these tests watch: every box Bloom sets up is handed to activateLongPressFor, which would
// otherwise ask the server whether long-press is on.
const activateLongPressFor = vi.hoisted(() => vi.fn());
vi.mock("./bloomEditing", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    activateLongPressFor,
}));
vi.mock("bloom-table", async (importOriginal) => ({
    ...(await importOriginal<typeof import("bloom-table")>()),
    setGetLocalizations: vi.fn(() => Promise.resolve()),
}));

import {
    AttachNewTable,
    SetupTableEditing,
    TeardownTableEditing,
} from "./tableEditing";
import { noteBoxesSetUp } from "./boxesSetUp";
import OverflowChecker from "../OverflowChecker/OverflowChecker";

// Every table operation checks the table's text for overflow, which needs the canvas element
// manager. Nothing here is about overflow.
vi.spyOn(OverflowChecker, "AdjustSizeOrMarkOverflowOfAll").mockImplementation(
    () => {},
);

// jsdom has no ResizeObserver, which attaching a table installs.
class NoopResizeObserver {
    public observe(): void {}
    public unobserve(): void {}
    public disconnect(): void {}
}
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver =
    NoopResizeObserver;

// Injected into the real page by C#; the text cell template needs the collection's first language.
(globalThis as unknown as { GetSettings: unknown }).GetSettings = () => ({
    languageForNewTextBoxes: "xyz",
    collectionLanguage1: "xyz",
});

// attachToCkEditor makes a box a live editor; this stand-in lets it run to the end without a
// browser.
(globalThis as unknown as { CKEDITOR: unknown }).CKEDITOR = {
    config: { colorButton_colors: "FFFFFF,FF0000" },
    inline: () => ({
        id: "stubEditor",
        config: {},
        on: () => {},
        addCommand: () => {},
        ui: { addButton: () => {} },
    }),
};

/** The text box of each cell of the table, in the order of its cells. */
function boxesOf(table: HTMLElement): HTMLElement[] {
    return Array.from(
        table.querySelectorAll<HTMLElement>(".bloom-cell .bloom-editable"),
    );
}

/**
 * Check which of `boxes` have been handed to activateLongPressFor since it was last cleared: all of
 * them when `wanted`, none when not. `what` names the boxes in the failure message, which lists
 * every box (by its place in `boxes`) that is the wrong way round.
 */
function expectLongPressGiven(
    boxes: HTMLElement[],
    wanted: boolean,
    what: string,
): void {
    const given = new Set(
        activateLongPressFor.mock.calls.flatMap(([jquerySet]) =>
            Array.from(jquerySet as ArrayLike<Element>),
        ),
    );
    const wrong = boxes
        .map((box, index) => (given.has(box) === wanted ? -1 : index + 1))
        .filter((place) => place > 0);
    expect(
        wrong,
        `${what} ${wanted ? "should have been given long-press" : "should not have been set up again"}; these were not`,
    ).toEqual([]);
}

describe("text boxes that the table library copies or rebuilds", () => {
    let table: HTMLElement;

    beforeEach(() => {
        document.body.innerHTML = "";
        table = document.createElement("div");
        table.classList.add("bloom-table");
        document.body.appendChild(table);
        SetupTableEditing(document.body);
        AttachNewTable(table);
        // What page load does to the boxes of the table: it sets every box up, and so gives it
        // contenteditable, which the copies below carry with them.
        const boxes = boxesOf(table);
        boxes.forEach((box) => box.setAttribute("contenteditable", "true"));
        noteBoxesSetUp(boxes);
        boxes[0].innerHTML = "<p>first</p>";
        activateLongPressFor.mockClear();
    });

    afterEach(() => {
        TeardownTableEditing(document.body);
    });

    it("get long-press when a row is duplicated", () => {
        const before = boxesOf(table);
        // Sanity check: a two by two table, every box set up.
        expect(before.length).toBe(4);

        duplicateRowAt(table, 0);

        const copies = boxesOf(table).filter((box) => !before.includes(box));
        expect(copies.length, "the duplicated row should have two boxes").toBe(
            2,
        );
        expect(
            copies[0].textContent,
            "the copy should hold the text of the box it was copied from",
        ).toBe("first");
        expect(
            copies[0].getAttribute("contenteditable"),
            "the copy should carry the source's contenteditable, which is what hid it",
        ).toBe("true");
        expectLongPressGiven(copies, true, "The boxes of the duplicated row");
        expectLongPressGiven(
            before,
            false,
            "The boxes of the original table, which were set up already,",
        );
    });

    it("get long-press when a column is duplicated", () => {
        const before = boxesOf(table);

        duplicateColumnAt(table, 0);

        const copies = boxesOf(table).filter((box) => !before.includes(box));
        expect(
            copies.length,
            "the duplicated column should have two boxes",
        ).toBe(2);
        expectLongPressGiven(
            copies,
            true,
            "The boxes of the duplicated column",
        );
    });

    it("get long-press when an undo rebuilds the table from its saved markup", () => {
        // The undo of a deleted row puts back the table's markup as it was before the delete,
        // so every box in the table is then a new one.
        removeRowAt(table, 1);
        activateLongPressFor.mockClear();
        const beforeUndo = boxesOf(table);

        expect(
            tableHistoryManager.undo(table),
            "the undo should have run",
        ).toBe(true);

        const after = boxesOf(table);
        expect(after.length, "the undo should leave the table two by two").toBe(
            4,
        );
        expect(
            after.filter((box) => beforeUndo.includes(box)),
            "an undo of a delete should have rebuilt every box from the saved markup",
        ).toEqual([]);
        expect(
            after[0].textContent,
            "the rebuilt box should hold the text that was saved",
        ).toBe("first");
        expectLongPressGiven(
            after,
            true,
            "The boxes that the undo rebuilt from the saved markup",
        );
    });
});
