// Names and small helpers for tables inserted into the text of a text box (see
// docs/insert-table/README.md) that code which cannot import the table modules without an import
// cycle, or without loading the table library, also needs, such as tableEditing.ts, editableDivUtils.ts,
// bloomEditing.ts and OverflowChecker.ts.

// The class of a bloom-table that sits in the text of a bloom-editable, between its paragraphs,
// rather than filling a page-layout section or a canvas element.
export const kTableInTextClass = "bloom-tableInText";

// Put on the second half of a paragraph that a table split (placeBetweenParagraphs in
// tablesInText.ts), so that rejoinSplitParagraph can tell it from a paragraph that has no indent
// because the person chose "Do Not Indent This Paragraph".
export const kSplitByTableClass = "bloom-splitByTable";

/**
 * The empty paragraph at the end of `box` that comes right after a table in text, if there is one
 * and nothing has been typed in it. ensureParagraphOnEachSide in tablesInText.ts adds it so that
 * the user has somewhere to type below a table that ends the text; setupTablesInText adds it each
 * time a page is opened, and removeUnusedParagraphsBelowTables takes it out of the page Bloom saves.
 */
export function unusedParagraphBelowLastTable(
    box: HTMLElement,
): HTMLElement | undefined {
    // The last paragraph or heading; other children, such as the box's format button, do not
    // count. A heading after the paragraph means the text does not end there.
    let last = box.lastElementChild;
    while (last && !/^(P|H[1-6])$/.test(last.tagName))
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

/**
 * Whether the table library may show its buttons (add a row or column, the table and row and
 * column menus) on `table` now. A table in a box's text shows them only while it is selected, that
 * is, while the focus is in it: in a cell's text, or on a cell the library has selected, which it
 * gives the focus. (The library leaves a cell marked selected after the focus has gone elsewhere,
 * so that mark is no sign that the table is still selected.) The buttons sit just
 * outside the table, over the lines of text above and below it, so showing them whenever the
 * pointer comes near would put them in the way of clicking that text. Every other table shows them
 * as the library decides.
 */
export function tableInTextMayShowItsButtons(table: HTMLElement): boolean {
    if (!table.classList.contains(kTableInTextClass)) return true;
    const active = table.ownerDocument.activeElement;
    return !!active && table.contains(active);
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
 * After something has rewritten `box`'s content from HTML, put `liveTables` (from tablesInTextOf
 * before the rewrite) back in place of the copies the HTML made. Tables have no id, so they are
 * matched by their order in the box. A box that had no live tables, such as an empty scratch div
 * that Talking Book fills with CKEditor's data, has nothing to keep and takes the HTML as it is.
 */
export function putBackLiveTables(
    box: HTMLElement,
    liveTables: HTMLElement[],
): void {
    if (liveTables.length === 0) return;
    const copies = tablesInTextOf(box);
    if (copies.length !== liveTables.length)
        throw new Error(
            `The new content of the text box has ${copies.length} tables, but it had ${liveTables.length}`,
        );
    copies.forEach((copy, index) => {
        if (copy !== liveTables[index]) copy.replaceWith(liveTables[index]);
    });
}
