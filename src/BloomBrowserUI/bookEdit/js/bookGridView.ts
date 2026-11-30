// Shows the rest of the book around the page being edited, laid out in spreads the way the
// finished book will be read: usually the front cover alone on the right, then each left page
// beside its facing right page, as many spreads per row as fit, with further rows above and below.
// Calendars and books sized for a screen are grouped differently; see bookGridLayout.ts.
//
// Only the page being edited is editable. Every other page is a read-only rendering in its own
// iframe, so none of the editing code (which assumes this document holds exactly one .bloom-page)
// can see it. Clicking one of those pages makes it the page being edited.
//
// A book can have hundreds of pages, so the grid lays out only the pages near the page being edited
// (see getPagesToShow()), and of those a page is rendered only while it is on or near the screen;
// the rest are empty boxes of the right size.

import $ from "jquery";
import { get, post } from "../../utils/bloomApi";
import {
    getWorkspaceBundleExports,
    tryGetWorkspaceBundleExports,
} from "./workspaceFrames";
import { postPageClicked } from "../pageThumbnailList/postPageClicked";
import {
    getIndexOfPageAfterBlankPage,
    getPagesToShow,
    getSpreadShape,
    type IPageRange,
    type ISpreadShape,
    isBlankPageShown,
    isLaidOutRightToLeft,
    kRowGap,
    kSpreadGap,
    makeGridLayout,
} from "./bookGridLayout";
import { kBloomPurple } from "../../bloomMaterialUITheme";
import { theOneCanvasElementManager } from "./canvasElementManager/CanvasElementManager";
import { repositionSelectedInlineImageContextControls } from "./inlineImageInteractions";
import theOneLocalizationManager from "../../lib/localizationManager/localizationManager";

interface IGridPage {
    key: string;
    caption: string;
    isXMatter: boolean;
}

// On this document's root once replayTheClickThatOpenedThisPage() has finished.
const kOpeningClickDoneClass = "bloom-book-grid-opening-click-done";

// Thickness on screen, in pixels, of the marks at the corners of the page being edited.
const kEditedPageCornerThickness = 6;
// Length of each arm of those marks, as a fraction of the page's shorter side.
const kEditedPageCornerLength = 0.1;
// Size on screen, in pixels, of the words on the blank page (see getIndexOfPageAfterBlankPage()).
const kBlankPageLabelSize = 14;
const kBlankPageNoteSize = 12;

const kGridStyles = `
#page-scaling-container.bloom-book-grid-on {
    position: relative;
    box-sizing: border-box;
}
#bloom-book-grid {
    position: absolute;
    pointer-events: none;
    z-index: 0;
}
.bloom-book-grid-cell {
    position: absolute;
    box-sizing: border-box;
    background-color: rgba(255, 255, 255, 0.08);
    pointer-events: auto;
}
.bloom-book-grid-cell.bloom-book-grid-rendered {
    background-color: white;
}
/* The page being edited sits in this cell itself; the cell must neither hide it nor take its clicks.
   A mark at each corner, in Bloom purple, sets it apart from
   the other pages. Each mark is two rounded bars just outside the page, one along each edge. The
   z-index puts the marks over the facing page's cell, where the two pages meet. */
.bloom-book-grid-cell.bloom-book-grid-edited {
    background-color: transparent;
    pointer-events: none;
    z-index: 1;
}
/* The page the Edit tab is opening, which takes the corner marks at once; see showPageBeingOpened(). */
.bloom-book-grid-cell.bloom-book-grid-opening {
    z-index: 1;
}
.bloom-book-grid-corner {
    position: absolute;
    width: var(--bloom-edited-page-corner-length);
    height: var(--bloom-edited-page-corner-length);
}
.bloom-book-grid-corner::before,
.bloom-book-grid-corner::after {
    content: "";
    position: absolute;
    background-color: ${kBloomPurple};
    border-radius: var(--bloom-edited-page-corner-thickness);
}
.bloom-book-grid-corner::before {
    left: 0;
    right: 0;
    height: var(--bloom-edited-page-corner-thickness);
}
.bloom-book-grid-corner::after {
    top: 0;
    bottom: 0;
    width: var(--bloom-edited-page-corner-thickness);
}
.bloom-book-grid-corner.top {
    top: calc(-1 * var(--bloom-edited-page-corner-thickness));
}
.bloom-book-grid-corner.bottom {
    bottom: calc(-1 * var(--bloom-edited-page-corner-thickness));
}
.bloom-book-grid-corner.left {
    left: calc(-1 * var(--bloom-edited-page-corner-thickness));
}
.bloom-book-grid-corner.right {
    right: calc(-1 * var(--bloom-edited-page-corner-thickness));
}
.bloom-book-grid-corner.top::before {
    top: 0;
}
.bloom-book-grid-corner.bottom::before {
    bottom: 0;
}
.bloom-book-grid-corner.left::after {
    left: 0;
}
.bloom-book-grid-corner.right::after {
    right: 0;
}
.bloom-book-grid-frame {
    display: block;
    width: 100%;
    height: 100%;
    border: 0 none;
    pointer-events: none;
}
.bloom-book-grid-veil {
    position: absolute;
    inset: 0;
}
/* A page the printed book has that is not one of the book's pages, so there is nothing to edit.
   The words are sized on screen (see layoutGrid()), because the cell is zoomed with the page. */
.bloom-book-grid-blank {
    position: absolute;
    box-sizing: border-box;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    padding: calc(2 * var(--bloom-blank-page-note-size));
    background-color: #e6e6e6;
    color: #595959;
    font-family: "Segoe UI", sans-serif;
    text-align: center;
    cursor: default;
    user-select: none;
}
.bloom-book-grid-blank-label {
    font-size: var(--bloom-blank-page-label-size);
    font-weight: 600;
}
.bloom-book-grid-blank-note {
    font-size: var(--bloom-blank-page-note-size);
}
`;

