import { describe, expect, it } from "vitest";
import { TabRequestQueue } from "./tabRequestQueue";
import type { WorkspaceTabId } from "./TopBar";

/**
 * Stands in for Bloom: keeps every request that the queue sends, and lets the test answer the
 * open one (or make it fail) when it chooses.
 */
function makeFakeBloom() {
    const sent: WorkspaceTabId[] = [];
    let open = 0;
    let peakOpen = 0;
    let settle: ((failed: boolean) => void) | undefined;
    const send = (tab: WorkspaceTabId): Promise<unknown> => {
        sent.push(tab);
        open++;
        peakOpen = Math.max(peakOpen, open);
        return new Promise((resolve, reject) => {
            settle = (failed) => {
                open--;
                settle = undefined;
                if (failed) reject(new Error(`the request for ${tab} failed`));
                else resolve(undefined);
            };
        });
    };
    /** Answer the open request, or make it fail, and let the queue react before returning. */
    const finish = async (failed: boolean) => {
        if (!settle) throw new Error("test error: no request is open");
        settle(failed);
        await flushPromises();
    };
    return {
        sent,
        send,
        peakOpen: () => peakOpen,
        hasOpenRequest: () => open > 0,
        answer: () => finish(false),
        fail: () => finish(true),
    };
}

async function flushPromises() {
    for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("TabRequestQueue", () => {
    it("sends a click on another tab at once", () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        expect(bloom.sent).toEqual(["publish"]);
    });

    it("sends nothing for a click on the active tab when no request is open", () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("edit", "edit");
        expect(bloom.sent).toEqual([]);
    });

    it("holds clicks while a request is open, then sends only the latest", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        queue.request("collection", "edit");
        queue.request("edit", "edit");
        queue.request("collection", "edit");
        expect(
            bloom.sent,
            "nothing more goes while Bloom has a request open",
        ).toEqual(["publish"]);

        await bloom.answer();
        expect(bloom.sent).toEqual(["publish", "collection"]);

        await bloom.answer();
        expect(bloom.sent, "the clicks were all used up").toEqual([
            "publish",
            "collection",
        ]);
        expect(bloom.hasOpenRequest()).toBe(false);
    });

    it("sends nothing more when the clicks end on the tab already asked for", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        queue.request("edit", "edit");
        // The top bar still shows Edit as active, but Bloom is on its way to Publish.
        queue.request("publish", "edit");
        await bloom.answer();
        expect(bloom.sent).toEqual(["publish"]);
        expect(bloom.hasOpenRequest()).toBe(false);
    });

    it("sends a click on the out-of-date active tab while Bloom is leaving it", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        // The top bar still shows Edit as active, but Bloom is on its way to Publish, so going
        // back to Edit needs a request of its own.
        queue.request("edit", "edit");
        await bloom.answer();
        expect(bloom.sent).toEqual(["publish", "edit"]);
    });

    it("ends a burst on the tab clicked last, with one request open at a time", async () => {
        // Burst 3 of rapid-tab-switching.spec.ts, which left Bloom on Collections in the nightly
        // of 2026-12-09 (BL-17407). Bloom answers after the second click and after the fifth.
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "collection");
        queue.request("edit", "collection");
        await bloom.answer();
        queue.request("publish", "publish");
        queue.request("collection", "publish");
        queue.request("edit", "publish");
        await bloom.answer();
        // By now Bloom has told the top bar that Edit is active.
        queue.request("edit", "edit");
        while (bloom.hasOpenRequest()) await bloom.answer();

        expect(bloom.sent[bloom.sent.length - 1]).toBe("edit");
        expect(bloom.peakOpen()).toBe(1);
    });

    it("still sends the next tab when a request fails, and lets the failure be seen", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        const first = queue.request("publish", "edit");
        expect(
            first,
            "test setup: the first click should send a request",
        ).toBeDefined();
        queue.request("collection", "edit");
        const failure = expect(first).rejects.toThrow(
            "the request for publish failed",
        );
        await bloom.fail();
        await failure;
        expect(bloom.sent).toEqual(["publish", "collection"]);
    });

    it("sends a click on the tab shown as active when Bloom has just answered a request for another", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        await bloom.answer();
        // Bloom is on Publish, but its report of that has not reached the top bar yet.
        queue.request("edit", "edit");
        expect(bloom.sent).toEqual(["publish", "edit"]);
    });

    it("sends nothing for a click on the active tab once Bloom's report has caught up", async () => {
        const bloom = makeFakeBloom();
        const queue = new TabRequestQueue(bloom.send);
        queue.request("publish", "edit");
        await bloom.answer();
        queue.request("publish", "publish");
        expect(bloom.sent).toEqual(["publish"]);
    });
});
