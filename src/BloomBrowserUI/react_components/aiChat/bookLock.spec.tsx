import * as React from "react";
import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as selectedBook from "../../app/selectedBook";
import * as bloomApi from "../../utils/bloomApi";
import * as webSockets from "../../utils/WebSocketManager";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { BookLockBar } from "./BookLockBar";
import { ILockedBook, useLockOfSelectedBook } from "./lockedBooks";

let root: ReactDOM.Root | undefined;
let sendLockedBooks: (books: ILockedBook[]) => void;

// Shows the bar as App.tsx does.
const Bar: React.FunctionComponent = () => {
    const lock = useLockOfSelectedBook();
    return lock ? <BookLockBar key={lock.id} lock={lock} /> : null;
};

function show(lockedAtFirst: ILockedBook[]): HTMLElement {
    vi.spyOn(selectedBook, "useMonitorBookSelection").mockReturnValue({
        ...selectedBook.DefaultSelectedBookInfo,
        id: "cat",
    });
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: lockedAtFirst } as Parameters<typeof callback>[0]),
    );
    vi.spyOn(
        webSockets,
        "useSubscribeToWebSocketForObjectInMessageParam",
    ).mockImplementation((_context, event, listener) => {
        expect(event).toBe("lockedBooks");
        sendLockedBooks = listener as typeof sendLockedBooks;
    });
    root = ReactDOM.createRoot(getTestRoot());
    act(() => root!.render(<Bar />));
    return getTestRoot();
}

afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    removeTestRoot();
    vi.restoreAllMocks();
});

describe("the bar over a book that an AI is changing", () => {
    it("shows only while the selected book is locked", () => {
        const page = show([{ id: "dog", canStop: true }]);
        expect(page.textContent).toBe("");

        act(() =>
            sendLockedBooks([
                { id: "dog", canStop: true },
                { id: "cat", canStop: true },
            ]),
        );
        expect(page.textContent).toContain("Your AI is working on this book");

        act(() => sendLockedBooks([{ id: "dog", canStop: true }]));
        expect(page.textContent).toBe("");
    });

    it("shows for a book that was locked before Bloom's window loaded", () => {
        expect(show([{ id: "cat", canStop: true }]).textContent).not.toBe("");
    });

    it.each([
        { canStop: true, label: "Stop" },
        { canStop: false, label: "Take the book back" },
    ])("offers '$label' when canStop is $canStop, once", (testCase) => {
        const post = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => {});
        const button = show([
            { id: "cat", canStop: testCase.canStop },
        ]).querySelector("button")!;
        expect(button.textContent).toBe(testCase.label);

        act(() => button.click());
        act(() => button.click());

        expect(post.mock.calls).toEqual([["aiChat/endLock", "cat"]]);
        expect(button.disabled).toBe(true);
    });
});
