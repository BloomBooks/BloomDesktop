import {
    getWorkspaceBundleExports,
    isLiveEditTabPage,
} from "./workspaceFrames";

/**
 * Tell the bar of controls above the page (AbovePageControls.tsx) how far the page being edited is
 * from each side of the page frame, so that the bar can line its controls up with the page's
 * edges, and tell it again whenever that changes: when the zoom or the window's size changes the
 * page's width or place, or the window scrolls sideways. Call once the page is laid out; until
 * then, the bar keeps its controls hidden.
 */
export function keepBarLinedUpWithPage(): void {
    // In All Pages, the book's other pages are in frames of their own, so this finds the page
    // being edited.
    const page = document.querySelector<HTMLElement>(".bloom-page");
    const scalingContainer = document.getElementById("page-scaling-container");
    if (!page || !scalingContainer) return;
    const report = () => reportPageEdgesToBar(page);
    report();
    // A zoom changes the scaling container's width as well as its scale, and so does a change in
    // the window's width.
    const observer = new ResizeObserver(report);
    observer.observe(scalingContainer);
    observer.observe(page);
    window.addEventListener("scroll", report, { passive: true });
}

/** Tell the bar how far the page is from the left and from the right edge of the page frame. */
export function reportPageEdgesToBar(page: HTMLElement): void {
    // A page being replaced (kept on screen in All Pages until the next is drawn) is no longer the
    // live page, and the bar is no longer for it.
    if (!isLiveEditTabPage()) return;
    const rect = page.getBoundingClientRect();
    getWorkspaceBundleExports().updateAbovePageControls({
        pageLeftGap: Math.round(rect.left),
        pageRightGap: Math.round(window.innerWidth - rect.right),
    });
}
