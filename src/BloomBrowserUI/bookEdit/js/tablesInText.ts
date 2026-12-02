// Setting up tables that sit in the text of a text box (see docs/insert-table/README.md). The table
// is a direct child of a bloom-editable, between its paragraphs, and its cells hold text boxes of
// their own. Most of what that needs is done elsewhere: the table library sets up the table itself
// (SetupTableEditing), attachToCkEditor gives the cells no editor and keeps the live table when
// the outer box's editor loads, and replaceContentKeepingLiveImagesAndTables keeps it whenever
// something rewrites the outer box.

import * as React from "react";
import { default as InsertTableIcon } from "@mui/icons-material/TableChartOutlined";
import { refreshStructuralChrome } from "bloom-table";
import {
    elementOf,
    kSplitByTableClass,
    kTableInTextClass,
    tablesInTextOf,
} from "./tableInTextConstants";
import { removeScrollOffsets } from "./scrollOffset";
import { postJsonAsync } from "../../utils/bloomApi";
import { createValidXhtmlUniqueId } from "./xhtmlIdUtils";
import { wrapWithRequestPageContentDelay } from "./pageContentDelays";
import { isUndoOrRedoKey } from "../undo/undoKeys";
import { kBlockElementSelector } from "../bloomField/BloomField";
import { kNoIndentClass } from "../textContextMenu/noIndent";
import {
    AttachNewTableAndSetUpItsCells,
    removeTableEditingMarkupFromClone,
} from "./tableEditing";
import { removeEditorChromeFromClone } from "./editorChromeCleanup";
import { setupTableInTextDragging } from "./tableInTextDrag";
import {
    getInlineImageActionTarget,
    isSelectAllKey,
} from "./inlineImageInteractions";
import { IMenuItemWithSubmenu } from "./canvasElementManager/canvasControlMenuRendering";
import { getEditorOfBox } from "../toolbox/markupSelectionPreservation";
import {
    filterCkeditorSnapshots,
    ICkeditorEventSource,
} from "./ckeditorSnapshotFilter";

/**
 * The Insert Table command for a right-click on `clickedElement`, or undefined where it is not
 * offered. It is offered in the same text boxes as Insert Image (not in a canvas element, an image
 * description, or a box whose text Bloom stores in the book's data), except that it is not offered
 * inside a table, and not on an inline image.
 *
 * The table goes where the caret is when the menu opens: a right-click in text puts the caret
 * where it was clicked. Call this when the menu opens, not when the command is chosen, because by
 * then the menu has the focus.
 */
export function getInsertTableMenuItem(
    clickedElement: HTMLElement | undefined,
    closeMenu: () => void,
): IMenuItemWithSubmenu | undefined {
    const editable = editableForNewTable(clickedElement);
    if (!editable) return undefined;
    const selection = editable.ownerDocument.getSelection();
    const caret =
        selection && selection.rangeCount > 0
            ? selection.getRangeAt(0).cloneRange()
            : undefined;
    return {
        l10nId: "EditTab.TableInText.InsertTable",
        english: "Insert Table",
        icon: React.createElement(InsertTableIcon, null),
        featureName: "table",
        onClick: () => {
            closeMenu();
            insertTableInText(editable, caret);
        },
    };
}

/**
 * Put a new two-by-two table into `editable`'s text at `caret`, and set it up for editing. Returns
 * the table.
 *
 * The table goes between paragraphs: a caret inside a paragraph splits it, with the table between
 * the two halves. A caret at the start or end of a paragraph puts the table before or after it,
 * with no empty paragraph left behind. A caret that is not in one of the editable's paragraphs
 * puts the table at the end of the text. The editable always ends up with a paragraph before and
 * after the table, so that the caret can reach both sides of it.
 *
 * It is one step for the box's undo: the box's editor saves its content before and after, so
 * the insert can be undone even when it is the first change since the page opened.
 */
export function insertTableInText(
    editable: HTMLElement,
    caret: Range | undefined,
): HTMLElement {
    const table = editable.ownerDocument.createElement("div");
    changeWithCkEditorSnapshots(editable, () =>
        putTableInText(editable, caret, table),
    );
    setUpTableInTextEvents(table);
    return table;
}

