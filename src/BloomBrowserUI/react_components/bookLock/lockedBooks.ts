import * as React from "react";
import { useMonitorBookSelection } from "../../app/selectedBook";
import { get, postString } from "../../utils/bloomApi";
import { useMountEffect } from "../../utils/useMountEffect";
import { useSubscribeToWebSocketForObjectInMessageParam } from "../../utils/WebSocketManager";

// A book that an AI is changing. See BookLocks.cs, which keeps the list, and BookLockApi.cs.
export interface ILockedBook {
    id: string;
}

// The lock on the book that is selected in Bloom, or undefined if no AI is changing it.
export function useLockOfSelectedBook(): ILockedBook | undefined {
    const bookId = useMonitorBookSelection().id;
    const [lockedBooks, setLockedBooks] = React.useState<ILockedBook[]>([]);
    // News can come before the reply to our question, which is out of date then.
    const hasNews = React.useRef(false);
    useSubscribeToWebSocketForObjectInMessageParam<ILockedBook[]>(
        "bookLock",
        "lockedBooks",
        (books) => {
            hasNews.current = true;
            setLockedBooks(books);
        },
    );
    // An effect, because this gets the initial state from outside of React. Bloom's window can load again
    // while an AI is at work.
    useMountEffect(() => {
        get("bookLock/lockedBooks", (result) => {
            if (!hasNews.current) setLockedBooks(result.data);
        });
    });
    return lockedBooks.find((book) => book.id === bookId);
}

// Give the person the book back, although Bloom can't stop the AI.
export function takeBookBack(lock: ILockedBook): void {
    postString("bookLock/takeBack", lock.id);
}
