import { afterEach, describe, expect, it, vi } from "vitest";

import {
    getBloomPageElement,
    getPageIframeBody,
    whenBloomPageIsReady,
} from "./shared";

function setUpPageIframe(): HTMLBodyElement {
    const iframe = document.createElement("iframe");
    iframe.id = "page";
    document.body.appendChild(iframe);
    return iframe.contentDocument!.body;
}

afterEach(() => {
    document.body.innerHTML = "";
});

describe("shared editable page helpers", () => {
    it("finds the bloom page inside the page iframe body", () => {
        const body = setUpPageIframe();
        const page = document.createElement("div");
        page.className = "bloom-page";
        body.appendChild(page);

        expect(getPageIframeBody()).toBe(body);
        expect(getBloomPageElement()).toBe(page);
    });

    it("waits for the bloom page to appear after the iframe body exists", async () => {
        const body = setUpPageIframe();
        body.appendChild(document.createElement("div"));
        const onReady = vi.fn();

        const dispose = whenBloomPageIsReady(onReady);

        expect(onReady).not.toHaveBeenCalled();

        const page = document.createElement("div");
        page.className = "bloom-page";
        body.appendChild(page);

        await vi.waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
        });
        expect(onReady).toHaveBeenCalledWith(page);

        dispose();
    });

    // The Edit tab sets the page frame's src when it is activated again (after Publish, say), and
    // switchContentPage replaces the frame itself, so the page can arrive in a body that did not
    // exist when the caller started waiting (BL-17474).
    it("finds the bloom page when it arrives in a new page frame", async () => {
        const oldBody = setUpPageIframe();
        const onReady = vi.fn();

        const dispose = whenBloomPageIsReady(onReady);

        // switchContentPage keeps the old frame on screen until the new one is ready.
        document.getElementById("page")!.id = "oldPage";
        const newBody = setUpPageIframe();
        expect(newBody, "the new frame should have its own body").not.toBe(
            oldBody,
        );
        const page = document.createElement("div");
        page.className = "bloom-page";
        newBody.appendChild(page);

        await vi.waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
        });
        expect(onReady).toHaveBeenCalledWith(page);

        dispose();
    });

    it("finds the bloom page when the page frame did not exist yet", async () => {
        expect(getPageIframeBody(), "no page frame should exist yet").toBe(
            null,
        );
        const onReady = vi.fn();

        const dispose = whenBloomPageIsReady(onReady);

        const body = setUpPageIframe();
        const page = document.createElement("div");
        page.className = "bloom-page";
        body.appendChild(page);

        await vi.waitFor(() => {
            expect(onReady).toHaveBeenCalledTimes(1);
        });
        expect(onReady).toHaveBeenCalledWith(page);

        dispose();
    });

    it("does not report the page after it is disposed", async () => {
        const body = setUpPageIframe();
        const onReady = vi.fn();
        const otherOnReady = vi.fn();

        const dispose = whenBloomPageIsReady(onReady);
        dispose();
        const disposeOther = whenBloomPageIsReady(otherOnReady);

        const page = document.createElement("div");
        page.className = "bloom-page";
        body.appendChild(page);

        // Once the other waiter has seen the page, the disposed one has had the same chances.
        await vi.waitFor(() => {
            expect(otherOnReady).toHaveBeenCalledTimes(1);
        });
        expect(onReady).not.toHaveBeenCalled();

        disposeOther();
    });
});
