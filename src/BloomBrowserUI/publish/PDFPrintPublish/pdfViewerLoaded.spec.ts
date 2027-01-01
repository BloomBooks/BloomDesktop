import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kReloadAfter, whenPdfViewerHasLoaded } from "./pdfViewerLoaded";

// Longer than the whole wait, over both its loads.
const kGiveUpAfter = kReloadAfter * 2;

// jsdom has no PDF viewer, so the <embed> here records what is posted to it, and the test posts
// the viewer's answers to the page's window as the viewer would.
interface IPreview {
    iframe: HTMLIFrameElement;
    posted: unknown[];
    // How many times the iframe was told to load again.
    reloads: () => number;
    // Finish a load, the first or a reload, as WebView2 does: a new <embed> in the iframe, then
    // its load event.
    finishLoad: () => void;
}

function makePreview(): IPreview {
    const iframe = document.createElement("iframe");
    document.body.appendChild(iframe);
    // jsdom loads an iframe that has no src with about:blank, and fires its load event on a timer.
    // A PdfPreview's iframe mounts with the PDF's URL, so that load is not one that the wait sees.
    vi.runOnlyPendingTimers();
    const posted: unknown[] = [];
    let reloads = 0;
    // jsdom does not load an iframe again when its src is set, so the test counts the settings.
    Object.defineProperty(iframe, "src", {
        get: () => "http://localhost:8089/bloom/book.pdf",
        set: () => reloads++,
    });
    const finishLoad = () => {
        const doc = iframe.contentDocument!;
        doc.querySelector("embed")?.remove();
        const embed = doc.createElement("embed");
        embed.setAttribute("type", "application/pdf");
        (
            embed as unknown as { postMessage: (m: unknown) => void }
        ).postMessage = (message: unknown) => posted.push(message);
        doc.body.appendChild(embed);
        iframe.dispatchEvent(new Event("load"));
    };
    return { iframe, posted, reloads: () => reloads, finishLoad };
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

    it("neither asks the viewer nor takes an answer before the iframe's first load", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(posted.length).toBe(0);
        expect(onLoaded).not.toHaveBeenCalled();
        expect(reloads()).toBe(0);

        finishLoad();
        expect(posted.length).toBeGreaterThan(0);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("does not start over for a load that comes while it asks the viewer", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        vi.advanceTimersByTime(kReloadAfter / 2);
        iframe.dispatchEvent(new Event("load"));
        // The reload still comes kReloadAfter after the first load, not after the second one.
        vi.advanceTimersByTime(kReloadAfter / 2);
        expect(reloads()).toBe(1);
        // And no posting goes on from a second round of asking while the iframe reloads.
        const postedWhenReloaded = posted.length;
        vi.advanceTimersByTime(1000);
        expect(posted.length).toBe(postedWhenReloaded);
    });

    it("keeps posting to the viewer until it says that it has loaded the PDF, then stops", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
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
        // Neither more posts, nor a reload, nor the give-up fallback come after the viewer's answer.
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(posted.length).toBe(postedWhenLoaded);
        expect(reloads()).toBe(0);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("does not report a PDF that the viewer failed to load", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        viewerAnswers({ type: "documentLoaded", load_state: "failed" });
        const postedWhenFailed = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(onLoaded).not.toHaveBeenCalled();
        expect(posted.length).toBe(postedWhenFailed);
        expect(reloads()).toBe(0);
    });

    it("stops waiting when told to, as when the preview gets another PDF", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        const stop = whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        stop();
        const postedWhenStopped = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).not.toHaveBeenCalled();
        expect(posted.length).toBe(postedWhenStopped);
        expect(reloads()).toBe(0);
    });

    it("loads the iframe again when the viewer has not answered in time, and reports the PDF when the new viewer answers", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        vi.advanceTimersByTime(kReloadAfter - 1);
        expect(reloads()).toBe(0);
        vi.advanceTimersByTime(1);
        expect(reloads()).toBe(1);

        // Until the new viewer is there, nothing is posted, and an answer from the old viewer,
        // which is going away, does not count.
        const postedWhenReloaded = posted.length;
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        vi.advanceTimersByTime(1000);
        expect(posted.length).toBe(postedWhenReloaded);
        expect(onLoaded).not.toHaveBeenCalled();

        finishLoad();
        vi.advanceTimersByTime(500);
        expect(posted.length).toBeGreaterThan(postedWhenReloaded);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(reloads()).toBe(1);
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("reports the PDF as loaded, and stops, when no load's viewer has answered", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        vi.advanceTimersByTime(kReloadAfter);
        expect(reloads()).toBe(1);
        finishLoad();
        vi.advanceTimersByTime(kReloadAfter - 1);
        expect(onLoaded).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(onLoaded).toHaveBeenCalledTimes(1);
        expect(reloads()).toBe(1);

        const postedWhenGivenUp = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        expect(posted.length).toBe(postedWhenGivenUp);
        expect(reloads()).toBe(1);
        // A late answer does not report the PDF a second time.
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).toHaveBeenCalledTimes(1);
    });

    it("stops waiting when told to during a reload", () => {
        const { iframe, posted, reloads, finishLoad } = makePreview();
        const onLoaded = vi.fn();
        const stop = whenPdfViewerHasLoaded(iframe, onLoaded);
        finishLoad();
        vi.advanceTimersByTime(kReloadAfter);
        expect(reloads()).toBe(1);
        stop();
        finishLoad();
        const postedWhenStopped = posted.length;
        vi.advanceTimersByTime(kGiveUpAfter);
        viewerAnswers({ type: "documentLoaded", load_state: "success" });
        expect(onLoaded).not.toHaveBeenCalled();
        expect(posted.length).toBe(postedWhenStopped);
        expect(reloads()).toBe(1);
    });
});
