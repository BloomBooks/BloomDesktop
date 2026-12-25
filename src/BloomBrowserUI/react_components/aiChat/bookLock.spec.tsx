import * as React from "react";
import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as selectedBook from "../../app/selectedBook";
import * as bloomApi from "../../utils/bloomApi";
import * as webSockets from "../../utils/WebSocketManager";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { LockedBookPane } from "./LockedBookPane";
import { ILockedBook } from "./lockedBooks";

let root: ReactDOM.Root | undefined;
let sendLockedBooks: (books: ILockedBook[]) => void;

function show(
    lockedAtFirst: ILockedBook[],
    inertUnderLock = true,
    children?: React.ReactNode,
): HTMLElement {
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
    act(() =>
        root!.render(
            <LockedBookPane inertUnderLock={inertUnderLock}>
                {children}
            </LockedBookPane>,
        ),
    );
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
        const page = show([{ id: "dog", by: "sidebar" }]);
        expect(page.textContent).toBe("");

        act(() =>
            sendLockedBooks([
                { id: "dog", by: "sidebar" },
                { id: "cat", by: "sidebar" },
            ]),
        );
        expect(page.textContent).toContain("Your AI is working on this book");

        act(() => sendLockedBooks([{ id: "dog", by: "sidebar" }]));
        expect(page.textContent).toBe("");
    });

    it("shows for a book that was locked before Bloom's window loaded", () => {
        expect(show([{ id: "cat", by: "sidebar" }]).textContent).not.toBe("");
    });

    it("believes news that comes before the reply to its question", () => {
        show([]);
        const ask = vi.mocked(bloomApi.get);
        act(() => root!.unmount());
        let reply: () => void = () => {};
        ask.mockImplementation((_url, callback) => {
            reply = () =>
                callback({ data: [] } as unknown as Parameters<
                    typeof callback
                >[0]);
        });
        root = ReactDOM.createRoot(getTestRoot());
        act(() =>
            root!.render(
                <LockedBookPane inertUnderLock={true}>{null}</LockedBookPane>,
            ),
        );

        act(() => sendLockedBooks([{ id: "cat", by: "sidebar" }]));
        act(() => reply());

        expect(getTestRoot().textContent).toContain(
            "Your AI is working on this book",
        );
    });

    it.each([
        { by: "sidebar" as const, label: "Stop" },
        { by: "otherAi" as const, label: "Take the book back" },
    ])("offers '$label' for $by, once", (testCase) => {
        const post = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => {});
        const button = show([{ id: "cat", by: testCase.by }]).querySelector(
            "button",
        )!;
        expect(button.textContent).toBe(testCase.label);

        act(() => button.click());
        act(() => button.click());

        expect(post.mock.calls).toEqual([["aiChat/endLock", "cat"]]);
        expect(button.disabled).toBe(true);
    });

    it.each([true, false])(
        "makes the tab inert only if it must be: %s",
        (inertUnderLock) => {
            const tab = () => page.querySelector("#tab")!;
            const page = show([], inertUnderLock, <div id="tab" />);
            expect(tab().closest("[inert]")).toBeNull();

            act(() => sendLockedBooks([{ id: "cat", by: "sidebar" }]));
            expect(!!tab().closest("[inert]")).toBe(inertUnderLock);
            // So that the page no longer gets what the person types.
            expect(page.contains(document.activeElement)).toBe(inertUnderLock);

            act(() => sendLockedBooks([]));
            expect(tab().closest("[inert]")).toBeNull();
        },
    );

    it("leaves the keyboard where the person is typing outside of the tab", () => {
        const message = document.createElement("textarea");
        document.body.appendChild(message);
        show([]);
        message.focus();
        act(() => sendLockedBooks([{ id: "cat", by: "sidebar" }]));
        expect(document.activeElement).toBe(message);
        message.remove();
    });

    it("offers nothing while Bloom undoes the change", () => {
        const page = show([{ id: "cat", by: "undo" }]);
        expect(page.textContent).toContain("undoing");
        expect(page.querySelector("button")).toBeNull();
    });
});
