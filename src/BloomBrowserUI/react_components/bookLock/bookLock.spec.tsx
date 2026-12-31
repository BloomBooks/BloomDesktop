import * as React from "react";
import { act } from "react";
import * as ReactDOM from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as selectedBook from "../../app/selectedBook";
import * as bloomApi from "../../utils/bloomApi";
import * as webSockets from "../../utils/WebSocketManager";
import { getTestRoot, removeTestRoot } from "../../utils/testHelper";
import { LockedBookPane } from "./LockedBookPane";

let root: ReactDOM.Root | undefined;
let sendSelectedBook: (book: selectedBook.ISelectedBookInfo) => void;

const makeBook = (id: string, lockedByAi: boolean) => ({
    ...selectedBook.DefaultSelectedBookInfo,
    id,
    lockedByAi,
});
const freeCat = makeBook("cat", false);
const lockedCat = makeBook("cat", true);

function show(
    bookAtFirst: selectedBook.ISelectedBookInfo,
    inertUnderLock = true,
    children?: React.ReactNode,
): HTMLElement {
    vi.spyOn(bloomApi, "get").mockImplementation((_url, callback) =>
        callback({ data: bookAtFirst } as Parameters<typeof callback>[0]),
    );
    vi.spyOn(
        webSockets,
        "useSubscribeToWebSocketForObjectInMessageParam",
    ).mockImplementation((_context, event, listener) => {
        expect(event).toBe("changed");
        sendSelectedBook = listener as typeof sendSelectedBook;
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
        const page = show(freeCat);
        expect(page.textContent).toBe("");

        act(() => sendSelectedBook(lockedCat));
        expect(page.textContent).toContain("Your AI is working on this book");

        act(() => sendSelectedBook(makeBook("dog", false)));
        expect(page.textContent).toBe("");
    });

    it("shows for a book that was locked before Bloom's window loaded", () => {
        expect(show(lockedCat).textContent).not.toBe("");
    });

    it("believes news that comes before the reply to its question", () => {
        show(freeCat);
        const ask = vi.mocked(bloomApi.get);
        act(() => root!.unmount());
        let reply: () => void = () => {};
        ask.mockImplementation((_url, callback) => {
            reply = () =>
                callback({ data: freeCat } as Parameters<typeof callback>[0]);
        });
        root = ReactDOM.createRoot(getTestRoot());
        act(() =>
            root!.render(
                <LockedBookPane inertUnderLock={true}>{null}</LockedBookPane>,
            ),
        );

        act(() => sendSelectedBook(lockedCat));
        act(() => reply());

        expect(getTestRoot().textContent).toContain(
            "Your AI is working on this book",
        );
    });

    it("offers to take the book back, once", () => {
        const post = vi
            .spyOn(bloomApi, "postString")
            .mockImplementation(() => {});
        const button = show(lockedCat).querySelector("button")!;

        act(() => button.click());
        act(() => button.click());

        expect(post.mock.calls).toEqual([["bookLock/takeBack", "cat"]]);
        expect(button.disabled).toBe(true);
    });

    it.each([
        { lockedBy: "assistant" as const, label: "Stop" },
        { lockedBy: "otherAi" as const, label: "Take the book back" },
    ])("offers '$label' for $lockedBy", (testCase) => {
        const page = show({ ...lockedCat, lockedBy: testCase.lockedBy });
        expect(page.querySelector("button")!.textContent).toBe(testCase.label);
    });

    it.each([
        { lockedBy: "undo" as const, words: "undoing" },
        { lockedBy: "upload" as const, words: "uploading" },
    ])("offers nothing while Bloom itself is at work: $words", (testCase) => {
        const page = show({ ...lockedCat, lockedBy: testCase.lockedBy });
        expect(page.textContent).toContain(testCase.words);
        expect(page.querySelector("button")).toBeNull();
    });

    it.each([true, false])(
        "makes the tab inert only if it must be: %s",
        (inertUnderLock) => {
            const tab = () => page.querySelector("#tab")!;
            const page = show(freeCat, inertUnderLock, <div id="tab" />);
            expect(tab().closest("[inert]")).toBeNull();

            act(() => sendSelectedBook(lockedCat));
            expect(!!tab().closest("[inert]")).toBe(inertUnderLock);
            // So that the page no longer gets what the person types.
            expect(page.contains(document.activeElement)).toBe(inertUnderLock);

            act(() => sendSelectedBook(freeCat));
            expect(tab().closest("[inert]")).toBeNull();
        },
    );

    it("leaves the keyboard where the person is typing outside of the tab", () => {
        const outside = document.createElement("textarea");
        document.body.appendChild(outside);
        show(freeCat);
        outside.focus();
        act(() => sendSelectedBook(lockedCat));
        expect(document.activeElement).toBe(outside);
        outside.remove();
    });
});
