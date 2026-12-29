import * as React from "react";
import { getWorkspaceBundleExports } from "../../bookEdit/js/workspaceFrames";
import { IServiceKeyCheck } from "./ServiceKeyForm";

const kSettingsClosedEvent = "CollectionSettingsClosed";

/** By the id of each online service that accepted a key while the settings were open: what it said about the key. */
export type AcceptedKeys = Record<string, IServiceKeyCheck | undefined>;

/**
 * The Collection Settings dialog calls this after it has closed, unless Bloom then opens the collection again, which would
 * interrupt whatever goes on because of it.
 */
export function announceSettingsClosed(acceptedKeys: AcceptedKeys) {
    document.dispatchEvent(
        new CustomEvent(kSettingsClosedEvent, { detail: acceptedKeys }),
    );
}

/**
 * Returns a function that takes the person to the only place where they enter the key of an online service, in the settings
 * of the collection. onConnected gets called when the settings have closed, if the service has accepted a key there.
 * openedHere tells whether it was that function that opened them.
 */
export function useConnectService(
    serviceId: string,
    onConnected: (check: IServiceKeyCheck, openedHere: boolean) => void,
): () => void {
    const openedHere = React.useRef(false);
    // An effect, because the event comes from outside of React. It runs each time, so that it has the newest onConnected.
    React.useEffect(() => {
        const handleClosed = (event: Event) => {
            const check = (event as CustomEvent<AcceptedKeys>).detail[
                serviceId
            ];
            const wasOpenedHere = openedHere.current;
            openedHere.current = false;
            if (check) onConnected(check, wasOpenedHere);
        };
        document.addEventListener(kSettingsClosedEvent, handleClosed);
        return () =>
            document.removeEventListener(kSettingsClosedEvent, handleClosed);
    });
    return () => {
        openedHere.current = true;
        getWorkspaceBundleExports().showCollectionSettingsDialog(
            "advanced",
            serviceId,
        );
    };
}
