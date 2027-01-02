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
// loses the caret, or the text the person selected: a selection whose nodes are replaced shrinks to
// a caret at the start of the box, so Ctrl+A, then Delete and typing, would delete only the first
// letter and put the new text before the old (BL-17658). So before refreshing the copy we put a
// marker element at the caret, or one at each end of the selection; the rewrite carries them
// through like any other markup, and once the editor is ready (instanceReady fires at the end of
// that same handler, before any further keystroke) we put the caret or the selection where the
// markers are and remove them. Marking the selection in the markup, rather than recording a
// position, means we need not predict how CKEditor's rewrite tidies the markup (it drops some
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

/**
 * The attribute that tells our markers apart from any CKEditor bookmark. Its value says what the
 * marker stands for: the start of a selection (or the caret), or its end.
 */
const kMarkerAttribute = "data-bloom-caret-marker";
type MarkerRole = "start" | "end";

/**
 * What markSelectionIn() found: whether the selection was made from right to left, so that its
 * focus is at its start (false for a caret).
 */
interface IMarkedSelection {
    backward: boolean;
}

/**
 * Make sure that whatever `element` holds when `editor` finishes loading, which may include text
 * typed after CKEDITOR.inline(), is what the editor starts with, and that the caret, or the text
 * the person selected, stays put. Call it straight after CKEDITOR.inline(element).
 */
export function keepTypingWhenCkEditorLoads(
    editor: ILoadingCkEditor,
    element: HTMLElement,
): void {
    // Set when the selection was in the box as the editor loaded.
    let marked: IMarkedSelection | undefined;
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
        marked = markSelectionIn(element);
        editor.setData(element.innerHTML, null, true);
    });
    editor.on("instanceReady", () => {
        if (marked) restoreSelectionIn(element, marked.backward);
        composition = undefined;
        compositionEvents.forEach((name) =>
            element.removeEventListener(name, noteComposition),
        );
    });
}

/**
 * If the document's selection is inside `element`, put marker elements there and say which way the
 * selection was made; otherwise return undefined. A marker goes at a caret, or one at each end of a
 * stretch of selected text. A caret that sits directly in a box that holds paragraphs (between two
 * of them, say) gets no marker, because there CKEditor would wrap the marker in a paragraph of its
 * own; it still counts as in the box, and
 * restoreSelectionIn() puts it at the end. An end of a selection that sits there, as both ends of
 * Ctrl+A's selection can, is first moved into the nearest paragraph within the selection, which
 * leaves the same text selected. A selection with an end that has no such paragraph gets no
 * markers, like a caret between paragraphs.
 */
function markSelectionIn(element: HTMLElement): IMarkedSelection | undefined {
    const selection = element.ownerDocument.getSelection();
    if (!selection || selection.rangeCount === 0) return undefined;
    const range = selection.getRangeAt(0);
    if (
        !element.contains(range.startContainer) ||
        !element.contains(range.endContainer)
    )
        return undefined;
    if (range.collapsed) {
        if (!isBetweenBlocks(element, range.startContainer))
            insertMarker(range, "start");
        return { backward: false };
    }
    const start = range.cloneRange();
    start.collapse(true);
    const end = range.cloneRange();
    end.collapse(false);
    // A selection of nothing but the whitespace before the first paragraph or after the last has
    // an end with no paragraph to move into; treat it as a caret between paragraphs.
    if (
        !moveIntoBlock(element, start, true) ||
        !moveIntoBlock(element, end, false)
    )
        return { backward: false };
    // The end first: a marker put in at the start would split the text that the end is in.
    insertMarker(end, "end");
    insertMarker(start, "start");
    return {
        backward:
            selection.focusNode === range.startContainer &&
            selection.focusOffset === range.startOffset,
    };
}

/** Whether a boundary in `container` sits directly in `element` among its paragraphs. */
function isBetweenBlocks(element: HTMLElement, container: Node): boolean {
    const host =
        container.nodeType === Node.TEXT_NODE
            ? container.parentNode
            : container;
    return host === element && Array.from(element.childNodes).some(isBlock);
}

/** Whether `node` is one of the paragraphs that a box can hold. */
function isBlock(node: Node): boolean {
    return node.nodeName === "P" || node.nodeName === "DIV";
}

/**
 * If the collapsed range `boundary` sits directly in `element` among its paragraphs, move it to the
 * start of the first paragraph after it (`forward`) or to the end of the last one before it.
 * Return false if there is no such paragraph, so the boundary is still among the paragraphs.
 */
function moveIntoBlock(
    element: HTMLElement,
    boundary: Range,
    forward: boolean,
): boolean {
    const container = boundary.startContainer;
    if (!isBetweenBlocks(element, container)) return true;
    const children = Array.from(element.childNodes);
    const index =
        container === element
            ? boundary.startOffset
            : children.indexOf(container as ChildNode);
    const block = forward
        ? children.slice(index).find(isBlock)
        : children.slice(0, index).reverse().find(isBlock);
    if (!block) return false;
    boundary.setStart(block, forward ? 0 : block.childNodes.length);
    boundary.collapse(true);
    return true;
}

/** Put a marker for `role` at the collapsed range `at`. */
function insertMarker(at: Range, role: MarkerRole): void {
    const marker = at.startContainer.ownerDocument!.createElement("span");
    marker.setAttribute("data-cke-bookmark", "1");
    marker.setAttribute(kMarkerAttribute, role);
    marker.style.display = "none";
    marker.innerHTML = "&nbsp;";
    at.insertNode(marker);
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
 * Put the caret, or the selection, where markSelectionIn() left its markers, and remove the
 * markers, joining the text on either side of each again. If there is no marker (the editor's
 * markup came from somewhere else, or the caret was between paragraphs), the caret goes to the end
 * of the box, where the person was most likely typing. If only one end of a selection kept its
 * marker, the caret goes there. A selection that was made from right to left (`backward`) is put
 * back that way, so that Shift and an arrow key go on moving the same end.
 */
function restoreSelectionIn(element: HTMLElement, backward: boolean): void {
    const findMarker = (role: MarkerRole) =>
        element.querySelector(`[${kMarkerAttribute}="${role}"]`);
    const startMarker = findMarker("start");
    const endMarker = findMarker("end");
    const range = element.ownerDocument.createRange();
    const first = startMarker ?? endMarker;
    if (first) {
        // A Range is live, so taking out the end marker afterwards, which may join the text that
        // the start is in to the text after it, leaves the start where it belongs.
        range.setStart(...takeOutMarker(first));
        range.collapse(true);
        if (startMarker && endMarker) range.setEnd(...takeOutMarker(endMarker));
    } else {
        range.selectNodeContents(element);
        range.collapse(false);
    }
    const start = [range.startContainer, range.startOffset] as const;
    const end = [range.endContainer, range.endOffset] as const;
    const [anchor, focus] = backward ? [end, start] : [start, end];
    element.ownerDocument.getSelection()!.setBaseAndExtent(...anchor, ...focus);
}

/**
 * Remove `marker`, joining the text on either side of it again, and return the position where it
 * was.
 */
function takeOutMarker(marker: Element): [Node, number] {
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
        return [beforeText, offset];
    }
    if (after?.nodeType === Node.TEXT_NODE) return [after, 0];
    return [parent, index];
}
