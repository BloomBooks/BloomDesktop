import * as React from "react";
import { getWorkspaceBundleExports } from "../../bookEdit/js/workspaceFrames";
import { IServiceKeyCheck } from "./ServiceKeyForm";

const kSettingsClosedEvent = "CollectionSettingsClosed";

/**
 * By the id of each online service whose key changed while the settings were open: what it said about the key, or undefined
 * if the person removed that.
 */
export type AcceptedKeys = Record<string, IServiceKeyCheck | undefined>;

/**
 * The Collection Settings dialog calls this after it has closed, unless Bloom then opens the collection again, which would
 * interrupt whatever goes on because of it. If a service accepts a key only after that, the dialog calls this once more.
 */
export function announceSettingsClosed(acceptedKeys: AcceptedKeys) {
    document.dispatchEvent(
        new CustomEvent(kSettingsClosedEvent, { detail: acceptedKeys }),
    );
}

/**
 * Returns a function that takes the person to the only place where they enter the key of an online service, in the settings
 * of the collection. onChanged gets called when the settings have closed, if the key of the service has changed there, with
 * undefined if the person has removed it.
 * openedHere tells whether it was that function that opened them. It is false if the answer about the key came only after
 * they had closed, because by then the person may be doing something else.
 */
export function useConnectService(
    serviceId: string,
    onChanged: (
        check: IServiceKeyCheck | undefined,
        openedHere: boolean,
    ) => void,
): () => void {
    const openedHere = React.useRef(false);
    // An effect, because the event comes from outside of React. It runs each time, so that it has the newest onChanged.
    React.useEffect(() => {
        const handleClosed = (event: Event) => {
            const changes = (event as CustomEvent<AcceptedKeys>).detail;
            const wasOpenedHere = openedHere.current;
            openedHere.current = false;
            if (serviceId in changes)
                onChanged(changes[serviceId], wasOpenedHere);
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
