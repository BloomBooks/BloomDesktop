// Keeping what a person types into a box while its CKEditor is still loading (BL-17022).
//
// CKEDITOR.inline() returns before its editor is ready. At that moment it takes a copy of the box's
// content (`editor.setData(element.getHtml(), null, true)` in ckeditor.js), and when the editor has
// loaded its config, language file and plugins, the "loaded" handler that inline() registered
// writes that copy back into the box (`editor.setData(editor.getData(1))`). Anything typed in
// between would be replaced by what the box held when the page opened. A slow machine makes that
// window a second or two wide.
//
// inline() registers its handler at priority 10000, so a handler at the default priority runs
// first. Ours refreshes the editor's copy from the box, with the same call inline() uses, so the
// rewrite writes back what the person typed. The rewrite still replaces the box's nodes, which
// loses the caret, or the stretch of text the person selected (with Ctrl+A, say). So before
// refreshing the copy we put a marker element at the caret, or one at each end of the selection;
// the rewrite carries them through like any other markup, and once the editor is ready
// (instanceReady fires at the end of that same handler, before any further keystroke) we put the
// caret or the selection back where the markers are and remove them. Left in the new nodes
// wherever the browser chooses, a selection can land before a picture at the start of the box,
// where nothing typed goes in (BL-17593). Marking the caret in the markup, rather than recording
// a position, means we need not predict how CKEditor's rewrite tidies the markup (it drops some
// whitespace, for instance).
//
// The marker is made the way CKEditor makes its own bookmarks, which its parser keeps; Bloom turns
// CKEditor's content filter off (allowedContent in lib/ckeditor/config.js), so nothing strips it.
// CKEditor takes no undo snapshot until it is ready, and our instanceReady listener is registered
// before the undo plugin's, so no snapshot ever holds the marker.

/** The part of a CKEditor instance this module uses. */
export interface ILoadingCkEditor {
    on(
        eventName: string,
        listener: () => void,
        scope?: unknown,
        listenerData?: unknown,
        priority?: number,
    ): unknown;
    setData(data: string, options: null, internal: boolean): void;
}

/** The attribute that tells our caret marker apart from any CKEditor bookmark. */
const kCaretMarkerAttribute = "data-bloom-caret-marker";

/**
 * Make sure that whatever `element` holds when `editor` finishes loading, which may include text
 * typed after CKEDITOR.inline(), is what the editor starts with, and that the caret stays put.
 * Call it straight after CKEDITOR.inline(element).
 */
export function keepTypingWhenCkEditorLoads(
    editor: ILoadingCkEditor,
    element: HTMLElement,
): void {
    let selectionWasInBox = false;
    // While an input method composes a word: where the word starts, and the letters it shows but
    // has not committed yet. The start is a live range, so the DOM keeps it in place as the letters
    // go in, and it holds even if the person moves the caret within the word.
    let composition: { start: Range; letters: string } | undefined;
    const noteComposition = (event: CompositionEvent) => {
        if (event.type === "compositionstart") {
            const selection = element.ownerDocument.getSelection();
            if (!selection || selection.rangeCount === 0) return;
            const start = selection.getRangeAt(0).cloneRange();
            start.collapse(true);
            composition = { start, letters: "" };
        } else if (event.type === "compositionupdate") {
            if (composition) composition.letters = event.data;
        } else {
            composition = undefined;
        }
    };
    const compositionEvents = [
        "compositionstart",
        "compositionupdate",
        "compositionend",
    ] as const;
    compositionEvents.forEach((name) =>
        element.addEventListener(name, noteComposition),
    );
    editor.on("loaded", () => {
        if (composition?.letters)
            dropUncommittedComposition(
                element,
                composition.start,
                composition.letters,
            );
        selectionWasInBox = markSelectionIn(element);
        editor.setData(element.innerHTML, null, true);
    });
    editor.on("instanceReady", () => {
        if (selectionWasInBox) restoreSelectionIn(element);
        selectionWasInBox = false;
        composition = undefined;
        compositionEvents.forEach((name) =>
            element.removeEventListener(name, noteComposition),
        );
    });
}

/**
 * If the document's selection is inside `element`, put a marker element at its anchor (where the
 * person started selecting) and one at its focus (where they stopped), or only an anchor marker
 * for a caret, and return true. A position directly in a box that holds paragraphs (between two of
 * them, say) gets no marker, because there CKEditor would wrap the marker in a paragraph of its
 * own. So an end of a stretch of selected text that sits there is first moved into the paragraph
 * beside it: Bloom's own Ctrl+A in a box that holds a picture puts both ends there
 * (onSelectAllKeyDown in inlineImageInteractions.ts). A caret there, or a stretch whose ends cannot
 * both be marked, gets no marker; it still counts as in the box, and restoreSelectionIn() puts the
 * caret at the end.
 */
