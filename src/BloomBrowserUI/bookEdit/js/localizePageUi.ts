import $ from "jquery";
import "../../lib/jquery.i18n.custom"; // side-effect: adds .localize() to $.fn

/**
 * Put the UI language's text into the elements of the page being edited that have a data-i18n
 * key. A page's label (div.pageLabel) is left alone: it is the book's content, which is saved with
 * the page, and the label of a template's page is one that its author may have written. The Edit
 * tab hides it and shows it, translated, in the bar of controls above the page
 * (offerTemplatePageLabelAbovePage in bloomEditing.ts). See BL-17415.
 */
export function localizePageUi(root: HTMLElement): void {
    $(root).find("*[data-i18n]:not(.pageLabel)").localize();
}
