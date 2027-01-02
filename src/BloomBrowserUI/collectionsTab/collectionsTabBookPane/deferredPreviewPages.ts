// Bloom marks every page of the Collections tab's preview after the first few with this class
// (Book.DeferPreviewOfLaterPages), and previewMode.less leaves the content of a page that has it
// undrawn.
const kDeferredPageSelector = ".bloom-page.bloom-previewDeferred";

/**
 * Draw the pages of the preview that Bloom deferred. Drawing every page of a long book with many
 * pictures at once keeps Bloom's whole window from taking a click for many seconds, since the
 * preview runs on the same thread as the rest of Bloom's UI (BL-13495). So a deferred page is
 * drawn as soon as it comes within a screenful of the part of the preview that is showing, and
 * the others are drawn one at a time, in book order, each when the window has nothing else to
 * do. Each task then lays out a single page, so a click waits for one page at most, and the
 * whole book is there to look at by the time anyone scrolls far.
 */
export function drawDeferredPages(): void {
    // The preview is a frame in Bloom's window, so the observer's root has to be this document:
    // without one, the root is Bloom's whole window, and a page just below the frame is cut off
    // by the frame before the margin is applied. With this document as the root, "100%" is the
    // frame's own height, whatever size the frame becomes.
    const nearView = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) draw(entry.target);
            });
        },
        { root: document, rootMargin: "100% 0px" },
    );
    const draw = (page: Element) => {
        page.classList.remove("bloom-previewDeferred");
        nearView.unobserve(page);
    };
    document
        .querySelectorAll(kDeferredPageSelector)
        .forEach((page) => nearView.observe(page));

    // A window that Chromium does not draw (behind others, or off the screen) may get no idle
    // time at all; the timeout makes sure that every page is drawn anyway.
    const drawNextWhenIdle = () => {
        const page = document.querySelector(kDeferredPageSelector);
        if (!page) {
            nearView.disconnect();
            return;
        }
        draw(page);
        window.requestIdleCallback(drawNextWhenIdle, { timeout: 500 });
    };
    window.requestIdleCallback(drawNextWhenIdle, { timeout: 500 });
}