let gridLayer: HTMLElement | undefined;
// Where the user clicked the page that is now being edited, back when it was one of the other
// pages, as a fraction of its width and height. See replayTheClickThatOpenedThisPage().
let openingClick: { xFraction: number; yFraction: number } | undefined;
// Set by restoreScrollPosition() when the user opened this page by clicking it in the grid.
let openedByClickingItInTheGrid = false;
// Where the page being edited is in this page frame's viewport, as the user last saw it, and the
// zoom it was seen at. Laying the pages out again (a zoom change, a narrower window) scrolls to keep
// the page there; see keepEditedPageInPlace().
let editedPagePlace: { left: number; top: number; zoom: string } | undefined;
// Empty space, in the page's own (unzoomed) pixels, above the first row of the grid and below the
// last. restoreScrollPosition() adds it when the pages shown around the clicked page leave too
// little of the document above or below it to scroll the page back to where it was clicked.
let spaceAboveGrid = 0;
let spaceBelowGrid = 0;
let gridStyle: HTMLStyleElement | undefined;
let observers: { disconnect(): void }[] = [];

/**
 * Turn the view of the other pages on or off in this page document. The page view chooser in the
 * shell's top bar calls this through the page frame's exports, after storing the choice for the
 * pages that follow.
 */
export function setShowingOtherPages(show: boolean): void {
    if (show) {
        void setupBookGridView().then(updatePageLayoutForAllPages);
    } else {
        removeBookGridView();
    }
}

/**
 * Ask Bloom to run the book's page layout update now if the book needs it. The other pages show
 * each page as last saved, so one still waiting for the update would look wrong here. When Bloom
 * runs it, it comes back to this page by loading it again, which draws the other pages afresh.
 * Call it once the page is ready, whenever the other pages are showing.
 */
export function updatePageLayoutForAllPages(): void {
    post("editView/updatePageLayoutForAllPages");
}

/**
 * Build the grid of other pages, if the user has turned it on. Only the live Edit tab gets one:
 * the same editing code also loads pages off-screen to process them, and there must be nothing
 * extra in the document then. The promise resolves once the grid is laid out, scrolled into place,
 * and every page on screen is drawn (at once, if there is no grid to build).
 */
export function setupBookGridView(): Promise<void> {
    if (!isShowingOtherPagesHere() || gridLayer) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        get(
            "pageList/pages",
            (response) => {
                const pages: IGridPage[] = response.data.pages;
                if (
                    !getWorkspaceBundleExports().isShowingOtherPages() ||
                    gridLayer
                ) {
                    resolve();
                    return;
                }
                // Resolve even if building the grid fails, so the page is still shown and becomes
                // usable; the failure itself still goes on to be reported as unhandled.
                void buildGrid(pages).finally(resolve);
            },
            // get() also sends here anything buildGrid throws. Either way the page must still be
            // shown, but only a failed request is expected: anything else is a bug to report.
            (error) => {
                resolve();
                if (!error.isAxiosError) throw error;
            },
        );
    });
}

/**
 * True when this document is the live Edit tab's page and the user has chosen to see the other
 * pages of the book around it. The page is then placed where the user clicked it, so code setting
 * up the page must not scroll it away (for example, by focusing a text box without preventScroll).
 */
export function isShowingOtherPagesHere(): boolean {
    return (
        window.frameElement?.id === "page" &&
        getWorkspaceBundleExports().isShowingOtherPages()
    );
}

/** Remove the grid of other pages and everything it changed in this document. */
function removeBookGridView(): void {
    observers.forEach((o) => o.disconnect());
    observers = [];
    editedPagePlace = undefined;
    spaceAboveGrid = 0;
    spaceBelowGrid = 0;
    gridLayer?.remove();
    gridLayer = undefined;
    settleLoadsOfDroppedFrames();
    gridStyle?.remove();
    gridStyle = undefined;
    const container = getScalingContainer();
    if (container) {
        container.classList.remove("bloom-book-grid-on");
        container.style.removeProperty("padding-left");
        container.style.removeProperty("padding-top");
    }
    // The page is back at the top left.
    window.scrollTo(0, 0);
    repositionThingsOutsideThePage();
}