// What insertTableInText does to the box's content, without the editor's snapshots around it, so
// that a caller can make it part of a larger step.
function putTableInText(
    editable: HTMLElement,
    caret: Range | undefined,
    table: HTMLElement,
): void {
    table.classList.add("bloom-table", kTableInTextClass);
    // So that the table can be focused, as for a table in a canvas element.
    table.setAttribute("tabindex", "0");
    // So that the browser and the box's editor treat the table as one thing in the text. The table
    // library makes each cell's text boxes editable again.
    table.setAttribute("contenteditable", "false");
    placeBetweenParagraphs(editable, table, caret);
    setUpPlacedTable(table);
}

// Give `table`, now in the box's text, a paragraph on each side, and set up the table and its cells.
function setUpPlacedTable(table: HTMLElement): void {
    ensureParagraphOnEachSide(table);
    AttachNewTableAndSetUpItsCells(table);
}

// The listeners a table in text needs once it is in the box: its cells' keys and pastes, and its
// grip.
function setUpTableInTextEvents(table: HTMLElement): void {
    handleCellEvents(table);
    setupTableInTextDragging(table.ownerDocument);
}

/**
 * The text box that a table goes into for `element`, where Insert Table is offered for it
 * (getInsertTableMenuItem), otherwise undefined.
 */
function editableForNewTable(
    element: HTMLElement | undefined,
): HTMLElement | undefined {
    const target = getInlineImageActionTarget(element);
    if (target.kind !== "add") return undefined;
    // Not in a table's cells, and not on the lines between them, which are in the outer box.
    if (element?.closest(".bloom-table")) return undefined;
    return target.editable;
}

/**
 * If `clipboardText` is a table that Copy Table or Cut Table (in a table's Table menu) put on the
 * clipboard, paste it into the text of the box that has the focus, as Insert Table would put a new
 * one there, in place of any text that is selected. Those commands put the table's HTML on the
 * clipboard as plain text, which a paste would otherwise put in the box as text. Does nothing, and
 * returns undefined, where Insert Table is not offered (in a table's cells, say) or the clipboard
 * holds anything else; the paste is then the caller's to do. Otherwise it returns at once, so that
 * the caller can stop the browser's own paste, with a promise that settles once the table is in.
 *
 * A copied table must not share recordings with its original, wherever that is: two sentences with
 * one id play one recording, clearing either one's recording deletes the other's, and Bloom gives
 * one of them a new id the next time the book opens, with a warning to record again. So each id
 * that this page or another page of the book already has gets a new value, without its recording
 * marks (giveNewId). The table menu puts the same HTML on the clipboard for Copy Table and Cut
 * Table, but a table that was cut has left its page, so its ids are free and it keeps them, and its
 * recordings with them. Bloom answers which ids its other pages use (editView/idsUsedOnOtherPages).
 */
export function pasteTableIntoText(
    clipboardText: string,
): Promise<void> | undefined {
    // Almost no paste is a table, so this cheap test comes before finding the box.
    if (!clipboardText.includes("bloom-table")) return undefined;
    const editable = editableForNewTable(
        (document.activeElement as HTMLElement | null) ?? undefined,
    );
    if (!editable) return undefined;
    const table = tableFromClipboardText(editable.ownerDocument, clipboardText);
    if (!table) return undefined;
    // Where the table goes, taken now, before anything can move the selection.
    const selection = editable.ownerDocument.getSelection();
    let place: Range | undefined;
    if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0);
        if (editable.contains(range.commonAncestorContainer))
            place = range.cloneRange();
    }
    // Saving the page waits until the table is in, so that leaving the page while Bloom answers
    // which ids are taken does not save it without the table.
    return wrapWithRequestPageContentDelay(
        () =>
            giveNewIdsToThoseUsedOnOtherPages(table).then(() => {
                // Deleting the selected text and putting the table there are one step for the
                // box's undo.
                changeWithCkEditorSnapshots(editable, () => {
                    place?.deleteContents();
                    place?.collapse(true);
                    putTableInText(editable, place, table);
                });
                setUpTableInTextEvents(table);
            }),
        "pasteTableIntoText",
    );
}

// Give each element of `table`, a copy about to be pasted, whose id an element on another page of
// the book has, a new id (giveNewId).
async function giveNewIdsToThoseUsedOnOtherPages(
    table: HTMLElement,
): Promise<void> {
    const withIds = Array.from(table.querySelectorAll("[id]"));
    if (withIds.length === 0) return;
    const response = await postJsonAsync("editView/idsUsedOnOtherPages", {
        pageId: document.querySelector(".bloom-page")?.id,
        ids: withIds.map((element) => element.id),
    });
    const used = new Set<string>((response as { data: string[] }).data);
    withIds.filter((element) => used.has(element.id)).forEach(giveNewId);
}

