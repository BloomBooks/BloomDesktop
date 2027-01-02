import { describe, it, expect, beforeAll, afterEach } from "vitest";
// Runs in the browser vitest project, because it loads the real CKEditor that Bloom ships
// (lib/ckeditor), which needs a real browser to build its editors.
import { attachToCkEditor } from "./bloomEditing";
import { kTableInTextClass } from "./tableInTextConstants";
import {
    findEditorFor,
    getEditorFor,
    loadCkEditor,
    waitForInstanceReady,
} from "./ckEditorTestUtils";
import { element, select } from "./tablesInTextTestUtils";

// A box whose text holds a table, as a book made by a newer Bloom has it: the table's cell holds a
// translation group with a text box of its own.
function loadBoxWithTableInText(): {
    outerBox: HTMLElement;
    cellBox: HTMLElement;
} {
    document.body.innerHTML =
        '<div class="bloom-page"><div class="marginBox">' +
        '<div class="bloom-translationGroup">' +
        '<div class="bloom-editable bloom-content1" lang="en" contenteditable="true" id="outerBox">' +
        '<p id="outerText">Above</p>' +
        `<div class="bloom-table ${kTableInTextClass}" contenteditable="false"><div class="bloom-cell"><div class="bloom-translationGroup">` +
        '<div class="bloom-editable bloom-content1" lang="en" contenteditable="true" id="cellBox"><p id="cellText">Cell</p></div>' +
        "</div></div></div>" +
        "<p>Below</p>" +
        "</div></div></div></div>";
    return { outerBox: element("outerBox"), cellBox: element("cellBox") };
}

// Selects all the text of the paragraph with this id, as a user does before pressing Ctrl+B.
function selectTextOf(paragraphId: string): void {
    const range = document.createRange();
    range.selectNodeContents(element(paragraphId));
    select(range);
}

// The text of the bold elements in `box`.
function boldTextIn(box: HTMLElement): string[] {
    return Array.from(box.querySelectorAll("strong, b")).map(
        (bold) => bold.textContent ?? "",
    );
}

describe("CKEditor and a table in a box's text", () => {
    beforeAll(async () => {
        await loadCkEditor();
    });

    afterEach(() => {
        Object.values(CKEDITOR.instances).forEach((editor) => editor.destroy());
        document.body.innerHTML = "";
    });

    it("attachToCkEditor makes no editor for the text box in a cell of the table", async () => {
        const { outerBox, cellBox } = loadBoxWithTableInText();
        attachToCkEditor(outerBox);
        await waitForInstanceReady(getEditorFor(outerBox));
        // Sanity check: the outer box got an editor, and the table is still in its text.
        expect(outerBox.contains(cellBox)).toBe(true);

        attachToCkEditor(cellBox);

        expect(
            findEditorFor(cellBox),
            "The cell's text box should get no CKEditor of its own.",
        ).toBeUndefined();
        expect(Object.keys(CKEDITOR.instances).length).toBe(1);
    });

    it("the box's editor refuses a command while the selection is in a cell of the table", async () => {
        const { outerBox, cellBox } = loadBoxWithTableInText();
        attachToCkEditor(outerBox);
        const editor = getEditorFor(outerBox);
        await waitForInstanceReady(editor);

        // As when the user has clicked in the cell and selected its text.
        cellBox.focus();
        selectTextOf("cellText");
        const commandRan = editor.execCommand("bold");

        expect(
            boldTextIn(cellBox),
            "The box's editor made the cell's text bold.",
        ).toEqual([]);
        expect(commandRan, "The box's editor ran the command.").toBe(false);

        // Sanity check: the same command works on the box's own text, so the one above was refused
        // rather than unable to run.
        outerBox.focus();
        selectTextOf("outerText");
        expect(editor.execCommand("bold")).toBe(true);
        expect(boldTextIn(outerBox)).toEqual(["Above"]);
    });
});