function markSelectionIn(element: HTMLElement): boolean {
    const selection = element.ownerDocument.getSelection();
    if (!selection || selection.rangeCount === 0) return false;
    const range = selection.getRangeAt(0);
    if (
        !element.contains(range.startContainer) ||
        !element.contains(range.endContainer)
    )
        return false;
    const start = range.collapsed
        ? { node: range.startContainer, offset: range.startOffset }
        : moveIntoParagraph(
              element,
              range.startContainer,
              range.startOffset,
              "start",
          );
    const end = range.collapsed
        ? undefined
        : moveIntoParagraph(
              element,
              range.endContainer,
              range.endOffset,
              "end",
          );
    if (!canMark(element, start.node) || (end && !canMark(element, end.node)))
        return true;
    // A selection made backwards (Shift+Left, say) has its anchor at the end.
    const backward =
        !!end &&
        selection.anchorNode === range.endContainer &&
        selection.anchorOffset === range.endOffset;
    // The end first, so that the marker at the start does not change the offset of the end.
    if (end) insertMarkerAt(element, end, backward ? "anchor" : "focus");
    insertMarkerAt(element, start, backward ? "focus" : "anchor");
    return true;
}

/**
 * Whether a marker can go at a position in `container`: anywhere but directly in a box that holds
 * paragraphs.
 */
function canMark(element: HTMLElement, container: Node): boolean {
    const host =
        container.nodeType === Node.TEXT_NODE
            ? container.parentNode
            : container;
    return !(
        host === element && element.querySelector(":scope > p, :scope > div")
    );
}

/**
 * A position directly in the box just before a paragraph (for the start of a selection) or just
 * after one (for its end), moved to the same place inside that paragraph. Any other position is
 * returned as it is.
 */
function moveIntoParagraph(
    element: HTMLElement,
    node: Node,
    offset: number,
    side: "start" | "end",
): { node: Node; offset: number } {
    if (node !== element) return { node, offset };
    const paragraph =
        side === "start"
            ? element.childNodes[offset]
            : element.childNodes[offset - 1];
    if (paragraph?.nodeName !== "P") return { node, offset };
    return {
        node: paragraph,
        offset: side === "start" ? 0 : paragraph.childNodes.length,
    };
}

/**
 * Put a marker of the given end of the selection at a position in `element`, made the way CKEditor
 * makes its own bookmarks.
 */
function insertMarkerAt(
    element: HTMLElement,
    position: { node: Node; offset: number },
    role: "anchor" | "focus",
): void {
    const marker = element.ownerDocument.createElement("span");
    marker.setAttribute("data-cke-bookmark", "1");
    marker.setAttribute(kCaretMarkerAttribute, role);
    marker.style.display = "none";
    marker.innerHTML = "&nbsp;";
    const range = element.ownerDocument.createRange();
    range.setStart(position.node, position.offset);
    range.insertNode(marker);
}

/**
 * Take out of `element` the letters an input method is showing, but has not committed, from
 * `start`, where its word began, and put the caret there. CKEditor's rewrite would turn them into
 * ordinary text, and the word the person then chooses would go in beside them; without them, the
 * chosen word goes in where the composition was.
 */
function dropUncommittedComposition(
    element: HTMLElement,
    start: Range,
    letters: string,
): void {
    // The word began in a text node, or, in an empty paragraph, where the browser then put a new
    // text node to hold the letters.
    let node: Node | undefined = start.startContainer;
    let offset = start.startOffset;
    if (node.nodeType !== Node.TEXT_NODE) {
        node = node.childNodes[offset];
        offset = 0;
    }
    if (
        !node ||
        node.nodeType !== Node.TEXT_NODE ||
        !element.contains(node) ||
        !(node as Text).data.startsWith(letters, offset)
    )
        return;
    (node as Text).deleteData(offset, letters.length);
    element.ownerDocument.getSelection()!.collapse(node, offset);
}

/**
 * Put the caret, or the stretch of selected text with its anchor and focus as they were, where
 * markSelectionIn() left its markers, and remove the markers, joining the text on either side of
 * each again. If there is no anchor marker (the editor's markup came from somewhere else, or the
 * caret was between paragraphs), the caret goes to the end of the box, where the person was most
 * likely typing.
 */
function restoreSelectionIn(element: HTMLElement): void {
    // The markers come out in the order they stand in the box. Taking one out can join the text
    // before it to the text after it, and a later one stays where it is in that joined text.
    const positions = new Map<string, { node: Node; offset: number }>();
    element
        .querySelectorAll(`[${kCaretMarkerAttribute}]`)
        .forEach((marker) =>
            positions.set(
                marker.getAttribute(kCaretMarkerAttribute)!,
                takeOutMarker(marker),
            ),
        );
    const selection = element.ownerDocument.getSelection()!;
    const anchor = positions.get("anchor");
    if (!anchor) {
        selection.collapse(element, element.childNodes.length);
        return;
    }
    const focus = positions.get("focus") ?? anchor;
    selection.setBaseAndExtent(
        anchor.node,
        anchor.offset,
        focus.node,
        focus.offset,
    );
}

/**
 * Remove a marker, joining the text on either side of it again, and return the position where it
 * was.
 */
function takeOutMarker(marker: Element): { node: Node; offset: number } {
    const before = marker.previousSibling;
    const after = marker.nextSibling;
    const parent = marker.parentNode!;
    const index = Array.prototype.indexOf.call(parent.childNodes, marker);
    marker.remove();
    if (before?.nodeType === Node.TEXT_NODE) {
        const beforeText = before as Text;
        const offset = beforeText.length;
        if (after?.nodeType === Node.TEXT_NODE) {
            beforeText.appendData((after as Text).data);
            after.remove();
        }
        return { node: beforeText, offset };
    }
    if (after?.nodeType === Node.TEXT_NODE) return { node: after, offset: 0 };
    return { node: parent, offset: index };
}
