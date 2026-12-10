// Bloom marks every page of the Collections tab's preview after the first few with this class
// (Book.DeferPreviewOfLaterPages), and previewMode.less hides the content of a page that has it.
export const kDeferredPageClass = "bloom-previewDeferred";

/**
 * Draw the pages of the preview that Bloom deferred. Drawing every page of a long book with many
 * pictures at once keeps Bloom's whole window from taking a click for many seconds, since the
 * preview runs on the same thread as the rest of Bloom's UI (BL-13495). So a deferred page is
 * drawn as soon as it comes within a screenful of the part of the preview that is showing, and
 * the others are drawn one at a time, in book order, each when the window has nothing else to
 * do. Each task then lays out a single page, so a click waits for one page at most, and the
 * whole book is there to look at by the time anyone scrolls far.
 */
export function drawDeferredPages(doc: Document): void {
    const deferred = Array.from(
        doc.querySelectorAll(`.bloom-page.${kDeferredPageClass}`),
    );
    if (deferred.length === 0) return;

    const nearView = new IntersectionObserver(
        (entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) draw(entry.target);
            });
        },
        { rootMargin: "100% 0px" },
    );
    const draw = (page: Element) => {
        page.classList.remove(kDeferredPageClass);
        nearView.unobserve(page);
    };
    deferred.forEach((page) => nearView.observe(page));

    const win = doc.defaultView ?? window;
    // A window that Chromium does not draw (behind others, or off the screen) may get no idle
    // time at all; the timeout makes sure that every page is drawn anyway.
    const whenIdle = (callback: () => void) =>
        win.requestIdleCallback(callback, { timeout: 500 });
    let next = 0;
    const drawNextWhenIdle = () => {
        while (
            next < deferred.length &&
            !deferred[next].classList.contains(kDeferredPageClass)
        )
            next++;
        if (next >= deferred.length) {
            nearView.disconnect();
            return;
        }
        draw(deferred[next]);
        whenIdle(drawNextWhenIdle);
    };
    whenIdle(drawNextWhenIdle);
}
