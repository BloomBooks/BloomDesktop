// Names and small helpers for tables in the text of a text box: a bloom-table that sits between
// the paragraphs of one language's text box, and whose cells hold text boxes of their own. Code that
// cannot import the table modules without an import cycle, or without loading the table library,
// needs them, such as editableDivUtils.ts, bloomEditing.ts and OverflowChecker.ts.

// The class of a bloom-table that sits in the text of a bloom-editable, between its paragraphs,
// rather than filling a page-layout section or a canvas element.
export const kTableInTextClass = "bloom-tableInText";

// Put on the second half of a paragraph that a table split, so that Bloom can tell it from a
// paragraph that has no indent because the person chose "Do Not Indent This Paragraph".
export const kSplitByTableClass = "bloom-splitByTable";

/**
 * The empty paragraph at the end of `box` that comes right after a table in text, if there is one
 * and nothing has been typed in it. Such a paragraph gives the user somewhere to type below a table
 * that ends the text; removeUnusedParagraphsBelowTables takes it out of the page Bloom saves.
 */
export function unusedParagraphBelowLastTable(
    box: HTMLElement,
): HTMLElement | undefined {
    // The last child that is part of the text: Bloom's editing controls, such as the box's format
    // button, do not count. Anything else after the paragraph, such as a heading or another table,
    // means the text does not end there.
    let last = box.lastElementChild;
    while (last?.classList.contains("bloom-ui"))
        last = last.previousElementSibling;
    if (
        last?.tagName !== "P" ||
        !last.previousElementSibling?.classList.contains(kTableInTextClass)
    ) {
        return undefined;
    }
    // A <br> is what keeps an empty paragraph one line high; a span may be left empty by
    // the editor. Anything else, such as a picture or a Shift+Enter line break (a
    // bloom-linebreak span), is content. A class is the author's choice
    // too, such as Do Not Indent This Paragraph, which the next session should keep, except on
    // the second half of a split, whose classes the split put there.
    const isEmpty =
        (last.textContent ?? "").trim() === "" &&
        !last.querySelector(":not(br, span), span.bloom-linebreak") &&
        (last.classList.length === 0 ||
            last.classList.contains(kSplitByTableClass));
    return isEmpty ? (last as HTMLElement) : undefined;
}

/**
 * Remove from each text box in `root` the empty paragraph below a table that ends its text
 * (unusedParagraphBelowLastTable), so that a saved page does not have it. A reader would show it
 * as a line of nothing below the table, and give the box a scroll bar when the table reaches the
 * bottom of the box. For the page that Bloom saves, never the page being edited.
 */
export function removeUnusedParagraphsBelowTables(root: HTMLElement): void {
    root.querySelectorAll<HTMLElement>(".bloom-editable").forEach((box) =>
        unusedParagraphBelowLastTable(box)?.remove(),
    );
}

/** The element `node` is, or for a text node the element it is in. */
export function elementOf(node: Node): Element | null {
    return node.nodeType === Node.ELEMENT_NODE
        ? (node as Element)
        : node.parentElement;
}

/** The tables in `box`'s own text, in order. */
export function tablesInTextOf(box: HTMLElement): HTMLElement[] {
    return Array.from(
        box.querySelectorAll<HTMLElement>(`:scope > .${kTableInTextClass}`),
    );
}

/**
 * Whether the selection in `doc` starts or ends in a table in text, or, given `box`, in a table in
 * `box`'s own text.
 */
export function selectionIsInTableInText(
    doc: Document,
    box?: HTMLElement,
): boolean {
    const selection = doc.getSelection();
    return [selection?.anchorNode, selection?.focusNode].some((node) => {
        const table = node && elementOf(node)?.closest(`.${kTableInTextClass}`);
        return !!table && (!box || table.parentElement === box);
    });
}
