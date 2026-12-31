import * as React from "react";
import { post } from "../../utils/bloomApi";
import { makeListeners } from "../../utils/listeners";

// Whether the AI chat sidebar is open. It is kept only here, in the page, so it stays when the person goes to another tab
// of Bloom. The sidebar is closed when Bloom starts, and when a collection opens, which gets a new page.
let open = false;
const listeners = makeListeners();

// Call this when the person opens or closes the sidebar.
export function setAiChatOpen(value: boolean) {
    open = value;
    listeners.notify();
}

// Open the sidebar because the person asked for it.
export function openAiChat() {
    if (open) return;
    setAiChatOpen(true);
    // For analytics.
    post("aiChat/opened");
}

export function useAiChatOpen(): boolean {
    return React.useSyncExternalStore(listeners.listen, () => open);
}
