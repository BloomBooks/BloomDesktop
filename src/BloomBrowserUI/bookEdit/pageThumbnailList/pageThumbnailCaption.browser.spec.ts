// Checks, for every page size in paperDimensions.less, that the Edit tab's page list puts each
// page's caption just below its thumbnail, in both columns, selected or not (BL-10411). The
// thumbnails of different page sizes have frames of different heights, so a caption placed at
// one height for every size runs into a tall thumbnail and leaves a wide gap under a short one.
// It lays out a list item with the real stylesheet, as pageThumbnailList.tsx and
// PageThumbnail.tsx build it.

import { afterEach, describe, expect, it } from "vitest";
import paperDimensions from "../../../content/bookLayout/paperDimensions.less?raw";
import "../../../content/bookLayout/pageBoxesSizing.less";
import "./pageThumbnailList.less";

const kLayouts = [...paperDimensions.matchAll(/^@(\w+)-Width:/gm)]
    .map((m) => m[1])
    .filter((layout) => paperDimensions.includes(`@${layout}-Height:`));

// react-grid-layout's default margin between rows; pageThumbnailList.tsx passes none of its own.
const kRowMargin = 10;

// A caption as long as the page list allows for (BL-336): three lines.
const kThreeLineCaption = "Page de texte et image de base";

/**
 * Lays out one item of the page list as pageThumbnailList.tsx does: react-grid-layout places
 * each item absolutely, and the items alternate between the left and right columns.
 */
function layOutListItem(
    layout: string,
    column: "left" | "right",
    selected: boolean,
    caption: string,
) {
    const list = document.createElement("div");
    list.className = "page-thumbnail-list";
    for (let i = 0; i < 2; i++) {
        const listItem = document.createElement("div");
        listItem.className = "gridItem" + (selected ? " gridSelected" : "");
        listItem.style.position = "absolute";
        listItem.style.top = "0";
        listItem.style.left = i * 90 + "px";
        listItem.innerHTML = `<div class="lazyload-wrapper"><div><div class="pageContainer ${layout}"><div><div class="${layout} bloom-page"></div></div><div class="invisibleThumbnailCover"></div></div><div class="thumbnailCaption"></div></div></div>`;
        (listItem.querySelector(".thumbnailCaption") as HTMLElement).innerText =
            caption;
        list.appendChild(listItem);
    }
    document.body.appendChild(list);
    const item = list.children[column === "left" ? 0 : 1] as HTMLElement;
    return {
        item,
        frame: item.querySelector(".pageContainer") as HTMLElement,
        caption: item.querySelector(".thumbnailCaption") as HTMLElement,
    };
}

/** The top of the first line of the caption's text. */
function captionTextTop(caption: HTMLElement): number {
    const range = document.createRange();
    range.selectNodeContents(caption);
    return range.getClientRects()[0].top;
}

describe("page thumbnail captions", () => {
    afterEach(() => {
        document.body.innerHTML = "";
    });

    it("finds the page sizes", () => {
        expect(kLayouts).toContain("A5Portrait");
        expect(kLayouts).toContain("Device16x9Landscape");
        expect(kLayouts.length).toBeGreaterThan(20);
    });

    describe.each([
        ["left", false],
        ["right", false],
        ["left", true],
        ["right", true],
    ] as const)("%s column, selected: %s", (column, selected) => {
        it("a longer caption is cut off after three lines", () => {
            const { caption } = layOutListItem(
                "A5Portrait",
                column,
                selected,
                "Animals of the forest and of the river that children know well",
            );
            const lineHeight = parseFloat(getComputedStyle(caption).lineHeight);
            expect(caption.scrollHeight).toBeGreaterThan(lineHeight * 4);
            expect(
                Math.round(caption.getBoundingClientRect().height / lineHeight),
            ).toBe(3);
        });

        it.each(kLayouts)(
            "%s captions sit just below the thumbnail and end before the next row",
            (layout) => {
                const { item, frame, caption } = layOutListItem(
                    layout,
                    column,
                    selected,
                    kThreeLineCaption,
                );
                const frameBox = frame.getBoundingClientRect();
                const captionBox = caption.getBoundingClientRect();
                // Sanity checks: the frame is a thumbnail's size, and the caption takes three lines.
                expect(frameBox.height).toBeGreaterThan(30);
                const lineHeight = parseFloat(
                    getComputedStyle(caption).lineHeight,
                );
                expect(Math.round(captionBox.height / lineHeight)).toBe(3);

                const gap = captionTextTop(caption) - frameBox.bottom;
                expect(gap).toBeGreaterThanOrEqual(1);
                expect(gap).toBeLessThanOrEqual(6);
                const nextRowTop =
                    item.getBoundingClientRect().bottom + kRowMargin;
                expect(captionBox.bottom).toBeLessThanOrEqual(nextRowTop);
            },
        );
    });
});
