import { beforeEach, describe, expect, it, vi } from "vitest";

// BL-16334: on a game page with "keep targets the same size" on, every target must stay big enough
// for every draggable. Selecting a draggable calls adjustTarget() for it; selecting the smaller of
// two draggables (a video and a word) must not shrink the targets below the larger one's size.

vi.mock("../../js/workspaceFrames", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../js/workspaceFrames")>()),
    getEditablePageBundleExports: () => ({}),
    getToolboxBundleExports: () => ({}),
}));

import { adjustTarget } from "./GameTool";

function makeDraggable(
    page: HTMLElement,
    id: string,
    width: number,
    height: number,
    content: "video" | "word",
): { draggable: HTMLElement; target: HTMLElement } {
    const draggable = document.createElement("div");
    draggable.classList.add("bloom-canvas-element");
    draggable.setAttribute("data-draggable-id", id);
    draggable.style.width = `${width}px`;
    draggable.style.height = `${height}px`;
    if (content === "video") {
        draggable.innerHTML =
            '<div class="bloom-videoContainer"><video><source src="video/abc.mp4"></video></div>';
    } else {
        draggable.innerHTML =
            '<div class="bloom-translationGroup"><div class="bloom-editable bloom-visibility-code-on" lang="en"><p>word</p></div></div>';
    }
    page.appendChild(draggable);

    const target = document.createElement("div");
    target.setAttribute("data-target-of", id);
    // A new target starts out smaller than a draggable that was made bigger.
    target.style.width = "100px";
    target.style.height = "50px";
    page.appendChild(target);
    return { draggable, target };
}

const px = (s: string) => parseFloat(s);

describe("adjustTarget with targets kept the same size (BL-16334)", () => {
    beforeEach(() => {
        document.body.innerHTML = "";
    });

    it("does not shrink the targets below the larger draggable when the smaller one is selected", () => {
        const page = document.createElement("div");
        page.classList.add("bloom-page");
        page.setAttribute("data-same-size", "true");
        document.body.appendChild(page);

        const video = makeDraggable(page, "v1", 300, 200, "video");
        const word = makeDraggable(page, "w1", 120, 60, "word");

        // Selecting the larger draggable makes both targets its size.
        adjustTarget(video.draggable, video.target);
        expect(px(video.target.style.width)).toBe(300);
        expect(px(word.target.style.width)).toBe(300);

        // Selecting the smaller draggable must leave room for the larger one.
        adjustTarget(word.draggable, word.target);
        for (const t of [video.target, word.target]) {
            expect(
                px(t.style.width),
                "a target is narrower than the video draggable",
            ).toBeGreaterThanOrEqual(300);
            expect(
                px(t.style.height),
                "a target is shorter than the video draggable",
            ).toBeGreaterThanOrEqual(200);
        }
    });
});
