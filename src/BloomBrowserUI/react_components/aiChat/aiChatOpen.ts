import * as React from "react";
import { get, postBoolean } from "../../utils/bloomApi";
import { makeListeners } from "../../utils/listeners";
import { useMountEffect } from "../../utils/useMountEffect";

// Whether the AI chat sidebar is open, or undefined until Bloom has told us. Bloom remembers it in the person's settings
// (aiChat/isOpen in AiChatApi.cs), because it deletes everything that the browser keeps when it exits.
let open: boolean | undefined;
const listeners = makeListeners();

// False when the sidebar appears because it was open when Bloom's page closed.
let openedByPerson = false;

function setOpen(value: boolean) {
    open = value;
    listeners.notify();
}

// Call this when the person opens or closes the sidebar.
export function setAiChatOpen(value: boolean) {
    openedByPerson = value;
    setOpen(value);
    postBoolean("aiChat/isOpen", value);
}

export function wasAiChatOpenedByPerson(): boolean {
    return openedByPerson;
}

export function useAiChatOpen(): boolean | undefined {
    // An effect, because this gets the initial state from outside of React.
    useMountEffect(() => {
        if (open === undefined)
            get("aiChat/isOpen", (result) => setOpen(result.data));
    });
    return React.useSyncExternalStore(listeners.listen, () => open);
}