// Some of what is shown over the page lives on the body, outside the page, placed where the page
// was when it appeared. Whenever the grid moves the page, it must all move with it, or it is left
// behind: off the screen, or over some other page.
function repositionThingsOutsideThePage(): void {
    repositionBubbles();
    theOneCanvasElementManager?.realignControlFrameAndToolbar();
    repositionSelectedInlineImageContextControls(document);
}

// Bloom's hint and source bubbles are qTip popups, placed where their box was when they were
// shown. Left behind, they also hold the document open so it scrolls to empty space. Move them
// in one step: by default qTip slides a visible bubble to its new place, which trails behind
// the page.
function repositionBubbles(): void {
    (
        $("[data-hasqtip]") as unknown as {
            qtip(command: string, event: undefined, effect: boolean): void;
        }
    ).qtip("reposition", undefined, false);
}

// The element that zooms the page being edited, and with it the grid.
function getScalingContainer(): HTMLElement | null {
    return document.getElementById("page-scaling-container");
}

// The page being edited: the one .bloom-page in this document.
function getEditedPage(): HTMLElement {
    return document.querySelector(".bloom-page") as HTMLElement;
}

// Lay out a cell for each page that the grid shows (see getPagesToShow()), the page being edited
// among them, and keep the layout and the drawing of the other pages up to date as the view scrolls,
// zooms or resizes. Resolves when the other pages that are on screen have been drawn.
function buildGrid(pages: IGridPage[]): Promise<void> {
    const container = getScalingContainer()!;
    const editedPage = getEditedPage();
    const editedIndex = pages.findIndex((p) => p.key === editedPage.id);
    if (editedIndex < 0) {
        throw new Error(
            `bookGridView: the page being edited (${editedPage.id}) is not in the page list`,
        );
    }

    container.classList.add("bloom-book-grid-on");
    gridLayer = document.createElement("div");
    gridLayer.id = "bloom-book-grid";
    // bloom-ui marks it as editing furniture, never part of the page.
    gridLayer.classList.add("bloom-ui");
    container.prepend(gridLayer);

    // Collected before adding our own styles, which the page frames do not need.
    const bodyAttributes = getBodyAttributesForPageFrames();
    gridStyle = document.createElement("style");
    gridStyle.textContent = kGridStyles;
    document.head.appendChild(gridStyle);

    const shape = getSpreadShape(editedPage);
    // Decided from the whole book, whichever of its pages are shown.
    const blankPageBefore = getIndexOfPageAfterBlankPage(shape, pages);
    const pagesShown = getPagesToShow(
        shape,
        pages.length,
        editedIndex,
        blankPageBefore,
    );
    const blankCell =
        blankPageBefore !== undefined &&
        isBlankPageShown(shape, blankPageBefore, pagesShown)
            ? makeBlankPageCell()
            : undefined;

    // cells[i] holds the page at index pagesShown.first + i in the book.
    const cells: HTMLElement[] = [];
    for (let index = pagesShown.first; index <= pagesShown.last; index++) {
        if (blankCell && index === blankPageBefore) {
            gridLayer.appendChild(blankCell);
        }
        const cell = makeCell(pages[index], index === editedIndex);
        gridLayer.appendChild(cell);
        cells.push(cell);
    }
    // The blank page can share a spread with the last page shown, when the page after it is not
    // shown.
    if (blankCell && !blankCell.isConnected) gridLayer.appendChild(blankCell);
    const editedCell = cells[editedIndex - pagesShown.first];

    const layout = () =>
        layoutGrid(
            shape,
            editedIndex,
            cells,
            pagesShown,
            blankPageBefore,
            blankCell,
        );
    layout();
    restoreScrollPosition(editedPage, layout);
    // Scrolling does not leave the toolbar behind, but where the page now is on screen can
    // decide whether there is room for the toolbar below a selected picture or above it.
    repositionThingsOutsideThePage();
    rememberWhereEditedPageIs();
    const onScroll = () => rememberWhereEditedPageIs();
    window.addEventListener("scroll", onScroll);
    observers.push({
        disconnect: () => window.removeEventListener("scroll", onScroll),
    });

    // Draw the pages that are on screen now, rather than waiting for the observer below, so the
    // caller can know when the view is complete.
    const otherCells = cells.filter((cell) => cell !== editedCell);
    const drawn = Promise.all(
        otherCells
            .filter(isOnScreen)
            .map((cell) => renderPageInCell(cell, bodyAttributes)),
    );

    // Anything that moves or resizes the page being edited (a zoom change, a narrower window)
    // changes where the other pages belong.
    const resizeObserver = new ResizeObserver(() => layout());
    resizeObserver.observe(container);
    resizeObserver.observe(editedPage);
    observers.push(resizeObserver);
    const mutationObserver = new MutationObserver(() => layout());
    mutationObserver.observe(container, { childList: true });
    observers.push(mutationObserver);

    // Render a page's iframe only while it is on or near the screen, and drop it when it goes
    // far away, so a 200-page book costs no more than a 10-page one.
    const intersectionObserver = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                const cell = entry.target as HTMLElement;
                if (entry.isIntersecting) {
                    renderPageInCell(cell, bodyAttributes);
                } else {
                    cell.querySelector("iframe")?.remove();
                    settleLoadsOfDroppedFrames();
                    cell.classList.remove("bloom-book-grid-rendered");
                }
            });
        },
        { rootMargin: "100% 50%" },
    );
    otherCells.forEach((cell) => intersectionObserver.observe(cell));
    observers.push(intersectionObserver);
    return drawn.then(() => undefined);
}

