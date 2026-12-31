// A dialog in the page's own frame, which has the fonts of the book's languages, cannot cover what is around that frame:
// the list of pages, the toolbox and the bar above. This covers them from the root of the workspace while it is open.

const kCoverId = "cover-all-but-page";
let uncover: (() => void) | undefined;

/** Keep the mouse and the keyboard away from all but the frame of the page, or stop doing so. */
export function coverAllButPage(isCovered: boolean): void {
    uncover?.();
    uncover = undefined;
    if (!isCovered) return;

    const pageFrame = document.getElementById("page") as HTMLIFrameElement;
    const cover = document.createElement("div");
    cover.id = kCoverId;
    // The gray of the dialog's own backdrop. The dialogs of the workspace are above this.
    cover.style.cssText =
        "position: fixed; inset: 0; z-index: 10000; background: rgba(0, 0, 0, 0.5);";
    // A hole where the page's frame is: a path around the window, and one around the frame.
    const placeHole = () => {
        const { left, top, right, bottom } = pageFrame.getBoundingClientRect();
        cover.style.clipPath = `path(evenodd, "M0 0H${window.innerWidth}V${window.innerHeight}H0Z M${left} ${top}H${right}V${bottom}H${left}Z")`;
    };
    placeHole();
    const observer = new ResizeObserver(placeHole);
    observer.observe(pageFrame);
    observer.observe(document.documentElement);
    document.body.appendChild(cover);

    const otherFrames = Array.from(document.querySelectorAll("iframe")).filter(
        (frame) => frame !== pageFrame,
    );
    otherFrames.forEach((frame) => (frame.inert = true));

    // When the page goes, its dialog goes with it, and does not say so.
    const pageWasLoaded = () => coverAllButPage(false);
    pageFrame.addEventListener("load", pageWasLoaded);
    uncover = () => {
        observer.disconnect();
        cover.remove();
        otherFrames.forEach((frame) => (frame.inert = false));
        pageFrame.removeEventListener("load", pageWasLoaded);
    };
}