// The attributes that tie a recorded sentence, or a text box recorded as a whole, to its recording.
const kRecordingAttributes = [
    "data-duration",
    "recordingmd5",
    "data-audiorecordingendtimes",
];

// Give `element`, in a copy of a table, a new id, and take off the marks of the recording that went
// with its old one, which the copy does not have.
function giveNewId(element: Element): void {
    element.id = createValidXhtmlUniqueId();
    kRecordingAttributes.forEach((name) => element.removeAttribute(name));
}

/**
 * The paste event's part of pasteTableIntoText: paste a table that Copy Table or Cut Table put on
 * the clipboard, and keep the box's CKEditor from also pasting its HTML as text. Listen in the
 * capture phase, so that this runs before CKEditor takes the paste.
 */
export function pasteTableIntoTextFromEvent(e: ClipboardEvent): void {
    if (!pasteTableIntoText(e.clipboardData?.getData("text/plain") ?? ""))
        return;
    e.preventDefault();
    e.stopImmediatePropagation();
}

/**
 * The table that `text` is the HTML of, made ready to go into `doc` (makeCopiedTableReadyToSetUp,
 * with the ids that `doc` already has taken), or undefined if `text` is not the HTML of one table.
 */
function tableFromClipboardText(
    doc: Document,
    text: string,
): HTMLElement | undefined {
    // A template's content is parsed without running scripts or loading pictures.
    const template = doc.createElement("template");
    template.innerHTML = text.trim();
    const content = template.content;
    const element = content.firstElementChild;
    if (content.childNodes.length !== 1 || !element?.matches(".bloom-table"))
        return undefined;
    const table = doc.importNode(element, true) as HTMLElement;
    makeCopiedTableReadyToSetUp(
        table,
        (withId) => !!doc.getElementById(withId.id),
    );
    return table;
}

/**
 * Take out of `table`, a copy of a live table, what the live table's editing put in it (which would
 * stop it being set up again, or leave it looking selected), and give a new id to each element whose
 * id `idIsTaken` says is taken (giveNewId).
 */
function makeCopiedTableReadyToSetUp(
    table: HTMLElement,
    idIsTaken: (withId: Element) => boolean,
): void {
    removeTableEditing(table);
    // Setting up a cell's text box (wireBloomContentOfNewCells) skips one that already has this.
    table
        .querySelectorAll(".bloom-editable")
        .forEach((box) => box.removeAttribute("contenteditable"));
    table.querySelectorAll("[id]").forEach((withId) => {
        if (idIsTaken(withId)) giveNewId(withId);
    });
}

// Take out of `table`, a copy of a live table, what the table library and the page's editing put
// in it: selection and pointer marks, anchor names, the mark that it is attached, and chrome.
function removeTableEditing(table: HTMLElement): void {
    removeTableEditingMarkupFromClone(table);
    table.removeAttribute("data-table-attached");
    removeEditorChromeFromClone(table);
}

// The overflow checker's marks on a cell's text box, which come and go as the text and the page
// change (OverflowChecker.ts).
const kOverflowMarkClasses = [
    "overflow",
    "thisOverflowingParent",
    "childOverflowingThis",
];

// The last HTML that removeTableEditingFromSnapshotHtml was given, and what it returned.
let lastSnapshotFiltered = { html: "", result: "" };

/**
 * The HTML of a box's text, `html`, without what editing a table in it adds and changes as the
 * person works: the table library's selection and pointer marks, its anchor names, the mark that a
 * table is attached, chrome inside the table, the overflow checker's marks on its cells, and how
 * far a cell's text is scrolled. CKEditor's undo snapshots are the box's HTML, so these must not
 * differ between snapshots: CKEditor would count each such change as an edit, and Undo would step
 * through changes of selection instead of reaching the person's edits. The text outside the tables
 * is left as it is (the box's format button, for one, stays).
 */
