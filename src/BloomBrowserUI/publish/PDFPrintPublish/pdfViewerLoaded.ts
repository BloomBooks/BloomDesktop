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
// Now and then the viewer never reads the PDF at all: it stays at "0 of 0" and never answers,
// though as a rule it answers in under a second. On GitHub's runners that happened about once in
// 90 previews, and loading the iframe again gave a viewer that answered at once. So when the viewer
// has not answered after kReloadAfter, we load the iframe again, up to kReloads times.
//
// Should a WebView2 update stop the viewer answering, Print must not stay off for good, so when the
// last load's viewer has not answered either, we stop waiting and report the PDF as loaded anyway:
// Print then works as it did before this wait, with the old race only for a click in the viewer's
// first seconds.

const kPostInterval = 100; // milliseconds
export const kReloadAfter = 4000; // milliseconds
export const kReloads = 2;
// How long the viewer has, over all its loads, before we report the PDF as loaded anyway.
export const kGiveUpAfter = kReloadAfter * (kReloads + 1);

/**
 * Call `onLoaded` once the PDF viewer in `iframe`, which has just fired its load event, has loaded
 * its PDF. A viewer that has not answered after kReloadAfter gets its iframe loaded again, up to
 * kReloads times, and after the last load, `onLoaded` is called anyway. Returns a function that
 * stops waiting; call it when the iframe gets another PDF, or goes away.
 *
 * The iframe fires its load event again for each reload, and those loads belong to this wait: the
 * caller must not start another wait for them.
 */
export function whenPdfViewerHasLoaded(
    iframe: HTMLIFrameElement,
    onLoaded: () => void,
): () => void {
    let reloadsLeft = kReloads;
    let postTimer = 0;
    let reloadTimer = 0;
    // From a reload until the iframe's next load event, an answer would come from the viewer that
    // is going away.
    let reloading = false;

    const askViewer = () => {
        reloading = false;
        const embed = iframe.contentDocument?.querySelector("embed");
        // The <embed> of a PDF has a postMessage() that sends to the viewer; its type does not
        // say so.
        const viewer = embed as unknown as {
            postMessage(message: unknown): void;
        } | null;
        const postToViewer = () => viewer?.postMessage({ type: "initialize" });
        postTimer = window.setInterval(postToViewer, kPostInterval);
        reloadTimer = window.setTimeout(onNoAnswer, kReloadAfter);
        postToViewer();
    };
    const stopAsking = () => {
        window.clearInterval(postTimer);
        window.clearTimeout(reloadTimer);
    };
    const onNoAnswer = () => {
        stopAsking();
        if (reloadsLeft === 0) {
            stop();
            onLoaded();
            return;
        }
        reloadsLeft--;
        reloading = true;
        iframe.addEventListener("load", askViewer, { once: true });
        // Setting src to the URL that it has loads the iframe again.
        const src = iframe.src;
        iframe.src = src;
    };
    const onMessage = (event: MessageEvent) => {
        if (event.data?.type !== "documentLoaded" || reloading) return;
        stop();
        if (event.data.load_state === "success") onLoaded();
    };
    const stop = () => {
        stopAsking();
        iframe.removeEventListener("load", askViewer);
        window.removeEventListener("message", onMessage);
    };
    window.addEventListener("message", onMessage);
    askViewer();
    return stop;
}
