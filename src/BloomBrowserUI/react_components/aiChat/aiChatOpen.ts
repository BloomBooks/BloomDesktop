import * as React from "react";
import { makeListeners } from "../../utils/listeners";

// Whether the AI chat sidebar is open. We remember it, because Bloom's page can reload.
const kStorageKey = "aiChatSidebarOpen";
const listeners = makeListeners();

// False when the sidebar appears because it was open when Bloom's page closed.
let openedByPerson = false;

// Call this when the person opens or closes the sidebar.
export function setAiChatOpen(open: boolean) {
    openedByPerson = open;
    localStorage.setItem(kStorageKey, open.toString());
    listeners.notify();
}

export function wasAiChatOpenedByPerson(): boolean {
    return openedByPerson;
}

function isAiChatOpen(): boolean {
    return localStorage.getItem(kStorageKey) === "true";
}

export function useAiChatOpen(): boolean {
    return React.useSyncExternalStore(listeners.listen, isAiChatOpen);
}
