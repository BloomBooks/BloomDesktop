// The page number is drawn by a numbered page's ::after (see pageNumbers.less). Where it lands
// depends on the theme, the page size and layout, full bleed and the user's Page Numbers setting,
// so rather than predict when it covers the format button, we measure both.

export interface IRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/**
 * How far to move a box to the right so that it no longer overlaps the page number, leaving
 * `gap` between them. Zero when there is no page number, it has no size (some themes hide it
 * by giving it a zero font size), or the two do not overlap. Also zero when the moved box would
 * reach past `rightLimit`: a box clipped out of sight is worse than one partly covered.
 */
export function getDistanceToClearPageNumber(
    box: IRect,
    pageNumber: IRect | undefined,
    gap: number,
    rightLimit: number,
): number {
    if (
        !pageNumber ||
        pageNumber.right <= pageNumber.left ||
        pageNumber.bottom <= pageNumber.top
    )
        return 0;
    const overlaps =
        box.left < pageNumber.right &&
        box.right > pageNumber.left &&
        box.top < pageNumber.bottom &&
        box.bottom > pageNumber.top;
    if (!overlaps) return 0;
    const distance = pageNumber.right + gap - box.left;
    return box.right + distance > rightLimit ? 0 : distance;
}

/**
 * The box of the page's page number, in the coordinates getBoundingClientRect() uses, or
 * undefined when the page shows none. `scale` is the page's zoom (EditableDivUtils.getPageScale()).
 * For a positioned box, getComputedStyle reports where it actually landed, in pixels relative
 * to the page's padding box, whatever mix of left/right/top/bottom the stylesheets used.
 * The e2e helper getFormatGearSurroundings (src/BloomE2E/helpers/formatDialog.ts) measures the
 * page number the same way; change the two together.
 */
export function getPageNumberRect(
    page: HTMLElement,
    scale: number,
): IRect | undefined {
    if (!page.classList.contains("numberedPage")) return undefined;
    const style = getComputedStyle(page, "::after");
    if (
        style.display === "none" ||
        style.content === "none" ||
        style.content === "normal"
    )
        return undefined;
    // left/top locate the margin edge, and width/height are the content box, so the visible box
    // (which includes padding and border, as in the circled numbers) needs the rest added.
    // Margins resolve to what was used, so a number centred with margin: auto comes out right.
    const px = (value: string) => parseFloat(value);
    const left = px(style.left) + px(style.marginLeft);
    const top = px(style.top) + px(style.marginTop);
    const width =
        px(style.width) +
        px(style.paddingLeft) +
        px(style.paddingRight) +
        px(style.borderLeftWidth) +
        px(style.borderRightWidth);
    const height =
        px(style.height) +
        px(style.paddingTop) +
        px(style.paddingBottom) +
        px(style.borderTopWidth) +
        px(style.borderBottomWidth);
    if ([left, top, width, height].some((n) => isNaN(n))) return undefined;
    const pageRect = page.getBoundingClientRect();
    const originLeft = pageRect.left + page.clientLeft * scale;
    const originTop = pageRect.top + page.clientTop * scale;
    return {
        left: originLeft + left * scale,
        top: originTop + top * scale,
        right: originLeft + (left + width) * scale,
        bottom: originTop + (top + height) * scale,
    };
}
