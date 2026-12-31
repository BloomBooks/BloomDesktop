import { useRef, useState } from "react";
import { get } from "../utils/bloomApi";
import { useMountEffect } from "../utils/useMountEffect";
import { useSubscribeToWebSocketForObjectInMessageParam } from "../utils/WebSocketManager";

export interface ISelectedBookInfo {
    id: string | undefined;
    title: string | undefined; // what the Collections tab calls it
    saveable: boolean; // changes can safely be saved, including considering whether checked out if necessary
    deletable: boolean; // if true, the book can be deleted, even if not saveable (e.g., book in error state)
    collectionKind: "main" | "factory" | "error" | "other"; //error indicates the book is not usable for anything.
    aboutBookInfoUrl: string | undefined;
    isTemplate: boolean;
    lockedByAi: boolean; // an AI is changing the book's files, so it cannot be saved (see BookLocks.cs)
    // Who has it locked: the AI of the Assistant, which Bloom can stop; an AI somewhere else, such as in a
    // terminal, which goes on by itself; or Bloom, which is undoing an AI's
    // change or uploading the book.
    lockedBy?: "assistant" | "otherAi" | "undo" | "upload" | null;
}

export const DefaultSelectedBookInfo: ISelectedBookInfo = {
    id: undefined,
    title: undefined,
    saveable: false,
    deletable: false,
    collectionKind: "error", // better to see no button at all until we know which it is
    aboutBookInfoUrl: undefined,
    isTemplate: false,
    lockedByAi: false,
};

// Anything that uses this will always have the current book info. The first render will see the default
// (nothing selected); immediately after, when we get the info from our server, another render will
// see the then-current information, and any time the selection changes another render will
// yield the new information, based on this code monitoring a websocket.
export function useMonitorBookSelection(): ISelectedBookInfo {
    const [selectedBookInfo, setSelectedBookInfo] = useState<ISelectedBookInfo>(
        DefaultSelectedBookInfo,
    );

    // News can come before the reply to our question, which is out of date then.
    const hasNews = useRef(false);

    // At this point, even a change of TC status on a book will cause Bloom to fire
    // BookSelection.InvokeSelectionChanged(), via TeamCollectionApi.UpdateUiForBook().
    // As a result, the top-level (WorkspaceView) handler for changing selection fires the websocket
    // event referenced here.
    useSubscribeToWebSocketForObjectInMessageParam<ISelectedBookInfo>(
        "book-selection",
        "changed",
        (e) => {
            hasNews.current = true;
            setSelectedBookInfo(e);
        },
    );
    useMountEffect(() => {
        get("app/selectedBookInfo", (response) => {
            if (!hasNews.current) setSelectedBookInfo(response.data);
        });
    });
    return selectedBookInfo;
}