// The cell of one page in the grid: for the page being edited, the marks at its corners; for each of
// the other pages, a veil over the page that takes the click that opens it.
function makeCell(page: IGridPage, isEditedPage: boolean): HTMLElement {
    const cell = document.createElement("div");
    cell.classList.add("bloom-book-grid-cell");
    cell.setAttribute("data-page-id", page.key);
    if (isEditedPage) {
        cell.classList.add("bloom-book-grid-edited");
        ["top left", "top right", "bottom left", "bottom right"].forEach(
            (where) => {
                const corner = document.createElement("div");
                corner.className = `bloom-book-grid-corner ${where}`;
                cell.appendChild(corner);
            },
        );
    } else {
        const veil = document.createElement("div");
        veil.classList.add("bloom-book-grid-veil");
        veil.addEventListener("click", (e) => onClickOtherPage(e, cell, page));
        cell.appendChild(veil);
    }
    return cell;
}

// The printed book's blank page (see getIndexOfPageAfterBlankPage()). It is not one of the book's
// pages, so it says what it is.
function makeBlankPageCell(): HTMLElement {
    const cell = document.createElement("div");
    cell.classList.add("bloom-book-grid-blank");
    const label = document.createElement("div");
    label.classList.add("bloom-book-grid-blank-label");
    const note = document.createElement("div");
    note.classList.add("bloom-book-grid-blank-note");
    cell.append(label, note);
    theOneLocalizationManager
        .asyncGetText("EditTab.PageView.BlankPage", "Blank page", "")
        .done((text) => (label.textContent = text));
    theOneLocalizationManager
        .asyncGetText(
            "EditTab.PageView.BlankPage.Note",
            "The printed book has an empty page here, so that the inside back cover and the back cover are the two sides of one sheet.",
            "",
        )
        .done((text) => (note.textContent = text));
    return cell;
}

// True if any part of the element is inside the page frame's window.
function isOnScreen(element: HTMLElement): boolean {
    const rect = element.getBoundingClientRect();
    return (
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < window.innerWidth &&
        rect.top < window.innerHeight
    );
}

