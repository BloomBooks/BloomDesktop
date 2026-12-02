// Helpers shared by the tests of tables in the text of a text box.

import { kTableInTextClass } from "./tableInTextConstants";

/** The element with this id, which the test's page must have. */
export function element(id: string): HTMLElement {
    const result = document.getElementById(id);
    if (!result)
        throw new Error(`test setup is broken: no element with id ${id}`);
    return result;
}

/** A caret at `offset` characters into the text of the paragraph with this id. */
export function caretIn(paragraphId: string, offset: number): Range {
    const range = document.createRange();
    range.setStart(element(paragraphId).firstChild!, offset);
    range.collapse(true);
    return range;
}

/**
 * The children of the editable whose id is "text", with a table shown as [table] and a paragraph
 * as its text.
 */
export function childrenOfText(): string[] {
    return Array.from(element("text").children).map((child) =>
        child.classList.contains(kTableInTextClass)
            ? "[table]"
            : `${child.tagName}:${child.textContent}`,
    );
}