export function removeTableEditingFromSnapshotHtml(html: string): string {
    // CKEditor asks for a snapshot on every key down and key up, mostly of the same HTML.
    if (html === lastSnapshotFiltered.html) return lastSnapshotFiltered.result;
    const template = document.createElement("template");
    template.innerHTML = html;
    template.content
        .querySelectorAll<HTMLElement>(`.${kTableInTextClass}`)
        .forEach((table) => {
            removeTableEditing(table);
            removeScrollOffsets(table);
            table.querySelectorAll<HTMLElement>("*").forEach((element) => {
                element.classList.remove(...kOverflowMarkClasses);
                if (element.classList.length === 0)
                    element.removeAttribute("class");
                // Setting up a cell's text boxes can leave an empty style attribute that
                // something later takes away, so an empty one counts as none.
                if (element.getAttribute("style") === "")
                    element.removeAttribute("style");
            });
            // The browser puts a zero-width space in an empty paragraph of a cell to hold the
            // caret there. (Not the zero-width non-joiner, which Shift+Enter puts in the text.)
            // Only a text that is nothing else is that: Khmer text, for one, has zero-width
            // spaces between its words.
            const walker = document.createTreeWalker(
                table,
                NodeFilter.SHOW_TEXT,
            );
            while (walker.nextNode()) {
                const text = walker.currentNode as Text;
                if (/^\u200B+$/.test(text.data)) text.data = "";
            }
        });
    lastSnapshotFiltered = { html, result: template.innerHTML };
    return lastSnapshotFiltered.result;
}

/**
 * Keep what editing a table in the box's text adds out of `editor`'s undo snapshots
 * (removeTableEditingFromSnapshotHtml). It listens after the editable's own getSnapshot listener
 * (priority 10), which fills in the HTML, as keepInlineImageSelectionOutOfCkeditorSnapshots does.
 */
export function keepTableEditingOutOfCkeditorSnapshots(
    editor: ICkeditorEventSource,
): void {
    filterCkeditorSnapshots(
        editor,
        kTableInTextClass,
        removeTableEditingFromSnapshotHtml,
    );
}

/**
 * Set up the tables in `editable`'s text that are copies of a table's HTML, as page load sets up
 * every table in text. The box's CKEditor puts such copies in: a paste of text that took in a table,
 * and an undo or redo, which puts back the box's HTML as the editor saved it. Until a copy is set
 * up, the table library knows nothing of it, and keys typed in its cells reach the editor around
 * it. An element in it whose id the page already has (a recorded sentence, when a copy was pasted
 * and the original is still there) gets a new id, as in tableFromClipboardText.
 */
export function setUpCopiedTablesInText(editable: HTMLElement): void {
    const copies = tablesInTextOf(editable).filter(
        (table) => !tablesWithCellListeners.has(table),
    );
    if (copies.length === 0) return;
    const idCounts = new Map<string, number>();
    editable.ownerDocument
        .querySelectorAll("[id]")
        .forEach((withId) =>
            idCounts.set(withId.id, (idCounts.get(withId.id) ?? 0) + 1),
        );
    copies.forEach((table) => {
        makeCopiedTableReadyToSetUp(
            table,
            (withId) => idCounts.get(withId.id)! > 1,
        );
        setUpPlacedTable(table);
        setUpTableInTextEvents(table);
    });
}

/**
 * Put `table` into `editable`'s text at `caret`, as insertTableInText describes. A caret directly in
 * the editable, between two of its children, puts the table there.
 */
export function placeBetweenParagraphs(
    editable: HTMLElement,
    table: HTMLElement,
    caret: Range | undefined,
): void {
    if (caret?.startContainer === editable) {
        editable.insertBefore(
            table,
            editable.childNodes[caret.startOffset] ?? null,
        );
        return;
    }
    const paragraph = caret && paragraphOf(editable, caret);
    if (!paragraph) {
        editable.appendChild(table);
        return;
    }
    const rest = editable.ownerDocument.createRange();
    rest.setStart(caret.startContainer, caret.startOffset);
    rest.setEnd(paragraph, paragraph.childNodes.length);
    const restOfParagraph = rest.extractContents();
    if (isBlank(paragraph)) {
        // The caret was at the start: the table goes before the paragraph, which keeps its text.
        paragraph.replaceChildren(restOfParagraph);
        paragraph.before(table);
        return;
    }
    // An element that the caret was inside (a recorded sentence, say) is now in both halves, and
    // the copy in the second half has the same id. A half that the split left empty is removed,
    // so a sentence that the caret was at the edge of keeps its id, and with it its recording.
    // When both halves show something, the id goes with the words: to the first half, unless
    // only the second has words (the first holding only a line break, say).
    restOfParagraph.querySelectorAll("[id]").forEach((copy) => {
        const original = paragraph.querySelector(
            `[id="${CSS.escape(copy.id)}"]`,
        );
        if (!original) return;
        if (isEmptyElement(original)) original.remove();
        else if (isEmptyElement(copy)) copy.remove();
        else if (!hasWords(original) && hasWords(copy))
            original.removeAttribute("id");
        else copy.removeAttribute("id");
    });
    moveLeadingSpaceToEndOf(restOfParagraph, paragraph);
    paragraph.after(table);
    if (!isBlank(restOfParagraph)) {
        // The same kind of paragraph (a heading stays a heading), with the same style. It goes on
        // with the paragraph above the table, so it gets no first-line indent from its style, and
        // it is marked as made by the split, so that moving the table away joins it up again.
        const secondHalf = paragraph.cloneNode(false) as HTMLElement;
        secondHalf.removeAttribute("id");
        secondHalf.classList.add(kNoIndentClass, kSplitByTableClass);
        secondHalf.appendChild(restOfParagraph);
        table.after(secondHalf);
    }
}