// Position every cell, and pad the scaling container so that the page being edited lands in its
// own cell. cells[i] holds the page at index pagesShown.first + i in the book. Cells are laid out in
// the page's own (unzoomed) pixels; the scaling container zooms them along with the page.
function layoutGrid(
    shape: ISpreadShape,
    editedIndex: number,
    cells: HTMLElement[],
    pagesShown: IPageRange,
    blankPageBefore: number | undefined,
    blankCell: HTMLElement | undefined,
): void {
    if (!gridLayer) return;
    const container = getScalingContainer()!;
    const editedPage = getEditedPage();
    const pageWidth = editedPage.offsetWidth;
    const pageHeight = editedPage.offsetHeight;

    // The scaling container zooms everything in it, the marks at the corners of the page being
    // edited included; keep them the same thickness on screen at any zoom.
    const zoom = editedPage.getBoundingClientRect().width / pageWidth;
    const cornerThickness = kEditedPageCornerThickness / zoom;
    gridLayer.style.setProperty(
        "--bloom-edited-page-corner-thickness",
        `${cornerThickness}px`,
    );
    gridLayer.style.setProperty(
        "--bloom-edited-page-corner-length",
        `${cornerThickness + kEditedPageCornerLength * Math.min(pageWidth, pageHeight)}px`,
    );
    gridLayer.style.setProperty(
        "--bloom-blank-page-label-size",
        `${kBlankPageLabelSize / zoom}px`,
    );
    gridLayer.style.setProperty(
        "--bloom-blank-page-note-size",
        `${kBlankPageNoteSize / zoom}px`,
    );
    // Room around the grid, so the corner marks of a page at its edge are not cut off by the edge
    // of the page frame.
    const edgeMargin = Math.max(kSpreadGap / 2, cornerThickness);

    // The container is border-box (see kGridStyles), so its clientWidth is the whole width,
    // whatever padding this sets below. How many spreads fit across must not depend on that
    // padding: the padding depends on the answer, and the two would chase each other for ever.
    const grid = makeGridLayout(
        shape,
        pageWidth,
        pageHeight,
        container.clientWidth - 2 * edgeMargin,
        kSpreadGap,
        kRowGap,
        isLaidOutRightToLeft(editedPage, editedIndex),
        blankPageBefore,
        pagesShown,
    );

    const edited = grid.positionOfPage(editedIndex);
    const wantedPaddingLeft = `${edited.x + edgeMargin}px`;
    const wantedPaddingTop = `${edited.y + kRowGap + spaceAboveGrid}px`;
    if (container.style.paddingLeft !== wantedPaddingLeft) {
        container.style.paddingLeft = wantedPaddingLeft;
    }
    if (container.style.paddingTop !== wantedPaddingTop) {
        container.style.paddingTop = wantedPaddingTop;
    }

    // The grid's origin is wherever that puts the page being edited, less its own offset in the grid.
    const originX = editedPage.offsetLeft - edited.x;
    const originY = editedPage.offsetTop - edited.y;
    gridLayer.style.left = `${originX}px`;
    gridLayer.style.top = `${originY}px`;

    const placeCell = (
        cell: HTMLElement,
        position: { x: number; y: number },
    ) => {
        cell.style.left = `${position.x}px`;
        cell.style.top = `${position.y}px`;
        cell.style.width = `${pageWidth}px`;
        cell.style.height = `${pageHeight}px`;
    };
    cells.forEach((cell, i) =>
        placeCell(cell, grid.positionOfPage(pagesShown.first + i)),
    );
    const blankPosition = grid.positionOfBlankPage();
    if (blankCell && blankPosition) placeCell(blankCell, blankPosition);
    // The lowest page in the grid is the last page shown, or the blank page before the back cover:
    // in a calendar that can be the lower half of the last spread shown.
    const lowestY = Math.max(
        grid.positionOfPage(pagesShown.last).y,
        blankPosition?.y ?? 0,
    );
    gridLayer.style.width = `${grid.spreadsPerRow * (grid.spreadWidth + kSpreadGap)}px`;
    gridLayer.style.height = `${lowestY + pageHeight + edgeMargin + spaceBelowGrid}px`;
    keepEditedPageInPlace();
    repositionThingsOutsideThePage();
}

// The scaling container's zoom, as its transform (see setZoom() in workspaceRoot.ts).
function getZoomOfScalingContainer(): string {
    return getScalingContainer()!.style.transform;
}

// Note where the user sees the page being edited. A scroll the browser makes on its own while the
// zoom changes (it clamps the scroll position when zooming out shrinks the document) is not the
// user moving the page, so it is ignored until keepEditedPageInPlace() has caught up with the zoom.
function rememberWhereEditedPageIs(): void {
    const zoom = getZoomOfScalingContainer();
    if (editedPagePlace && editedPagePlace.zoom !== zoom) return;
    const rect = getEditedPage().getBoundingClientRect();
    editedPagePlace = { left: rect.left, top: rect.top, zoom };
}

// Scroll so the page being edited is where the user last saw it. Without this, a zoom change keeps
// the scroll position while everything grows or shrinks around it, and the page ends up thousands
// of pixels out of view.
function keepEditedPageInPlace(): void {
    if (!editedPagePlace) return;
    const rect = getEditedPage().getBoundingClientRect();
    const dx = rect.left - editedPagePlace.left;
    const dy = rect.top - editedPagePlace.top;
    editedPagePlace.zoom = getZoomOfScalingContainer();
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) window.scrollBy(dx, dy);
}

// For each page frame still loading, what renderPageInCell waits on. A frame that is removed before
// it loads never fires its load event, and the page being edited waits for the frames first shown
// before it takes input (see setupBookGridView), so settleLoadsOfDroppedFrames must end the wait.
const pendingFrameLoads = new Map<HTMLIFrameElement, () => void>();

// End the wait for every page frame that was removed while it was loading.
function settleLoadsOfDroppedFrames(): void {
    pendingFrameLoads.forEach((settle, frame) => {
        if (!frame.isConnected) settle();
    });
}

