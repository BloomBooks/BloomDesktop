// Checks, for every page size in paperDimensions.less, that the Edit tab's page list draws the
// page whole inside its thumbnail frame and fills the frame, selected or not (BL-17226). The
// end-to-end test page-thumbnails-at-each-size checks this in a running Bloom, but only for the
// sizes that Basic Book offers; this one also covers the sizes that only some templates or older
// books use. It lays out a thumbnail with the real stylesheets: pageBoxesSizing.less sizes the
// page as a book does, and pageThumbnailList.less sizes the frame and scales the page into it.

import { afterEach, describe, expect, it } from "vitest";
import paperDimensions from "../../../content/bookLayout/paperDimensions.less?raw";
import "../../../content/bookLayout/pageBoxesSizing.less";
import "./pageThumbnailList.less";

// Legal pages are BL-9420.
const kSizesNotYetHandled = ["LegalPortrait", "LegalLandscape"];

const kLayouts = [...paperDimensions.matchAll(/^@(\w+)-Width:/gm)]
    .map((m) => m[1])
    .filter((layout) => paperDimensions.includes(`@${layout}-Height:`))
    .filter((layout) => !kSizesNotYetHandled.includes(layout));

/** Lays out one page's thumbnail as the page list does, and returns its frame and page. */
function layOutThumbnail(layout: string, selected: boolean) {
    const holder = document.createElement("div");
    if (selected) holder.className = "gridSelected";
    holder.innerHTML = `<div class="pageContainer ${layout}"><div class="${layout} bloom-page"></div></div>`;
    document.body.appendChild(holder);
    return {
        frame: holder.querySelector(".pageContainer") as HTMLElement,
        page: holder.querySelector(".bloom-page") as HTMLElement,
    };
}

describe("page thumbnail frames", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("finds the page sizes", () => {
        expect(kLayouts).toContain("A5Portrait");
        expect(kLayouts).toContain("USComicPortrait");
        expect(kLayouts.length).toBeGreaterThan(20);
    });

    describe.each([false, true])("selected: %s", (selected) => {
        it.each(kLayouts)(
            "%s pages are drawn whole and fill their frame",
            (layout) => {
                const { frame, page } = layOutThumbnail(layout, selected);
                // Sanity check: the page has its book size before the thumbnail scales it.
                expect(page.offsetWidth).toBeGreaterThan(300);
                const style = getComputedStyle(frame);
                const frameBox = frame.getBoundingClientRect();
                const drawn = page.getBoundingClientRect();
                // The frame clips at its padding box. The page is drawn inside the padding.
                const space = {
                    left:
                        frameBox.left +
                        frame.clientLeft +
                        parseFloat(style.paddingLeft),
                    top:
                        frameBox.top +
                        frame.clientTop +
                        parseFloat(style.paddingTop),
                    right:
                        frameBox.left +
                        frame.clientLeft +
                        frame.clientWidth -
                        parseFloat(style.paddingRight),
                    bottom:
                        frameBox.top +
                        frame.clientTop +
                        frame.clientHeight -
                        parseFloat(style.paddingBottom),
                };
                // All of the page is inside the space (to a hundredth of a pixel of rounding).
                expect(drawn.left).toBeGreaterThanOrEqual(space.left - 0.01);
                expect(drawn.top).toBeGreaterThanOrEqual(space.top - 0.01);
                expect(drawn.right).toBeLessThanOrEqual(space.right + 0.01);
                expect(drawn.bottom).toBeLessThanOrEqual(space.bottom + 0.01);
                // The frame is no bigger than it needs to be: the page reaches within a pixel
                // of the space's edge in one direction, and fills most of it in the other.
                const spareWidth = space.right - drawn.right;
                const spareHeight = space.bottom - drawn.bottom;
                expect(Math.min(spareWidth, spareHeight)).toBeLessThanOrEqual(
                    1,
                );
                expect(
                    Math.min(
                        drawn.width / (space.right - space.left),
                        drawn.height / (space.bottom - space.top),
                    ),
                ).toBeGreaterThanOrEqual(0.85);
            },
        );
    });
});
