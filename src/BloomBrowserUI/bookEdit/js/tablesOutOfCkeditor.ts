// Keeping the tables in a box's text out of that box's CKEditor.
//
// A table in text sits inside the box that CKEditor edits, but it is not CKEditor's: its cells are
// text boxes of their own, set up by the table library, and typing in them is the browser's to undo.
// Wherever CKEditor would take the box's HTML as its own (the copy it writes back into the box when
// it finishes loading, and its undo snapshots), it gets an empty placeholder for each table instead,
// and wherever it writes that HTML back into the box (the load, and Undo and Redo), the live table
// goes back in place of its placeholder. So CKEditor never parses or rebuilds a table, and the live
// table, with the table library's setup and its cells' state, stays the one on the page. Changes
// inside a table (typing in a cell, the table library's selection and overflow marks) do not change
// a snapshot, so CKEditor does not count them as edits, and its Undo and Redo never change what a
// table holds.

import { ICkeditorEventSource } from "./ckeditorSnapshotFilter";
import { kTableInTextClass } from "./tableInTextConstants";

// The attribute of a table's placeholder, whose value is the table's number (tableNumbers).
const kPlaceholderAttribute = "data-bloom-table-placeholder";

// The number each table has in its placeholders, and the table each number stands for. A number
// is never reused, so an old snapshot's placeholder still finds its table, even one that has left
// the box since.
const tableNumbers = new WeakMap<HTMLElement, number>();
const tablesByNumber = new Map<number, HTMLElement>();
let lastTableNumber = 0;

function placeholderFor(table: HTMLElement): string {
    let tableNumber = tableNumbers.get(table);
    if (tableNumber === undefined) {
        tableNumber = ++lastTableNumber;
        tableNumbers.set(table, tableNumber);
        tablesByNumber.set(tableNumber, table);
    }
    return `<div ${kPlaceholderAttribute}="${tableNumber}"></div>`;
}

/** Whether `box` has a table in its own text. */
function hasTableInText(box: HTMLElement): boolean {
    return !!box.querySelector(`:scope > .${kTableInTextClass}`);
}

/**
 * The HTML of `box`'s content, as its innerHTML gives it, with an empty placeholder in place of each
 * table in its text. It is put together a child at a time, so that a table is never written out.
 */
export function htmlWithTablePlaceholders(box: HTMLElement): string {
    if (!hasTableInText(box)) return box.innerHTML;
    return Array.from(box.childNodes)
        .map((child) => {
            if (child instanceof HTMLElement)
                return child.classList.contains(kTableInTextClass)
                    ? placeholderFor(child)
                    : child.outerHTML;
            if (child.nodeType === Node.TEXT_NODE)
                return escapeText((child as Text).data);
            if (child.nodeType === Node.COMMENT_NODE)
                return `<!--${(child as Comment).data}-->`;
            return "";
        })
        .join("");
}

// `text` as innerHTML writes a text node.
function escapeText(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/ /g, "&nbsp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/**
 * Put each table whose placeholder (htmlWithTablePlaceholders) is in `box` in place of the
 * placeholder.
 */
export function putTablesInPlaceOfPlaceholders(box: HTMLElement): void {
    box.querySelectorAll<HTMLElement>(`[${kPlaceholderAttribute}]`).forEach(
        (placeholder) => {
            const tableNumber = Number(
                placeholder.getAttribute(kPlaceholderAttribute),
            );
            const table = tablesByNumber.get(tableNumber);
            if (!table)
                throw new Error(
                    `No table has the number ${tableNumber} in a placeholder`,
                );
            placeholder.replaceWith(table);
        },
    );
}

/**
 * Keep the tables in `box`'s text out of `editor`, the box's CKEditor: its undo snapshots get a
 * placeholder for each table, and Undo and Redo put the live tables back in place of theirs. Also
 * puts the tables back when the editor is ready, in place of the placeholders that the editor's
 * load wrote into the box; for that, the editor must load from htmlWithTablePlaceholders(box) (see
 * keepTypingWhenCkEditorLoads). Call it before anything else listens for the editor's
 * instanceReady, so that the tables are back before anything looks for them.
 */
export function keepTablesOutOfCkeditor(
    editor: ICkeditorEventSource,
    box: HTMLElement,
): void {
    editor.on("instanceReady", () => putTablesInPlaceOfPlaceholders(box));
    // After the editable's own getSnapshot listener (priority 10), which fills in the box's HTML,
    // and before the other filters (priority 20), which then work on HTML without tables.
    editor.on(
        "getSnapshot",
        (evt) => {
            if (typeof evt.data !== "string" || !hasTableInText(box)) return;
            evt.data = htmlWithTablePlaceholders(box);
        },
        undefined,
        undefined,
        15,
    );
    // After the editable's own loadSnapshot listener (priority 10), which writes the snapshot into
    // the box, and before the listeners that look at what it wrote.
    editor.on(
        "loadSnapshot",
        () => putTablesInPlaceOfPlaceholders(box),
        undefined,
        undefined,
        15,
    );
}
