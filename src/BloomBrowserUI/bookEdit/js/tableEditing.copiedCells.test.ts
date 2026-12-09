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

// A new video cell asks the server for the placeholder, SetupTableEditing asks for the table
// feature's status, and a copied box's recording is copied by the server; there is no server here.
const post = vi.hoisted(() => vi.fn());
vi.mock("../../utils/bloomApi", async (importOriginal) => ({
    ...((await importOriginal()) as object),
    post,
    get: () => {},
}));
// What these tests watch: every box Bloom sets up is handed to activateLongPressFor, which would
// otherwise ask the server whether long-press is on.
const activateLongPressFor = vi.hoisted(() => vi.fn());
vi.mock("./longPressSetup", async (importOriginal) => ({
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

/**
 * A new two by two table on an empty page, its boxes as page load leaves them: set up, and so
 * contenteditable, which the copies that the table library makes of them carry with them.
 */
function makePageLoadedTable(): HTMLElement {
    document.body.innerHTML = "";
    const table = document.createElement("div");
    table.classList.add("bloom-table");
    document.body.appendChild(table);
    SetupTableEditing(document.body);
    AttachNewTable(table);
    const boxes = boxesOf(table);
    boxes.forEach((box) => box.setAttribute("contenteditable", "true"));
    noteBoxesSetUp(boxes);
    return table;
}

describe("text boxes that the table library copies or rebuilds", () => {
    let table: HTMLElement;

    beforeEach(() => {
        table = makePageLoadedTable();
        boxesOf(table)[0].innerHTML = "<p>first</p>";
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

/** The recordings that Bloom asked the server to copy, as [old id, new id]. */
function recordingsCopied(): string[][] {
    return post.mock.calls
        .map(([url]) => String(url))
        .filter((url) => url.startsWith("audio/copyAudioFile?"))
        .map((url) => {
            const params = new URLSearchParams(url.split("?")[1]);
            return [params.get("oldId") ?? "", params.get("newId") ?? ""];
        });
}

describe("narration in text boxes that the table library copies or rebuilds", () => {
    let table: HTMLElement;

    beforeEach(() => {
        table = makePageLoadedTable();
        const boxes = boxesOf(table);
        // The first box was recorded as a whole text box, with its sentences highlighted as
        // segments; the second was recorded sentence by sentence.
        boxes[0].classList.add("audio-sentence");
        boxes[0].id = "boxRecording";
        boxes[0].setAttribute("data-duration", "2.5");
        boxes[0].innerHTML =
            '<p><span id="segment1" class="bloom-highlightSegment">One.</span></p>';
        boxes[1].innerHTML =
            '<p><span id="sentence1" class="audio-sentence" data-duration="1.2">Two.</span></p>';
        post.mockClear();
    });

    afterEach(() => {
        TeardownTableEditing(document.body);
    });

    it("gets ids of its own and a copy of each recording when a row is duplicated", () => {
        const before = boxesOf(table);

        duplicateRowAt(table, 0);

        const copies = boxesOf(table).filter((box) => !before.includes(box));
        expect(copies.length, "the duplicated row should have two boxes").toBe(
            2,
        );
        expect(
            [before[0].id, before[0].querySelector("span")?.id],
            "the box that was copied should keep its ids",
        ).toEqual(["boxRecording", "segment1"]);
        expect(
            before[1].querySelector("span")?.id,
            "the sentence that was copied should keep its id",
        ).toBe("sentence1");
        const boxCopyId = copies[0].id;
        const segmentCopyId = copies[0].querySelector("span")?.id;
        const sentenceCopyId = copies[1].querySelector("span")?.id;
        expect(
            [boxCopyId, segmentCopyId, sentenceCopyId].filter(
                (id) =>
                    !id ||
                    ["boxRecording", "segment1", "sentence1"].includes(id),
            ),
            "every narration id in the copied row should be a new one",
        ).toEqual([]);
        expect(
            document.querySelectorAll(`[id="${boxCopyId}"]`).length,
            "the copy's new id should be on the copy alone",
        ).toBe(1);
        expect(
            copies[0].getAttribute("data-duration"),
            "the copy should keep the length of the recording it now has a copy of",
        ).toBe("2.5");
        expect(
            recordingsCopied(),
            "the recording of the whole box and of the sentence should each be copied to the new id, and the segment, which has no file, not at all",
        ).toEqual([
            ["boxRecording", boxCopyId],
            ["sentence1", sentenceCopyId],
        ]);
    });

    it("keeps its ids when an undo rebuilds the table from its saved markup", () => {
        removeRowAt(table, 1);
        post.mockClear();

        expect(
            tableHistoryManager.undo(table),
            "the undo should have run",
        ).toBe(true);

        const after = boxesOf(table);
        expect(
            [
                after[0].id,
                after[0].querySelector("span")?.id,
                after[1].querySelector("span")?.id,
            ],
            "a rebuilt box should keep the narration ids of the box it replaces, whose recordings they name",
        ).toEqual(["boxRecording", "segment1", "sentence1"]);
        expect(recordingsCopied(), "an undo should copy no recording").toEqual(
            [],
        );
    });
});