/**
 * Move the white space at the start of `rest`'s text (the space after the word before a split, say)
 * to the end of `paragraph`'s text, so that the second half of a split paragraph does not start
 * with a space, and joining the halves again (rejoinSplitParagraph) gives back the same text.
 */
function moveLeadingSpaceToEndOf(rest: Node, paragraph: HTMLElement): void {
    const doc = paragraph.ownerDocument;
    // The text that `rest` starts with, inside however many elements (a recorded sentence, bold).
    let first = rest.firstChild;
    while (first && first.nodeType !== Node.TEXT_NODE) first = first.firstChild;
    if (!(first instanceof Text)) return;
    const moved = /^[ \t\n\r]*/.exec(first.data)![0];
    if (!moved) return;
    first.data = first.data.slice(moved.length);
    const textNodes = doc.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let last: Text | undefined;
    while (textNodes.nextNode()) last = textNodes.currentNode as Text;
    if (last) last.data += moved;
    else paragraph.appendChild(doc.createTextNode(moved));
}

/**
 * If `second` is the second half of a paragraph that placeBetweenParagraphs split around a table,
 * still with no first-line indent of its own (turning the indent back on makes it a paragraph of
 * its own), and it now follows `first` directly, the same kind of paragraph with the same style,
 * move its content to the end of `first` and remove it. Returns true when it joined them.
 */
export function rejoinSplitParagraph(
    first: Element | null,
    second: Element | null,
): boolean {
    if (!first || !second || first.nextElementSibling !== second) return false;
    if (
        !first.matches(kBlockElementSelector) ||
        first.tagName !== second.tagName
    )
        return false;
    if (
        !second.classList.contains(kSplitByTableClass) ||
        !second.classList.contains(kNoIndentClass)
    )
        return false;
    const styleClasses = (paragraph: Element) =>
        Array.from(paragraph.classList)
            .filter(
                (name) =>
                    name !== kNoIndentClass && name !== kSplitByTableClass,
            )
            .sort()
            .join(" ");
    if (styleClasses(first) !== styleClasses(second)) return false;
    // A first half whose text was all deleted holds only the browser's placeholder line break,
    // which would show as an empty line before the joined text.
    if (isBlank(first)) first.replaceChildren();
    first.append(...Array.from(second.childNodes));
    second.remove();
    return true;
}

/**
 * The paragraph of `editable` that holds the caret, if the caret is in one of its own paragraphs.
 * A heading counts as a paragraph, as it does for the rest of Bloom's text code
 * (kBlockElementSelector).
 */
export function paragraphOf(
    editable: HTMLElement,
    caret: Range,
): HTMLElement | undefined {
    const paragraph = elementOf(caret.startContainer)?.closest<HTMLElement>(
        kBlockElementSelector,
    );
    if (!paragraph || paragraph.parentElement !== editable) return undefined;
    return paragraph;
}

// What shows in a paragraph although it has no text: a picture, and the empty span that
// Shift+Enter puts in.
const kShowsWithoutText = "img, span.bloom-linebreak";

// Whether `element` holds nothing that shows: no text, no line break and no picture. Empty
// formatting elements (an empty <strong>, say) do not count.
function isEmptyElement(element: Element): boolean {
    return (
        element.textContent === "" &&
        !element.querySelector(`br, ${kShowsWithoutText}`)
    );
}

// Whether `content` has text other than white space and the zero-width non-joiner that
// Shift+Enter puts after its line break.
function hasWords(content: Element | DocumentFragment): boolean {
    return (content.textContent ?? "").replace(/\u200C/g, "").trim() !== "";
}

// Whether `content` is no more than white space, empty formatting and a <br>, the browser's
// placeholder in an empty paragraph.
function isBlank(content: Element | DocumentFragment): boolean {
    return !hasWords(content) && !content.querySelector(kShowsWithoutText);
}

