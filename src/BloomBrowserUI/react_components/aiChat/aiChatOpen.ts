import * as React from "react";

// Whether the AI chat sidebar is open. We remember it, because Bloom's page can reload.
const kStorageKey = "aiChatSidebarOpen";
const listeners = new Set<() => void>();

export function setAiChatOpen(open: boolean) {
    localStorage.setItem(kStorageKey, open.toString());
    listeners.forEach((listener) => listener());
}

function isAiChatOpen(): boolean {
    return localStorage.getItem(kStorageKey) === "true";
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useAiChatOpen(): boolean {
    return React.useSyncExternalStore(subscribe, isAiChatOpen);
}
