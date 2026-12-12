import { getBloomPageElement, getPageIframeBody } from "../../../utils/shared";

/**
 * What the last Bloom page in the page frame, or the reader tool's switch, said about the book.
 * This lasts for one book: Bloom reloads the toolbox when the Edit tab shows another book
 * (EditingView, where AreToolboxAndOuterFrameCurrent is false).
 */
const lastAnswer = { leveled: false, decodable: false };

/**
 * Whether the book being edited is a leveled reader (or a decodable one). The page being edited
 * is the record of that: its body carries a copy of the classes of the book's body, and the
 * reader tool's switch changes both.
 *
 * While Bloom loads a page into the page frame (another page, or the same one again, as it does
 * after the Leveled Reader saves the level of a new book, EditingModel.EnsureLevelAttrCorrect),
 * the frame holds a document with no Bloom page in it, whose body has none of the book's classes.
 * A panel that renders then, because a request that it made came back, would show a leveled book
 * as "Book is not Leveled", with its controls hidden, until the page is ready. So while the frame
 * holds a body without the class and without a Bloom page, this answers what was last said, and
 * false when nothing has been said yet.
 */
export function isReaderToolEnabledOnCurrentPage(
    isForLeveled: boolean,
): boolean {
    const kind = isForLeveled ? "leveled" : "decodable";
    const enabled = !!getPageIframeBody()?.classList.contains(`${kind}-reader`);
    if (enabled || getBloomPageElement()) lastAnswer[kind] = enabled;
    return lastAnswer[kind];
}

/**
 * Make the page being edited show the book as a leveled reader (or a decodable one), or not, as
 * the reader tool's switch does. This changes only the page; the caller tells the server. It
 * also records the choice, which counts even while the page frame holds no Bloom page and the
 * class goes onto a document that is about to be replaced.
 */
export function setReaderToolEnabledOnCurrentPage(
    isForLeveled: boolean,
    enabled: boolean,
): void {
    const kind = isForLeveled ? "leveled" : "decodable";
    getPageIframeBody()?.classList.toggle(`${kind}-reader`, enabled);
    lastAnswer[kind] = enabled;
}

export function isReaderToolTurnedOff(isForLeveled: boolean): boolean {
    return !isReaderToolEnabledOnCurrentPage(isForLeveled);
}

/**
 * Put the level, the stage, and the number the xmatter shows onto the page body, where a
 * stylesheet can see them. A branding such as ABC-Reader draws its grade circle from
 * data-leveledreaderlevel, so the page must carry what the user has just chosen, not what the
 * book had when the page loaded. The book itself gets the same values from the server
 * (Book.SetIsLeveled, Book.AddReaderBodyAttributes and BookData).
 *
 * Take both numbers, because a book can be a leveled reader and a decodable reader at once, and
 * turning one of them off then has to fall back to the other. A kind the book is not records 0.
 * (BL-16775)
 */
export function updateReaderNumbersOnCurrentPage(
    levelNumber: number,
    stageNumber: number,
): void {
    const page = getPageIframeBody();
    if (!page) return;
    const leveledOn = isReaderToolEnabledOnCurrentPage(true);
    const decodableOn = isReaderToolEnabledOnCurrentPage(false);
    page.setAttribute(
        "data-leveledreaderlevel",
        (leveledOn ? levelNumber : 0).toString(),
    );
    page.setAttribute(
        "data-decodablestage",
        (decodableOn ? stageNumber : 0).toString(),
    );

    // The xmatter shows the number through this field. Keep the page in step, so the user sees
    // the change without having to leave the page and come back. The stage wins over the level
    // when the book is both, which is the order BookData.UpdateToolRelatedDataFromBookInfo
    // applies on the server.
    let text = "";
    if (leveledOn) text = levelNumber.toString();
    if (decodableOn) text = stageNumber.toString();
    page.querySelectorAll('[data-book="levelOrStageNumber"]').forEach((e) => {
        e.textContent = text;
    });
}