/**
 * Make sure `table` has a paragraph (or heading) right before it and right after it, adding empty
 * paragraphs where it does not.
 */
export function ensureParagraphOnEachSide(table: HTMLElement): void {
    const doc = table.ownerDocument;
    const emptyParagraph = () => {
        const p = doc.createElement("p");
        p.appendChild(doc.createElement("br"));
        return p;
    };
    if (!table.previousElementSibling?.matches(kBlockElementSelector))
        table.before(emptyParagraph());
    if (!table.nextElementSibling?.matches(kBlockElementSelector))
        table.after(emptyParagraph());
}

/**
 * Set up the tables in text in `container`: give each a paragraph above and below it (a saved page
 * has no empty paragraph below a table that ends the text, see removeUnusedParagraphsBelowTables),
 * handle the keys, pastes and format-button presses in their cells (handleCellEvents), and set
 * up dragging
 * them. Once per document, also guard the tables from
 * keys typed in the text around them, and refresh the tables' buttons when the focus moves.
 */
export function setupTablesInText(container: HTMLElement): void {
    const tables = container.querySelectorAll<HTMLElement>(
        `.${kTableInTextClass}`,
    );
    tables.forEach((table) => {
        ensureParagraphOnEachSide(table);
        setUpTableInTextEvents(table);
    });
    const doc = container.ownerDocument;
    if (!documentsWithTableGuard.has(doc)) {
        documentsWithTableGuard.add(doc);
        // Capture on the document, so that it runs before the box's CKEditor sees the key.
        doc.addEventListener("keydown", guardTablesInTextFromKey, true);
        // The library asks tableInTextMayShowItsButtons only as the pointer comes near a table, so
        // when the focus moves into or out of a table it has to be asked again.
        doc.addEventListener("focusin", () => refreshStructuralChrome(), true);
    }
}

const documentsWithTableGuard = new WeakSet<Document>();

/** What a key typed in the text around a table should do. See guardTablesInTextFromKey. */
type TableGuardDecision = "allow" | "block" | "deleteAroundTables";

/**
 * Decide what `key` (with Ctrl or the Windows key held if `withCommandKey`) should do to the text of
 * `editable` when the selection is `range`. A table in the text is deleted only through its own
 * Table menu, so:
 *
 * - Backspace at the start of the paragraph right after a table, and Delete at the end of the
 *   paragraph right before one, do nothing. Left to itself, the box's CKEditor selects the table on
 *   the first press and deletes it on the second.
 * - Backspace or Delete with a selection that takes in a table deletes the selected text but not
 *   the table ("deleteAroundTables").
 * - Anything else that would replace such a selection (typing, Enter, cut, paste) does nothing.
 */
export function decideTableGuard(
    editable: HTMLElement,
    range: Range,
    key: string,
    withCommandKey: boolean,
): TableGuardDecision {
    const isDeleteKey = key === "Backspace" || key === "Delete";
    if (range.collapsed) {
        if (!isDeleteKey) return "allow";
        const paragraph = paragraphOf(editable, range);
        if (!paragraph) return "allow";
        const backspace = key === "Backspace";
        const neighbor = backspace
            ? paragraph.previousElementSibling
            : paragraph.nextElementSibling;
        return !!neighbor?.classList.contains(kTableInTextClass) &&
            isAtEdgeOf(paragraph, range, backspace ? "start" : "end")
            ? "block"
            : "allow";
    }
    if (tablesTouchedBy(editable, range).length === 0) return "allow";
    if (isDeleteKey) return "deleteAroundTables";
    const replacesSelection =
        key === "Enter" ||
        (key.length === 1 && !withCommandKey) ||
        (withCommandKey && (key === "x" || key === "v")) ||
        // Shift+Insert pastes.
        (key === "Insert" && !withCommandKey);
    return replacesSelection ? "block" : "allow";
}

function guardTablesInTextFromKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    // Keys typed in a cell are the cell's business.
    if (!target || target.closest?.(`.${kTableInTextClass}`)) return;
    const editable = target.closest?.(".bloom-editable") as HTMLElement | null;
    if (!editable || tablesInTextOf(editable).length === 0) return;
    const selection = editable.ownerDocument.getSelection();
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const decision = decideTableGuard(
        editable,
        range,
        e.key,
        e.ctrlKey || e.metaKey,
    );
    if (decision === "allow") return;
    e.preventDefault();
    e.stopPropagation();
    if (decision === "deleteAroundTables")
        changeWithCkEditorSnapshots(editable, () =>
            deleteAllButTables(editable, range),
        );
}

