// Changing the HTML that a box's CKEditor records as an undo snapshot.

/** The part of a CKEditor editor that listens for its events. */
export interface ICkeditorEventSource {
    on(
        eventName: string,
        listener: (evt: { data?: unknown }) => void,
        scope?: unknown,
        listenerData?: unknown,
        priority?: number,
    ): void;
}

/**
 * Pass each undo snapshot of `editor` whose HTML contains `marker` (a class name, say) through
 * `filter`, and record what it returns instead. It listens at `priority`, by default 20, after the
 * editable's own getSnapshot listener (priority 10), which fills in the HTML.
 */
export function filterCkeditorSnapshots(
    editor: ICkeditorEventSource,
    marker: string,
    filter: (html: string) => string,
    priority = 20,
): void {
    editor.on(
        "getSnapshot",
        (evt) => {
            if (typeof evt.data !== "string") return;
            if (!evt.data.includes(marker)) return;
            evt.data = filter(evt.data);
        },
        undefined,
        undefined,
        priority,
    );
}
