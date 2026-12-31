import { getEditedPage, getScalingContainer } from "./bookGridView";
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
    const page = getEditedPage();
    const scalingContainer = getScalingContainer();
    if (!page || !scalingContainer) return;
    const report = () => {
        // A page being replaced (kept on screen in All Pages until the next is drawn) is no
        // longer the live page, and the bar is no longer for it.
        if (!isLiveEditTabPage()) return;
        const rect = page.getBoundingClientRect();
        // The bar is exactly as wide as the page frame and directly above it (EditTabPane), so
        // distances from the frame's sides are distances from the bar's.
        getWorkspaceBundleExports().updateAbovePageControls({
            pageLeftGap: Math.round(rect.left),
            pageRightGap: Math.round(window.innerWidth - rect.right),
            pageTop: Math.round(rect.top),
            pageHeight: Math.round(rect.height),
        });
    };
    report();
    // A zoom changes the scaling container's width as well as its scale, and so does a change in
    // the window's width.
    const observer = new ResizeObserver(report);
    observer.observe(scalingContainer);
    observer.observe(page);
    window.addEventListener("scroll", report, { passive: true });
}