/**
 * Make `change` to `editable`'s content between two undo snapshots of the box's CKEditor, so that
 * the editor counts it as an edit, for saving and for its undo.
 */
export function changeWithCkEditorSnapshots(
    editable: HTMLElement,
    change: () => void,
): void {
    const editor = getEditorOfBox(editable);
    editor?.fire("saveSnapshot");
    change();
    editor?.fire("saveSnapshot");
}

/**
 * Delete what `range` selects in `editable`'s text, except the tables in it, and leave the caret
 * where the selection started. Each table keeps a paragraph on each side.
 */
export function deleteAllButTables(editable: HTMLElement, range: Range): void {
    const doc = editable.ownerDocument;
    const tables = tablesTouchedBy(editable, range);
    // The parts of the selection between the tables. A selection that starts or ends inside a
    // table (in one of its cells) starts after it or ends before it.
    const parts: Range[] = [];
    let start: [Node, number] = [range.startContainer, range.startOffset];
    let tablesAfterStart = tables;
    if (tables[0]?.contains(range.startContainer)) {
        start = afterNode(tables[0]);
        tablesAfterStart = tables.slice(1);
    }
    tablesAfterStart.forEach((table) => {
        const part = doc.createRange();
        part.setStart(start[0], start[1]);
        part.setEndBefore(table);
        parts.push(part);
        start = afterNode(table);
    });
    const lastTable = tables[tables.length - 1];
    if (!lastTable?.contains(range.endContainer)) {
        const part = doc.createRange();
        part.setStart(start[0], start[1]);
        part.setEnd(range.endContainer, range.endOffset);
        parts.push(part);
    }
    // From the end, so that deleting one part does not move the boundaries of the ones before it.
    parts.reverse().forEach((part) => part.deleteContents());
    tables.forEach((table) => ensureParagraphOnEachSide(table));
    const selection = doc.getSelection();
    if (selection && parts.length > 0) {
        const caret = parts[parts.length - 1].cloneRange();
        caret.collapse(true);
        selection.removeAllRanges();
        selection.addRange(caret);
    }
}

/**
 * Whether the page's selection takes in a table in the text of a text box, wholly or partly (not
 * just text inside one of its cells). The top bar's Cut and Paste buttons refuse such a selection,
 * as Ctrl+X and Ctrl+V do (decideTableGuard).
 */
export function selectionTouchesTableInText(): boolean {
    const selection = document.getSelection();
    if (!selection || selection.rangeCount === 0) return false;
    const range = selection.getRangeAt(0);
    const editable = elementOf(range.commonAncestorContainer)?.closest(
        ".bloom-editable",
    ) as HTMLElement | null;
    return !!editable && tablesTouchedBy(editable, range).length > 0;
}

function afterNode(node: Node): [Node, number] {
    const parent = node.parentNode!;
    return [parent, Array.prototype.indexOf.call(parent.childNodes, node) + 1];
}

// The tables in `editable`'s text that `range` takes in, wholly or partly, in document order. A
// range that lies inside one cell does not count: that is an edit in the cell.
function tablesTouchedBy(editable: HTMLElement, range: Range): HTMLElement[] {
    const startCell = cellOf(range.startContainer);
    if (startCell && startCell === cellOf(range.endContainer)) return [];
    return tablesInTextOf(editable).filter((table) =>
        range.intersectsNode(table),
    );
}

function cellOf(node: Node): Element | null {
    return elementOf(node)?.closest(".bloom-cell") ?? null;
}

/**
 * Whether the caret `range` is at the start (or end) of `paragraph`'s text. Spaces between the
 * caret and the edge do not count: they do not show there, and the browser's Delete goes past
 * them to whatever comes next.
 */
export function isAtEdgeOf(
    paragraph: HTMLElement,
    range: Range,
    edge: "start" | "end",
): boolean {
    const between = paragraph.ownerDocument.createRange();
    between.selectNodeContents(paragraph);
    if (edge === "start")
        between.setEnd(range.startContainer, range.startOffset);
    else between.setStart(range.startContainer, range.startOffset);
    return /^[ \t\n\r]*$/.test(between.toString());
}

// The tables that already have the listeners. A WeakSet, so that nothing about it reaches the
// saved HTML and it does not keep the tables of pages we have left in memory.
const tablesWithCellListeners = new WeakSet<HTMLElement>();

