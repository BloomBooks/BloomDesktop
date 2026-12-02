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

import {
    filterCkeditorSnapshots,
    ICkeditorEventSource,
} from "./ckeditorSnapshotFilter";
import {
    kTableInTextClass,
    selectionIsInTableInText,
    tablesInTextOf,
} from "./tableInTextConstants";

// The attribute of a table's placeholder, whose value is the table's number: its index in
// numberedTables.
const kPlaceholderAttribute = "data-bloom-table-placeholder";

// Every table that has had a placeholder, in the order each first got one. A table keeps its
// number for as long as the page is open, so an old snapshot's placeholder still finds its table,
// even one that has left the box since.
const numberedTables: HTMLElement[] = [];

// An empty placeholder for `table`, which putTablesInPlaceOfPlaceholders replaces with it.
function placeholderFor(table: HTMLElement): HTMLElement {
    let tableNumber = numberedTables.indexOf(table);
    if (tableNumber < 0) tableNumber = numberedTables.push(table) - 1;
    const placeholder = table.ownerDocument.createElement("div");
    placeholder.setAttribute(kPlaceholderAttribute, String(tableNumber));
    return placeholder;
}

/**
 * The HTML of `box`'s content, as its innerHTML gives it, with an empty placeholder in place of each
 * table in its text.
 */
export function htmlWithTablePlaceholders(box: HTMLElement): string {
    if (tablesInTextOf(box).length === 0) return box.innerHTML;
    // Each child as innerHTML writes it: an element's outerHTML is that, and the rare text or
    // comment directly in the box is written out by a scratch element. Nothing is copied but those.
    // The box may be in another frame's document (the toolbox reads the page's boxes), so a child
    // is told by its nodeType: `instanceof HTMLElement` is false for an element of another frame.
    const scratch = box.ownerDocument.createElement("div");
    return Array.from(box.childNodes)
        .map((child) => {
            if (child.nodeType !== Node.ELEMENT_NODE) {
                scratch.replaceChildren(child.cloneNode());
                return scratch.innerHTML;
            }
            const element = child as HTMLElement;
            return element.classList.contains(kTableInTextClass)
                ? placeholderFor(element).outerHTML
                : element.outerHTML;
        })
        .join("");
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
            const table = numberedTables[tableNumber];
            if (!table)
                throw new Error(
                    `No table has the number ${tableNumber} in a placeholder`,
                );
            placeholder.replaceWith(table);
        },
    );
}

/**
 * Keep the tables in `box`'s text out of the undo history of `editor`, the box's CKEditor: its undo
 * snapshots get a placeholder for each table, and Undo and Redo put the live tables back in place
 * of theirs, then pass the box's tables to `whenTablesPutBack`, if given, for a caller that has
 * to fix up a table that comes back. (keepTypingWhenCkEditorLoads keeps the tables out of the
 * editor's load.)
 *
 * A snapshot also records where the selection was, as a path of child positions and an offset,
 * and Undo and Redo put the selection back there. A selection in a table would be recorded inside
 * the live table, which Undo does not change back, so by then a cell may hold less text than the
 * offset, and putting the selection back would throw, leaving the editor's undo locked. So a
 * snapshot taken while the selection is in a table records none: while CKEditor makes the snapshot
 * (between its beforeUndoImage and afterUndoImage events), the editor has no selection to give it.
 * The Undo or Redo of such a snapshot leaves the selection where it is.
 */
export function keepTablesOutOfCkeditor(
    editor: ICkeditorEventSource & { getSelection(): unknown },
    box: HTMLElement,
    whenTablesPutBack?: (tables: HTMLElement[]) => void,
): void {
    // CKEditor's getSelection is on its prototype, so taking away this own one restores it.
    const editorAsObject = editor as { getSelection?: () => unknown };
    editor.on("beforeUndoImage", () => {
        if (selectionIsInTableInText(box.ownerDocument, box))
            editorAsObject.getSelection = () => null;
    });
    editor.on("afterUndoImage", () => delete editorAsObject.getSelection);
    // After the editable's own getSnapshot listener (priority 10), and before the other filters
    // (priority 20), which then work on HTML without tables. The snapshot is made again from the
    // live box, rather than from the HTML the editable gave it, so that no table is parsed.
    filterCkeditorSnapshots(
        editor,
        kTableInTextClass,
        () => htmlWithTablePlaceholders(box),
        15,
    );
    // After the editable's own loadSnapshot listener (priority 10), which writes the snapshot into
    // the box, and before the listeners that look at what it wrote.
    editor.on(
        "loadSnapshot",
        () => {
            putTablesInPlaceOfPlaceholders(box);
            whenTablesPutBack?.(tablesInTextOf(box));
        },
        undefined,
        undefined,
        15,
    );
}
