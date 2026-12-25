import * as React from "react";
import { useMonitorBookSelection } from "../../app/selectedBook";
import { get, postString } from "../../utils/bloomApi";
import { useSubscribeToWebSocketForObjectInMessageParam } from "../../utils/WebSocketManager";

// A book that an AI is changing. See BookLocks.cs, which keeps the list, and BookLockApi.cs.
export interface ILockedBook {
    id: string;
    // Whether Bloom can stop the AI, which is so for the one in the sidebar. An AI in a terminal, say, goes
    // on by itself, and the person can only take the book back from it.
    canStop: boolean;
}

// The lock on the book that is selected in Bloom, or undefined if no AI is changing it.
export function useLockOfSelectedBook(): ILockedBook | undefined {
    const bookId = useMonitorBookSelection().id;
    const [lockedBooks, setLockedBooks] = React.useState<ILockedBook[]>([]);
    useSubscribeToWebSocketForObjectInMessageParam<ILockedBook[]>(
        "aiChat",
        "lockedBooks",
        setLockedBooks,
    );
    // An effect, because this gets the initial state from outside of React. Bloom's window can load again
    // while an AI is at work.
    React.useEffect(() => {
        get("aiChat/lockedBooks", (result) => setLockedBooks(result.data));
    }, []);
    return lockedBooks.find((book) => book.id === bookId);
}

// Stop the AI if we can, and give the person the book back.
export function endLock(lock: ILockedBook): void {
    postString("aiChat/endLock", lock.id);
}
