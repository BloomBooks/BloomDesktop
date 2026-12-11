// WebView2 shows a PDF in an iframe with its built-in PDF viewer, which puts an <embed> in the
// iframe's document and reads the PDF in a frame of its own. The iframe's load event comes as soon
// as that <embed> is there, which can be seconds before the viewer has read the PDF. A print() of
// the iframe before then opens no print dialog and leaves the viewer at "0 of 0" pages for good.
//
// The viewer posts {type: "documentLoaded", load_state: "success" | "failed"} to a window that has
// posted a message to its <embed>: at once when it has already loaded the PDF, and otherwise when
// it finishes. It drops the messages that come before it is listening, and nothing tells the page
// when it starts listening, so we post until it answers.

const kPostInterval = 100; // milliseconds

/**
 * Call `onLoaded` once the PDF viewer in `iframe` has loaded its PDF. Returns a function that
 * stops waiting; call it when the iframe gets another PDF, or goes away.
 */
export function whenPdfViewerHasLoaded(
    iframe: HTMLIFrameElement,
    onLoaded: () => void,
): () => void {
    const embed = iframe.contentDocument?.querySelector("embed");
    if (!embed) return () => {};
    const pageWindow = iframe.ownerDocument.defaultView;
    if (!pageWindow) return () => {};
    // The <embed> of a PDF has a postMessage() that sends to the viewer; its type does not say so.
    const viewer = embed as unknown as { postMessage(message: unknown): void };
    const postToViewer = () => viewer.postMessage({ type: "initialize" });
    const timer = pageWindow.setInterval(postToViewer, kPostInterval);
    const onMessage = (event: MessageEvent) => {
        if (event.data?.type !== "documentLoaded") return;
        stop();
        if (event.data.load_state === "success") onLoaded();
    };
    const stop = () => {
        pageWindow.clearInterval(timer);
        pageWindow.removeEventListener("message", onMessage);
    };
    pageWindow.addEventListener("message", onMessage);
    postToViewer();
    return stop;
}
