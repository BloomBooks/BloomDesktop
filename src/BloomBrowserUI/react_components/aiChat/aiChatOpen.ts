import * as React from "react";
import { makeListeners } from "../../utils/listeners";

// Whether the AI chat sidebar is open. We remember it, because Bloom's page can reload.
const kStorageKey = "aiChatSidebarOpen";
const listeners = makeListeners();

export function setAiChatOpen(open: boolean) {
    localStorage.setItem(kStorageKey, open.toString());
    listeners.notify();
}

function isAiChatOpen(): boolean {
    return localStorage.getItem(kStorageKey) === "true";
}

export function useAiChatOpen(): boolean {
    return React.useSyncExternalStore(listeners.listen, isAiChatOpen);
}
