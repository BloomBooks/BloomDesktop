// The label of the page being edited: the page's .pageLabel element, which the Add Page dialog
// shows under the page when it comes from a template. A template's author may rename it, and then
// Bloom makes it contenteditable (HtmlDom.cs).

// The start of the l10n id of a page label that Bloom can translate.
export const kPageLabelL10nPrefix = "TemplateBooks.PageLabel.";

/**
 * The label of the page in this document, or undefined when it has none.
 */
export function getPageLabel(): HTMLElement | undefined {
    return document.getElementsByClassName("pageLabel")[0] as
        | HTMLElement
        | undefined;
}

/**
 * The label of the page in this document when the user may rename it (a page of a template), or
 * undefined when it has none or it may not be renamed.
 */
export function getEditablePageLabel(): HTMLElement | undefined {
    const label = getPageLabel();
    return label?.getAttribute("contenteditable") === "true"
        ? label
        : undefined;
}

/**
 * The text the user typed, in the form Bloom keeps for a page label: without the characters that a
 * Windows file name cannot hold (the label names the template page's thumbnail file) or that break
 * something else (#, % and line breaks, found through experimentation).
 */
function tidyPageLabelText(typed: string): string {
    return typed.replace(/[/\\*:?"<>|#%\r\n]/g, "");
}

/**
 * Give the page's label the text the user typed, tidied as tidyPageLabelText says, with a data-i18n
 * that matches the new text, so that the label is not replaced by the translation of the old one
 * when the page is next loaded (BL-5855). The text and the data-i18n change together, so that a
 * save at any moment gets the two that belong together.
 */
export function setPageLabelText(pageLabel: HTMLElement, typed: string): void {
    const tidied = tidyPageLabelText(typed);
    pageLabel.innerText = tidied;
    if (pageLabel.getAttribute("data-i18n")?.startsWith(kPageLabelL10nPrefix))
        pageLabel.setAttribute("data-i18n", kPageLabelL10nPrefix + tidied);
}
