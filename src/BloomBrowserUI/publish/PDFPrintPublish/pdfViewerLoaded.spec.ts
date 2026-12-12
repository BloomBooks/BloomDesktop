import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kGiveUpAfter, whenPdfViewerHasLoaded } from "./pdfViewerLoaded";

// jsdom has no PDF viewer, so the <embed> here records what is posted to it, and the test posts
// the viewer's answers to the page's window as the viewer would.
function makePreview(): { iframe: HTMLIFrameElement; posted: unknown[] } {
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    const embed = iframe.contentDocument!.createElement("embed");
    embed.setAttribute("type", "application/pdf");
    const posted: unknown[] = [];
    (embed as unknown as { postMessage: (m: unknown) => void }).postMessage = (
        message: unknown,
    ) => posted.push(message);
    iframe.contentDocument!.body.appendChild(embed);
    return { iframe, posted };
}

function viewerAnswers(data: unknown) {
    window.dispatchEvent(new MessageEvent("message", { data }));
}

describe("whenPdfViewerHasLoaded", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
        document.body.innerHTML = "";
    });

    it("keeps posting to the viewer until it says that it has loaded the PDF, then stops", () => {
        const { iframe, posted } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        vi.advanceTimersByTime(1000);
        // The viewer drops what comes before it is listening, so one message is not enough.
        expect(posted.length).toBeGreaterThan(5);
        expect(onLoaded).not.toHaveBeenCalled();

        // A message that is not the viewer's answer changes nothing.
        viewerAnswers({ type: "viewport" });
        expect(onLoaded).not.toHaveBeenCalled();

        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
        const postedWhenLoaded = posted.length;
        // Neither more posts nor the give-up fallback come after the viewer's answer.
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(posted.length).toBe(postedWhenLoaded);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("does not report a PDF that the viewer failed to load", () => {
        const { iframe, posted } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        viewerAnswers({ type: "documentLoaded", load_state: "failed" });
        const postedWhenFailed = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(onLoaded).not.toHaveBeenCalled();
        expect(posted.length).toBe(postedWhenFailed);
    });

    it("stops waiting when told to, as when the preview gets another PDF", () => {
        const { iframe, posted } = makePreview();
        const onLoaded = vi.fn();
        const stop = whenPdfViewerHasLoaded(iframe, onLoaded);
        stop();
        const postedWhenStopped = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).not.toHaveBeenCalled();
        expect(posted.length).toBe(postedWhenStopped);
    });

    it("reports the PDF as loaded, and stops posting, when the viewer has not answered in time", () => {
        const { iframe, posted } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        vi.advanceTimersByTime(kGiveUpAfter - 1);
        expect(onLoaded).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onLoaded).toHaveBeenCalledTimes(1);

        const postedWhenGivenUp = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(posted.length).toBe(postedWhenGivenUp);
        // A late answer does not report the PDF a second time.
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("reports the PDF as loaded in time when the iframe has no PDF viewer to ask", () => {
        const iframe = document.createElement("iframe");
        document.body.appendChild(iframe);
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        vi.advanceTimersByTime(kGiveUpAfter - 1);
        expect(onLoaded).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });
});