// Draw one page in its cell. The promise resolves when the page and its pictures have loaded, or
// when the cell has scrolled away and been dropped before that.
function renderPageInCell(
    cell: HTMLElement,
    bodyAttributes: string,
): Promise<void> {
    if (cell.querySelector("iframe")) return Promise.resolve();
    const pageId = cell.getAttribute("data-page-id")!;
    const frame = document.createElement("iframe");
    frame.classList.add("bloom-book-grid-frame");
    frame.setAttribute("tabindex", "-1");
    // No scripts or event handlers in a book's page may run here, where the page is only shown.
    // allow-same-origin still lets this document write the page into the frame.
    frame.setAttribute("sandbox", "allow-same-origin");
    // Insert before the veil, so the veil stays on top to take the clicks.
    cell.insertBefore(frame, cell.querySelector(".bloom-book-grid-veil"));
    return getPageContent(pageId, () => frame.isConnected).then((content) => {
        // It may have scrolled away, and been dropped, while we waited.
        if (!frame.isConnected) return;
        if (content === undefined) {
            // The request failed. Without the frame, the page is tried again when it next comes
            // near the screen.
            frame.remove();
            return;
        }
        return new Promise<void>((resolve) => {
            const settle = () => {
                pendingFrameLoads.delete(frame);
                resolve();
            };
            pendingFrameLoads.set(frame, settle);
            frame.addEventListener("load", settle, { once: true });
            // Written into the frame rather than put in srcdoc, so that saving the page being
            // edited, which serializes this whole document, does not carry every page's HTML
            // along in an attribute.
            const frameDocument = frame.contentDocument!;
            frameDocument.open();
            frameDocument.write(
                `<!DOCTYPE html><html><head><base href="${
                    document.baseURI
                }">${getStylesheetsForPageFrames()}<style>
                html, body { margin: 0 !important; padding: 0 !important; overflow: hidden; background: transparent; }
                .bloom-page { margin: 0 !important; }
            </style></head><body ${bodyAttributes}>${content}</body></html>`,
            );
            frameDocument.close();
            cell.classList.add("bloom-book-grid-rendered");
        });
    });
}

// No more than this many page requests at once, as in the page list (see PageThumbnail.tsx): more
// would starve the page being edited and the toolbox, which are often loading at the same time.
const kMaxPageRequests = 4;
let activePageRequests = 0;
const queuedPageRequests: (() => void)[] = [];

// Get a page's content, as made for the page list but with its pictures at full size (the page
// list's are made small; see GetReadOnlyPageContent in PageListApi.cs), once a request slot is
// free. Resolves to undefined if the request fails, or if stillWanted() says no by the time a slot
// is free.
function getPageContent(
    pageId: string,
    stillWanted: () => boolean,
): Promise<string | undefined> {
    return new Promise((resolve) => {
        const start = () => {
            if (!stillWanted()) {
                resolve(undefined);
                startNextPageRequest();
                return;
            }
            activePageRequests++;
            const finish = (content: string | undefined) => {
                activePageRequests--;
                resolve(content);
                startNextPageRequest();
            };
            get(
                `pageList/pageContent?page-id=${encodeURIComponent(pageId)}&full-size=true`,
                (response) => finish(response.data.content),
                () => finish(undefined),
            );
        };
        if (activePageRequests < kMaxPageRequests) start();
        else queuedPageRequests.push(start);
    });
}

// Start the next waiting request for a page's content, if fewer than kMaxPageRequests are running.
function startNextPageRequest(): void {
    if (activePageRequests < kMaxPageRequests) queuedPageRequests.shift()?.();
}

// The page frames show a page with the same stylesheets as the page being edited, but none of
// its scripts. A style element's rules are copied from the stylesheet itself, not from its text:
// the Format dialog changes the book's userModifiedStyles with insertRule and the like, which leave
// the text as it was when the page loaded (see StyleEditor.ts).
function getStylesheetsForPageFrames(): string {
    return Array.from(
        document.head.querySelectorAll("link[rel='stylesheet'], style"),
    )
        .map((element) => {
            if (!(element instanceof HTMLStyleElement) || !element.sheet) {
                return element.outerHTML;
            }
            const copy = element.cloneNode() as HTMLStyleElement;
            copy.textContent = getRulesText(element.sheet);
            return copy.outerHTML;
        })
        .join("");
}

// The style sheet's rules as they are now, including any added or changed by script since the
// <style> element's own text was written.
function getRulesText(sheet: CSSStyleSheet): string {
    return Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join("\n");
}

// The style element holding the book's userModifiedStyles in this document head, if it has one.
function findUserModifiedStyles(
    head: HTMLHeadElement,
): HTMLStyleElement | undefined {
    return Array.from(head.querySelectorAll("style")).find(
        (style) => style.title === "userModifiedStyles",
    );
}

/**
 * Give the other pages the book's userModifiedStyles as they are now. The Format dialog calls this
 * after each change it makes to them (see cleanupAfterStyleChange() in StyleEditor.ts), so the
 * pages around the one being edited change along with it.
 */
export function updateOtherPagesUserModifiedStyles(): void {
    if (!gridLayer) return;
    const source = findUserModifiedStyles(document.head);
    if (!source?.sheet) return;
    const rules = getRulesText(source.sheet);
    gridLayer
        .querySelectorAll<HTMLIFrameElement>("iframe.bloom-book-grid-frame")
        .forEach((frame) => {
            const head = frame.contentDocument?.head;
            // A frame still waiting for its page gets the styles as they are when the page arrives.
            if (!head) return;
            let target = findUserModifiedStyles(head);
            if (!target) {
                // The Format dialog made the stylesheet after this frame was drawn.
                target = source.cloneNode() as HTMLStyleElement;
                head.appendChild(target);
            }
            target.textContent = rules;
        });
}

