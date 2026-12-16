// WebView2 shows a PDF in an iframe with its built-in PDF viewer, which puts an <embed> in the
// iframe's document and reads the PDF in a frame of its own. The iframe's load event comes as soon
// as that <embed> is there, which can be seconds before the viewer has read the PDF. A print() of
// the iframe before then opens no print dialog and leaves the viewer at "0 of 0" pages for good.
//
// The viewer posts {type: "documentLoaded", load_state: "success" | "failed"} to a window that has
// posted a message to its <embed>: at once when it has already loaded the PDF, and otherwise when
// it finishes. It drops the messages that come before it is listening, and nothing tells the page
// when it starts listening, so we post until it answers.
//
// Should a WebView2 update stop the viewer answering, Print must not stay off for good, so after
// kGiveUpAfter we stop waiting and report the PDF as loaded anyway: Print then works as it did
// before this wait, with the old race only for a click in the viewer's first seconds.

const kPostInterval = 100; // milliseconds
export const kGiveUpAfter = 10000; // milliseconds

/**
 * Call `onLoaded` once the PDF viewer in `iframe` has loaded its PDF, or after kGiveUpAfter if the
 * viewer has not answered by then. Returns a function that stops waiting; call it when the iframe
 * gets another PDF, or goes away.
 */
export function whenPdfViewerHasLoaded(
    iframe: HTMLIFrameElement,
    onLoaded: () => void,
): () => void {
    const embed = iframe.contentDocument?.querySelector("embed");
    // The <embed> of a PDF has a postMessage() that sends to the viewer; its type does not say so.
    const viewer = embed as unknown as {
        postMessage(message: unknown): void;
    } | null;
    const postToViewer = () => viewer?.postMessage({ type: "initialize" });
    const postTimer = window.setInterval(postToViewer, kPostInterval);
    const giveUpTimer = window.setTimeout(() => {
        stop();
        onLoaded();
    }, kGiveUpAfter);
    const onMessage = (event: MessageEvent) => {
        if (event.data?.type !== "documentLoaded") return;
        stop();
        if (event.data.load_state === "success") onLoaded();
    };
    const stop = () => {
        window.clearInterval(postTimer);
        window.clearTimeout(giveUpTimer);
        window.removeEventListener("message", onMessage);
    };
    window.addEventListener("message", onMessage);
    postToViewer();
    return stop;
}