/**
 * Keep the plain keys typed in a cell away from the handlers on the text box around the table.
 * Those handlers (the outer box's CKEditor, BloomField, long press) treat every key that reaches
 * them as typing in their own box: the outer CKEditor, for instance, runs its Enter command on top
 * of the Enter the table library has already handled, and the cell gets two new paragraphs.
 *
 * A key held with Ctrl, Alt or the Windows key goes on up, because page-wide shortcuts listen for it
 * on the document (Ctrl+V for pictures, Ctrl+Y for Redo, and others in bloomEditing.ts), except
 * Select All, which selects the cell's text. A paste into a cell puts in only text
 * (pasteTextOnlyIntoCell).
 *
 * Pressing the mouse on a cell's format button (StyleEditor's #formatButton) keeps the focus in the
 * cell. The table can take the focus (its tabindex), so without this the press moves the focus to
 * the table, the format button moves to the box around the table, and the click that would open
 * the cell's format dialog never reaches it.
 */
function handleCellEvents(table: HTMLElement): void {
    if (tablesWithCellListeners.has(table)) return;
    tablesWithCellListeners.add(table);
    table.addEventListener("mousedown", (e) => {
        if (e.target instanceof Element && e.target.closest("#formatButton"))
            e.preventDefault();
    });
    // The table library handles Enter in a cell by inserting a new paragraph at the caret, which
    // puts it inside the current paragraph. In other tables each cell's own CKEditor handles Enter
    // first; these cells have none, so the browser's own Enter, which splits the paragraph, is the
    // right one. A capture listener on the table runs before the library's listener on the same
    // table, and stopping the key here keeps it from the library.
    table.addEventListener(
        "keydown",
        (e) => {
            // The cells have no CKEditor, so Undo and Redo in a cell are the browser's own. Its
            // history is the whole page's, so it can also take back typing elsewhere; that is
            // accepted until Bloom's new undo replaces this. Stopping the key here, on the way
            // down, keeps it from the outer box's CKEditor, whose undo command is cancelled in a
            // table, and from Bloom's undo keys (undoKeys.ts leaves a table in text alone), leaving the browser to act on it.
            if (isUndoOrRedoKey(e)) {
                e.stopPropagation();
                return;
            }
            // Select All in a cell selects the cell's text. Left to go on up, it reaches the outer
            // box's CKEditor, whose Select All takes the whole box, tables and all.
            if (isSelectAllKey(e)) {
                const cellBox = (e.target as Element | null)?.closest?.(
                    ".bloom-editable",
                );
                if (cellBox && table.contains(cellBox)) {
                    e.preventDefault();
                    e.stopPropagation();
                    const range = table.ownerDocument.createRange();
                    range.selectNodeContents(cellBox);
                    const selection = table.ownerDocument.getSelection()!;
                    selection.removeAllRanges();
                    selection.addRange(range);
                }
                return;
            }
            if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.ctrlKey &&
                !e.altKey &&
                !e.metaKey
            )
                e.stopPropagation();
        },
        true,
    );
    const stopPlainKey = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        e.stopPropagation();
    };
    table.addEventListener("keydown", stopPlainKey);
    table.addEventListener("keypress", stopPlainKey);
    table.addEventListener("keyup", stopPlainKey);
    table.addEventListener("paste", pasteTextOnlyIntoCell, true);
}

/**
 * Paste only the text of what is on the clipboard into the text box of a cell of a table in text,
 * a paragraph for each line. These cells have no CKEditor, so a paste would otherwise be the
 * browser's own, which keeps the copied HTML as it was: a copy that took in a table would put that
 * table, ids and all, in the cell. The cells' text cannot be formatted, so the text is all that
 * belongs there. A clipboard with no text (a picture, say) is left to the other paste handlers.
 */
function pasteTextOnlyIntoCell(e: ClipboardEvent): void {
    const cellBox = (e.target as Element | null)?.closest?.(".bloom-editable");
    if (!cellBox?.closest(`.${kTableInTextClass}`)) return;
    const text = e.clipboardData?.getData("text/plain") ?? "";
    if (!text) return;
    e.preventDefault();
    e.stopPropagation();
    const doc = cellBox.ownerDocument;
    // Through execCommand, so that the browser's undo, which is the cells' undo, can take it back.
    // Copied paragraphs come as lines with blank lines between them, so a run of line ends is one
    // paragraph break.
    text.split(/(?:\r?\n)+/)
        .filter((line) => line !== "")
        .forEach((line, index) => {
            if (index > 0) doc.execCommand("insertParagraph");
            doc.execCommand("insertText", false, line);
        });
}