// The body's classes and data attributes affect how a page displays (e.g. which languages show).
function getBodyAttributesForPageFrames(): string {
    return Array.from(document.body.attributes)
        .filter((a) => a.name !== "style")
        .map((a) => `${a.name}="${a.value.replace(/"/g, "&quot;")}"`)
        .join(" ");
}

/**
 * Show at once that the Edit tab is opening this page, while the page document that will edit it
 * loads out of sight: the corner marks move to the page, and if it is not where the user can see
 * it, the view scrolls to put it where the new page document will (see restoreScrollPosition()).
 * Opening a page takes seconds on a slow machine, and this way the user sees it start. Does nothing
 * unless the other pages are showing, or if the page is not among those the grid shows (one chosen
 * in the page list, far from the page being edited): the view then stays as it is, under the wait
 * cursor, until the new page document shows that page in the middle of the view.
 */
export function showPageBeingOpened(pageId: string): void {
    if (!gridLayer) return;
    const cell = gridLayer.querySelector<HTMLElement>(
        `.bloom-book-grid-cell[data-page-id="${pageId}"]`,
    );
    if (!cell || cell.classList.contains("bloom-book-grid-edited")) return;
    cell.classList.add("bloom-book-grid-opening");
    cell.append(
        ...Array.from(gridLayer.querySelectorAll(".bloom-book-grid-corner")),
    );
    if (!wasClickedInTheGrid(pageId)) {
        // The new page document centres the page in the view; put it there now.
        scrollToMiddleOfView(cell);
    }
}

// Scroll this document so the element is in the middle of the page frame's window. It scrolls this
// document only: scrollIntoView would also scroll the Edit tab's own containers, outside this
// frame, and push the page list off the side of the window.
function scrollToMiddleOfView(element: HTMLElement): void {
    const rect = element.getBoundingClientRect();
    window.scrollBy(
        rect.left - (window.innerWidth - rect.width) / 2,
        rect.top - (window.innerHeight - rect.height) / 2,
    );
}

// True if the page with this id is the one a click in the grid asked to open, whose record (see
// onClickOtherPage()) restoreScrollPosition() has not yet taken. False where there is no workspace
// to hold the record: the same editing code also loads pages off-screen to process them.
function wasClickedInTheGrid(pageId: string): boolean {
    return tryGetWorkspaceBundleExports()?.isClickedPage(pageId) ?? false;
}

// A click on one of the other pages: remember where on it the user clicked, so the opened page can
// replay the click, and ask Bloom to open it the way the page list does.
function onClickOtherPage(
    e: MouseEvent,
    cell: HTMLElement,
    page: IGridPage,
): void {
    e.preventDefault();
    e.stopPropagation();
    getWorkspaceBundleExports().showPageLoadingCover();
    const rect = cell.getBoundingClientRect();
    getWorkspaceBundleExports().storeClickedPageRecord({
        pageId: page.key,
        left: rect.left,
        top: rect.top,
        xFraction: (e.clientX - rect.left) / rect.width,
        yFraction: (e.clientY - rect.top) / rect.height,
    });
    showPageBeingOpened(page.key);
    // Exactly as if the page had been clicked in the page list. If Bloom does not open the page,
    // the view goes back to how it was, with no wait cursor.
    postPageClicked(page.key, page.caption, undefined, () => {
        getWorkspaceBundleExports().pageClickWasRefused(page.key);
        stopShowingPageBeingOpened();
    });
}

// Undo showPageBeingOpened() for a page that Bloom did not open: the corner marks go back to the
// page being edited.
function stopShowingPageBeingOpened(): void {
    if (!gridLayer) return;
    gridLayer
        .querySelectorAll(".bloom-book-grid-opening")
        .forEach((cell) => cell.classList.remove("bloom-book-grid-opening"));
    gridLayer
        .querySelector(".bloom-book-grid-cell.bloom-book-grid-edited")!
        .append(
            ...Array.from(
                gridLayer.querySelectorAll(".bloom-book-grid-corner"),
            ),
        );
}

