import type { WorkspaceTabId } from "./TopBar";

/**
 * Sends the top bar's requests to change tabs to Bloom one at a time, so that Bloom ends on the
 * tab that the user clicked last.
 *
 * Bloom's server takes each request on a thread of its own and then waits for the UI thread, so
 * two requests that are open at once can reach the UI thread in either order. A burst of clicks
 * could then leave Bloom on a tab other than the last one clicked, with the top bar showing that
 * tab too (BL-17256, BL-17407).
 *
 * So while a request is open, a click only records the tab that the user now wants. When Bloom
 * answers, the tab of the latest such click is sent, and the clicks in between are dropped: Bloom
 * would only have passed through their tabs on its way.
 */
export class TabRequestQueue {
    private readonly send: (tab: WorkspaceTabId) => Promise<unknown>;
    // The tab of the request that Bloom has not answered yet, if one is open.
    private openRequestTab: WorkspaceTabId | undefined;
    // The tab to ask for once Bloom answers the open request, if the user clicked one since.
    private nextTab: WorkspaceTabId | undefined;
    // The tab of the last request that Bloom answered, if any.
    private answeredTab: WorkspaceTabId | undefined;

    public constructor(send: (tab: WorkspaceTabId) => Promise<unknown>) {
        this.send = send;
    }

    /**
     * The user clicked the given tab. activeTab is the tab that Bloom last said was active. That
     * is out of date while a request is open, and for a moment after Bloom answers one, until
     * Bloom's report of the new tab reaches the top bar. So a click on activeTab sends nothing
     * only when no request is open and activeTab is the tab of the last request answered (or no
     * request has been sent yet). Otherwise it goes: a request for the tab that Bloom is already
     * on does no harm, since Bloom does nothing for it.
     *
     * Returns the promise of the request that this click sent at once, or undefined when it sent
     * none. That promise rejects as the request does, so that a failed request is reported as it
     * would be without the queue; the next request goes anyway.
     */
    public request(
        tab: WorkspaceTabId,
        activeTab: WorkspaceTabId,
    ): Promise<unknown> | undefined {
        if (this.openRequestTab === undefined) {
            const activeTabIsCurrent =
                this.answeredTab === undefined ||
                this.answeredTab === activeTab;
            if (tab === activeTab && activeTabIsCurrent) return undefined;
            return this.sendNow(tab);
        }
        // Bloom will end on the open request's tab unless another request follows it.
        this.nextTab = tab === this.openRequestTab ? undefined : tab;
        return undefined;
    }

    private sendNow(tab: WorkspaceTabId): Promise<unknown> {
        this.openRequestTab = tab;
        return this.send(tab).finally(() => {
            this.openRequestTab = undefined;
            this.answeredTab = tab;
            const next = this.nextTab;
            this.nextTab = undefined;
            if (next !== undefined) void this.sendNow(next);
        });
    }
}
