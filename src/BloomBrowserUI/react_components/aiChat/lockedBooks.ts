import * as React from "react";
import { useMonitorBookSelection } from "../../app/selectedBook";
import { get, postString } from "../../utils/bloomApi";
import { useSubscribeToWebSocketForObjectInMessageParam } from "../../utils/WebSocketManager";

// A book that an AI is changing. See BookLocks.cs, which keeps the list, and BookLockApi.cs.
export interface ILockedBook {
    id: string;
    // Who is changing it: the AI in the sidebar, which Bloom can stop; an AI somewhere else, such as in a
    // terminal, which goes on by itself, so that the person can only take the book back from it; or Bloom,
    // which is undoing an AI's change and needs only a moment.
    by: "sidebar" | "otherAi" | "undo";
}

// The lock on the book that is selected in Bloom, or undefined if no AI is changing it.
export function useLockOfSelectedBook(): ILockedBook | undefined {
    const bookId = useMonitorBookSelection().id;
    const [lockedBooks, setLockedBooks] = React.useState<ILockedBook[]>([]);
    // News can come before the reply to our question, which is out of date then.
    const hasNews = React.useRef(false);
    useSubscribeToWebSocketForObjectInMessageParam<ILockedBook[]>(
        "aiChat",
        "lockedBooks",
        (books) => {
            hasNews.current = true;
            setLockedBooks(books);
        },
    );
    // An effect, because this gets the initial state from outside of React. Bloom's window can load again
    // while an AI is at work.
    React.useEffect(() => {
        get("aiChat/lockedBooks", (result) => {
            if (!hasNews.current) setLockedBooks(result.data);
        });
    }, []);
    return lockedBooks.find((book) => book.id === bookId);
}

// Stop the AI if we can, and give the person the book back.
export function endLock(lock: ILockedBook): void {
    postString("aiChat/endLock", lock.id);
}