// When the user clicked a page in the grid, put the page, now being edited, back where it was on
// screen, so it looks as if the page simply became editable. Otherwise bring it into view. The pages
// shown around the clicked page are not the ones that were shown around the page before it (see
// getPagesToShow()), so there may be too few rows above or below it to scroll it back to where it
// was; then the grid gets empty space above or below, and layout() lays it out again with that.
function restoreScrollPosition(
    editedPage: HTMLElement,
    layout: () => void,
): void {
    const record = getWorkspaceBundleExports().takeClickedPageRecord();
    if (record && record.pageId === editedPage.id) {
        const rect = editedPage.getBoundingClientRect();
        const zoom = rect.height / editedPage.offsetHeight;
        const scroller = document.scrollingElement!;
        const wantedScrollTop = window.scrollY + rect.top - record.top;
        const maxScrollTop = scroller.scrollHeight - scroller.clientHeight;
        if (wantedScrollTop < 0) {
            spaceAboveGrid = -wantedScrollTop / zoom;
            layout();
        } else if (wantedScrollTop > maxScrollTop) {
            spaceBelowGrid = (wantedScrollTop - maxScrollTop) / zoom;
            layout();
        }
        // Scroll this document only (see scrollToMiddleOfView()).
        const placed = editedPage.getBoundingClientRect();
        window.scrollBy(placed.left - record.left, placed.top - record.top);
        openedByClickingItInTheGrid = true;
        openingClick = {
            xFraction: record.xFraction,
            yFraction: record.yFraction,
        };
    } else {
        scrollToMiddleOfView(editedPage);
    }
}

/**
 * True if the user opened this page by clicking it while it was one of the other pages. That click
 * decides what gets the focus (see replayTheClickThatOpenedThisPage()), so code setting up the page
 * must not focus anything else, whether the click has been replayed yet or not.
 */
export function wasOpenedByClickingItInTheGrid(): boolean {
    // Before restoreScrollPosition() has run, the record of the click is still waiting for it.
    return (
        openedByClickingItInTheGrid || wasClickedInTheGrid(getEditedPage().id)
    );
}

/**
 * If the user opened this page by clicking it while it was one of the other pages, do what that
 * click would have done had the page been editable all along: put the text cursor where they
 * clicked, or select the picture or other canvas element they clicked. Call it once the page is
 * set up.
 */
export async function replayTheClickThatOpenedThisPage(): Promise<void> {
    try {
        await replayOpeningClick();
    } finally {
        // Marks, for tests, that the page has done all it will do about the click that opened it.
        document.documentElement.classList.add(kOpeningClickDoneClass);
    }
}

// Send the click that opened this page to whatever is under it now, and put the text cursor there
// if it is text. See replayTheClickThatOpenedThisPage().
async function replayOpeningClick(): Promise<void> {
    if (!openingClick) return;
    const editedPage = getEditedPage();
    // Where the page is now, which is not necessarily where it was put when it loaded.
    const rect = editedPage.getBoundingClientRect();
    const x = rect.left + openingClick.xFraction * rect.width;
    const y = rect.top + openingClick.yFraction * rect.height;
    openingClick = undefined;
    const target = document.elementFromPoint(x, y) as HTMLElement | null;
    // Only ever something on the page being edited. Whatever else is at that point (another page,
    // the bar of controls) is not what the user clicked, and a click on another page would open
    // that page, whose own replay could open the next one, and so on through the book.
    if (!target || !editedPage.contains(target)) return;
    const editable = target.closest(".bloom-editable") as HTMLElement | null;
    // CKEditor puts back the text it took over when it finishes starting, which would wipe out a
    // cursor placed before then. The page is already showing during that wait, so if the user
    // clicks or types in the meantime, they have moved on and the old click must not take the
    // focus back. A click in another frame (the toolbox, the top bar, the page list) never reaches
    // this document, but it takes the focus from this window, which blur reports.
    if (editable) {
        let userActedMeanwhile = false;
        const noteUserAction = (event: Event) => {
            if (event.isTrusted) userActedMeanwhile = true;
        };
        document.addEventListener("pointerdown", noteUserAction, true);
        document.addEventListener("keydown", noteUserAction, true);
        window.addEventListener("blur", noteUserAction);
        try {
            await whenCkEditorIsReady(editable);
        } finally {
            document.removeEventListener("pointerdown", noteUserAction, true);
            document.removeEventListener("keydown", noteUserAction, true);
            window.removeEventListener("blur", noteUserAction);
        }
        if (userActedMeanwhile) return;
    }
    // A real click's events, so the canvas element code selects what was clicked.
    const init = {
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
        clientX: x,
        clientY: y,
        button: 0,
    };
    target.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
    target.dispatchEvent(new MouseEvent("mouseup", { ...init, buttons: 0 }));
    target.dispatchEvent(new MouseEvent("click", { ...init, buttons: 0 }));
    if (editable) placeCaretAt(editable, x, y);
}

// Resolves once CKEditor has finished starting up on the text box, at once if it has already.
function whenCkEditorIsReady(editable: HTMLElement): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = (editable as any).bloomCkEditor;
    if (!editor || editor.status === "ready") return Promise.resolve();
    return new Promise((resolve) =>
        editor.once("instanceReady", () => resolve()),
    );
}

// Put the text cursor in this text box at this point in the viewport.
function placeCaretAt(editable: HTMLElement, x: number, y: number): void {
    // Focusing must not scroll: the page is exactly where it was when clicked.
    editable.focus({ preventScroll: true });
    const range = document.caretRangeFromPoint(x, y);
    if (range && editable.contains(range.startContainer)) {
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
    }
}
