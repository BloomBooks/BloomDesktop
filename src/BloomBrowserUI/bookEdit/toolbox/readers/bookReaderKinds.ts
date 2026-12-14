import { useSyncExternalStore } from "react";
import { postBoolean } from "../../../utils/bloomApi";
import { getPageIframeBody } from "../../../utils/shared";

/**
 * Whether the book being edited is a leveled reader and whether it is a decodable reader.
 *
 * The record of these is the classes "leveled-reader" and "decodable-reader" on the body of the
 * book itself, on the server. This module holds the toolbox's copy, for the life of the toolbox
 * document:
 * - The toolbox fills it once, from the reply to toolbox/bookToolState, before it offers any
 *   tool, so no panel can render before it is known. Bloom loads the toolbox document afresh
 *   for each visit to the Edit tab, and so for each book.
 * - After that, only the reader tools' switches change it (setBookIsReader), and they tell the
 *   server. Anything else that changes the book's classes while a toolbox is loaded leaves this
 *   copy out of date until the toolbox is next loaded.
 * - The page being edited is never read for it. While Bloom loads a page, the page frame holds a
 *   document without the book's classes; reading the page then would make a reader book look
 *   like it is not one (BL-17436, BL-17112). Instead the page is written from this copy.
 */
type ReaderKinds = { leveled: boolean; decodable: boolean };

let bookIs: ReaderKinds | undefined;
const listeners = new Set<() => void>();

// The switches' POSTs, each sent only after the one before it has come back. The server takes
// requests waiting for its lock in no particular order, so two quick flips of a switch sent
// together could reach the book in the wrong order, and the book would keep the first click.
let switchPostsInOrder: Promise<unknown> = Promise.resolve();

function kindOf(isForLeveled: boolean): keyof ReaderKinds {
    return isForLeveled ? "leveled" : "decodable";
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/**
 * Fill the toolbox's copy from what the server said when the toolbox loaded. Tests also call this
 * to set the book up.
 */
export function initializeBookReaderKinds(kinds: ReaderKinds): void {
    setBookIs(kinds);
}

function setBookIs(kinds: ReaderKinds): void {
    bookIs = { ...kinds };
    listeners.forEach((listener) => listener());
}

/** Whether the book being edited is a leveled reader (or a decodable one). */
export function isBookAReader(isForLeveled: boolean): boolean {
    if (!bookIs)
        throw new Error(
            "Something asked whether the book is a reader before the toolbox heard from the server (initializeBookReaderKinds).",
        );
    return bookIs[kindOf(isForLeveled)];
}

/** isBookAReader for a React component, which re-renders when a switch changes the answer. */
export function useIsBookAReader(isForLeveled: boolean): boolean {
    return useSyncExternalStore(subscribe, () => isBookAReader(isForLeveled));
}

/**
 * What a reader tool's switch does: make the book a leveled reader (or a decodable one), or not.
 * This updates the toolbox's copy, so the panels re-render, puts the change on the page being
 * edited, and tells the server, which changes the book's body (Book.SetIsLeveled and
 * Book.SetIsDecodable). Nothing automatically copies the page body's classes back up to the
 * book's body.
 */
export function setBookIsReader(
    isForLeveled: boolean,
    enabled: boolean,
    levelNumber: number,
    stageNumber: number,
): void {
    const kind = kindOf(isForLeveled);
    setBookIs({ ...bookIs!, [kind]: enabled });
    applyBookReaderStateToPage(levelNumber, stageNumber);
    switchPostsInOrder = switchPostsInOrder.then(() =>
        postBoolean(`toolbox/${kind}`, enabled),
    );
}

/**
 * Put what the book is onto the page being edited: the reader classes on the body, the level and
 * the stage, and the number the xmatter shows. A stylesheet can see all of these; a branding
 * such as ABC-Reader draws its grade circle from data-leveledreaderlevel, so the page must carry
 * what the user has just chosen, not what the book had when the page loaded. The book itself
 * gets the same values from the server (Book.SetIsLeveled, Book.AddReaderBodyAttributes and
 * BookData).
 *
 * This takes both numbers, because a book can be a leveled reader and a decodable reader at
 * once, and turning one of them off then has to fall back to the other. A kind the book is not
 * records 0. (BL-16775)
 *
 * It writes only what differs from what the page has, because code watching the page for changes
 * (pageSnapshot.ts) sees every write.
 */
export function applyBookReaderStateToPage(
    levelNumber: number,
    stageNumber: number,
): void {
    const page = getPageIframeBody();
    if (!page) return;
    const leveledOn = isBookAReader(true);
    const decodableOn = isBookAReader(false);
    if (page.classList.contains("leveled-reader") !== leveledOn)
        page.classList.toggle("leveled-reader", leveledOn);
    if (page.classList.contains("decodable-reader") !== decodableOn)
        page.classList.toggle("decodable-reader", decodableOn);
    setAttributeIfDifferent(
        page,
        "data-leveledreaderlevel",
        (leveledOn ? levelNumber : 0).toString(),
    );
    setAttributeIfDifferent(
        page,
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
        if (e.textContent !== text) e.textContent = text;
    });
}

/**
 * Called when a page is ready. The server builds each page with a copy of the book body's
 * classes, so a page agrees with the toolbox's copy, except one that the server built before a
 * switch changed the book and that arrived after. Such a page gets the switch's change.
 */
export function reconcilePageWithBookReaderKinds(
    levelNumber: number,
    stageNumber: number,
): void {
    const page = getPageIframeBody();
    if (!page) return;
    if (
        page.classList.contains("leveled-reader") !== isBookAReader(true) ||
        page.classList.contains("decodable-reader") !== isBookAReader(false)
    )
        applyBookReaderStateToPage(levelNumber, stageNumber);
}

function setAttributeIfDifferent(
    element: HTMLElement,
    name: string,
    value: string,
): void {
    if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}
