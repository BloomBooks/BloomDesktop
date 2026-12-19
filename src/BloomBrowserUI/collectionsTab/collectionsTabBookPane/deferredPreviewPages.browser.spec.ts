import { afterEach, describe, expect, it, vi } from "vitest";
import { nextFrame } from "../../utils/browserTestMouse";
import { drawDeferredPages } from "./deferredPreviewPages";

// Vitest runs these tests in a frame, as Bloom runs the Collections tab's preview, so they show
// what a page of the preview does when it comes near the part of the frame that is showing.

const kPageHeight = 1000;

function makePreviewPages(count: number): HTMLElement[] {
    document.body.innerHTML = "";
    document.body.style.margin = "0";
    return Array.from({ length: count }, (_, i) => {
        const page = document.createElement("div");
        page.className = "bloom-page" + (i < 3 ? "" : " bloom-previewDeferred");
        page.style.height = `${kPageHeight}px`;
        document.body.appendChild(page);
        return page;
    });
}

function isDeferred(page: HTMLElement): boolean {
    return page.classList.contains("bloom-previewDeferred");
}

async function nextFrames(): Promise<void> {
    for (let i = 0; i < 3; i++) await nextFrame();
}

describe("drawDeferredPages", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        window.scrollTo(0, 0);
    });

    it("draws a page that comes within a screenful below what shows, before it shows, and leaves pages far away for later", async () => {
        // No idle time: only nearness to the view can draw a page.
        vi.spyOn(window, "requestIdleCallback").mockImplementation(() => 0);
        const pages = makePreviewPages(30);
        drawDeferredPages();
        // Let the observer take its first look at the pages before anything scrolls.
        await nextFrames();

        // Scroll so that page 20 starts most of a screenful below the bottom of the frame. The
        // frame Vitest runs in is taller than it is wide, so this also shows that the margin is a
        // screenful of the frame's height and not of its width.
        const target = pages[19];
        const below = Math.round(window.innerHeight * 0.9);
        expect(below).toBeGreaterThan(window.innerWidth);
        window.scrollTo(0, target.offsetTop - window.innerHeight - below);
        await expect
            .poll(() => isDeferred(target), { timeout: 2000 })
            .toBe(false);
        expect(target.getBoundingClientRect().top).toBeGreaterThan(
            window.innerHeight,
        );
        expect(isDeferred(pages[29])).toBe(true);
    });

    it("draws every page in the end without any scrolling", async () => {
        const pages = makePreviewPages(12);
        drawDeferredPages();
        await expect
            .poll(() => pages.filter(isDeferred).length, { timeout: 15000 })
            .toBe(0);
    });
});
